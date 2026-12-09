import { supabase } from "@/lib/supabase";
import type { DbQuoteRequest, QuoteStatus, QuoteWithCustomer } from "@/types/database";

async function notifyNewQuote(quoteId: string) {
  try {
    await supabase.functions.invoke("notify-new-quote", {
      body: { quoteId },
    });
  } catch {
    // A notificação é best-effort; o pedido de orçamento já ficou salvo.
  }
}

export async function listMyQuoteRequests(): Promise<DbQuoteRequest[]> {
  const { data, error } = await supabase
    .from("quote_requests")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function getMyQuoteRequest(id: string): Promise<DbQuoteRequest | null> {
  const { data, error } = await supabase
    .from("quote_requests")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// O cliente só consegue alterar enquanto o status é "novo" (policy + gatilho
// no banco, migração 0021); depois disso o pedido fica travado.
export async function updateMyQuoteRequest(
  id: string,
  params: {
    description: string;
    woodType: string | null;
    dimensions: string | null;
    referenceImageUrl: string | null;
    productType: string | null;
    widthCm: number | null;
    lengthCm: number | null;
    heightCm: number | null;
    handleModelId: string | null;
    estimatedPrice: number | null;
  },
): Promise<DbQuoteRequest> {
  const { data, error } = await supabase
    .from("quote_requests")
    .update({
      description: params.description,
      wood_type: params.woodType,
      dimensions: params.dimensions,
      reference_image_url: params.referenceImageUrl,
      product_type: params.productType,
      width_cm: params.widthCm,
      length_cm: params.lengthCm,
      height_cm: params.heightCm,
      handle_model_id: params.handleModelId,
      estimated_price: params.estimatedPrice,
    })
    .eq("id", id)
    .select()
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw new Error(
      "Este pedido já está em análise e não pode mais ser alterado. Fale com a gente se precisar mudar algo.",
    );
  }
  return data;
}

export async function createQuoteRequest(params: {
  customerId: string;
  description: string;
  woodType?: string | null;
  dimensions?: string | null;
  referenceImageUrl?: string | null;
  budgetHint?: number | null;
  productType?: string | null;
  widthCm?: number | null;
  lengthCm?: number | null;
  heightCm?: number | null;
  handleModelId?: string | null;
  estimatedPrice?: number | null;
}): Promise<DbQuoteRequest> {
  const { data, error } = await supabase
    .from("quote_requests")
    .insert({
      customer_id: params.customerId,
      description: params.description,
      wood_type: params.woodType || null,
      dimensions: params.dimensions || null,
      reference_image_url: params.referenceImageUrl || null,
      budget_hint: params.budgetHint ?? null,
      product_type: params.productType || null,
      width_cm: params.widthCm ?? null,
      length_cm: params.lengthCm ?? null,
      height_cm: params.heightCm ?? null,
      handle_model_id: params.handleModelId || null,
      estimated_price: params.estimatedPrice ?? null,
    })
    .select()
    .single();
  if (error || !data)
    throw error ?? new Error("Não foi possível enviar o pedido de orçamento.");

  await notifyNewQuote(data.id);
  return data;
}

export async function uploadQuoteReferenceImage(
  authUserId: string,
  file: File,
): Promise<string> {
  const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `${authUserId}/${crypto.randomUUID()}.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from("quotes")
    .upload(path, file, { cacheControl: "3600" });
  if (uploadError) throw uploadError;
  const { data } = supabase.storage.from("quotes").getPublicUrl(path);
  return data.publicUrl;
}

// Upload de imagem de referência para quem envia o orçamento sem login.
export async function uploadGuestQuoteReferenceImage(file: File): Promise<string> {
  const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `guest/${crypto.randomUUID()}.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from("quotes")
    .upload(path, file, { cacheControl: "3600" });
  if (uploadError) throw uploadError;
  const { data } = supabase.storage.from("quotes").getPublicUrl(path);
  return data.publicUrl;
}

// Envia um orçamento sob encomenda sem exigir conta — cria um cliente
// "rascunho" (auth_user_id nulo) via edge function com service role, no
// mesmo padrão do checkout de convidado. Se o cliente criar conta depois
// com o mesmo email, claim-guest-customer vincula esse orçamento a ela.
export async function createGuestQuoteRequest(params: {
  customer: { fullName: string; email: string; phone: string };
  description: string;
  woodType?: string | null;
  dimensions?: string | null;
  referenceImageUrl?: string | null;
  productType?: string | null;
  widthCm?: number | null;
  lengthCm?: number | null;
  heightCm?: number | null;
  handleModelId?: string | null;
  estimatedPrice?: number | null;
}): Promise<DbQuoteRequest> {
  const { data, error } = await supabase.functions.invoke("guest-quote-request", {
    body: {
      customer: {
        full_name: params.customer.fullName,
        email: params.customer.email,
        phone: params.customer.phone,
      },
      description: params.description,
      wood_type: params.woodType || null,
      dimensions: params.dimensions || null,
      reference_image_url: params.referenceImageUrl || null,
      product_type: params.productType || null,
      width_cm: params.widthCm ?? null,
      length_cm: params.lengthCm ?? null,
      height_cm: params.heightCm ?? null,
      handle_model_id: params.handleModelId || null,
      estimated_price: params.estimatedPrice ?? null,
    },
  });
  if (error || data?.error) {
    throw new Error(data?.error || "Não foi possível enviar o pedido de orçamento.");
  }
  return data.quote as DbQuoteRequest;
}

// ─── Admin ──────────────────────────────────────────────────────────────

const QUOTE_WITH_CUSTOMER_SELECT =
  "*, customer:customers(full_name, email, phone), handle_model:handle_models(name)";

export async function listQuoteRequests(): Promise<QuoteWithCustomer[]> {
  const { data, error } = await supabase
    .from("quote_requests")
    .select(QUOTE_WITH_CUSTOMER_SELECT)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as QuoteWithCustomer[];
}

export async function getQuoteRequest(id: string): Promise<QuoteWithCustomer | null> {
  const { data, error } = await supabase
    .from("quote_requests")
    .select(QUOTE_WITH_CUSTOMER_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data as unknown as QuoteWithCustomer | null;
}

// "Seu orçamento está pronto": e-mail ao cliente com o preço definido.
export async function notifyQuoteReady(quoteId: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke("notify-new-quote", {
    body: { quoteId, event: "ready" },
  });
  if (error) throw error;
  if (data?.emailErrors?.length || data?.notified === false) {
    throw new Error(data?.emailErrors?.[0] ?? "O e-mail não foi enviado.");
  }
}

export async function updateQuoteRequest(
  id: string,
  input: Partial<{
    status: QuoteStatus;
    quoted_price: number | null;
    admin_notes: string | null;
  }>,
): Promise<void> {
  const { error } = await supabase.from("quote_requests").update(input).eq("id", id);
  if (error) throw error;
}

// Cria um pedido a partir de um orçamento aprovado, com uma única linha
// (o item personalizado no preço combinado) e marca o orçamento como convertido.
export async function convertQuoteToOrder(
  quote: QuoteWithCustomer,
  customerId: string,
): Promise<string> {
  if (quote.quoted_price == null) {
    throw new Error("Defina o preço do orçamento antes de converter em pedido.");
  }

  const { data: customer, error: customerError } = await supabase
    .from("customers")
    .select("*")
    .eq("id", customerId)
    .single();
  if (customerError || !customer) throw customerError ?? new Error("Cliente não encontrado.");

  const { data: order, error: orderError } = await supabase
    .from("orders")
    .insert({
      customer_id: customerId,
      status: "pending",
      payment_method: "a_combinar",
      subtotal: quote.quoted_price,
      shipping_cost: 0,
      total: quote.quoted_price,
      shipping_full_name: customer.full_name,
      shipping_phone: customer.phone,
      shipping_address_line1: customer.address_line1,
      shipping_address_line2: customer.address_line2,
      shipping_address_number: customer.address_number,
      shipping_neighborhood: customer.neighborhood,
      shipping_postal_code: customer.postal_code,
      shipping_city: customer.city,
      shipping_region: customer.region,
      shipping_country_code: customer.country_code,
      admin_notes: `Convertido do orçamento sob encomenda: ${quote.description}`,
    })
    .select()
    .single();
  if (orderError || !order) throw orderError ?? new Error("Não foi possível criar o pedido.");

  const { error: itemError } = await supabase.from("order_items").insert({
    order_id: order.id,
    product_id: null,
    product_name: `Sob encomenda: ${quote.description.slice(0, 80)}`,
    unit_price: quote.quoted_price,
    quantity: 1,
  });
  if (itemError) throw itemError;

  await updateQuoteRequest(quote.id, {
    status: "convertido",
    admin_notes: quote.admin_notes ?? undefined,
  });
  await supabase
    .from("quote_requests")
    .update({ converted_order_id: order.id })
    .eq("id", quote.id);

  return order.id as string;
}
