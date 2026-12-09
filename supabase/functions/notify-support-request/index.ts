// Supabase Edge Function: notify-support-request
//
// Disparada quando um cliente abre uma solicitação de suporte na conta
// (src/lib/api/support.ts). Avisa a loja por e-mail; responder o e-mail
// responde direto ao cliente (reply-to).
//
// Quem pode chamar: o servidor, um admin ou o cliente dono da solicitação
// logo depois de criá-la.
//
// Variáveis: ver ../_shared/resend.ts.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { emailConfig, escapeHtml, sendEmail } from "../_shared/resend.ts";
import { identifyCaller } from "../_shared/caller.ts";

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
    const { requestId } = (await req.json()) as { requestId?: string };
    if (!requestId) return json({ error: "requestId é obrigatório" }, 400);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: request } = await supabase
      .from("support_requests")
      .select("*, customer:customers(full_name, email, phone, auth_user_id), order:orders(order_number)")
      .eq("id", requestId)
      .maybeSingle();
    if (!request) return json({ error: "Solicitação não encontrada" }, 404);

    const caller = await identifyCaller(supabase, req);
    const allowed =
      caller.kind === "server" ||
      (caller.kind === "user" &&
        (caller.isAdmin ||
          (caller.userId === request.customer?.auth_user_id &&
            Date.now() - new Date(request.created_at).getTime() < FRESH_MS)));
    if (!allowed) return json({ error: "Sem permissão." }, 403);

    const { adminTo, siteUrl } = emailConfig();
    const sent = await sendEmail({
      to: adminTo,
      replyTo: request.customer.email,
      subject: `Nova solicitação de suporte · ${request.subject}`,
      html: `
        <div style="font-family:Inter,Arial,sans-serif;color:#1f1710;max-width:480px;margin:0 auto">
          <h1 style="color:#1f1710;font-size:20px">Nova solicitação de suporte</h1>
          <p style="font-size:15px">Cliente: <strong>${escapeHtml(request.customer.full_name)}</strong> (${escapeHtml(request.customer.email)}, ${escapeHtml(request.customer.phone)})</p>
          ${request.order ? `<p style="font-size:15px">Pedido relacionado: <strong>${escapeHtml(request.order.order_number)}</strong></p>` : ""}
          <p style="font-size:15px">Assunto: <strong>${escapeHtml(request.subject)}</strong></p>
          <p style="background:#f1ece2;border-radius:12px;padding:12px 16px;font-size:14px;color:#6b5f4f;white-space:pre-wrap">${escapeHtml(request.message)}</p>
          <p style="font-size:13px;color:#6b5f4f">Responda este e-mail para falar direto com o cliente.</p>
          <p style="margin-top:20px"><a href="${siteUrl}/admin" style="background:#b28d3e;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:14px;font-weight:600">Abrir o painel</a></p>
        </div>
      `,
    });

    return json({ notified: sent.ok, ...(sent.ok ? {} : { emailErrors: [sent.error] }) });
  } catch (err) {
    console.error("notify-support-request:", err);
    return json({ error: err instanceof Error ? err.message : "Erro desconhecido" }, 500);
  }
});
