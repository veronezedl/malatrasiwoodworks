import { supabase } from "@/lib/supabase";
import type {
  DbOrder,
  DbOrderItem,
  DbOrderStatusEvent,
  DbRefundReason,
  DbShippingMethod,
  OrderStatus,
  OrderWithCustomer,
  PaymentMethod,
  PaymentStatus,
} from "@/types/database";
import type { CartItem } from "@/hooks/use-cart";

async function notifyOrderStatus(
  orderId: string,
  status: OrderStatus,
  isNewOrder = false,
) {
  try {
    await supabase.functions.invoke("notify-order-status", {
      body: { orderId, status, isNewOrder },
    });
  } catch {
    // A notificação é best-effort; o pedido/status já ficou salvo.
  }
}

// Reenvia ao cliente o e-mail do status atual (botão no painel). Devolve o
// motivo quando o Resend recusa, para o admin ver o que aconteceu.
export async function resendOrderEmail(
  orderId: string,
  status: OrderStatus,
): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await supabase.functions.invoke("notify-order-status", {
    body: { orderId, status, isNewOrder: false },
  });
  if (error) return { ok: false, error: error.message };
  const errors = (data as { emailErrors?: string[] } | null)?.emailErrors;
  if (data?.notifiedEmail) return { ok: true };
  return { ok: false, error: errors?.join(" · ") || "O e-mail não foi enviado." };
}

export interface EngravingInput {
  engravingText?: string | null;
  engravingImageUrl?: string | null;
}

