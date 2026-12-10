export type OrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded";

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Pendente",
  confirmed: "Confirmado",
  processing: "Em produção",
  shipped: "Enviado",
  delivered: "Entregue",
  cancelled: "Cancelado",
  refunded: "Estornado",
};

export const ORDER_STATUS_OPTIONS: OrderStatus[] = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
];

// Opções ao MUDAR o status de um pedido: "Estornado" fica de fora, porque o
// estorno é feito só pelo botão "Estornar pagamento" (devolve o dinheiro).
export const ORDER_STATUS_CHANGE_OPTIONS: OrderStatus[] = ORDER_STATUS_OPTIONS.filter(
  (s) => s !== "refunded",
);

// Pedido estornado ou cancelado fica encerrado (o banco trava mudanças).
export function isOrderClosed(status: OrderStatus): boolean {
  return status === "refunded" || status === "cancelled";
}

// Opções do seletor de status de um pedido: sem "Estornado", mas sempre com
// o status atual (para o seletor mostrar o valor certo em pedido encerrado).
export function orderStatusSelectOptions(current: OrderStatus): OrderStatus[] {
  return ORDER_STATUS_CHANGE_OPTIONS.includes(current)
    ? ORDER_STATUS_CHANGE_OPTIONS
    : [...ORDER_STATUS_CHANGE_OPTIONS, current];
}

export type PaymentMethod = "pix" | "dinheiro" | "a_combinar" | "mercadopago";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  a_combinar: "A combinar",
  mercadopago: "Mercado Pago",
};

export const PAYMENT_METHOD_OPTIONS: PaymentMethod[] = [
  "pix",
  "dinheiro",
  "a_combinar",
  "mercadopago",
];

export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: "Pendente",
  paid: "Pago",
  failed: "Falhou",
  refunded: "Estornado",
};

// "Estornado" não está na lista: o estorno é feito só pelo botão do pedido.
export const PAYMENT_STATUS_OPTIONS: PaymentStatus[] = ["pending", "paid", "failed"];

