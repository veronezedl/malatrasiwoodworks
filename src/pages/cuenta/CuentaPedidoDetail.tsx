import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CreditCard, LifeBuoy } from "lucide-react";
import { startOnlinePayment } from "@/lib/mercadopago";
import {
  getOrder,
  getOrderItems,
  getOrderStatusHistory,
} from "@/lib/api/orders";
import { canPayOnline, paymentInProgress } from "@/lib/orderPayment";
import { useToast } from "@/hooks/use-toast";
import {
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  type DbOrderItem,
  type DbOrderStatusEvent,
  type OrderWithCustomer,
} from "@/types/database";
import { useSeo } from "@/hooks/use-seo";
import { OrderStatusBadge } from "@/components/admin/OrderStatusBadge";
import { PaymentStatusBadge } from "@/components/admin/PaymentStatusBadge";
import { OrderTracker } from "@/components/customer/OrderTracker";
import { Button } from "@/components/ui/button";
import { trackingLink } from "@/lib/tracking";

const currency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const dateTimeFmt = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
});

export function CuentaPedidoDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  useSeo(
    "Detalhes do pedido · Malatrasi WoodWorks",
    "Consulte o status e os detalhes do seu pedido.",
  );

  const [order, setOrder] = React.useState<OrderWithCustomer | null>(null);
  const { showToast } = useToast();
  const [paying, setPaying] = React.useState(false);

  async function handlePay() {
    if (!order) return;
    setPaying(true);
    try {
      await startOnlinePayment(order, navigate);
    } catch (err) {
      showToast("Não foi possível abrir o pagamento", err instanceof Error ? err.message : undefined);
      setPaying(false);
    }
  }
  const [items, setItems] = React.useState<DbOrderItem[]>([]);
  const [history, setHistory] = React.useState<DbOrderStatusEvent[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([getOrder(id), getOrderItems(id), getOrderStatusHistory(id)]).then(
      ([orderData, itemsData, historyData]) => {
        setOrder(orderData);
        setItems(itemsData);
        setHistory(historyData);
        setLoading(false);
      },
    );
  }, [id]);

  if (loading) {
    return <p className="text-text-muted">Carregando pedido...</p>;
  }
  if (!order) {
    return <p className="text-text-muted">Pedido não encontrado.</p>;
  }

  return (
    <div>
      <Link
        to="/conta/pedidos"
        className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-accent"
      >
        <ArrowLeft className="size-4" /> Voltar para meus pedidos
      </Link>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-bold text-primary">
          Pedido {order.order_number}
        </h1>
        <OrderStatusBadge status={order.status} />
      </div>

      {canPayOnline(order) && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-brand border border-accent/40 bg-accent/10 px-5 py-4">
          <div>
            <p className="font-semibold text-primary">Este pedido ainda não foi pago</p>
            <p className="text-sm text-text-muted">
              {order.payment_status === "failed" || order.mp_status === "rejected"
                ? "O pagamento anterior foi recusado. Tente de novo pelo Mercado Pago (Pix, cartão ou boleto)."
                : "Conclua o pagamento pelo Mercado Pago (Pix, cartão ou boleto) para começarmos a produção."}
            </p>
          </div>
          <Button variant="accent" onClick={handlePay} disabled={paying}>
            <CreditCard className="size-4" />
            {paying ? "Abrindo pagamento..." : "Pagar agora"}
          </Button>
        </div>
      )}
      {paymentInProgress(order) && (
        <div className="mt-6 rounded-brand bg-bg-muted px-5 py-4 text-sm text-text-muted">
          <span className="font-semibold text-primary">Pagamento em processamento.</span>{" "}
          O Mercado Pago ainda está confirmando (boleto compensa em até 3 dias úteis). Avisamos
          por e-mail assim que for aprovado.
        </div>
      )}

      <div className="mt-6 overflow-x-auto rounded-brand border border-black/10 bg-white p-5">
        <div className="min-w-[420px]">
          <OrderTracker
            status={order.status}
            note={history.find((e) => e.status === order.status && e.note)?.note}
          />
        </div>
        {(order.tracking_code || trackingLink(order.tracking_code, order.tracking_url)) && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-brand bg-bg-muted px-4 py-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Código de rastreio
              </p>
              <p className="font-heading text-lg font-bold tracking-wider text-primary">
                {order.tracking_code ?? "—"}
              </p>
            </div>
            {trackingLink(order.tracking_code, order.tracking_url) && (
              <Button asChild variant="accent" size="sm">
                <a
                  href={trackingLink(order.tracking_code, order.tracking_url)!}
                  target="_blank"
                  rel="noreferrer"
                >
                  Rastrear entrega
                </a>
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <div className="rounded-brand border border-black/10 bg-white p-5">
            <h2 className="font-heading text-sm font-semibold text-primary">
              Itens
            </h2>
            <div className="mt-3 divide-y divide-black/5">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between py-2.5 text-sm"
                >
                  <div>
                    <p className="text-text">{item.product_name}</p>
                    <p className="text-xs text-text-muted">
                      {item.quantity} × {currency.format(item.unit_price)}
                    </p>
                  </div>
                  <p className="font-semibold text-primary">
                    {currency.format(item.quantity * item.unit_price)}
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-3 space-y-1 border-t border-black/10 pt-3 text-sm">
              <div className="flex justify-between text-text-muted">
                <span>Subtotal</span>
                <span>{currency.format(order.subtotal)}</span>
              </div>
              <div className="flex justify-between text-text-muted">
                <span>Entrega{order.shipping_method_name ? ` (${order.shipping_method_name})` : ""}</span>
                <span>{currency.format(order.shipping_cost)}</span>
              </div>
              {Number(order.discount_amount ?? 0) > 0 && (
                <div className="flex justify-between text-success">
                  <span>Desconto Pix{order.pix_discount_percent ? ` ({order.pix_discount_percent}%)` : ""}</span>
                  <span>-{currency.format(Number(order.discount_amount))}</span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-primary">
                <span>Total</span>
                <span>{currency.format(order.total)}</span>
              </div>
            </div>
          </div>

          {(order.engraving_text || order.engraving_image_url) && (
            <div className="rounded-brand border border-black/10 bg-white p-5">
              <h2 className="font-heading text-sm font-semibold text-primary">
                Gravação personalizada
              </h2>
              {order.engraving_text && (
                <p className="mt-2 whitespace-pre-wrap text-sm text-text">
                  {order.engraving_text}
                </p>
              )}
              {order.engraving_image_url && (
                <img
                  src={order.engraving_image_url}
                  alt="Sua imagem de referência"
                  className="mt-3 max-h-56 rounded-brand border border-black/10 object-cover"
                />
              )}
            </div>
          )}

          <div className="rounded-brand border border-black/10 bg-white p-5">
            <h2 className="font-heading text-sm font-semibold text-primary">
              Histórico de status
            </h2>
            <ul className="mt-3 space-y-2 text-sm">
              {history.map((event) => (
                <li key={event.id}>
                  <div className="flex items-center justify-between">
                    <span className="text-text">
                      {ORDER_STATUS_LABELS[event.status]}
                    </span>
                    <span className="text-xs text-text-muted">
                      {dateTimeFmt.format(new Date(event.created_at))}
                    </span>
                  </div>
                  {event.note && <p className="text-xs text-text-muted">{event.note}</p>}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-brand border border-black/10 bg-white p-5">
            <h2 className="font-heading text-sm font-semibold text-primary">
              Endereço de entrega
            </h2>
            <p className="mt-2 text-sm text-text">
              {order.shipping_full_name}
              <br />
              {order.shipping_address_line1}
              {order.shipping_address_number ? `, ${order.shipping_address_number}` : ""}
              {order.shipping_address_line2
                ? `, ${order.shipping_address_line2}`
                : ""}
              <br />
              {order.shipping_neighborhood ? `${order.shipping_neighborhood} · ` : ""}
              {order.shipping_postal_code} {order.shipping_city}
              {order.shipping_region ? `, ${order.shipping_region}` : ""}
              <br />
              {order.shipping_country_code}
              <br />
              {order.shipping_phone}
            </p>
          </div>

          <div className="rounded-brand border border-black/10 bg-white p-5">
            <h2 className="font-heading text-sm font-semibold text-primary">
              Forma de pagamento
            </h2>
            <div className="mt-2 flex items-center justify-between">
              <p className="text-sm text-text">
                {PAYMENT_METHOD_LABELS[order.payment_method]}
              </p>
              <PaymentStatusBadge status={order.payment_status} />
            </div>
          </div>

          <div className="rounded-brand border border-black/10 bg-white p-5">
            <h2 className="font-heading text-sm font-semibold text-primary">
              Precisa de ajuda?
            </h2>
            <p className="mt-1 text-xs text-text-muted">
              Escreva sobre este pedido e responderemos por email.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3 w-full"
              onClick={() =>
                navigate("/conta/suporte", {
                  state: { orderId: order.id, orderNumber: order.order_number },
                })
              }
            >
              <LifeBuoy className="size-4" /> Solicitar atendimento
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
