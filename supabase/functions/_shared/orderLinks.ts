// Links usados nos e-mails do pedido.

// Página pública do pedido (/pedido): abre sem login, protegida pela chave
// secreta do pedido (orders.public_token, ver order-public-status).
export function publicOrderUrl(
  siteUrl: string,
  order: { id: string; public_token?: string | null },
): string | null {
  if (!order.public_token) return null;
  return `${siteUrl.replace(/\/$/, "")}/pedido?order=${order.id}&t=${order.public_token}`;
}

// Link de rastreio: o informado pelo admin ou, para códigos dos Correios
// (ex.: AB123456789BR), a página de rastreamento dos Correios.
export function trackingLink(code?: string | null, url?: string | null): string | null {
  if (url?.trim()) return url.trim();
  const clean = (code ?? "").replace(/\s/g, "").toUpperCase();
  if (/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(clean)) {
    return `https://rastreamento.correios.com.br/app/index.php?objetos=${clean}`;
  }
  return null;
}
