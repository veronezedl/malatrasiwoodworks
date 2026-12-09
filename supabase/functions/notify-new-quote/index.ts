// Supabase Edge Function: notify-new-quote
//
// E-mails do orçamento sob encomenda:
//   event "created" (padrão) — orçamento recém-enviado pelo cliente:
//     aviso interno à loja + confirmação ao cliente.
//   event "ready" — o admin colocou o preço e marcou "Orçamento enviado":
//     "Seu orçamento está pronto" ao cliente.
//
// Quem pode chamar: o próprio servidor (guest-quote-request), um admin, ou
// o cliente dono do orçamento logo depois de criá-lo — antes qualquer
// visitante conseguia disparar e-mails.
//
// Variáveis: ver ../_shared/resend.ts.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { renderProposalEmailHtml } from "../_shared/emailTemplate.ts";
import { emailConfig, escapeHtml, sendEmail } from "../_shared/resend.ts";
import { identifyCaller } from "../_shared/caller.ts";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const FRESH_MS = 15 * 60 * 1000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { quoteId, event = "created" } = (await req.json()) as { quoteId?: string; event?: string };
    if (!quoteId) return json({ error: "quoteId é obrigatório" }, 400);
    if (event !== "created" && event !== "ready") return json({ error: "Evento inválido" }, 400);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: quote } = await supabase
      .from("quote_requests")
      .select("*, customer:customers(full_name, email, phone, auth_user_id)")
      .eq("id", quoteId)
      .maybeSingle();
    if (!quote) return json({ error: "Orçamento não encontrado" }, 404);

    const caller = await identifyCaller(supabase, req);
    const isStaff = caller.kind === "server" || (caller.kind === "user" && caller.isAdmin);
    const isFreshOwner =
      caller.kind === "user" &&
      caller.userId === quote.customer?.auth_user_id &&
      Date.now() - new Date(quote.created_at).getTime() < FRESH_MS;
    if (event === "ready" ? !isStaff : !(isStaff || isFreshOwner)) {
      return json({ error: "Sem permissão." }, 403);
    }

    const { replyTo, adminTo, siteUrl } = emailConfig();
    const customer = quote.customer as { full_name: string; email: string; phone: string; auth_user_id: string | null };
    const dimensionsLabel =
      quote.width_cm && quote.length_cm
        ? `${quote.width_cm} x ${quote.length_cm}${quote.height_cm ? ` x ${quote.height_cm}` : ""} cm`
        : quote.dimensions;
    const itemDescription = escapeHtml([quote.description, dimensionsLabel].filter(Boolean).join(" — "));
    const accountUrl = customer.auth_user_id ? `${siteUrl}/conta/orcamentos` : null;
    const errors: string[] = [];

    if (event === "ready") {
      if (quote.quoted_price == null) return json({ error: "Defina o preço antes de avisar o cliente." }, 400);
      const price = Number(quote.quoted_price);
      const sent = await sendEmail({
        to: customer.email,
        replyTo,
        subject: `Seu orçamento está pronto · ${currency.format(price)} — Malatrasi WoodWorks`,
        html: renderProposalEmailHtml({
          kind: "orcamento",
          customerName: escapeHtml(customer.full_name),
          heading: "Seu orçamento está pronto",
          introText:
            "Analisamos o seu pedido de peça sob medida e preparamos o valor abaixo. Para aprovar ou ajustar algum detalhe, é só responder este e-mail.",
          items: [{ description: itemDescription, quantity: 1, unitPrice: price, total: price }],
          subtotal: price,
          total: price,
          estimatedDays: null,
          isEstimate: false,
          footNote: quote.admin_notes ? escapeHtml(quote.admin_notes).replace(/\n/g, "<br />") : null,
          siteUrl,
          ctaUrl: accountUrl,
          ctaLabel: "Ver meu orçamento",
        }),
      });
      if (!sent.ok) errors.push(sent.error);
      return json({ notified: sent.ok, ...(errors.length ? { emailErrors: errors } : {}) });
    }

    // ─── Orçamento novo: aviso à loja ───────────────────────────────────
    const sentAdmin = await sendEmail({
      to: adminTo,
      replyTo: customer.email,
      subject: "Novo pedido de orçamento sob encomenda",
      html: `
        <div style="font-family:Inter,Arial,sans-serif;color:#1f1710;max-width:480px;margin:0 auto">
          <h1 style="color:#1f1710;font-size:20px">Novo pedido de orçamento</h1>
          <p style="font-size:15px">Cliente: <strong>${escapeHtml(customer.full_name)}</strong> (${escapeHtml(customer.email)}, ${escapeHtml(customer.phone)})</p>
          ${quote.wood_type ? `<p style="font-size:15px">Madeira desejada: <strong>${escapeHtml(quote.wood_type)}</strong></p>` : ""}
          ${dimensionsLabel ? `<p style="font-size:15px">Dimensões: <strong>${escapeHtml(dimensionsLabel)}</strong></p>` : ""}
          ${quote.estimated_price != null ? `<p style="font-size:15px">Estimativa da calculadora: <strong>${currency.format(Number(quote.estimated_price))}</strong></p>` : ""}
          <p style="background:#f1ece2;border-radius:12px;padding:12px 16px;font-size:14px;color:#6b5f4f;white-space:pre-wrap">${escapeHtml(quote.description)}</p>
          ${quote.reference_image_url ? `<p style="font-size:14px"><a href="${escapeHtml(quote.reference_image_url)}">Ver imagem de referência</a></p>` : ""}
          <p style="margin-top:20px"><a href="${siteUrl}/admin/orcamentos" style="background:#b28d3e;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:14px;font-weight:600">Abrir no painel</a></p>
        </div>
      `,
    });
    if (!sentAdmin.ok) errors.push(`admin: ${sentAdmin.error}`);

    // ─── Confirmação ao cliente ─────────────────────────────────────────
    const estimate = quote.estimated_price != null ? Number(quote.estimated_price) : null;
    const sentCustomer = await sendEmail({
      to: customer.email,
      replyTo,
      subject: "Recebemos seu pedido de orçamento — Malatrasi WoodWorks",
      html: renderProposalEmailHtml({
        kind: "orcamento",
        customerName: escapeHtml(customer.full_name),
        heading: "Solicitação de orçamento recebida",
        introText:
          "Recebemos seu pedido de orçamento sob medida e vamos analisar os detalhes. Em breve entramos em contato para confirmar o valor final.",
        items: [{ description: itemDescription, quantity: 1, unitPrice: estimate, total: estimate }],
        subtotal: estimate,
        total: estimate,
        estimatedDays: null,
        isEstimate: true,
        siteUrl,
        ctaUrl: accountUrl,
        ctaLabel: "Acompanhar orçamento",
      }),
    });
    if (!sentCustomer.ok) errors.push(`cliente: ${sentCustomer.error}`);

    return json({ notified: sentAdmin.ok, customerNotified: sentCustomer.ok, ...(errors.length ? { emailErrors: errors } : {}) });
  } catch (err) {
    console.error("notify-new-quote:", err);
    return json({ error: err instanceof Error ? err.message : "Erro desconhecido" }, 500);
  }
});
