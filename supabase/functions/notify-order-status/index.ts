// Supabase Edge Function: notify-order-status
//
// Disparada sempre que um pedido é criado ou muda de status (ver
// src/lib/api/orders.ts → updateOrderStatus). Envia um email transacional
// via Resend ao cliente e, se for um pedido novo, um aviso ao admin. Se
// faltar alguma credencial, a notificação é simplesmente omitida sem
// quebrar o fluxo — o pedido/status já ficou salvo no banco de qualquer forma.
//
// Variáveis de ambiente necessárias (Project Settings → Edge Functions → Secrets):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  (injetadas automaticamente pelo Supabase)
//   RESEND_API_KEY
//   RESEND_FROM_EMAIL            ex: "Malatrasi WoodWorks <pedidos@malatrasiwoodworks.com.br>"
//   STORE_ADMIN_EMAIL            reply-to dos emails enviados ao cliente
//   ORDER_NOTIFY_EMAIL           (opcional) destino do aviso de pedido novo;
//                                padrão: malatrasiww@gmail.com

import { createClient } from "jsr:@supabase/supabase-js@2";
import { renderProposalEmailHtml } from "../_shared/emailTemplate.ts";
import {
  renderOrderStatusEmailHtml,
  STATUS_LABELS,
  type OrderItemRow,
} from "../_shared/orderStatusEmail.ts";
import { publicOrderUrl, trackingLink } from "../_shared/orderLinks.ts";
import { requireAdmin } from "../_shared/adminAuth.ts";

