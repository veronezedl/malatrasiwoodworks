// Envio de e-mail pelo Resend, compartilhado por todas as funções.
//
// Remetente único da loja: contato@malatrasiwoodworks.com.br (o mesmo dos
// e-mails de conta, configurado no SMTP do Supabase). RESEND_FROM_EMAIL só
// substitui esse padrão se estiver definido.
//
// Variáveis: RESEND_API_KEY (obrigatória), RESEND_FROM_EMAIL (opcional),
// STORE_ADMIN_EMAIL (reply-to dos e-mails ao cliente e destino dos avisos
// internos), ORDER_NOTIFY_EMAIL (opcional, destino dos avisos de venda).

export const DEFAULT_FROM = "Malatrasi WoodWorks <contato@malatrasiwoodworks.com.br>";

export function emailConfig() {
  const replyTo = Deno.env.get("STORE_ADMIN_EMAIL") || undefined;
  return {
    apiKey: Deno.env.get("RESEND_API_KEY") ?? "",
    from: Deno.env.get("RESEND_FROM_EMAIL") || DEFAULT_FROM,
    replyTo,
    // Para onde vão os avisos internos (venda, orçamento, suporte).
    adminTo: Deno.env.get("ORDER_NOTIFY_EMAIL") || replyTo || "malatrasiww@gmail.com",
    siteUrl: (Deno.env.get("SITE_URL") ?? "https://www.malatrasiwoodworks.com.br").replace(/\/$/, ""),
  };
}

export type SendResult = { ok: true } | { ok: false; error: string };

export async function sendEmail(payload: {
  to: string;
  subject: string;
  html: string;
  replyTo?: string | null;
}): Promise<SendResult> {
  const config = emailConfig();
  if (!config.apiKey) return { ok: false, error: "RESEND_API_KEY não configurada." };
  if (!payload.to) return { ok: false, error: "Destinatário sem e-mail." };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: config.from,
        to: payload.to,
        subject: payload.subject,
        html: payload.html,
        ...(payload.replyTo ? { reply_to: payload.replyTo } : {}),
      }),
    });
    if (res.ok) return { ok: true };
    const error = `Resend ${res.status}: ${(await res.text()).slice(0, 300)}`;
    console.error(`E-mail "${payload.subject}" para ${payload.to} recusado — ${error}`);
    return { ok: false, error };
  } catch (err) {
    const error = `Falha de rede no Resend: ${err instanceof Error ? err.message : String(err)}`;
    console.error(error);
    return { ok: false, error };
  }
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
