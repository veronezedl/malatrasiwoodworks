// Aplica/remove o desconto do Pix em um pedido ainda não pago. O valor do
// desconto (pix_discount_amount) foi calculado na criação do pedido pela
// regra do admin; aqui só liga/desliga e recalcula o total — nunca aceita
// valor vindo do navegador.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { round2 } from "./orderPricing.ts";

export interface PixOrderRow {
  id: string;
  subtotal: number;
  shipping_cost: number;
  discount_amount: number;
  pix_discount_amount: number;
  total: number;
}

export async function setPixDiscount(
  supabase: SupabaseClient,
  order: PixOrderRow,
  usePix: boolean,
): Promise<{ discount_amount: number; total: number }> {
  const discount = usePix ? round2(Number(order.pix_discount_amount ?? 0)) : 0;
  const total = round2(Number(order.subtotal) + Number(order.shipping_cost ?? 0) - discount);
  if (round2(Number(order.discount_amount ?? 0)) === discount && round2(Number(order.total)) === total) {
    return { discount_amount: discount, total };
  }
  const { error } = await supabase
    .from("orders")
    .update({ discount_amount: discount, total })
    .eq("id", order.id);
  if (error) throw error;
  return { discount_amount: discount, total };
}
