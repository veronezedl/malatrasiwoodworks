import * as React from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { startOnlinePayment } from "@/lib/mercadopago";
import { ArrowLeft, CheckCircle2, Clock, MapPin, Package, PackageCheck, Truck, UserPlus, XCircle } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useSeo } from "@/hooks/use-seo";
import { useToast } from "@/hooks/use-toast";
import {
  fetchPublicOrder,
  type PublicOrder,
} from "@/lib/api/orders";
import { OrderTracker } from "@/components/customer/OrderTracker";
import { Button } from "@/components/ui/button";
import { trackingLink } from "@/lib/tracking";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeStyle: "short" });

// Página do pedido sem login: volta do Checkout Pro do Mercado Pago
// (/pedido-confirmado?status=..., back_urls em create-mercadopago-preference)
// e botão "Acompanhar pedido" dos e-mails (/pedido, sem status). O pedido
// vem de order-public-status, que só o devolve com a chave secreta do pedido
// (?t=) ou o preference_id do Mercado Pago — assim quem comprou sem conta
// também vê o pedido, e ninguém abre o pedido de outra pessoa trocando o id.
const STATUS_CONTENT = {
  approved: {
    icon: CheckCircle2,
    iconClass: "bg-success/10 text-success",
    title: "Pagamento aprovado!",
    message: "Seu pedido foi confirmado. Enviamos os detalhes para o seu e-mail.",
  },
  confirming: {
    icon: Clock,
    iconClass: "bg-accent/10 text-accent",
    title: "Confirmando seu pagamento...",
    message: "O Mercado Pago aprovou o pagamento. Estamos atualizando seu pedido — leva só alguns segundos.",
  },
  pending: {
    icon: Clock,
    iconClass: "bg-accent/10 text-accent",
    title: "Pagamento em análise",
    message:
      "Assim que o Mercado Pago confirmar, seu pedido é atualizado automaticamente e avisamos por e-mail.",
  },
  failure: {
    icon: XCircle,
    iconClass: "bg-accent/10 text-accent",
    title: "Pagamento não aprovado",
    message:
      "Não foi possível concluir o pagamento. Seu pedido continua salvo: você pode tentar de novo com outra forma de pagamento.",
  },
  // Aberto pelo e-mail (sem status do Mercado Pago na URL).
  awaitingPayment: {
    icon: Clock,
    iconClass: "bg-accent/10 text-accent",
    title: "Aguardando pagamento",
    message: "Assim que o Mercado Pago confirmar o pagamento, seu pedido é confirmado automaticamente.",
  },
  inProgress: {
    icon: Package,
    iconClass: "bg-success/10 text-success",
    title: "Acompanhe seu pedido",
    message: "Avisamos por e-mail a cada etapa, até a entrega.",
  },
  shipped: {
    icon: Truck,
    iconClass: "bg-success/10 text-success",
    title: "Seu pedido está a caminho!",
    message: "Acompanhe a entrega pelo código de rastreio abaixo.",
  },
  delivered: {
    icon: PackageCheck,
    iconClass: "bg-success/10 text-success",
    title: "Pedido entregue",
    message: "Obrigado por comprar na Malatrasi WoodWorks!",
  },
  refunded: {
    icon: XCircle,
    iconClass: "bg-accent/10 text-accent",
    title: "Pagamento estornado",
    message:
      "O pagamento deste pedido foi estornado. No Pix o valor volta na hora; no cartão, aparece na fatura conforme o prazo do seu banco. Se tiver dúvidas, é só responder o e-mail do pedido.",
  },
  cancelled: {
    icon: XCircle,
    iconClass: "bg-accent/10 text-accent",
    title: "Pedido cancelado",
    message: "Este pedido foi cancelado. Se tiver dúvidas, é só responder o e-mail do pedido ou falar com a gente.",
  },
} as const;

// O webhook do Mercado Pago costuma confirmar o pedido segundos depois de o
// cliente voltar para a loja: enquanto isso, a página consulta de novo.
const POLL_INTERVAL_MS = 3000;
const POLL_ATTEMPTS = 15;