const currencyFmt = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Envia pelo Resend e devolve o motivo quando ele recusa (chave inválida,
// domínio não verificado...) — antes o erro era descartado em silêncio.
async function sendEmail(
  resendKey: string,
  payload: Record<string, unknown>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) return { ok: true };
    const error = `Resend ${res.status}: ${(await res.text()).slice(0, 300)}`;
    console.error(`E-mail para ${payload.to} recusado — ${error}`);
    return { ok: false, error };
  } catch (err) {
    const error = `Falha de rede no Resend: ${err instanceof Error ? err.message : String(err)}`;
    console.error(error);
    return { ok: false, error };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // awaitingPayment: chamado pelo mercadopago-webhook quando o pagamento
    // fica aguardando compensação (boleto, cartão em análise) — aí sim o
    // cliente recebe o "Pedido recebido".
    const { orderId, status, isNewOrder, awaitingPayment } = await req.json();
    if (!orderId || !status) {
      return new Response(JSON.stringify({ error: "orderId e status são obrigatórios" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Só o próprio servidor (pedido criado, webhook) ou um admin no painel
    // podem disparar e-mails — antes qualquer visitante conseguia.
    const token = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
    if (token !== Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) {
      const auth = await requireAdmin(supabase, req);
      if (!auth.ok) {
        return new Response(JSON.stringify({ error: auth.message }), {
          status: auth.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select(
        "*, customer:customers(full_name, email, phone, auth_user_id), order_items(product_id, product_name, unit_price, quantity, product:products(image_url))",
      )
      .eq("id", orderId)
      .single();
    if (orderError || !order) {
      return new Response(JSON.stringify({ error: "Pedido não encontrado" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const statusLabel = STATUS_LABELS[status] ?? status;

    let notifiedEmail = false;
    const emailErrors: string[] = [];

    // ─── Email via Resend ───────────────────────────────────────────────
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const fromEmail = Deno.env.get("RESEND_FROM_EMAIL");
    const siteUrl = Deno.env.get("SITE_URL") ?? "https://malatrasi-woodworks.vercel.app";
    // Cadastrado como remetente das notificações no Resend, sem caixa de
    // entrada própria — respostas do cliente ao e-mail do pedido devem cair
    // aqui, não se perder.
    const adminReplyEmail = Deno.env.get("STORE_ADMIN_EMAIL");
    const placeId = Deno.env.get("GOOGLE_PLACE_ID");
    const orderUrl = publicOrderUrl(siteUrl, order);

    // Pedido do Mercado Pago ainda sem pagamento: não manda o "Pedido
    // recebido" agora. Quem paga na hora (Pix, cartão aprovado) recebe só o
    // "Confirmado" do webhook, com o mesmo resumo; quem fica aguardando
    // (boleto) recebe o "recebido" pelo webhook (awaitingPayment). Quem
    // desiste no Mercado Pago não recebe nada. O aviso ao admin continua
    // saindo na criação do pedido.
    const skipCustomerReceipt =
      isNewOrder &&
      !awaitingPayment &&
      order.payment_method === "mercadopago" &&
      order.payment_status !== "paid";

    if (resendKey && fromEmail && (isNewOrder || awaitingPayment)) {
      if (skipCustomerReceipt) {
        // Nada para o cliente agora (ver acima).
      } else {
        // Pedido novo: extrato de itens/valores no layout "Proposta Comercial"
        // (ver ../_shared/emailTemplate.ts), no lugar do email com tracker —
        // esse é o "extrato do pedido" pedido pelo cliente. Mudanças de status
        // seguintes continuam usando o tracker, no bloco abaixo.
        const items = (order.order_items ?? []) as OrderItemRow[];
        // Pedido pago via Mercado Pago só é criado ANTES do redirect pro
        // checkout — nesse momento ainda não sabemos se o pagamento foi
        // aprovado, então o e-mail de criação não pode dizer "confirmado".
        // A confirmação de verdade chega depois via mercadopago-webhook
        // (status muda pra "confirmed", cai no ramo de tracker abaixo).
        const isPendingMercadoPago =
          order.payment_method === "mercadopago" && order.payment_status !== "paid";
        const paymentInfo =
          order.payment_method === "mercadopago"
            ? order.payment_status === "paid"
              ? "Já pago via Mercado Pago."
              : "Aguardando a compensação do pagamento no Mercado Pago (boleto compensa em até 3 dias úteis)."
            : undefined;
        const sent = await sendEmail(resendKey, {
            from: fromEmail,
            to: order.customer.email,
            ...(adminReplyEmail ? { reply_to: adminReplyEmail } : {}),
            subject: isPendingMercadoPago
              ? `Pedido ${order.order_number} recebido — Malatrasi WoodWorks`
              : `Pedido ${order.order_number} confirmado — Malatrasi WoodWorks`,
            html: renderProposalEmailHtml({
              kind: "pedido",
              customerName: order.customer.full_name,
              heading: isPendingMercadoPago
                ? `Pedido recebido — ${order.order_number}`
                : `Pedido confirmado — ${order.order_number}`,
              introText: isPendingMercadoPago
                ? "Recebemos seu pedido! Assim que o pagamento for compensado pelo Mercado Pago, seu pedido é confirmado automaticamente e avisamos por aqui."
                : "Recebemos seu pedido! Confira abaixo os itens e valores. Você pode acompanhar o status na sua conta.",
              items: items.map((item) => ({
                description: item.product_name,
                quantity: item.quantity,
                unitPrice: item.unit_price,
                total: item.unit_price * item.quantity,
              })),
              subtotal: order.subtotal,
              shippingCost: order.shipping_cost ?? 0,
              shippingLabel: order.shipping_method_name,
              total: order.total,
              estimatedDays: null,
              isEstimate: false,
              paymentInfo,
              siteUrl,
              ctaUrl: orderUrl,
              ctaLabel: "Acompanhar pedido",
            }),
        });
        notifiedEmail = sent.ok;
        if (!sent.ok) emailErrors.push(sent.error);
      }
    } else if (resendKey && fromEmail) {
      const sent = await sendEmail(resendKey, {
          from: fromEmail,
          to: order.customer.email,
          ...(adminReplyEmail ? { reply_to: adminReplyEmail } : {}),
          subject: `Pedido ${order.order_number} · ${statusLabel}`,
          html: renderOrderStatusEmailHtml(order, status, {
            orderUrl,
            trackingUrl: trackingLink(order.tracking_code, order.tracking_url),
            siteReviewUrl: order.customer.auth_user_id
              ? `${siteUrl.replace(/\/$/, "")}/conta/avaliacoes`
              : null,
            googleReviewUrl: placeId
              ? `https://search.google.com/local/writereview?placeid=${placeId}`
              : null,
          }),
      });
      notifiedEmail = sent.ok;
      if (!sent.ok) emailErrors.push(sent.error);
    }

    // ─── Aviso ao admin de pedido novo (só na criação, não a cada mudança
    // de status posterior) ────────────────────────────────────────────────
    if (isNewOrder) {
      const adminEmail = Deno.env.get("ORDER_NOTIFY_EMAIL") ?? "malatrasiww@gmail.com";
      if (resendKey && fromEmail) {
        const items = (order.order_items ?? []) as OrderItemRow[];
        const itemsList = items
          .map((item) => `${item.quantity} × ${item.product_name}`)
          .join("<br />");
        const sentAdmin = await sendEmail(resendKey, {
            from: fromEmail,
            to: adminEmail,
            subject: `Novo pedido ${order.order_number} · ${currencyFmt.format(order.total)}`,
            html: `
              <div style="font-family:Inter,Arial,sans-serif;color:#1f1710;max-width:480px;margin:0 auto">
                <h1 style="color:#1f1710;font-size:20px">Novo pedido recebido</h1>
                <p style="font-size:15px">Pedido <strong>${order.order_number}</strong> · ${currencyFmt.format(order.total)}</p>
                <p style="font-size:15px">Cliente: <strong>${order.customer.full_name}</strong> (${order.customer.email}, ${order.customer.phone})</p>
                <p style="font-size:14px;color:#6b5f4f">${itemsList}</p>
                <p style="font-size:14px;color:#6b5f4f">Pagamento: ${order.payment_method}</p>
              </div>
            `,
        });
        if (!sentAdmin.ok) emailErrors.push(`admin: ${sentAdmin.error}`);
      }
    }

    // Marca a notificação no último evento deste status.
    const { data: lastEvent } = await supabase
      .from("order_status_events")
      .select("id")
      .eq("order_id", orderId)
      .eq("status", status)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lastEvent) {
      await supabase
        .from("order_status_events")
        .update({ notified_email: notifiedEmail })
        .eq("id", lastEvent.id);
    }

    if (!resendKey || !fromEmail) {
      emailErrors.push("RESEND_API_KEY ou RESEND_FROM_EMAIL não configurados.");
    }

    return new Response(JSON.stringify({ notifiedEmail, ...(emailErrors.length ? { emailErrors } : {}) }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Erro desconhecido" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
