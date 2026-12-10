// Aplica ao pedido o resultado de um pagamento do Mercado Pago. Usado pelo
// webhook (avisos do MP) e pelo pagamento embutido no site (resposta
// imediata) — os dois caminhos podem rodar para o mesmo pagamento, então
// tudo aqui é idempotente: e-mails só saem na primeira transição.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { notifyOrderStatusInBackground } from "./notifyOrder.ts";

export interface MercadoPagoPayment {
  id: number | string;
  status: string; // approved | pending | in_process | rejected | cancelled | refunded
  status_detail?: string;
  external_reference?: string | null;
  payment_type_id?: string;
}

const WAITING = ["pending", "in_process"];

export async function applyMercadoPagoPayment(
  supabase: SupabaseClient,
  payment: MercadoPagoPayment,
): Promise<{ orderId: string | null; mpStatus: string }> {
  const orderId = payment.external_reference ?? null;
  const mpStatus = payment.status;
  if (!orderId) return { orderId: null, mpStatus };

  const { data: order } = await supabase
    .from("orders")
    .select("id, status, payment_status, mp_status, mp_payment_id, total")
    .eq("id", orderId)
    .maybeSingle();
  if (!order) return { orderId: null, mpStatus };

  // Pedido já estornado (pelo botão do painel ou por aviso anterior): nada
  // muda — o estorno feito pelo painel também gera um aviso "refunded" do MP.
  if (order.payment_status === "refunded") return { orderId, mpStatus };

  // Um pedido já pago não volta atrás por causa de uma tentativa antiga
  // recusada que chegue atrasada.
  if (
    order.payment_status === "paid" &&
    !["approved", "refunded", "charged_back"].includes(mpStatus)
  ) {
    return { orderId, mpStatus };
  }

  // Estorno feito direto no painel do Mercado Pago (ou chargeback) depois de
  // pago: mesmo resultado do botão "Estornar pagamento" do site — pedido
  // "Estornado", valor registrado e cliente avisado.
  if (order.payment_status === "paid" && ["refunded", "charged_back"].includes(mpStatus)) {
    const { error } = await supabase
      .from("orders")
      .update({
        mp_payment_id: String(payment.id),
        mp_status: mpStatus,
        payment_status: "refunded",
        status: "refunded",
        refund_reason: mpStatus === "charged_back" ? "Contestação (chargeback)" : "Estorno feito no painel do Mercado Pago",
        refund_amount: order.total,
        refunded_at: new Date().toISOString(),
      })
      .eq("id", orderId);
    if (error) {
      console.error("estorno via Mercado Pago:", error.message);
    } else {
      notifyOrderStatusInBackground({ orderId, status: "refunded" });
    }
    return { orderId, mpStatus };
  }

  const paymentStatus =
    mpStatus === "approved"
      ? "paid"
      : ["rejected", "cancelled"].includes(mpStatus)
        ? "failed"
        : "pending";

  const updates: Record<string, unknown> = {
    mp_payment_id: String(payment.id),
    mp_status: mpStatus,
    payment_status: paymentStatus,
  };

  // Pagamento aprovado avança o pedido para "confirmed" — só se ainda
  // estiver "pending", para não regredir um pedido que o admin já moveu.
  const shouldAdvanceStatus = mpStatus === "approved" && order.status === "pending";
  if (shouldAdvanceStatus) updates.status = "confirmed";

  await supabase.from("orders").update(updates).eq("id", orderId);

  // Marca quando o pagamento foi recusado: o e-mail "Pagamento não
  // aprovado" sai 30 min depois pela tarefa order-payment-reminders, se o
  // cliente não tiver pago de outro jeito nesse meio-tempo. Separado do
  // update acima para não quebrar nada se a coluna ainda não existir.
  if (paymentStatus === "failed" && order.payment_status !== "failed") {
    const { error } = await supabase
      .from("orders")
      .update({ payment_failed_at: new Date().toISOString() })
      .eq("id", orderId);
    if (error) console.error("payment_failed_at:", error.message);
  }

  // Boleto aguardando compensação ou cartão em análise: avisa o cliente que
  // o pedido foi recebido — uma vez, ao entrar nesse estado. Pix pendente não
  // conta: é pago em minutos e o cliente recebe direto o "Confirmado".
  const enteringWait =
    order.status === "pending" &&
    !WAITING.includes(order.mp_status ?? "") &&
    (mpStatus === "in_process" ||
      (mpStatus === "pending" && payment.payment_type_id === "ticket"));
  if (enteringWait) {
    notifyOrderStatusInBackground({ orderId, status: "pending", awaitingPayment: true });
  }

  if (shouldAdvanceStatus) {
    notifyOrderStatusInBackground({
      orderId,
      status: "confirmed",
      isNewOrder: false,
      paymentApproved: true,
    });
  }

  return { orderId, mpStatus };
}
