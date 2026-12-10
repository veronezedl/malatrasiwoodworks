import * as React from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Minus,
  Plus,
  X,
  Truck,
  ChevronDown,
  CheckCircle2,
  PenLine,
  Lock,
  MapPin,
  UserRound,
} from "lucide-react";
import {
  useCart,
  cartItemAddonUnit,
  cartWeight,
  cartItemUnitPrice,
  cartProductQuantity,
  type CartItem,
} from "@/hooks/use-cart";
import { AddonPicker } from "@/components/AddonPicker";
import { FREIGHT_STATUS_TEXT, useFreight } from "@/hooks/use-freight";
import { activeTier, nextTier } from "@/lib/pricing";
import { useSeo } from "@/hooks/use-seo";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { isSupabaseConfigured } from "@/lib/supabase";
import { fetchActiveProducts, fetchProductBySlug } from "@/lib/api/catalog";
import { listActiveAddons } from "@/lib/api/addons";
import { getPaymentSettings } from "@/lib/api/paymentSettings";
import { listActiveCombos } from "@/lib/api/combos";
import { fetchMyCustomer } from "@/lib/api/customers";
import {
  createOrder,
  toOrderLines,
  uploadEngravingImage,
} from "@/lib/api/orders";
import { listActiveShippingMethods } from "@/lib/api/shipping";
import { submitGuestOrder } from "@/lib/api/guestCheckout";
import {
  type DbAddon,
  type DbCustomer,
  type DbOrder,
  type DbShippingMethod,
  type PaymentMethod,
} from "@/types/database";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LoginForm } from "@/components/LoginForm";
import { RegistroForm } from "@/components/RegistroForm";
import {
  ADDRESS_FORM_KEYS,
  CONTACT_KEYS,
  GuestAddressSection,
  GuestContactSection,
  useGuestCheckout,
} from "@/components/GuestCheckoutForm";
import { CheckoutProgress } from "@/components/CheckoutProgress";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { embeddedPaymentEnabled, startOnlinePayment } from "@/lib/mercadopago";
import { formatCpfCnpj, formatPhone, onlyDigits } from "@/lib/masks";
import { cn } from "@/lib/utils";

const currency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

// Todo pedido é pago pelo Mercado Pago; o cliente escolhe Pix, cartão ou
// boleto na etapa de pagamento.
const PAYMENT_METHOD: PaymentMethod = "mercadopago";

// Etapas desta página; a quarta (pagamento) é a página /pagamento.
type Step = "carrinho" | "dados" | "entrega";
const STEP_PARAM = "etapa";
const ID_PREFIX = "checkout";

function daysText(method: DbShippingMethod) {
  return method.min_days === method.max_days
    ? `${method.min_days} dias`
    : `${method.min_days}–${method.max_days} dias`;
}

function customerComplete(c: DbCustomer | null): boolean {
  return !!c && [c.full_name, c.phone, c.address_line1, c.postal_code, c.city, c.region].every(
    (v) => !!v?.trim(),
  );
}

