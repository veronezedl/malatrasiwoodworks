-- ─────────────────────────────────────────────────────────────────────────
-- 0023 · Estorno: novo valor "refunded" no status do pagamento
--
-- Precisa rodar SOZINHO (uma execução), antes da 0024: o Postgres não deixa
-- usar um valor de enum na mesma transação em que ele foi criado.
-- (O status do pedido, order_status, já tinha "refunded".)
-- ─────────────────────────────────────────────────────────────────────────

alter type public.payment_status add value if not exists 'refunded';
