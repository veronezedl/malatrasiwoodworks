import type { DbOrder } from "@/types/database";

// O cliente pode (re)abrir o pagamento do Mercado Pago quando o pedido
// ainda está aberto e não há pagamento em andamento. Boleto aguardando
// compensação ou cartão em análise ("pending"/"in_process") não entram,
// para não gerar cobrança em dobro.
export function canPayOnline(
  order: Pick<DbOrder, "payment_method" | "payment_status" | "status" | "mp_status">,
): boolean {
  return (
    order.payment_method === "mercadopago" &&
    order.payment_status !== "paid" &&
    order.status === "pending" &&
    order.mp_status !== "pending" &&
    order.mp_status !== "in_process"
  );
}

export function paymentInProgress(
  order: Pick<DbOrder, "payment_method" | "payment_status" | "mp_status">,
): boolean {
  return (
    order.payment_method === "mercadopago" &&
    order.payment_status !== "paid" &&
    (order.mp_status === "pending" || order.mp_status === "in_process")
  );
}
