import * as React from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Payment } from "@mercadopago/sdk-react";
import { Check, Copy, CreditCard, FileText, Lock, QrCode } from "lucide-react";
import { fetchPublicOrder, type PublicOrder } from "@/lib/api/orders";
import {
  embeddedPaymentEnabled,
  ensureMercadoPago,
  processEmbeddedPayment,
  startOnlinePayment,
  type PaymentResult,
} from "@/lib/mercadopago";
import { setOrderPaymentOption } from "@/lib/api/paymentSettings";
import { useSeo } from "@/hooks/use-seo";
import { Button } from "@/components/ui/button";
import { CheckoutProgress } from "@/components/CheckoutProgress";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function orderPagePath(order: { id: string }, token: string, status?: string) {
  return `/pedido?order=${order.id}&t=${token}${status ? `&status=${status}` : ""}`;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <Button
      type="button"
      variant="accent"
      className="w-full"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {copied ? "Copiado!" : label}
    </Button>
  );
}

// Pagamento embutido no site (Payment Brick do Mercado Pago): cartão, Pix e
// boleto sem sair da loja. O valor é sempre o do pedido no servidor.
export function Pagamento() {
  useSeo("Pagamento · Malatrasi WoodWorks", "Conclua o pagamento do seu pedido.");
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const orderId = params.get("order") ?? "";
  const token = params.get("t") ?? "";

  const [order, setOrder] = React.useState<PublicOrder | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<PaymentResult | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [brickKey, setBrickKey] = React.useState(0);
  const [brickReady, setBrickReady] = React.useState(false);
  // Desconto no Pix: quando a loja oferece, o cliente escolhe Pix (com
  // desconto) ou cartão/boleto antes do formulário do Mercado Pago.
  const [choice, setChoice] = React.useState<"pix" | "other" | null>(null);
  const [choosing, setChoosing] = React.useState(false);

  React.useEffect(() => {
    if (!orderId || !token) {
      setLoadError("Link de pagamento incompleto.");
      return;
    }
    // Sem a Public Key: usa a página do Mercado Pago.
    if (!embeddedPaymentEnabled) {
      startOnlinePayment({ id: orderId }, navigate).catch((err) =>
        setLoadError(err instanceof Error ? err.message : "Não foi possível abrir o pagamento."),
      );
      return;
    }
    ensureMercadoPago();
    fetchPublicOrder(orderId, { token })
      .then((o) => {
        if (!o) return setLoadError("Pedido não encontrado.");
        if (o.payment_status === "paid") {
          navigate(orderPagePath(o, token, "approved"), { replace: true });
          return;
        }
        if (o.status !== "pending") return setLoadError("Este pedido não aceita mais pagamento online.");
        setOrder(o);
        setChoice(Number(o.discount_amount ?? 0) > 0 ? "pix" : null);
      })
      .catch(() => setLoadError("Não foi possível carregar o pedido."));
  }, [orderId, token, navigate]);

  // Pix/boleto gerados: acompanha o pedido e segue sozinho quando o
  // pagamento é confirmado (o webhook do MP atualiza o pedido).
  const waiting = result && (result.status === "pending" || result.status === "in_process");
  React.useEffect(() => {
    if (!waiting || !order) return;
    const timer = setInterval(async () => {
      const fresh = await fetchPublicOrder(order.id, { token }).catch(() => null);
      if (fresh?.payment_status === "paid") {
        clearInterval(timer);
        navigate(orderPagePath(order, token, "approved"), { replace: true });
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [waiting, order, token, navigate]);

  const initialization = React.useMemo(() => {
    if (!order) return null;
    const [firstName, ...rest] = order.shipping_full_name.trim().split(/\s+/);
    return {
      amount: Number(order.total),
      payer: {
        email: order.customer_email ?? undefined,
        firstName,
        lastName: rest.join(" ") || undefined,
        address: {
          zipCode: order.shipping_postal_code.replace(/\D/g, ""),
          streetName: order.shipping_address_line1,
          streetNumber: order.shipping_address_number ?? "S/N",
          neighborhood: order.shipping_neighborhood ?? undefined,
          city: order.shipping_city,
          federalUnit: order.shipping_region ?? undefined,
        },
      },
    };
  }, [order]);

  const pixAvailable = Number(order?.pix_discount_amount ?? 0) > 0;

  async function choosePayment(option: "pix" | "other") {
    if (!order) return;
    setChoosing(true);
    setSubmitError(null);
    try {
      const res = await setOrderPaymentOption(order.id, token, option);
      setOrder({ ...order, discount_amount: res.discount_amount, total: res.total });
      setChoice(option);
      setBrickReady(false);
      setBrickKey((k) => k + 1);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Não foi possível atualizar a forma de pagamento.");
    } finally {
      setChoosing(false);
    }
  }

  async function handleSubmit({ formData }: { formData: unknown }) {
    if (!order) return;
    setSubmitError(null);
    try {
      const res = await processEmbeddedPayment(order.id, token, formData);
      if (res.status === "approved") {
        navigate(orderPagePath(order, token, "approved"), { replace: true });
        return;
      }
      if (res.status === "rejected") {
        setSubmitError(
          res.payment_type_id === "ticket"
            ? "O Mercado Pago não conseguiu gerar o boleto. Confira o CPF e o endereço, ou pague com Pix ou cartão."
            : res.payment_type_id === "bank_transfer"
              ? "O Mercado Pago não conseguiu gerar o Pix agora. Tente de novo em instantes ou use cartão."
              : (res.message ?? "O pagamento foi recusado. Tente outro cartão ou Pix."),
        );
        setBrickKey((k) => k + 1); // recria o formulário para tentar de novo
        return;
      }
      setResult(res);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Não foi possível processar o pagamento.");
      setBrickKey((k) => k + 1);
    }
  }

  if (loadError) {
    return (
      <section className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="font-heading text-2xl font-bold text-primary">Não foi possível abrir o pagamento</h1>
        <p className="mt-2 text-sm text-text-muted">{loadError}</p>
        <Button asChild className="mt-6">
          <Link to="/">Voltar para a loja</Link>
        </Button>
      </section>
    );
  }

  if (!order || !initialization) {
    return <p className="mx-auto max-w-md px-4 py-20 text-center text-text-muted">Carregando pagamento...</p>;
  }

  const summary = (
    <aside className="rounded-brand border border-black/10 bg-white p-5 lg:sticky lg:top-28">
      <p className="text-xs font-semibold uppercase tracking-widest2 text-text-muted">Pedido {order.order_number}</p>
      <ul className="mt-3 space-y-2 text-sm">
        {order.order_items.map((item, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span className="text-text">
              {item.quantity} × {item.product_name}
            </span>
            <span className="shrink-0 text-text-muted">{currency.format(item.unit_price * item.quantity)}</span>
          </li>
        ))}
        <li className="flex justify-between gap-3 text-text-muted">
          <span>{order.shipping_method_name ?? "Entrega"}</span>
          <span>{order.shipping_cost > 0 ? currency.format(order.shipping_cost) : "Grátis"}</span>
        </li>
        {Number(order.discount_amount ?? 0) > 0 && (
          <li className="flex justify-between gap-3 font-medium text-success">
            <span>Desconto Pix{order.pix_discount_percent ? ` (${order.pix_discount_percent}%)` : ""}</span>
            <span>-{currency.format(Number(order.discount_amount))}</span>
          </li>
        )}
      </ul>
      <div className="mt-4 flex items-baseline justify-between border-t border-black/10 pt-4">
        <span className="font-semibold text-primary">Total</span>
        <span className="font-heading text-2xl font-bold text-primary">{currency.format(order.total)}</span>
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-xs text-text-muted">
        <Lock className="size-3.5" /> Pagamento processado com segurança pelo Mercado Pago.
      </p>
    </aside>
  );

  return (
    <section className="mx-auto max-w-5xl px-4 pb-14 pt-8 sm:px-6 sm:pt-12">
      <CheckoutProgress current="pagamento" />
      <p className="mt-4 text-sm text-text-muted">
        {pixAvailable
          ? `Pague no Pix e ganhe ${order.pix_discount_percent ?? ""}% de desconto, ou escolha cartão ou boleto.`
          : "Escolha Pix, cartão ou boleto e conclua aqui mesmo."}
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          {result?.pix ? (
            <div className="rounded-brand border border-black/10 bg-white p-6 text-center">
              <QrCode className="mx-auto size-8 text-accent" />
              <h2 className="mt-2 font-heading text-xl font-bold text-primary">Pague com Pix</h2>
              <p className="mt-1 text-sm text-text-muted">
                Abra o app do seu banco, escolha Pix e leia o QR Code ou use o código "copia e cola".
              </p>
              {result.pix.qr_code_base64 && (
                <img
                  src={`data:image/png;base64,${result.pix.qr_code_base64}`}
                  alt="QR Code do Pix"
                  className="mx-auto mt-5 size-56 rounded-brand border border-black/10"
                />
              )}
              <p className="mx-auto mt-4 max-w-md break-all rounded-brand bg-bg-muted px-3 py-2 text-left font-mono text-xs text-text">
                {result.pix.qr_code}
              </p>
              <div className="mx-auto mt-3 max-w-xs">
                <CopyButton text={result.pix.qr_code} label="Copiar código Pix" />
              </div>
              <p className="mt-5 flex items-center justify-center gap-2 text-sm font-medium text-primary">
                <span className="size-2 animate-pulse rounded-full bg-accent" />
                Aguardando o pagamento — esta página avança sozinha.
              </p>
            </div>
          ) : result?.boleto ? (
            <div className="rounded-brand border border-black/10 bg-white p-6 text-center">
              <FileText className="mx-auto size-8 text-accent" />
              <h2 className="mt-2 font-heading text-xl font-bold text-primary">Boleto gerado</h2>
              <p className="mt-1 text-sm text-text-muted">
                Pague até o vencimento. A compensação leva até 3 dias úteis e avisamos por e-mail.
              </p>
              {result.boleto.barcode && (
                <>
                  <p className="mx-auto mt-4 max-w-md break-all rounded-brand bg-bg-muted px-3 py-2 font-mono text-xs text-text">
                    {result.boleto.barcode}
                  </p>
                  <div className="mx-auto mt-3 max-w-xs">
                    <CopyButton text={result.boleto.barcode} label="Copiar código de barras" />
                  </div>
                </>
              )}
              {result.boleto.url && (
                <Button asChild variant="outline" className="mt-3">
                  <a href={result.boleto.url} target="_blank" rel="noreferrer">
                    Abrir boleto
                  </a>
                </Button>
              )}
              <div className="mt-5">
                <Link to={orderPagePath(order, token)} className="text-sm font-medium text-accent hover:underline">
                  Ver meu pedido
                </Link>
              </div>
            </div>
          ) : result ? (
            <div className="rounded-brand border border-black/10 bg-white p-6 text-center">
              <h2 className="font-heading text-xl font-bold text-primary">Pagamento em análise</h2>
              <p className="mt-1 text-sm text-text-muted">
                O Mercado Pago está confirmando seu pagamento. Avisamos por e-mail assim que for aprovado.
              </p>
              <Button asChild className="mt-5">
                <Link to={orderPagePath(order, token)}>Ver meu pedido</Link>
              </Button>
            </div>
          ) : (
            <>
              {submitError && (
                <div className="mb-4 rounded-brand bg-accent/10 px-4 py-3 text-sm font-medium text-text" role="alert">
                  {submitError}
                </div>
              )}
              {pixAvailable && choice === null ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={choosing}
                    onClick={() => choosePayment("pix")}
                    className="rounded-brand border-2 border-accent bg-white p-5 text-left transition-colors hover:bg-bg-muted disabled:opacity-60"
                  >
                    <QrCode className="size-6 text-accent" />
                    <p className="mt-2 font-heading text-lg font-bold text-primary">Pix</p>
                    <p className="text-sm font-semibold text-success">
                      {order.pix_discount_percent ? `${order.pix_discount_percent}% de desconto` : "Com desconto"}
                    </p>
                    <p className="mt-2 font-heading text-2xl font-bold text-primary">
                      {currency.format(order.subtotal + order.shipping_cost - Number(order.pix_discount_amount))}
                    </p>
                    <p className="text-xs text-text-muted">
                      Você economiza {currency.format(Number(order.pix_discount_amount))}
                    </p>
                  </button>
                  <button
                    type="button"
                    disabled={choosing}
                    onClick={() => choosePayment("other")}
                    className="rounded-brand border border-black/15 bg-white p-5 text-left transition-colors hover:bg-bg-muted disabled:opacity-60"
                  >
                    <CreditCard className="size-6 text-text-muted" />
                    <p className="mt-2 font-heading text-lg font-bold text-primary">Cartão ou boleto</p>
                    <p className="text-sm text-text-muted">Cartão em até 12x ou boleto</p>
                    <p className="mt-2 font-heading text-2xl font-bold text-primary">
                      {currency.format(order.subtotal + order.shipping_cost)}
                    </p>
                  </button>
                </div>
              ) : (
              <>
              {pixAvailable && (
                <button
                  type="button"
                  disabled={choosing}
                  onClick={() => setChoice(null)}
                  className="mb-3 text-sm font-medium text-accent hover:underline disabled:opacity-60"
                >
                  ← Trocar forma de pagamento
                </button>
              )}
              {!brickReady && <p className="py-10 text-center text-sm text-text-muted">Carregando formas de pagamento...</p>}
              <Payment
                key={brickKey}
                initialization={initialization}
                customization={{
                  paymentMethods: !pixAvailable
                    ? {
                        bankTransfer: "all",
                        creditCard: "all",
                        debitCard: "all",
                        ticket: "all",
                        maxInstallments: 12,
                      }
                    : choice === "pix"
                      ? { bankTransfer: ["pix"] }
                      : {
                          creditCard: "all",
                          debitCard: "all",
                          ticket: "all",
                          maxInstallments: 12,
                        },
                  visual: {
                    style: {
                      customVariables: {
                        baseColor: "#b28d3e",
                        textPrimaryColor: "#1f1710",
                        textSecondaryColor: "#6b5f4f",
                      },
                    },
                  },
                }}
                onReady={() => setBrickReady(true)}
                onError={(error) => console.error("Payment Brick:", error)}
                onSubmit={(param) => handleSubmit(param as { formData: unknown })}
              />
              </>
              )}
            </>
          )}
        </div>
        {summary}
      </div>
    </section>
  );
}