// Carrinho + checkout em etapas (Carrinho → Seus dados → Entrega →
// Pagamento), com o total e o botão de avançar sempre à vista: fixos no
// rodapé no celular e no resumo lateral no computador. A etapa fica na URL
// (?etapa=) para o "voltar" do celular voltar uma etapa.
export function Carrito() {
  useSeo(
    "Seu carrinho · Malatrasi WoodWorks",
    "Revise os produtos do seu carrinho antes de finalizar sua compra na Malatrasi WoodWorks.",
  );
  const {
    items,
    subtotal,
    addonsTotal,
    addItem,
    syncPrices,
    setItemAddons,
    splitItem,
    setQuantity,
    removeItem,
    clearCart,
  } = useCart();
  const freight = useFreight();
  const weight = cartWeight(items);
  const { session, loading: authLoading } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [placing, setPlacing] = React.useState(false);
  // % de desconto no Pix (0 = loja não oferece), só para o aviso do carrinho.
  const [pixPercent, setPixPercent] = React.useState(0);
  React.useEffect(() => {
    getPaymentSettings()
      .then((s) => setPixPercent(s.pix_discount_enabled ? s.pix_discount_percent : 0))
      .catch(() => setPixPercent(0));
  }, []);
  const [shippingMethods, setShippingMethods] = React.useState<DbShippingMethod[]>([]);
  const [shippingMethodId, setShippingMethodId] = React.useState<string | null>(null);
  const [loadingShipping, setLoadingShipping] = React.useState(true);
  const [addons, setAddons] = React.useState<DbAddon[]>([]);
  const [successOrder, setSuccessOrder] = React.useState<DbOrder | null>(null);
  const [authDialog, setAuthDialog] = React.useState<"login" | "registro" | null>(null);
  const [engravingText, setEngravingText] = React.useState("");
  const [engravingFile, setEngravingFile] = React.useState<File | null>(null);
  const [engravingOpen, setEngravingOpen] = React.useState(false);
  const guest = useGuestCheckout({ initialPostalCode: freight.cep });

  const stepParam = searchParams.get(STEP_PARAM);
  const step: Step = stepParam === "dados" || stepParam === "entrega" ? stepParam : "carrinho";

  function goTo(next: Step, replace = false) {
    setSearchParams(
      (params) => {
        const p = new URLSearchParams(params);
        if (next === "carrinho") p.delete(STEP_PARAM);
        else p.set(STEP_PARAM, next);
        return p;
      },
      { replace },
    );
    window.scrollTo({ top: 0 });
  }

  // Permite que links externos (ex. landing pages de campanha) adicionem um
  // produto direto no carrinho, ex: /carrinho?add=<slug>&qty=2.
  const addFromLinkRef = React.useRef(false);
  React.useEffect(() => {
    const slug = searchParams.get("add");
    if (!slug || addFromLinkRef.current) return;
    // React.StrictMode roda os effects duas vezes em desenvolvimento; esse
    // guard evita adicionar o produto duplicado.
    addFromLinkRef.current = true;
    const qty = Math.max(1, Number(searchParams.get("qty")) || 1);

    fetchProductBySlug(slug)
      .then((product) => {
        if (!product) {
          showToast(
            "Não foi possível adicionar o produto",
            "O link parece não ser válido.",
          );
          return;
        }
        if (addItem(product, qty)) {
          showToast("Produto adicionado", `${product.name} foi adicionado ao seu carrinho.`);
        }
      })
      .catch(() => {
        showToast(
          "Não foi possível adicionar o produto",
          "Tente novamente em instantes.",
        );
      })
      .finally(() => {
        setSearchParams((params) => {
          const next = new URLSearchParams(params);
          next.delete("add");
          next.delete("qty");
          return next;
        }, { replace: true });
      });
    // Deve rodar só uma vez ao entrar com o query param — não a cada mudança
    // de searchParams (já limpamos ele mesmo acima).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    listActiveShippingMethods()
      .then((methods) => {
        setShippingMethods(methods);
        // Começa pelo primeiro método de valor fixo (ex.: retirada); o frete por
        // peso só vale depois que o cliente informa o CEP.
        setShippingMethodId(
          (current) =>
            current ??
            (methods.find((m) => m.pricing_type === "fixed") ?? methods[0])?.id ??
            null,
        );
      })
      .catch(() => {
        // Best-effort: sem métodos carregados, a etapa de entrega avisa que
        // nenhuma opção está disponível.
      })
      .finally(() => setLoadingShipping(false));
  }, []);

  React.useEffect(() => {
    listActiveAddons()
      .then(setAddons)
      .catch(() => {
        // Best-effort: sem adicionais carregados, o bloco simplesmente não aparece.
      });
  }, []);

  // Atualiza preços/faixas dos itens salvos no carrinho com o catálogo atual.
  React.useEffect(() => {
    Promise.all([fetchActiveProducts(), listActiveCombos(), listActiveAddons()])
      .then(([products, combos, activeAddons]) => syncPrices(products, combos, activeAddons))
      .catch(() => {
        // Best-effort: o servidor recalcula tudo de qualquer forma ao finalizar.
      });
  }, [syncPrices]);

  // Cliente com conta: os dados e o endereço vêm da ficha dele.
  const [myCustomer, setMyCustomer] = React.useState<DbCustomer | null>(null);
  const [customerLoading, setCustomerLoading] = React.useState(false);
  const [customerVersion, setCustomerVersion] = React.useState(0);
  const userId = session?.user.id ?? null;
  React.useEffect(() => {
    if (!userId) {
      setMyCustomer(null);
      return;
    }
    let cancelled = false;
    setCustomerLoading(true);
    fetchMyCustomer(userId)
      .then((c) => !cancelled && setMyCustomer(c))
      .catch(() => !cancelled && setMyCustomer(null))
      .finally(() => !cancelled && setCustomerLoading(false));
    return () => {
      cancelled = true;
    };
  }, [userId, customerVersion]);
  const hasCompleteProfile = customerComplete(myCustomer);

  // O frete é calculado pelo CEP do endereço de entrega (o da ficha de quem
  // tem conta ou o que o convidado digita na etapa de entrega).
  const deliveryCep = session ? (myCustomer?.postal_code ?? "") : guest.form.postalCode;
  React.useEffect(() => {
    const digits = onlyDigits(deliveryCep);
    if (digits.length === 8 && digits !== onlyDigits(freight.cep)) freight.onCepChange(deliveryCep);
    // freight.onCepChange muda a cada render; só o CEP importa aqui.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deliveryCep]);

  // Entrou direto numa etapa sem ter passado pelas anteriores (ex.: recarregou
  // a página): volta para a primeira que falta.
  React.useEffect(() => {
    if (step !== "entrega" || authLoading || items.length === 0) return;
    if (session) {
      if (!customerLoading && !hasCompleteProfile) goTo("dados", true);
    } else if (!guest.contactValid()) {
      goTo("dados", true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, authLoading, session, customerLoading, hasCompleteProfile]);

  const selectedShipping = shippingMethods.find((m) => m.id === shippingMethodId) ?? null;
  const selectedQuote = selectedShipping ? freight.quote(selectedShipping, weight) : null;
  const shippingCost = selectedQuote?.price ?? 0;
  const shippingBlocked = !!selectedQuote && selectedQuote.status !== "ok";

  function shippingBlockedMessage(): string {
    switch (selectedQuote?.status) {
      case "need-cep":
        return "Informe o CEP de entrega para calcular o frete.";
      case "no-weight":
        return "Algum item do carrinho está sem peso cadastrado. Escolha outro método ou fale com a loja.";
      case "no-rate":
        return "Ainda não entregamos neste estado pelo frete por peso. Escolha outro método.";
      default:
        return "";
    }
  }

  function shippingPriceText(method: DbShippingMethod): string {
    const quote = freight.quote(method, weight);
    if (quote.status !== "ok") return FREIGHT_STATUS_TEXT[quote.status];
    return quote.price === 0 ? "Grátis" : currency.format(quote.price);
  }
  const itemsTotal = subtotal + addonsTotal;
  const total = itemsTotal + shippingCost;

  // Depois de criar o pedido: se for Mercado Pago, segue para o pagamento;
  // senão, mostra o dialog de confirmação normal (pagamento combinado
  // manualmente).
  async function finishCheckout(order: DbOrder) {
    if (order.payment_method === "mercadopago") {
      try {
        // Formulário do Mercado Pago dentro do site (/pagamento) ou, sem a
        // Public Key configurada, a página do MP.
        await startOnlinePayment(order, (to) => {
          clearCart();
          navigate(to);
        });
        clearCart();
        return;
      } catch (err) {
        showToast(
          "Não foi possível iniciar o pagamento online",
          err instanceof Error
            ? err.message
            : "Tente novamente ou escolha outra forma de pagamento.",
        );
        // O pedido já ficou salvo (pending) — segue pro dialog normal, o
        // admin consegue ver e combinar o pagamento manualmente também.
      }
    }
    clearCart();
    setSuccessOrder(order);
  }

  function focusField(key: string) {
    document.getElementById(`${ID_PREFIX}-${key}`)?.focus();
  }

  async function placeOrder() {
    if (!selectedShipping) {
      showToast("Escolha um método de entrega", "Selecione como você quer receber seu pedido.");
      return;
    }
    if (shippingBlocked) {
      showToast("Frete indisponível", shippingBlockedMessage());
      return;
    }
    setPlacing(true);
    try {
      const engravingImageUrl = engravingFile ? await uploadEngravingImage(engravingFile) : null;
      let order: DbOrder;
      if (session) {
        order = await createOrder(items, PAYMENT_METHOD, selectedShipping, freight.uf, {
          engravingText: engravingText || null,
          engravingImageUrl,
        });
      } else {
        ({ order } = await submitGuestOrder({
          draftCustomerId: guest.draftId(),
          customer: guest.toInput(),
          items: toOrderLines(items),
          shipping_method_id: selectedShipping.id,
          cart_uf: freight.uf,
          payment_method: PAYMENT_METHOD,
          engraving_text: engravingText || null,
          engraving_image_url: engravingImageUrl,
        }));
        guest.resetDraft();
      }
      await finishCheckout(order);
    } catch (err) {
      showToast(
        "Não foi possível concluir o pedido",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setPlacing(false);
    }
  }

  async function handleNext() {
    if (!isSupabaseConfigured) {
      showToast("Compra ainda não disponível", "Falta configurar a conexão com o banco de dados.");
      return;
    }
    if (step === "carrinho") {
      goTo("dados");
      return;
    }
    if (step === "dados") {
      if (session) {
        if (customerLoading) return;
        if (!hasCompleteProfile) {
          setAuthDialog("registro");
          return;
        }
      } else {
        const first = guest.validate(CONTACT_KEYS);
        if (first) return focusField(first);
      }
      goTo("entrega");
      return;
    }
    if (!session) {
      const first = guest.validate(ADDRESS_FORM_KEYS);
      if (first) return focusField(first);
    }
    await placeOrder();
  }

  function handleCloseSuccess() {
    setSuccessOrder(null);
    navigate("/");
  }

  if (items.length === 0 && !successOrder) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6">
        <h1 className="font-heading text-3xl font-bold text-primary">
          Seu carrinho está vazio
        </h1>
        <p className="mt-2 text-text-muted">
          Explore o catálogo e adicione produtos para vê-los aqui.
        </p>
        <Button asChild className="mt-6">
          <Link to="/produtos">Ver produtos</Link>
        </Button>
      </div>
    );
  }

  const atDelivery = step === "entrega";
  const summaryTotal = atDelivery && !shippingBlocked ? total : itemsTotal;
  const summaryLabel = atDelivery ? (shippingBlocked ? "Subtotal (sem frete)" : "Total") : "Subtotal";
  const primaryLabel = placing
    ? "Processando..."
    : step === "carrinho"
      ? "Continuar"
      : step === "dados"
        ? "Continuar para a entrega"
        : "Ir para o pagamento";
  const primaryDisabled =
    placing ||
    (step === "dados" && !!session && customerLoading) ||
    (atDelivery && (loadingShipping || !selectedShipping || shippingBlocked));

  const primaryButton = (className?: string) => (
    <Button
      variant="accent"
      size="lg"
      className={cn("w-full", className)}
      onClick={handleNext}
      disabled={primaryDisabled}
    >
      {atDelivery && !placing && <Lock className="size-4" />}
      {primaryLabel}
    </Button>
  );

  const paymentNote = (
    <p className="text-xs text-text-muted">
      {pixPercent > 0 && (
        <strong className="mb-1 block text-sm text-success">
          Pagando no Pix você ganha {String(pixPercent).replace(".", ",")}% de desconto
        </strong>
      )}
      {embeddedPaymentEnabled
        ? "Você paga aqui mesmo, com Pix, cartão ou boleto — processado com segurança pelo Mercado Pago."
        : "Você paga com segurança na página do Mercado Pago, escolhendo Pix, cartão ou boleto."}
    </p>
  );

  // Linhas de valores (resumo lateral e resumo da etapa de entrega).
  const totalsLines = (
    <div className="space-y-1.5 text-sm text-text-muted">
      <div className="flex items-center justify-between gap-2">
        <span>Subtotal</span>
        <span>{currency.format(subtotal)}</span>
      </div>
      {addonsTotal > 0 && (
        <div className="flex items-center justify-between gap-2">
          <span>Adicionais</span>
          <span className="shrink-0 text-accent">+ {currency.format(addonsTotal)}</span>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="truncate">
          Entrega{atDelivery && selectedShipping ? ` (${selectedShipping.name})` : ""}
        </span>
        <span className="shrink-0">
          {!atDelivery
            ? "Na etapa de entrega"
            : shippingBlocked
              ? "—"
              : shippingCost === 0
                ? "Grátis"
                : currency.format(shippingCost)}
        </span>
      </div>
      <div className="!mt-3 flex items-center justify-between border-t border-black/10 pt-3 font-heading text-lg font-bold text-primary">
        <span>{summaryLabel}</span>
        <span>{currency.format(summaryTotal)}</span>
      </div>
    </div>
  );

  const miniItems = (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.lineId} className="flex items-center gap-3 text-sm">
          <img src={item.image} alt="" className="size-11 shrink-0 rounded-brand object-cover" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-text">{item.name}</span>
            <span className="text-xs text-text-muted">Qtd. {item.quantity}</span>
          </span>
          <span className="shrink-0 text-text-muted">
            {currency.format((cartItemUnitPrice(item, items) + cartItemAddonUnit(item)) * item.quantity)}
          </span>
        </li>
      ))}
    </ul>
  );

  // ─── Etapa 1: carrinho ─────────────────────────────────────────────────
  const cartStep = (
    <div className="space-y-6">
      <div className="divide-y divide-black/10 border-y border-black/10">
        {items.map((item: CartItem) => {
          const isCombo = item.kind === "combo";
          const unit = cartItemUnitPrice(item, items);
          const productQty = cartProductQuantity(items, item);
          const addonUnit = cartItemAddonUnit(item);
          const onPromo = !isCombo && item.promoPrice != null;
          const referencePrice = onPromo ? item.promoPrice! : item.price;
          const activeTierRow = isCombo ? null : activeTier(item.priceTiers, productQty);
          // A faixa só conta quando realmente baixa o preço (o da promoção pode já ser menor).
          const tier =
            activeTierRow && activeTierRow.unit_price < referencePrice ? activeTierRow : null;
          const nextRow = isCombo ? null : nextTier(item.priceTiers, productQty);
          const upcoming = nextRow && nextRow.unit_price < unit ? nextRow : null;
          const discounted = unit < item.price;
          return (
            <div key={item.lineId} className="flex flex-wrap items-center gap-4 py-5">
              <img
                src={item.image}
                alt={item.name}
                className="size-20 shrink-0 rounded-brand object-cover"
              />
              <div className="min-w-0 flex-1">
                {isCombo ? (
                  <span className="font-heading text-sm font-semibold text-primary">
                    Kit: {item.name}
                  </span>
                ) : (
                  <Link
                    to={`/produto/${item.slug}`}
                    className="font-heading text-sm font-semibold text-primary hover:text-accent"
                  >
                    {item.name}
                  </Link>
                )}
                {isCombo && item.components && (
                  <p className="mt-0.5 text-xs text-text-muted">
                    {item.components.map((c) => `${c.quantity}x ${c.name}`).join(" · ")}
                  </p>
                )}
                <p className="mt-1 text-sm text-text-muted">
                  {discounted && (
                    <span className="mr-1.5 line-through">{currency.format(item.price)}</span>
                  )}
                  <span className={discounted ? "font-semibold text-accent" : ""}>
                    {currency.format(unit)}
                  </span>
                  {isCombo ? " o kit" : " cada"}
                </p>
                {onPromo && (
                  <span className="mr-1.5 mt-1 inline-block rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                    Promoção
                  </span>
                )}
                {tier && (
                  <span className="mt-1 inline-block rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-semibold text-accent">
                    Preço progressivo · a partir de {tier.min_qty} un.
                  </span>
                )}
                {upcoming && (
                  <p className="mt-1 text-xs font-medium text-accent">
                    Leve +{upcoming.min_qty - productQty} e pague{" "}
                    {currency.format(upcoming.unit_price)} cada
                  </p>
                )}
                <AddonPicker
                  addons={addons}
                  selectedIds={(item.addons ?? []).map((a) => a.id)}
                  quantity={item.quantity}
                  onChange={(selected) => setItemAddons(item.lineId, selected)}
                />
                {item.quantity >= 2 && (
                  <button
                    type="button"
                    className="mt-2 block text-xs font-medium text-text-muted underline underline-offset-2 hover:text-accent"
                    onClick={() => splitItem(item.lineId)}
                  >
                    Separar em duas linhas (ex.: parte com adicional, parte sem)
                  </button>
                )}
              </div>

              <div className="flex basis-full items-center justify-between gap-4 sm:basis-auto sm:justify-end">
                <div className="flex items-center rounded-brand border border-black/10">
                  <button
                    type="button"
                    aria-label="Diminuir"
                    className="flex size-9 items-center justify-center text-primary"
                    onClick={() => setQuantity(item.lineId, item.quantity - 1)}
                  >
                    <Minus className="size-3.5" />
                  </button>
                  <span className="w-6 text-center text-sm font-semibold">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    aria-label="Aumentar"
                    className="flex size-9 items-center justify-center text-primary"
                    onClick={() => setQuantity(item.lineId, item.quantity + 1)}
                  >
                    <Plus className="size-3.5" />
                  </button>
                </div>

                <p className="w-20 text-right font-heading text-sm font-bold text-primary">
                  {currency.format((unit + addonUnit) * item.quantity)}
                </p>

                <button
                  type="button"
                  aria-label={`Remover ${item.name}`}
                  className="text-text-muted hover:text-accent"
                  onClick={() => removeItem(item.lineId)}
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Gravação: recolhida até o cliente querer, para não alongar a tela. */}
      <div className="rounded-brand border border-black/10 bg-white">
        <button
          type="button"
          onClick={() => setEngravingOpen((o) => !o)}
          aria-expanded={engravingOpen}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left sm:px-5"
        >
          <PenLine className="size-4 shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block font-heading text-sm font-semibold text-primary">
              Gravação personalizada (opcional)
            </span>
            <span className="block text-xs text-text-muted">
              {engravingText || engravingFile
                ? "Pedido de gravação incluído"
                : "Nome, frase ou logo gravado na peça"}
            </span>
          </span>
          <ChevronDown
            className={cn("size-4 shrink-0 text-text-muted transition-transform", engravingOpen && "rotate-180")}
          />
        </button>
        {engravingOpen && (
          <div className="border-t border-black/10 px-4 pb-5 pt-4 sm:px-5">
            <p className="text-xs text-text-muted">
              Descreva aqui e, se quiser, anexe uma imagem — combinamos os detalhes com você
              antes da produção.
            </p>
            <div className="mt-3 space-y-1.5">
              <Label htmlFor="engraving-text">Texto para gravação</Label>
              <Textarea
                id="engraving-text"
                rows={2}
                placeholder="Ex: nome de família, frase, data..."
                value={engravingText}
                onChange={(e) => setEngravingText(e.target.value)}
              />
            </div>
            <div className="mt-3 space-y-1.5">
              <Label htmlFor="engraving-image">Anexar logo ou imagem de referência</Label>
              <Input
                id="engraving-image"
                type="file"
                accept="image/*"
                onChange={(e) => setEngravingFile(e.target.files?.[0] ?? null)}
              />
              {engravingFile && (
                <p className="text-xs text-text-muted">Arquivo: {engravingFile.name}</p>
              )}
            </div>
          </div>
        )}
      </div>

      <p className="flex items-center gap-2 text-xs text-text-muted lg:hidden">
        <Truck className="size-4 shrink-0 text-accent" />
        Frete e prazo calculados na etapa de entrega, pelo seu CEP.
      </p>
    </div>
  );

  // ─── Etapa 2: seus dados ───────────────────────────────────────────────
  const card = "rounded-brand border border-black/10 bg-white p-4 sm:p-5";
  const dataStep = session ? (
    <div className={card}>
      {customerLoading ? (
        <p className="text-sm text-text-muted">Carregando seus dados...</p>
      ) : hasCompleteProfile && myCustomer ? (
        <>
          <div className="flex items-start gap-3">
            <UserRound className="mt-0.5 size-5 shrink-0 text-accent" />
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-primary">{myCustomer.full_name}</p>
              <p className="break-all text-text-muted">{myCustomer.email ?? session.user.email}</p>
              {myCustomer.cpf_cnpj && (
                <p className="text-text-muted">CPF/CNPJ {formatCpfCnpj(myCustomer.cpf_cnpj)}</p>
              )}
              {myCustomer.phone && <p className="text-text-muted">{formatPhone(myCustomer.phone)}</p>}
            </div>
          </div>
          <p className="mt-4 text-xs text-text-muted">
            Algo mudou?{" "}
            <Link to="/conta/perfil" className="font-semibold text-accent underline">
              Editar meus dados
            </Link>{" "}
            (seu carrinho fica salvo).
          </p>
        </>
      ) : (
        <div className="text-sm">
          <p className="font-semibold text-primary">Complete seu cadastro</p>
          <p className="mt-1 text-text-muted">
            Precisamos do seu endereço de entrega e contato para seguir com o pedido.
          </p>
          <Button variant="accent" className="mt-4" onClick={() => setAuthDialog("registro")}>
            Completar cadastro
          </Button>
        </div>
      )}
    </div>
  ) : (
    <div className={card}>
      <GuestContactSection
        guest={guest}
        idPrefix={ID_PREFIX}
        onLoginClick={() => setAuthDialog("login")}
        onForget={() => guest.forget(freight.cep)}
      />
    </div>
  );

  // ─── Etapa 3: entrega ──────────────────────────────────────────────────
  const deliveryStep = (
    <div className="space-y-5">
      {!session && (
        <div className="flex items-center gap-3 rounded-brand bg-bg-muted px-4 py-3 text-sm">
          <UserRound className="size-4 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate text-text">
            {guest.form.fullName} · {guest.form.email}
          </span>
          <button
            type="button"
            onClick={() => goTo("dados")}
            className="shrink-0 text-xs font-semibold text-accent underline"
          >
            Alterar
          </button>
        </div>
      )}

      <section className={card}>
        <h2 className="flex items-center gap-2 font-heading text-base font-semibold text-primary">
          <MapPin className="size-4 text-accent" /> Endereço de entrega
        </h2>
        <div className="mt-4">
          {session && myCustomer ? (
            <div className="text-sm">
              <p className="text-text">
                {myCustomer.address_line1}
                {myCustomer.address_number ? `, ${myCustomer.address_number}` : ""}
                {myCustomer.address_line2 ? ` · ${myCustomer.address_line2}` : ""}
              </p>
              <p className="text-text-muted">
                {[myCustomer.neighborhood, myCustomer.city, myCustomer.region].filter(Boolean).join(" · ")}
                {myCustomer.postal_code ? ` · CEP ${myCustomer.postal_code}` : ""}
              </p>
              <p className="mt-3 text-xs text-text-muted">
                Vai receber em outro endereço?{" "}
                <Link to="/conta/perfil" className="font-semibold text-accent underline">
                  Alterar no meu perfil
                </Link>
              </p>
            </div>
          ) : (
            <GuestAddressSection guest={guest} idPrefix={ID_PREFIX} />
          )}
        </div>
      </section>

      <section className={card}>
        <h2 className="flex items-center gap-2 font-heading text-base font-semibold text-primary">
          <Truck className="size-4 text-accent" /> Como você quer receber
        </h2>
        {loadingShipping ? (
          <p className="mt-3 text-sm text-text-muted">Carregando opções...</p>
        ) : shippingMethods.length === 0 ? (
          <p className="mt-3 text-sm text-accent">Nenhum método de entrega disponível no momento.</p>
        ) : (
          <div className="mt-4 space-y-2" role="radiogroup" aria-label="Método de entrega">
            {shippingMethods.map((method) => {
              const selected = shippingMethodId === method.id;
              const quote = freight.quote(method, weight);
              return (
                <button
                  key={method.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setShippingMethodId(method.id)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-brand border px-3.5 py-3 text-left text-sm transition-colors",
                    selected ? "border-accent bg-accent/10" : "border-black/10 bg-white hover:border-black/20",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded-full border-2",
                      selected ? "border-accent" : "border-black/25",
                    )}
                  >
                    {selected && <span className="size-2 rounded-full bg-accent" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-text">{method.name}</span>
                    <span className="block text-xs text-text-muted">{daysText(method)}</span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 font-semibold",
                      quote.status !== "ok" ? "text-xs font-medium text-text-muted" : "text-text",
                    )}
                  >
                    {shippingPriceText(method)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {shippingBlocked && <p className="mt-3 text-xs text-accent">{shippingBlockedMessage()}</p>}
        {selectedQuote?.detail && (
          <p className="mt-3 text-xs text-text-muted">
            {String(selectedQuote.detail.kg).replace(".", ",")} kg ×{" "}
            {currency.format(selectedQuote.detail.ratePerKg)}/kg ({freight.uf})
          </p>
        )}
      </section>

      {/* No celular o resumo fica aqui; no computador, na coluna ao lado. */}
      <section className={cn(card, "lg:hidden")}>
        <h2 className="font-heading text-base font-semibold text-primary">Resumo do pedido</h2>
        <div className="mt-4">{miniItems}</div>
        <div className="mt-4 border-t border-black/10 pt-4">{totalsLines}</div>
        <div className="mt-3">{paymentNote}</div>
      </section>
    </div>
  );

  const prevStep: Step = step === "entrega" ? "dados" : "carrinho";

  return (
    <div className="mx-auto max-w-6xl px-4 pb-40 pt-8 sm:px-6 sm:pt-12 lg:pb-14">
      <CheckoutProgress
        current={step}
        onBack={step !== "carrinho" ? () => goTo(prevStep, true) : undefined}
        onStepClick={(s) => s !== "pagamento" && goTo(s)}
      />

      <div className="mt-8 lg:grid lg:grid-cols-[1fr_22rem] lg:items-start lg:gap-10">
        <div className="min-w-0">
          {step === "carrinho" && cartStep}
          {step === "dados" && dataStep}
          {step === "entrega" && deliveryStep}
        </div>

        <aside className="hidden rounded-brand bg-bg-muted p-6 lg:sticky lg:top-24 lg:block">
          <h2 className="font-heading text-base font-semibold text-primary">Resumo do pedido</h2>
          {step !== "carrinho" && <div className="mt-4">{miniItems}</div>}
          <div className={cn("mt-4", step !== "carrinho" && "border-t border-black/10 pt-4")}>
            {totalsLines}
          </div>
          {primaryButton("mt-5")}
          <div className="mt-3">{paymentNote}</div>
        </aside>
      </div>

      {/* Rodapé fixo do celular: total e botão da etapa sempre à vista. */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-black/10 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-6px_20px_rgba(0,0,0,0.06)] lg:hidden">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <span className="text-xs text-text-muted">{summaryLabel}</span>
          <span className="font-heading text-lg font-bold text-primary">
            {currency.format(summaryTotal)}
          </span>
        </div>
        {primaryButton()}
      </div>

      <Dialog open={!!authDialog} onOpenChange={(open) => !open && setAuthDialog(null)}>
        <DialogContent
          className={authDialog === "registro" ? "max-w-2xl bg-bg-muted sm:max-h-[92vh]" : undefined}
        >
          <DialogHeader className="pr-8">
            <DialogTitle>
              {authDialog === "login" ? "Entre na sua conta" : "Complete seu cadastro"}
            </DialogTitle>
          </DialogHeader>
          <p className="-mt-2 text-sm text-text-muted">
            {authDialog === "login"
              ? "Seu carrinho continua aqui. Entre e seguimos com sua compra."
              : "Só precisamos de alguns dados para criar sua conta e continuar sua compra."}
          </p>
          {authDialog === "login" ? (
            <LoginForm
              idPrefix="cart-login"
              onSuccess={() => setAuthDialog(null)}
              onCreateAccount={() => setAuthDialog("registro")}
            />
          ) : (
            <RegistroForm
              idPrefix="cart-registro"
              redirect={false}
              onSuccess={() => {
                setAuthDialog(null);
                setCustomerVersion((n) => n + 1);
              }}
              onLoginClick={() => setAuthDialog("login")}
              onContinueAsGuest={session ? undefined : () => setAuthDialog(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!successOrder}
        onOpenChange={(open) => {
          if (!open) handleCloseSuccess();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="sr-only">Pedido confirmado</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center py-2 text-center">
            <div className="flex size-16 items-center justify-center rounded-full bg-success/10">
              <CheckCircle2 className="size-9 text-success" />
            </div>
            <h2 className="mt-4 font-heading text-xl font-bold text-primary">
              Pedido confirmado!
            </h2>
            {successOrder && (
              <p className="mt-1 text-sm text-text-muted">
                Pedido {successOrder.order_number} ·{" "}
                {currency.format(successOrder.total)}
              </p>
            )}
            <p className="mt-3 text-sm text-text-muted">
              Em breve entraremos em contato para combinar o pagamento e a
              entrega.
            </p>
            <Button
              variant="accent"
              className="mt-6 w-full"
              onClick={handleCloseSuccess}
            >
              Continuar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
