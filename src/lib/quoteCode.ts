// Código curto do orçamento, derivado do id (ex.: ORC-3F9A1C). Só para
// exibição — aparece no e-mail e na conta do cliente, como o MWW-xxxxx dos
// pedidos. A mesma regra existe em supabase/functions/notify-new-quote.
export function quoteCode(id: string): string {
  return `ORC-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}
