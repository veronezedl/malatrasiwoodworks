// Mesmo critério de supabase/functions/_shared/orderLinks.ts: link
// informado pelo admin ou, para códigos dos Correios, a página de
// rastreamento dos Correios.
export function trackingLink(code?: string | null, url?: string | null): string | null {
  if (url?.trim()) return url.trim();
  const clean = (code ?? "").replace(/\s/g, "").toUpperCase();
  if (/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(clean)) {
    return `https://rastreamento.correios.com.br/app/index.php?objetos=${clean}`;
  }
  return null;
}