export interface DbCustomer {
  id: string;
  auth_user_id: string | null;
  // Nulos quando o registro é um "pré-cadastro" de checkout de convidado
  // ainda incompleto (ver GuestCheckoutForm/autosave) — um cliente
  // totalmente cadastrado sempre os tem preenchidos.
  full_name: string | null;
  email: string | null;
  phone: string | null;
  cpf_cnpj: string | null;
  address_line1: string | null;
  address_line2: string | null;
  address_number: string | null;
  neighborhood: string | null;
  postal_code: string | null;
  city: string | null;
  region: string | null;
  country_code: string;
  marketing_opt_in: boolean;
  avatar_url: string | null;
  invited_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PriceTier {
  min_qty: number;
  unit_price: number;
}

export interface DbProduct {
  id: string;
  slug: string;
  name: string;
  category_id: string;
  price: number;
  image_url: string;
  image_url_2: string | null;
  price_tiers: PriceTier[];
  width_cm: number | null;
  height_cm: number | null;
  weight_kg: number | null;
  // Ordem manual dentro da categoria (menor = aparece antes); ver AdminProductOrder.
  sort_order: number;
  description: string;
  wood_type: string | null;
  is_custom_order: boolean;
  active: boolean;
  featured: boolean;
  visible_in_store: boolean;
  created_at: string;
  updated_at: string;
}

export interface DbCategory {
  id: string;
  name: string;
  // Ordem manual (menor = aparece antes) nos filtros e agrupamentos da home
  // e do catálogo; ver AdminCategories.
  sort_order: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductWithCategory extends DbProduct {
  category: Pick<DbCategory, "name" | "sort_order"> | null;
}

export interface DbOrder {
  id: string;
  order_number: string;
  customer_id: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  subtotal: number;
  shipping_method_id: string | null;
  shipping_method_name: string | null;
  shipping_cost: number;
  total: number;
  // Desconto aplicado (Pix) e o desconto potencial calculado na criação.
  discount_amount?: number;
  pix_discount_percent?: number | null;
  pix_discount_amount?: number;
  // Estorno feito pelo admin
  refund_reason?: string | null;
  refund_note?: string | null;
  refund_amount?: number | null;
  refunded_at?: string | null;
  shipping_full_name: string;
  shipping_phone: string;
  shipping_address_line1: string;
  shipping_address_line2: string | null;
  shipping_address_number: string | null;
  shipping_neighborhood: string | null;
  shipping_postal_code: string;
  shipping_city: string;
  shipping_region: string | null;
  shipping_country_code: string;
  admin_notes: string | null;
  engraving_text: string | null;
  engraving_image_url: string | null;
  mp_preference_id: string | null;
  mp_payment_id: string | null;
  mp_status: string | null;
  // Chave do link público do pedido (e-mails, volta do Mercado Pago).
  public_token?: string;
  tracking_code?: string | null;
  tracking_url?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbOrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  combo_id: string | null;
  product_name: string;
  unit_price: number;
  quantity: number;
}

export interface DbOrderStatusEvent {
  id: string;
  order_id: string;
  status: OrderStatus;
  changed_by: string | null;
  notified_email: boolean;
  note?: string | null; // ex.: motivo do estorno, visível ao cliente
  created_at: string;
}

// Motivo de estorno (lista configurável em /admin/motivos-estorno)
export interface DbRefundReason {
  id: string;
  name: string;
  active: boolean;
  sort_order: number;
}

export interface OrderWithCustomer extends DbOrder {
  customer: Pick<DbCustomer, "full_name" | "email" | "phone">;
}

export type SupportRequestStatus = "open" | "in_progress" | "resolved";

export const SUPPORT_REQUEST_STATUS_LABELS: Record<SupportRequestStatus, string> = {
  open: "Aberta",
  in_progress: "Em andamento",
  resolved: "Resolvida",
};

export interface DbSupportRequest {
  id: string;
  customer_id: string;
  order_id: string | null;
  subject: string;
  message: string;
  status: SupportRequestStatus;
  created_at: string;
  updated_at: string;
}

export type QuoteStatus =
  | "novo"
  | "em_analise"
  | "orcamento_enviado"
  | "aprovado"
  | "recusado"
  | "convertido";

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  novo: "Novo",
  em_analise: "Em análise",
  orcamento_enviado: "Orçamento enviado",
  aprovado: "Aprovado",
  recusado: "Recusado",
  convertido: "Convertido em pedido",
};

export const QUOTE_STATUS_OPTIONS: QuoteStatus[] = [
  "novo",
  "em_analise",
  "orcamento_enviado",
  "aprovado",
  "recusado",
  "convertido",
];

export interface DbQuoteRequest {
  id: string;
  customer_id: string;
  description: string;
  wood_type: string | null;
  dimensions: string | null;
  reference_image_url: string | null;
  budget_hint: number | null;
  product_type: string | null;
  width_cm: number | null;
  length_cm: number | null;
  height_cm: number | null;
  handle_model_id: string | null;
  estimated_price: number | null;
  status: QuoteStatus;
  quoted_price: number | null;
  admin_notes: string | null;
  converted_order_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface QuoteWithCustomer extends DbQuoteRequest {
  customer: Pick<DbCustomer, "full_name" | "email" | "phone">;
  handle_model: Pick<DbHandleModel, "name"> | null;
}

export interface DbProductReview {
  id: string;
  customer_id: string;
  customer_name: string;
  customer_city: string | null;
  customer_country: string | null;
  product_id: string;
  order_id: string;
  rating: number;
  comment: string | null;
  created_at: string;
}

export interface PublicReview extends DbProductReview {
  product: { slug: string; name: string; image_url: string } | null;
}

export interface DbShippingMethod {
  id: string;
  name: string;
  min_days: number;
  max_days: number;
  price: number;
  // 'fixed' usa price; 'weight' calcula pelo peso do carrinho x valor/kg do estado.
  pricing_type: "fixed" | "weight";
  active: boolean;
  visible_in_store: boolean;
  created_at: string;
  updated_at: string;
}

export interface DbShippingRate {
  uf: string;
  price_per_kg: number;
  updated_at: string;
}

export interface DbHandleModel {
  id: string;
  name: string;
  price_surcharge: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DbGalleryPhoto {
  id: string;
  image_url: string;
  caption: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DbAddon {
  id: string;
  name: string;
  price: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DbCombo {
  id: string;
  name: string;
  description: string;
  image_url: string | null;
  price: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DbComboItem {
  id: string;
  combo_id: string;
  product_id: string;
  quantity: number;
}

export interface ComboWithItems extends DbCombo {
  items: (DbComboItem & {
    product: { name: string; price: number; weight_kg: number | null } | null;
  })[];
}

export interface DbHeroBanner {
  id: string;
  image_url: string;
  sort_order: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DbHeroSettings {
  id: number;
  interval_seconds: number;
  opacity: number;
  updated_at: string;
}
