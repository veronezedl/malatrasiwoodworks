import { initMercadoPago } from "@mercadopago/sdk-react";
import { supabase } from "@/lib/supabase";
import { createMercadoPagoPreference } from "@/lib/api/orders";

// Public Key do Mercado Pago (pública por natureza, vai no código do site).
// Sem ela o site volta para o redirecionamento ao Checkout Pro.
export const MP_PUBLIC_KEY = (import.meta.env.VITE_MP_PUBLIC_KEY as string | undefined)?.trim() ?? "";
export const embeddedPaymentEnabled = MP_PUBLIC_KEY.length > 0;

let initialized = false;
export function ensureMercadoPago() {
  if (initialized || !embeddedPaymentEnabled) return;
  initMercadoPago(MP_PUBLIC_KEY, { locale: "pt-BR" });
  initialized = true;
}

export function paymentPagePath(orderId: string, token: string) {
  return `/pagamento?order=${orderId}&t=${token}`;
}

// Abre o pagamento de um pedido: formulário embutido no site quando
// configurado, senão a página do Mercado Pago (Checkout Pro).
export async function startOnlinePayment(
  order: { id: string; public_token?: string | null },
  navigate: (to: string) => void,
) {
  if (embeddedPaymentEnabled && order.public_token) {
    navigate(paymentPagePath(order.id, order.public_token));
    return;
  }
  const { initPoint } = await createMercadoPagoPreference(order.id);
  window.location.href = initPoint;
}

export interface PaymentResult {
  id: number;
  status: string;
  status_detail?: string;
  payment_type_id?: string;
  message?: string;
  pix: { qr_code: string; qr_code_base64?: string; ticket_url?: string; expires_at?: string | null } | null;
  boleto: { url: string | null; barcode: string | null; expires_at?: string | null } | null;
}

export async function processEmbeddedPayment(
  orderId: string,
  token: string,
  formData: unknown,
): Promise<PaymentResult> {
  const { data, error } = await supabase.functions.invoke("process-mercadopago-payment", {
    body: { orderId, token, formData },
  });
  if (error || data?.error) {
    let message = data?.error as string | undefined;
    if (!message && error && "context" in error) {
      try {
        message = (await (error.context as Response).json())?.error;
      } catch {
        // ignora
      }
    }
    throw new Error(message || "Não foi possível processar o pagamento.");
  }
  return data as PaymentResult;
}
