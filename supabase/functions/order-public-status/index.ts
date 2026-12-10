// Supabase Edge Function: order-public-status
//
// Mostra o pedido na página pública (/pedido e /pedido-confirmado),
// inclusive para quem comprou sem conta. Só devolve o pedido junto com a
// chave secreta dele: `token` (orders.public_token, vai no botão
// "Acompanhar pedido" dos e-mails e na volta do Mercado Pago) ou, para
// pagamentos iniciados antes dessa chave existir, o `preference_id` que o
// Mercado Pago anexa à URL de retorno. Assim ninguém abre o pedido de outra
// pessoa só adivinhando o id.
//
// Variáveis de ambiente: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (injetadas).

import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { orderId, token, preferenceId } = await req.json();
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (typeof orderId !== "string" || !uuid.test(orderId) || (!token && !preferenceId)) {
      return json({ error: "Pedido não encontrado" }, 404);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: order } = await supabase
      .from("orders")
      .select(
        "id, order_number, status, payment_status, payment_method, mp_status, subtotal, shipping_cost, total, discount_amount, pix_discount_percent, pix_discount_amount, shipping_method_name, created_at, mp_preference_id, shipping_full_name, shipping_address_line1, shipping_address_number, shipping_address_line2, shipping_neighborhood, shipping_city, shipping_region, shipping_postal_code, tracking_code, tracking_url, refund_reason, refund_note, refunded_at, public_token, order_items(product_name, unit_price, quantity), customer:customers(email, auth_user_id)",
      )
      .eq("id", orderId)
      .maybeSingle();

    const validToken = typeof token === "string" && token === order?.public_token;
    const validPreference =
      typeof preferenceId === "string" && !!order?.mp_preference_id && preferenceId === order.mp_preference_id;
    if (!order || (!validToken && !validPreference)) {
      return json({ error: "Pedido não encontrado" }, 404);
    }

    const customer = order.customer as unknown as { email: string | null; auth_user_id: string | null } | null;
    const { mp_preference_id: _pref, public_token: _token, customer: _customer, ...publicOrder } = order;

    return json({
      order: {
        ...publicOrder,
        customer_email: customer?.email ?? null,
        has_account: !!customer?.auth_user_id,
      },
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Erro desconhecido" }, 500);
  }
});