export function PedidoConfirmado() {
  useSeo("Seu pedido · Malatrasi WoodWorks", "Status do pagamento do seu pedido na Malatrasi WoodWorks.");
  const [searchParams] = useSearchParams();
  const { session } = useAuth();
  const { showToast } = useToast();
  const status = searchParams.get("status");
  const orderId = searchParams.get("order") ?? searchParams.get("external_reference");
  const preferenceId = searchParams.get("preference_id");
  const token = searchParams.get("t");
  const navigate = useNavigate();
  const hasKey = !!(orderId && (token || preferenceId));

  const [order, setOrder] = React.useState<PublicOrder | null>(null);
  const [loading, setLoading] = React.useState(hasKey);
  const [retrying, setRetrying] = React.useState(false);

  React.useEffect(() => {
    if (!orderId || (!token && !preferenceId)) return;
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      const data = await fetchPublicOrder(orderId!, { token, preferenceId });
      if (cancelled) return;
      setOrder(data);
      setLoading(false);
      attempts += 1;
      const waitingWebhook =
        data && data.payment_status !== "paid" && status === "approved" && attempts < POLL_ATTEMPTS;
      if (waitingWebhook) timer = setTimeout(load, POLL_INTERVAL_MS);
    }
    load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [orderId, token, preferenceId, status]);

  async function handleRetry() {
    if (!order) return;
    setRetrying(true);
    try {
      await startOnlinePayment({ id: order.id, public_token: token }, navigate);
    } catch (err) {
      showToast("Não foi possível abrir o pagamento", err instanceof Error ? err.message : undefined);
      setRetrying(false);
    }
  }

  function viewContentKey(o: PublicOrder): keyof typeof STATUS_CONTENT {
    if (o.status === "refunded") return "refunded";
    if (o.status === "cancelled") return "cancelled";
    if (o.status === "delivered") return "delivered";
    if (o.status === "shipped") return "shipped";
    if (o.status === "pending" && o.payment_status !== "paid") return "awaitingPayment";
    return "inProgress";
  }

  const contentKey: keyof typeof STATUS_CONTENT =
    order?.status === "refunded"
      ? "refunded"
      : order?.status === "cancelled"
        ? "cancelled"
        : !status
    ? order
      ? viewContentKey(order)
      : "inProgress"
    : order?.payment_status === "paid"
      ? "approved"
      : status === "failure"
        ? "failure"
        : status === "approved"
          ? order
            ? "confirming"
            : "approved"
          : "pending";
  const content = STATUS_CONTENT[contentKey];
  const Icon = content.icon;
  // Pagamento recusado, ou pedido aberto pelo e-mail que ainda não foi pago.
  const canRetry =
    !!order &&
    order.payment_status !== "paid" &&
    order.status === "pending" &&
    (status === "failure" || !status);
  const tracking = order ? trackingLink(order.tracking_code, order.tracking_url) : null;

  return (
    <section className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-text-muted hover:text-accent"
      >
        <ArrowLeft className="size-4" />
        Voltar para a loja
      </Link>

      <div className="mt-6 text-center">
        <div className={`mx-auto flex size-14 items-center justify-center rounded-full ${content.iconClass}`}>
          <Icon className="size-7" />
        </div>
        <h1 className="mt-4 font-heading text-2xl font-bold text-primary">{content.title}</h1>
        <p className="mx-auto mt-2 max-w-lg text-sm text-text-muted">{content.message}</p>
      </div>

      {loading ? (
        <p className="mt-10 text-center text-sm text-text-muted">Carregando seu pedido...</p>
      ) : (
        order && (
          <div className="mt-8 space-y-4">
            <div className="rounded-brand border border-black/10 bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-heading text-lg font-bold text-primary">
                  Pedido {order.order_number}
                </h2>
                <p className="text-xs text-text-muted">{dateFormat.format(new Date(order.created_at))}</p>
              </div>
              <div className="mt-5">
                <OrderTracker
            status={order.status}
            note={
              order.refund_reason
                ? `Motivo: ${order.refund_reason}${order.refund_note ? ` — ${order.refund_note}` : ""}`
                : null
            }
          />
              </div>
              {(order.tracking_code || tracking) && (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-brand bg-bg-muted px-4 py-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                      Código de rastreio
                    </p>
                    <p className="font-heading text-lg font-bold tracking-wider text-primary">
                      {order.tracking_code ?? "—"}
                    </p>
                  </div>
                  {tracking && (
                    <Button asChild variant="accent" size="sm">
                      <a href={tracking} target="_blank" rel="noreferrer">
                        Rastrear entrega
                      </a>
                    </Button>
                  )}
                </div>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-[1fr_16rem]">
              <div className="rounded-brand border border-black/10 bg-white p-5 sm:p-6">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Itens</h3>
                <ul className="mt-3 divide-y divide-black/5">
                  {order.order_items.map((item, i) => (
                    <li key={i} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                      <span className="text-text">
                        <span className="font-semibold text-primary">{item.quantity}×</span>{" "}
                        {item.product_name}
                      </span>
                      <span className="shrink-0 text-text-muted">
                        {currency.format(item.unit_price * item.quantity)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 space-y-1 border-t border-black/10 pt-3 text-sm text-text-muted">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>{currency.format(order.subtotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Entrega</span>
                    <span>{order.shipping_cost === 0 ? "Grátis" : currency.format(order.shipping_cost)}</span>
                  </div>
                  {Number(order.discount_amount ?? 0) > 0 && (
                    <div className="flex justify-between text-success">
                      <span>Desconto Pix{order.pix_discount_percent ? ` ({order.pix_discount_percent}%)` : ""}</span>
                      <span>-{currency.format(Number(order.discount_amount))}</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-1 font-heading text-base font-bold text-primary">
                    <span>Total</span>
                    <span>{currency.format(order.total)}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-4 rounded-brand border border-black/10 bg-white p-5 text-sm sm:p-6">
                <div>
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-text-muted">
                    <Truck className="size-3.5" /> Entrega
                  </h3>
                  <p className="mt-2 text-text">{order.shipping_method_name ?? "—"}</p>
                </div>
                <div>
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-text-muted">
                    <MapPin className="size-3.5" /> Endereço
                  </h3>
                  <p className="mt-2 leading-relaxed text-text">
                    {order.shipping_full_name}
                    <br />
                    {order.shipping_address_line1}
                    {order.shipping_address_number ? `, ${order.shipping_address_number}` : ""}
                    {order.shipping_address_line2 ? ` — ${order.shipping_address_line2}` : ""}
                    <br />
                    {order.shipping_neighborhood ? `${order.shipping_neighborhood} · ` : ""}
                    {order.shipping_city}
                    {order.shipping_region ? `/${order.shipping_region}` : ""}
                    <br />
                    CEP {order.shipping_postal_code}
                  </p>
                </div>
              </div>
            </div>

            {!session && !order.has_account && (
              <div className="flex flex-col items-start gap-3 rounded-brand bg-accent/10 p-5 sm:flex-row sm:items-center">
                <UserPlus className="size-6 shrink-0 text-accent" />
                <div className="flex-1">
                  <p className="font-semibold text-primary">Acompanhe este pedido pela sua conta</p>
                  <p className="text-sm text-text-muted">
                    Seus dados já ficam preenchidos — é só criar uma senha. O pedido aparece na conta
                    assim que você ativá-la{order.customer_email ? ` com ${order.customer_email}` : ""}.
                  </p>
                </div>
                <Button asChild variant="accent" size="sm">
                  <Link to="/cadastro">Criar conta</Link>
                </Button>
              </div>
            )}
          </div>
        )
      )}

      <div className="mt-8 flex flex-col-reverse justify-center gap-3 sm:flex-row">
        <Button asChild variant="outline">
          <Link to="/">Voltar para a loja</Link>
        </Button>
        {session && (
          <Button asChild variant={canRetry ? "outline" : "accent"}>
            <Link to="/conta/pedidos">Meus pedidos</Link>
          </Button>
        )}
        {canRetry && (
          <Button variant="accent" onClick={handleRetry} disabled={retrying}>
            {retrying ? "Abrindo pagamento..." : status === "failure" ? "Tentar pagar novamente" : "Pagar agora"}
          </Button>
        )}
      </div>
    </section>
  );
}
