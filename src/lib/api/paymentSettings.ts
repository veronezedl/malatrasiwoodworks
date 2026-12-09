import { supabase } from "@/lib/supabase";

// Regra do desconto no Pix, gerenciada pelo admin (tabela payment_settings,
// uma linha). O servidor é quem calcula o desconto de verdade ao criar o
// pedido — isto aqui só alimenta a tela do admin e os avisos do site.
export interface PaymentSettings {
  pix_discount_enabled: boolean;
  pix_discount_percent: number;
  pix_apply_to_promo_products: boolean;
  pix_apply_to_combos: boolean;
  pix_apply_to_addons: boolean;
  pix_apply_to_shipping: boolean;
}

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = {
  pix_discount_enabled: false,
  pix_discount_percent: 0,
  pix_apply_to_promo_products: true,
  pix_apply_to_combos: true,
  pix_apply_to_addons: true,
  pix_apply_to_shipping: false,
};

const COLUMNS =
  "pix_discount_enabled, pix_discount_percent, pix_apply_to_promo_products, pix_apply_to_combos, pix_apply_to_addons, pix_apply_to_shipping";

export async function getPaymentSettings(): Promise<PaymentSettings> {
  const { data, error } = await supabase
    .from("payment_settings")
    .select(COLUMNS)
    .eq("id", 1)
    .maybeSingle();
  if (error) throw error;
  return data
    ? { ...(data as PaymentSettings), pix_discount_percent: Number(data.pix_discount_percent) }
    : DEFAULT_PAYMENT_SETTINGS;
}

export async function savePaymentSettings(input: PaymentSettings): Promise<void> {
  const { error } = await supabase.from("payment_settings").upsert({ id: 1, ...input });
  if (error) throw error;
}

// Escolha do cliente na tela de pagamento: liga/desliga o desconto do Pix
// no pedido (o valor vem do servidor) e devolve o novo total.
export async function setOrderPaymentOption(
  orderId: string,
  token: string,
  option: "pix" | "other",
): Promise<{ discount_amount: number; total: number }> {
  const { data, error } = await supabase.functions.invoke("order-payment-option", {
    body: { orderId, token, option },
  });
  if (error || data?.error) {
    throw new Error(data?.error || "Não foi possível atualizar a forma de pagamento.");
  }
  return data as { discount_amount: number; total: number };
}
