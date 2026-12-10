// Supabase Edge Function: refund-order
//
// Estorno de um pedido pago, pelo painel admin (botão "Estornar pagamento"
// em /admin/pedidos/:id). Mesmo comportamento da R4 Games:
//   · devolve o dinheiro ao cliente pelo Mercado Pago (pedido pago de outra
//     forma — Pix/dinheiro combinado direto — só registra: a devolução é
//     feita pela loja, por fora);
//   · o pedido vira "Estornado" e o pagamento "Estornado";
//   · o motivo (lista configurável em /admin/motivos-estorno) e a observação
//     ficam gravados no pedido e na linha do tempo, que o cliente vê;
//   · o cliente é avisado por e-mail.
// Pedido estornado fica encerrado (o banco trava novas mudanças, 0024).
//
// Corpo: { orderId, reasonId, note? }. Só admin.
// Variáveis: MERCADOPAGO_ACCESS_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { requireAdmin } from "../_shared/adminAuth.ts";
import { notifyOrderStatusInBackground } from "../_shared/notifyOrder.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const auth = await requireAdmin(supabase, req);
    if (!auth.ok) return json({ error: auth.message }, auth.status);

    const body = await req.json().catch(() => ({}));
    const orderId = typeof body.orderId === "string" ? body.orderId : "";
    const reasonId = typeof body.reasonId === "string" ? body.reasonId : "";
    if (!orderId) return json({ error: "Informe o pedido." }, 400);

    const { data: order } = await supabase
      .from("orders")
      .select("id, order_number, status, payment_status, payment_method, mp_payment_id, total")
      .eq("id", orderId)
      .maybeSingle();
    if (!order) return json({ error: "Pedido não encontrado." }, 404);
    if (order.payment_status !== "paid" || order.status === "refunded") {
      return json({ error: "Só dá para estornar um pedido com pagamento aprovado." }, 409);
    }

    const { data: reason } = reasonId
      ? await supabase.from("refund_reasons").select("id, name").eq("id", reasonId).maybeSingle()
      : { data: null };
    if (!reason) return json({ error: "Escolha o motivo do estorno." }, 400);
    const note = String(body.note ?? "").trim().slice(0, 1000) || null;

    // Devolve o dinheiro no Mercado Pago. Sem pagamento do Mercado Pago
    // (Pix/dinheiro combinado), a loja devolve por fora.
    const manual = order.payment_method !== "mercadopago" || !order.mp_payment_id;
    if (!manual) {
      const accessToken = Deno.env.get("MERCADOPAGO_ACCESS_TOKEN");
      if (!accessToken) {
        return json({ error: "Mercado Pago não configurado (MERCADOPAGO_ACCESS_TOKEN)." }, 500);
      }
      const mpRes = await fetch(
        `https://api.mercadopago.com/v1/payments/${encodeURIComponent(String(order.mp_payment_id))}/refunds`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
            "X-Idempotency-Key": `refund-${order.id}`,
          },
          body: "{}",
        },
      );
      if (!mpRes.ok) {
        const detail = (await mpRes.text()).slice(0, 200);
        console.error("refund-order", order.order_number, mpRes.status, detail);
        return json({ error: `O Mercado Pago não aceitou o estorno: ${detail}` }, 502);
      }
    }

    const { error: upErr } = await supabase
      .from("orders")
      .update({
        payment_status: "refunded",
        status: "refunded",
        mp_status: manual ? undefined : "refunded",
        refund_reason_id: reason.id,
        refund_reason: reason.name,
        refund_note: note,
        refund_amount: order.total,
        refunded_at: new Date().toISOString(),
        refunded_by: auth.userId,
      })
      .eq("id", order.id);
    if (upErr) {
      return json(
        { error: `Estorno feito no Mercado Pago, mas o pedido não foi atualizado: ${upErr.message}` },
        500,
      );
    }

    // Linha do tempo: o motivo aparece no evento "Estornado".
    const { data: lastEvent } = await supabase
      .from("order_status_events")
      .select("id")
      .eq("order_id", order.id)
      .eq("status", "refunded")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lastEvent) {
      await supabase
        .from("order_status_events")
        .update({ note: `Estorno: ${reason.name}${note ? ` — ${note}` : ""}` })
        .eq("id", lastEvent.id);
    }

    await notifyOrderStatusInBackground({ orderId: order.id, status: "refunded" });

    return json({
      message: manual
        ? "Pedido marcado como estornado. Como o pagamento não foi pelo Mercado Pago, devolva o valor ao cliente pela sua conta."
        : "Estorno feito no Mercado Pago e pedido marcado como estornado. O cliente foi avisado por e-mail.",
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Erro desconhecido" }, 500);
  }
});
