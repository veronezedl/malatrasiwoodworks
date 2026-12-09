// Supabase Edge Function: process-mercadopago-payment
//
// Pagamento embutido no site (Checkout Bricks — Payment Brick). O
// formulário do Mercado Pago roda na página /pagamento: os dados do cartão
// são digitados em campos seguros do próprio MP e viram um "token"; esta
// função recebe esse token (ou a escolha de Pix/boleto) e cria o pagamento
// na API do MP com o valor calculado aqui, a partir do pedido no banco —
// nunca o valor que veio do navegador.
//
// O resultado é aplicado ao pedido na hora (mpOrderSync) e o webhook segue
// valendo para as mudanças seguintes (Pix pago, boleto compensado).
//
// Variáveis: MERCADOPAGO_ACCESS_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { applyMercadoPagoPayment } from "../_shared/mpOrderSync.ts";
import { setPixDiscount } from "../_shared/pixDiscount.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

interface BrickPayer {
  email?: string;
  first_name?: string;
  last_name?: string;
  identification?: { type?: string; number?: string };
  address?: Record<string, string | undefined>;
}

interface BrickFormData {
  payment_method_id?: string;
  token?: string;
  issuer_id?: string | number;
  installments?: number;
  payer?: BrickPayer;
}

// Mensagens do MP para cartão recusado, em português para o cliente.
const REJECTION_MESSAGES: Record<string, string> = {
  cc_rejected_bad_filled_card_number: "Confira o número do cartão.",
  cc_rejected_bad_filled_date: "Confira a data de validade do cartão.",
  cc_rejected_bad_filled_security_code: "Confira o código de segurança (CVV).",
  cc_rejected_bad_filled_other: "Confira os dados do cartão.",
  cc_rejected_insufficient_amount: "O cartão não tem limite suficiente.",
  cc_rejected_call_for_authorize: "O banco pediu autorização: ligue para o emissor do cartão e tente de novo.",
  cc_rejected_card_disabled: "O cartão está bloqueado. Ligue para o emissor ou use outro cartão.",
  cc_rejected_duplicated_payment: "Já existe um pagamento igual. Se precisar pagar de novo, use outro meio.",
  cc_rejected_high_risk: "O pagamento foi recusado por segurança. Tente Pix ou outro cartão.",
  cc_rejected_max_attempts: "Limite de tentativas atingido. Use outro cartão ou Pix.",
  cc_rejected_blacklist: "Não foi possível processar este cartão. Use outro meio de pagamento.",
  cc_rejected_other_reason: "O banco recusou o pagamento. Tente outro cartão ou Pix.",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { orderId, token, formData } = (await req.json()) as {
      orderId?: string;
      token?: string;
      formData?: BrickFormData;
    };
    if (!orderId || !UUID.test(orderId) || !token || !formData?.payment_method_id) {
      return json({ error: "Dados do pagamento incompletos." }, 400);
    }

    const accessToken = Deno.env.get("MERCADOPAGO_ACCESS_TOKEN");
    if (!accessToken) return json({ error: "Pagamento online ainda não configurado." }, 503);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: order } = await supabase
      .from("orders")
      .select(
        "id, order_number, status, payment_status, payment_method, subtotal, total, discount_amount, pix_discount_amount, shipping_cost, shipping_method_name, public_token, order_items(product_name, unit_price, quantity), customer:customers(full_name, email, cpf_cnpj, postal_code, address_line1, address_number, neighborhood, city, region)",
      )
      .eq("id", orderId)
      .maybeSingle();

    // A chave secreta do pedido (a mesma do link do e-mail) é obrigatória.
    if (!order || order.public_token !== token) return json({ error: "Pedido não encontrado." }, 404);
    if (order.payment_status === "paid") return json({ error: "Este pedido já está pago." }, 409);
    if (order.status !== "pending" || order.payment_method !== "mercadopago") {
      return json({ error: "Este pedido não aceita mais pagamento online." }, 409);
    }

    // Desconto do Pix: vale só para pagamento no Pix. Aqui o servidor decide
    // pelo meio realmente usado, para que ninguém pague outro meio com o
    // desconto (nem o Pix sem ele): ajusta o total ANTES de cobrar.
    const { total: chargeTotal } = await setPixDiscount(
      supabase,
      order,
      formData.payment_method_id === "pix",
    );

    const customer = order.customer as unknown as {
      full_name: string | null;
      email: string | null;
      cpf_cnpj: string | null;
      postal_code: string | null;
      address_line1: string | null;
      address_number: string | null;
      neighborhood: string | null;
      city: string | null;
      region: string | null;
    } | null;

    const [firstName, ...rest] = (customer?.full_name ?? "").trim().split(/\s+/);
    const doc = (customer?.cpf_cnpj ?? "").replace(/\D/g, "");
    const brickPayer = formData.payer ?? {};

    const payer: Record<string, unknown> = {
      email: brickPayer.email || customer?.email,
      first_name: brickPayer.first_name || firstName || undefined,
      last_name: brickPayer.last_name || rest.join(" ") || undefined,
    };
    if (brickPayer.identification?.number) {
      payer.identification = brickPayer.identification;
    } else if (doc.length === 11 || doc.length === 14) {
      payer.identification = { type: doc.length === 11 ? "CPF" : "CNPJ", number: doc };
    }
    // Boleto exige endereço: usa o do formulário ou o do cadastro.
    if (brickPayer.address?.zip_code) {
      payer.address = brickPayer.address;
    } else if (customer?.postal_code && customer.address_line1) {
      payer.address = {
        zip_code: customer.postal_code.replace(/\D/g, ""),
        street_name: customer.address_line1,
        street_number: customer.address_number || "S/N",
        neighborhood: customer.neighborhood || undefined,
        city: customer.city || undefined,
        federal_unit: customer.region || undefined,
      };
    }

    const items = (order.order_items ?? []) as { product_name: string; unit_price: number; quantity: number }[];
    const body: Record<string, unknown> = {
      transaction_amount: chargeTotal,
      description: `Pedido ${order.order_number} · Malatrasi WoodWorks`,
      payment_method_id: formData.payment_method_id,
      external_reference: order.id,
      notification_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/mercadopago-webhook`,
      statement_descriptor: "MALATRASI",
      payer,
      additional_info: {
        items: items.map((item) => ({
          title: item.product_name,
          quantity: item.quantity,
          unit_price: Number(item.unit_price),
        })),
      },
    };
    if (formData.token) body.token = formData.token;
    if (formData.installments) body.installments = Number(formData.installments);
    if (formData.issuer_id) body.issuer_id = String(formData.issuer_id);

    const mpRes = await fetch("https://api.mercadopago.com/v1/payments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify(body),
    });
    const payment = await mpRes.json().catch(() => ({}));
    if (!mpRes.ok) {
      console.error("Pagamento recusado pela API do Mercado Pago:", JSON.stringify(payment));
      const cause = payment?.cause?.[0]?.description ?? payment?.message;
      return json(
        { error: `O Mercado Pago não aceitou o pagamento${cause ? `: ${cause}` : "."}` },
        400,
      );
    }

    await applyMercadoPagoPayment(supabase, payment);

    const transaction = payment.point_of_interaction?.transaction_data ?? {};
    return json({
      id: payment.id,
      status: payment.status,
      status_detail: payment.status_detail,
      payment_type_id: payment.payment_type_id,
      message:
        payment.status === "rejected"
          ? REJECTION_MESSAGES[payment.status_detail] ?? "O pagamento foi recusado. Tente outro cartão ou Pix."
          : undefined,
      pix: transaction.qr_code
        ? {
            qr_code: transaction.qr_code,
            qr_code_base64: transaction.qr_code_base64,
            ticket_url: transaction.ticket_url,
            expires_at: payment.date_of_expiration ?? null,
          }
        : null,
      boleto:
        payment.payment_type_id === "ticket"
          ? {
              url: payment.transaction_details?.external_resource_url ?? null,
              barcode: payment.barcode?.content ?? payment.transaction_details?.digitable_line ?? null,
              expires_at: payment.date_of_expiration ?? null,
            }
          : null,
    });
  } catch (err) {
    console.error("Erro ao processar pagamento:", err);
    return json({ error: "Não foi possível processar o pagamento. Tente novamente." }, 500);
  }
});
