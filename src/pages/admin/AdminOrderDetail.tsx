import * as React from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, RotateCcw } from "lucide-react";
import {
  getOrder,
  getOrderItems,
  getOrderStatusHistory,
  listRefundReasons,
  refundOrder,
  resendOrderEmail,
  updateAdminNotes,
  updateOrderStatus,
  updateOrderTracking,
  updatePaymentStatus,
} from "@/lib/api/orders";
import { trackingLink } from "@/lib/tracking";
import { canPayOnline } from "@/lib/orderPayment";
import {
  isOrderClosed,
  orderStatusSelectOptions,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  PAYMENT_STATUS_OPTIONS,
  type DbOrderItem,
  type DbOrderStatusEvent,
  type DbRefundReason,
  type OrderStatus,
  type OrderWithCustomer,
  type PaymentStatus,
} from "@/types/database";
import { useSeo } from "@/hooks/use-seo";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { OrderStatusBadge } from "@/components/admin/OrderStatusBadge";
import { PaymentStatusBadge } from "@/components/admin/PaymentStatusBadge";

const currency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const dateTimeFmt = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
});

export function AdminOrderDetail() {
  const { id } = useParams<{ id: string }>();
  useSeo("Detalhes do pedido · Admin Malatrasi WoodWorks", "Detalhes do pedido.");
  const { showToast } = useToast();

  const [order, setOrder] = React.useState<OrderWithCustomer | null>(null);
  const [items, setItems] = React.useState<DbOrderItem[]>([]);
  const [history, setHistory] = React.useState<DbOrderStatusEvent[]>([]);
  const [notes, setNotes] = React.useState("");
  const [trackingCode, setTrackingCode] = React.useState("");
  const [trackingUrl, setTrackingUrl] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [refundOpen, setRefundOpen] = React.useState(false);

  const load = React.useCallback(async () => {
    if (!id) return;
    setLoading(true);
    const [orderData, itemsData, historyData] = await Promise.all([
      getOrder(id),
      getOrderItems(id),
      getOrderStatusHistory(id),
    ]);
    setOrder(orderData);
    setItems(itemsData);
    setHistory(historyData);
    setNotes(orderData?.admin_notes ?? "");
    setTrackingCode(orderData?.tracking_code ?? "");
    setTrackingUrl(orderData?.tracking_url ?? "");
    setLoading(false);
  }, [id]);

  React.useEffect(() => {
    load();
  }, [load]);

  const trackingDirty =
    !!order &&
    (trackingCode.trim().toUpperCase() !== (order.tracking_code ?? "") ||
      trackingUrl.trim() !== (order.tracking_url ?? ""));

  async function handleStatusChange(status: OrderStatus) {
    if (!order) return;
    // O e-mail de "Enviado" leva o código de rastreio: salva antes de avisar
    // o cliente e confere se não foi esquecido.
    if (
      status === "shipped" &&
      !trackingCode.trim() &&
      !window.confirm(
        "Este pedido está sem código de rastreio. Marcar como Enviado e avisar o cliente mesmo assim?",
      )
    ) {
      return;
    }
    setSaving(true);
    try {
      if (status === "shipped" && trackingDirty) {
        await updateOrderTracking(order.id, trackingCode, trackingUrl);
      }
      await updateOrderStatus(order.id, status);
      setOrder({ ...order, status });
      showToast(
        "Status atualizado",
        "O cliente foi notificado por email.",
      );
      load();
    } catch (err) {
      showToast("Não foi possível atualizar", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function handlePaymentStatusChange(paymentStatus: PaymentStatus) {
    if (!order) return;
    setSaving(true);
    try {
      await updatePaymentStatus(order.id, paymentStatus);
      setOrder({ ...order, payment_status: paymentStatus });
      showToast("Status de pagamento atualizado");
    } catch (err) {
      showToast("Não foi possível atualizar", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveTracking() {
    if (!order) return;
    setSaving(true);
    try {
      await updateOrderTracking(order.id, trackingCode, trackingUrl);
      showToast(
        "Rastreio salvo",
        order.status === "shipped"
          ? "O cliente já vê o código na página do pedido."
          : "Ele vai no e-mail quando você marcar o pedido como Enviado.",
      );
      load();
    } catch (err) {
      showToast("Erro ao salvar", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  // Link público do pedido (mesmo do e-mail): abre a página com "Pagar
  // agora" — para mandar ao cliente que não concluiu o pagamento.
  async function handleCopyPaymentLink() {
    if (!order?.public_token) return;
    const url = `${window.location.origin}/pedido?order=${order.id}&t=${order.public_token}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast("Link copiado", "Envie ao cliente para ele concluir o pagamento.");
    } catch {
      window.prompt("Copie o link de pagamento:", url);
    }
  }

  const [resending, setResending] = React.useState(false);
  const [resendError, setResendError] = React.useState<string | null>(null);
  async function handleResendEmail() {
    if (!order) return;
    setResending(true);
    setResendError(null);
    const result = await resendOrderEmail(order.id, order.status);
    setResending(false);
    if (result.ok) {
      showToast("E-mail reenviado", `Enviado para ${order.customer?.email ?? "o cliente"}.`);
    } else {
      setResendError(result.error ?? "O e-mail não foi enviado.");
    }
  }

  async function handleSaveNotes() {
    if (!order) return;
    setSaving(true);
    try {
      await updateAdminNotes(order.id, notes);
      showToast("Notas salvas");
    } catch (err) {
      showToast("Erro ao salvar", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="text-text-muted">Carregando pedido...</p>;
  }
  if (!order) {
    return <p className="text-text-muted">Pedido não encontrado.</p>;
  }

  // Pedido estornado ou cancelado fica encerrado: só as notas internas
  // continuam editáveis (o banco também trava as mudanças de status).
  const closed = isOrderClosed(order.status);

  return (
    <div className="max-w-4xl">
      {refundOpen && (
        <RefundDialog
          order={order}
          onClose={() => setRefundOpen(false)}
          onDone={(message) => {
            setRefundOpen(false);
            showToast("Estorno", message);
            load();
          }}
        />
      )}
      <Link
        to="/admin/pedidos"
        className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-accent"
      >
        <ArrowLeft className="size-4" /> Voltar para pedidos
      </Link>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-bold text-primary">
          Pedido {order.order_number}
        </h1>
        <OrderStatusBadge status={order.status} />
      </div>

      {closed && (
        <p className="mt-4 rounded-brand bg-accent/10 px-4 py-3 text-sm text-text">
          Pedido {order.status === "refunded" ? "estornado" : "cancelado"}: está encerrado e só as
          notas internas podem ser editadas.
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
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
                  alt="Referência de gravação enviada pelo cliente"
                  className="mt-3 max-h-56 rounded-brand border border-black/10 object-cover"
                />
              )}
            </div>
          )}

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
                      {event.notified_email && " · email ✓"}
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
              Cliente
            </h2>
            <p className="mt-2 text-sm text-text">{order.customer?.full_name}</p>
            <p className="text-sm text-text-muted">{order.customer?.email}</p>
            <p className="text-sm text-text-muted">{order.customer?.phone}</p>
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

            {order.payment_method === "mercadopago" && (
              <div className="mt-3 rounded-brand bg-bg-muted p-3 text-xs text-text-muted">
                <p>
                  Status no Mercado Pago:{" "}
                  <span className="font-medium text-text">
                    {order.mp_status ?? "aguardando pagamento"}
                  </span>
                </p>
                {order.mp_payment_id && (
                  <p className="mt-1">ID do pagamento: {order.mp_payment_id}</p>
                )}
              </div>
            )}

            {order.payment_status === "paid" && order.status !== "refunded" && (
              <Button
                size="sm"
                variant="outline"
                className="mt-3 w-full"
                onClick={() => setRefundOpen(true)}
              >
                <RotateCcw className="size-4" /> Estornar pagamento
              </Button>
            )}

            {order.refunded_at && (
              <div className="mt-3 rounded-brand border border-accent/40 bg-accent/10 p-3 text-xs">
                <p className="font-bold text-accent">
                  Estornado em {dateTimeFmt.format(new Date(order.refunded_at))}
                  {order.refund_amount != null && ` · ${currency.format(Number(order.refund_amount))}`}
                </p>
                {order.refund_reason && <p className="mt-1 text-text">Motivo: {order.refund_reason}</p>}
                {order.refund_note && <p className="mt-1 text-text-muted">{order.refund_note}</p>}
              </div>
            )}

            <div className="mt-4 border-t border-black/10 pt-4">
              <Label htmlFor="payment-status-select">Marcar pagamento como</Label>
              <Select
                id="payment-status-select"
                className="mt-2"
                value={order.payment_status}
                disabled={saving || closed}
                onChange={(e) =>
                  handlePaymentStatusChange(e.target.value as PaymentStatus)
                }
              >
                {(PAYMENT_STATUS_OPTIONS.includes(order.payment_status)
                  ? PAYMENT_STATUS_OPTIONS
                  : [...PAYMENT_STATUS_OPTIONS, order.payment_status]
                ).map((s) => (
                  <option key={s} value={s}>
                    {PAYMENT_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
              <p className="mt-2 text-xs text-text-muted">
                {order.payment_method === "mercadopago"
                  ? "Pedidos pagos pelo Mercado Pago atualizam sozinhos quando o pagamento é aprovado — só mude aqui manualmente em caso de exceção."
                  : "Não há cobrança automática — atualize isso manualmente quando confirmar o recebimento do pagamento combinado com o cliente."}{" "}
                {order.payment_status === "paid" &&
                  "O botão acima estorna: devolve o dinheiro ao cliente, marca o pedido como Estornado e avisa por e-mail."}
              </p>
            </div>
          </div>

          <div className="rounded-brand border border-black/10 bg-white p-5">
            <h2 className="font-heading text-sm font-semibold text-primary">Rastreio da entrega</h2>
            <div className="mt-3 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="tracking-code">Código de rastreio</Label>
                <Input
                  id="tracking-code"
                  placeholder="Ex: AB123456789BR"
                  value={trackingCode}
                  disabled={closed}
                  onChange={(e) => setTrackingCode(e.target.value.toUpperCase())}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tracking-url">Link de rastreio (opcional)</Label>
                <Input
                  id="tracking-url"
                  type="url"
                  placeholder="https://..."
                  value={trackingUrl}
                  disabled={closed}
                  onChange={(e) => setTrackingUrl(e.target.value)}
                />
                <p className="text-xs text-text-muted">
                  Para os Correios não precisa: o link é montado pelo código. Use para outra
                  transportadora.
                </p>
              </div>
              {trackingLink(trackingCode, trackingUrl) && (
                <a
                  href={trackingLink(trackingCode, trackingUrl)!}
                  target="_blank"
                  rel="noreferrer"
                  className="block text-xs font-medium text-accent hover:underline"
                >
                  Testar link de rastreio
                </a>
              )}
              <Button
                size="sm"
                variant="outline"
                className="w-full"
                onClick={handleSaveTracking}
                disabled={saving || closed || !trackingDirty}
              >
                Salvar rastreio
              </Button>
            </div>
          </div>

          <div className="rounded-brand border border-black/10 bg-white p-5">
            <Label htmlFor="status-select">Mudar status</Label>
            <Select
              id="status-select"
              className="mt-2"
              value={order.status}
              disabled={saving || closed}
              onChange={(e) => handleStatusChange(e.target.value as OrderStatus)}
            >
              {orderStatusSelectOptions(order.status).map((s) => (
                <option key={s} value={s}>
                  {ORDER_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
            <p className="mt-2 text-xs text-text-muted">
              Ao mudar o status, o cliente é notificado automaticamente por email. Em
              "Enviado", o e-mail leva o código de rastreio acima.
              {closed &&
                ` Pedido ${order.status === "refunded" ? "estornado" : "cancelado"} fica encerrado e não muda mais de status.`}
            </p>
            <Button
              size="sm"
              variant="outline"
              className="mt-3 h-auto min-h-9 w-full whitespace-normal py-2 text-center leading-snug"
              onClick={handleResendEmail}
              disabled={resending || saving}
            >
              {resending ? "Enviando..." : "Reenviar e-mail ao cliente"}
            </Button>
            {canPayOnline(order) && order.public_token && (
              <Button
                size="sm"
                variant="ghost"
                className="mt-2 h-auto min-h-9 w-full whitespace-normal py-2 text-center leading-snug"
                onClick={handleCopyPaymentLink}
              >
                Copiar link de pagamento para o cliente
              </Button>
            )}
            {resendError && (
              <p className="mt-2 break-words rounded-brand bg-accent/10 px-3 py-2 text-xs text-text">
                Não foi enviado:{" "}
                {/domain is not verified/i.test(resendError)
                  ? "o domínio malatrasiwoodworks.com.br não está verificado na conta do Resend dessa chave. Verifique o domínio em resend.com/domains ou use uma chave da conta onde ele aparece como Verified."
                  : /api key is invalid|invalid api key/i.test(resendError)
                    ? "a chave do Resend (RESEND_API_KEY) é inválida."
                    : resendError}
              </p>
            )}
          </div>

          <div className="rounded-brand border border-black/10 bg-white p-5">
            <Label htmlFor="admin-notes">Notas internas</Label>
            <Textarea
              id="admin-notes"
              className="mt-2"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              className="mt-2 w-full"
              onClick={handleSaveNotes}
              disabled={saving}
            >
              Salvar notas
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Estorno: devolve o pagamento (Mercado Pago, ou só registra quando o
// pagamento foi combinado direto), o pedido fica "Estornado" e o cliente é
// avisado, com o motivo na linha do tempo.
function RefundDialog({
  order,
  onClose,
  onDone,
}: {
  order: OrderWithCustomer;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [reasons, setReasons] = React.useState<DbRefundReason[] | null>(null);
  const [reasonId, setReasonId] = React.useState("");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const manual = order.payment_method !== "mercadopago" || !order.mp_payment_id;

  React.useEffect(() => {
    listRefundReasons(true)
      .then(setReasons)
      .catch(() => setReasons([]));
  }, []);

  async function submit() {
    if (!reasonId) {
      setError("Escolha o motivo do estorno.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onDone(await refundOrder(order.id, reasonId, note));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível estornar agora. Tente de novo.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Estornar pedido {order.order_number}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4 text-sm">
          <p>
            Valor: <strong className="text-primary">{currency.format(Number(order.total))}</strong>{" "}
            (estorno total)
          </p>
          <ul className="list-disc space-y-1 pl-5 text-xs text-text-muted">
            <li>
              {manual
                ? "O pagamento não foi pelo Mercado Pago: o site registra o estorno, mas a devolução do dinheiro é feita por você, pela sua conta."
                : "O dinheiro volta ao cliente pelo Mercado Pago (Pix na hora; cartão conforme o prazo do banco)."}
            </li>
            <li>O pedido fica como “Estornado” e não pode mais ser alterado.</li>
            <li>O cliente é avisado por e-mail e vê o motivo na linha do tempo do pedido.</li>
          </ul>
          <div className="space-y-1.5">
            <Label htmlFor="rf-reason">Motivo do estorno</Label>
            <Select
              id="rf-reason"
              value={reasonId}
              onChange={(e) => setReasonId(e.target.value)}
              disabled={!reasons || busy}
            >
              <option value="">{reasons ? "Escolha o motivo" : "Carregando…"}</option>
              {(reasons ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </div>
          {reasons && reasons.length === 0 && (
            <p className="rounded-brand bg-accent/10 px-3 py-2 text-xs text-text">
              Nenhum motivo ativo. Cadastre em{" "}
              <Link to="/admin/motivos-estorno" className="underline">
                Motivos de Estorno
              </Link>
              .
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="rf-note">Observação (opcional)</Label>
            <Textarea
              id="rf-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Aparece para o cliente na linha do tempo do pedido"
              maxLength={1000}
              disabled={busy}
            />
          </div>
          {error && <p className="rounded-brand bg-accent/10 px-3 py-2 text-xs text-text">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={onClose} disabled={busy}>
              Voltar
            </Button>
            <Button className="flex-1" onClick={submit} disabled={busy || !reasonId}>
              <RotateCcw className="size-4" /> {busy ? "Estornando..." : "Confirmar estorno"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