export async function uploadEngravingImage(file: File): Promise<string> {
  const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `${crypto.randomUUID()}.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from("engravings")
    .upload(path, file, { cacheControl: "3600" });
  if (uploadError) throw uploadError;
  const { data } = supabase.storage.from("engravings").getPublicUrl(path);
  return data.publicUrl;
}

// Linhas do pedido enviadas ao servidor (só ids e quantidades — o preço é
// sempre recalculado lá).
export function toOrderLines(items: CartItem[]) {
  return items.map((item) => {
    const addon_ids = (item.addons ?? []).map((a) => a.id);
    return item.kind === "combo"
      ? { combo_id: item.id, quantity: item.quantity, addon_ids }
      : { product_id: item.id, quantity: item.quantity, addon_ids };
  });
}

// O SDK não expõe a mensagem real da função em error.message (fica
// genérica) — o corpo real da resposta vive em error.context.
export async function functionErrorMessage(error: Error): Promise<string> {
  const context = (error as { context?: Response }).context;
  if (context) {
    try {
      const body = await context.clone().json();
      if (body?.error) return body.error as string;
    } catch {
      // Cai na mensagem genérica abaixo.
    }
  }
  return error.message;
}

// Cliente logado: o servidor (edge function create-order) recalcula preços,
// faixas, kits, adicionais e frete a partir do banco e grava o pedido.
export async function createOrder(
  items: CartItem[],
  paymentMethod: PaymentMethod,
  shippingMethod: DbShippingMethod,
  cartUf: string | null,
  engraving?: EngravingInput,
): Promise<DbOrder> {
  const { data, error } = await supabase.functions.invoke("create-order", {
    body: {
      items: toOrderLines(items),
      shipping_method_id: shippingMethod.id,
      cart_uf: cartUf,
      payment_method: paymentMethod,
      engraving_text: engraving?.engravingText || null,
      engraving_image_url: engraving?.engravingImageUrl || null,
    },
  });
  if (error) throw new Error(await functionErrorMessage(error));
  if (!data?.order) {
    throw new Error(data?.error || "Não foi possível criar o pedido.");
  }
  return data.order as DbOrder;
}

export async function listOrders(): Promise<OrderWithCustomer[]> {
  const { data, error } = await supabase
    .from("orders")
    .select("*, customer:customers(full_name, email, phone)")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as OrderWithCustomer[];
}

export async function getOrder(id: string): Promise<OrderWithCustomer | null> {
  const { data, error } = await supabase
    .from("orders")
    .select("*, customer:customers(full_name, email, phone)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data as unknown as OrderWithCustomer | null;
}

export async function getOrderItems(orderId: string): Promise<DbOrderItem[]> {
  const { data, error } = await supabase
    .from("order_items")
    .select("*")
    .eq("order_id", orderId);
  if (error) throw error;
  return data ?? [];
}

export async function getOrderStatusHistory(
  orderId: string,
): Promise<DbOrderStatusEvent[]> {
  const { data, error } = await supabase
    .from("order_status_events")
    .select("*")
    .eq("order_id", orderId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
): Promise<void> {
  const { error } = await supabase
    .from("orders")
    .update({ status })
    .eq("id", orderId);
  if (error) throw error;

  await notifyOrderStatus(orderId, status);
}

// Estorno pelo painel: devolve o dinheiro pelo Mercado Pago (ou só registra,
// se o pagamento foi combinado direto), marca o pedido como "Estornado" e
// avisa o cliente. O motivo vem da lista de /admin/motivos-estorno.
export async function refundOrder(
  orderId: string,
  reasonId: string,
  note: string,
): Promise<string> {
  const { data, error } = await supabase.functions.invoke("refund-order", {
    body: { orderId, reasonId, note },
  });
  if (error) throw new Error(await functionErrorMessage(error));
  if (data?.error) throw new Error(data.error as string);
  return (data?.message as string | undefined) ?? "Pedido estornado.";
}

export async function listRefundReasons(onlyActive = false): Promise<DbRefundReason[]> {
  let query = supabase.from("refund_reasons").select("*");
  if (onlyActive) query = query.eq("active", true);
  const { data, error } = await query.order("sort_order").order("name");
  if (error) throw error;
  return (data ?? []) as DbRefundReason[];
}

export async function updatePaymentStatus(
  orderId: string,
  paymentStatus: PaymentStatus,
): Promise<void> {
  const { error } = await supabase
    .from("orders")
    .update({ payment_status: paymentStatus })
    .eq("id", orderId);
  if (error) throw error;
}

// Cria a "preference" de pagamento no Mercado Pago (Checkout Pro) para um
// pedido já existente e devolve a URL pra onde redirecionar o cliente.
export async function createMercadoPagoPreference(
  orderId: string,
): Promise<{ initPoint: string }> {
  const { data, error } = await supabase.functions.invoke(
    "create-mercadopago-preference",
    { body: { orderId } },
  );
  if (error || data?.error) {
    throw new Error(
      data?.error || "Não foi possível iniciar o pagamento online.",
    );
  }
  return { initPoint: data.initPoint as string };
}

export async function updateAdminNotes(
  orderId: string,
  notes: string,
): Promise<void> {
  const { error } = await supabase
    .from("orders")
    .update({ admin_notes: notes || null })
    .eq("id", orderId);
  if (error) throw error;
}

export type { DbOrder };

export interface PublicOrder {
  id: string;
  order_number: string;
  status: DbOrder["status"];
  payment_status: DbOrder["payment_status"];
  payment_method?: DbOrder["payment_method"];
  mp_status?: string | null;
  subtotal: number;
  shipping_cost: number;
  total: number;
  discount_amount?: number;
  pix_discount_percent?: number | null;
  pix_discount_amount?: number;
  shipping_method_name: string | null;
  created_at: string;
  shipping_full_name: string;
  shipping_address_line1: string;
  shipping_address_number: string | null;
  shipping_address_line2: string | null;
  shipping_neighborhood: string | null;
  shipping_city: string;
  shipping_region: string | null;
  shipping_postal_code: string;
  tracking_code: string | null;
  tracking_url: string | null;
  refund_reason?: string | null;
  refund_note?: string | null;
  refunded_at?: string | null;
  order_items: { product_name: string; unit_price: number; quantity: number }[];
  customer_email: string | null;
  has_account: boolean;
}

// Pedido mostrado na página pública /pedido (botão dos e-mails e volta do
// Mercado Pago, ver order-public-status): só abre com a chave secreta do
// pedido (`token`) ou com o id da preferência que o MP devolve na URL.
export async function fetchPublicOrder(
  orderId: string,
  keys: { token?: string | null; preferenceId?: string | null },
): Promise<PublicOrder | null> {
  const { data, error } = await supabase.functions.invoke("order-public-status", {
    body: { orderId, token: keys.token ?? undefined, preferenceId: keys.preferenceId ?? undefined },
  });
  if (error || !data?.order) return null;
  return data.order as PublicOrder;
}

// Código/link de rastreio informados pelo admin ao enviar o pedido.
export async function updateOrderTracking(
  orderId: string,
  trackingCode: string,
  trackingUrl: string,
): Promise<void> {
  const { error } = await supabase
    .from("orders")
    .update({
      tracking_code: trackingCode.trim().toUpperCase() || null,
      tracking_url: trackingUrl.trim() || null,
    })
    .eq("id", orderId);
  if (error) throw error;
}
