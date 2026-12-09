// Supabase Edge Function: order-payment-option
//
// Na tela de pagamento o cliente escolhe "Pix" (com desconto, se a loja
// oferecer) ou "Cartão/boleto". Esta função liga ou desliga o desconto do
// Pix no pedido e devolve o novo total. O valor do desconto vem do banco
// (calculado na criação do pedido) — o navegador só diz qual opção quer.
//
// Exige a chave secreta do pedido (a mesma do link do e-mail).

import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { setPixDiscount } from "../_shared/pixDiscount.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { orderId, token, option } = (await req.json()) as {
      orderId?: string;
      token?: string;
      option?: string;
    };
    if (!orderId || !UUID.test(orderId) || !token || (option !== "pix" && option !== "other")) {
      return json({ error: "Dados incompletos." }, 400);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: order } = await supabase
      .from("orders")
      .select(
        "id, status, payment_status, payment_method, public_token, subtotal, shipping_cost, total, discount_amount, pix_discount_amount",
      )
      .eq("id", orderId)
      .maybeSingle();
    if (!order || order.public_token !== token) return json({ error: "Pedido não encontrado." }, 404);
    if (order.payment_status === "paid") return json({ error: "Este pedido já está pago." }, 409);
    if (order.status !== "pending" || order.payment_method !== "mercadopago") {
      return json({ error: "Este pedido não aceita mais pagamento online." }, 409);
    }

    const result = await setPixDiscount(supabase, order, option === "pix");
    return json(result);
  } catch (err) {
    console.error("order-payment-option:", err);
    return json({ error: "Não foi possível atualizar a forma de pagamento." }, 500);
  }
});
