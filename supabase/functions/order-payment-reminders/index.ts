// Supabase Edge Function: order-payment-reminders
//
// Roda a cada 15 minutos (pg_cron, ver migração 0019) e manda, uma vez por
// pedido, os e-mails de pagamento pendente do Mercado Pago:
//
//   "Pagamento não aprovado" — 30 min depois de uma recusa (cartão negado,
//     Pix cancelado), se o cliente não pagou de outro jeito nesse meio-tempo.
//     A espera evita o e-mail para quem já tentou de novo na hora.
//   "Seu pedido está esperando o pagamento" — 24 h depois de criado, para
//     quem nunca pagou (não vale para boleto gerado nem cartão em análise).
//
// Os dois levam o botão para pagar dentro do site. Pedidos com mais de
// 7 dias ficam de fora. Pode ser chamada a qualquer momento: só manda o
// que já venceu e marca cada pedido antes de enviar, então não duplica.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { renderProposalEmailHtml } from "../_shared/emailTemplate.ts";
import { emailConfig, escapeHtml, sendEmail } from "../_shared/resend.ts";
import type { OrderItemRow } from "../_shared/orderStatusEmail.ts";

const MINUTE = 60 * 1000;
const FAILED_DELAY = 30 * MINUTE;
const REMINDER_DELAY = 24 * 60 * MINUTE;
const MAX_AGE = 7 * 24 * 60 * MINUTE;
const BATCH = 20;

type Kind = "failed" | "reminder";
const COLUMN: Record<Kind, string> = {
  failed: "payment_failed_email_at",
  reminder: "payment_reminder_email_at",
};

interface OrderRow {
  id: string;
  order_number: string;
  public_token: string | null;
  subtotal: number;
  shipping_cost: number | null;
  discount_amount: number | null;
  shipping_method_name: string | null;
  total: number;
  customer: { full_name: string; email: string | null } | null;
  order_items: OrderItemRow[];
}

const SELECT =
  "id, order_number, public_token, subtotal, shipping_cost, shipping_method_name, discount_amount, total, customer:customers(full_name, email), order_items(product_id, product_name, unit_price, quantity)";

function iso(msAgo: number) {
  return new Date(Date.now() - msAgo).toISOString();
}

Deno.serve(async () => {
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { apiKey, replyTo, siteUrl } = emailConfig();
  if (!apiKey) return Response.json({ error: "RESEND_API_KEY não configurada." }, { status: 503 });

  const base = () =>
    supabase
      .from("orders")
      .select(SELECT)
      .eq("status", "pending")
      .eq("payment_method", "mercadopago")
      .neq("payment_status", "paid")
      .gt("created_at", iso(MAX_AGE))
      .limit(BATCH);

  // Recusados há mais de 30 min, ainda sem o aviso.
  const failed = await base()
    .eq("payment_status", "failed")
    .lt("payment_failed_at", iso(FAILED_DELAY))
    .is("payment_failed_email_at", null);

  // Criados há mais de 24 h, sem pagamento em andamento (boleto gerado ou
  // cartão em análise ficam de fora) e sem lembrete. Se o "não aprovado"
  // acabou de sair, espera mais um pouco para não chegar tudo junto.
  const reminders = await base()
    .lt("created_at", iso(REMINDER_DELAY))
    .is("payment_reminder_email_at", null)
    .or("mp_status.is.null,mp_status.in.(rejected,cancelled)")
    .or(`payment_failed_email_at.is.null,payment_failed_email_at.lt.${iso(12 * 60 * MINUTE)}`);

  if (failed.error || reminders.error) {
    const message = failed.error?.message ?? reminders.error?.message;
    console.error("order-payment-reminders:", message);
    return Response.json({ error: message }, { status: 500 });
  }

  const results: { order: string; kind: Kind; ok: boolean; error?: string }[] = [];

  async function handle(order: OrderRow, kind: Kind) {
    const column = COLUMN[kind];
    // Reserva o pedido antes de enviar: se duas execuções rodarem juntas,
    // só uma consegue marcar.
    const { data: claimed } = await supabase
      .from("orders")
      .update({ [column]: new Date().toISOString() })
      .eq("id", order.id)
      .is(column, null)
      .select("id");
    if (!claimed?.length) return;

    const email = order.customer?.email;
    if (!email || !order.public_token) {
      results.push({ order: order.order_number, kind, ok: false, error: "sem e-mail ou link" });
      return;
    }

    const payUrl = `${siteUrl}/pagamento?order=${order.id}&t=${order.public_token}`;
    const isFailed = kind === "failed";
    const sent = await sendEmail({
      to: email,
      replyTo,
      subject: isFailed
        ? `Pagamento não aprovado · pedido ${order.order_number} — Malatrasi WoodWorks`
        : `Seu pedido ${order.order_number} está esperando o pagamento — Malatrasi WoodWorks`,
      html: renderProposalEmailHtml({
        kind: "pedido",
        customerName: escapeHtml(order.customer?.full_name ?? ""),
        heading: isFailed ? "O pagamento não foi aprovado" : "Seu pedido está esperando o pagamento",
        introText: isFailed
          ? "A tentativa de pagamento do seu pedido não foi aprovada. Nada foi cobrado. Seu pedido continua reservado: é só tentar de novo com Pix, outro cartão ou boleto."
          : "Seu pedido foi registrado, mas o pagamento ainda não foi concluído. Ele continua reservado para você — conclua quando quiser pelo botão abaixo.",
        items: (order.order_items ?? []).map((item) => ({
          description: escapeHtml(item.product_name),
          quantity: item.quantity,
          unitPrice: Number(item.unit_price),
          total: Number(item.unit_price) * item.quantity,
        })),
        subtotal: Number(order.subtotal),
        shippingCost: Number(order.shipping_cost ?? 0),
        shippingLabel: order.shipping_method_name,
        discountAmount: Number(order.discount_amount ?? 0),
        discountLabel: "Desconto Pix",
        total: Number(order.total),
        estimatedDays: null,
        isEstimate: false,
        paymentInfo: "Pix, cartão de crédito (em até 12x) ou boleto, pelo Mercado Pago, direto no site.",
        footNote: "Se você já pagou, desconsidere este e-mail. Dúvidas? É só responder.",
        siteUrl,
        ctaUrl: payUrl,
        ctaLabel: isFailed ? "Tentar pagar de novo" : "Concluir o pagamento",
      }),
    });

    // Se o Resend falhar, libera para tentar na próxima rodada.
    if (!sent.ok) {
      await supabase.from("orders").update({ [column]: null }).eq("id", order.id);
    }
    results.push({ order: order.order_number, kind, ok: sent.ok, ...(sent.ok ? {} : { error: sent.error }) });
  }

  for (const order of (failed.data ?? []) as unknown as OrderRow[]) await handle(order, "failed");
  for (const order of (reminders.data ?? []) as unknown as OrderRow[]) await handle(order, "reminder");

  if (results.length) console.log("order-payment-reminders:", JSON.stringify(results));
  return Response.json({ sent: results.filter((r) => r.ok).length, results });
});
