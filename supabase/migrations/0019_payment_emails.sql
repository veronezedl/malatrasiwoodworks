-- E-mails de pagamento pendente (Mercado Pago):
--   "Pagamento não aprovado" 30 min depois de uma recusa e
--   "Seu pedido está esperando o pagamento" 24 h depois de criado.
-- Enviados pela função order-payment-reminders, chamada a cada 15 min pelo
-- pg_cron. As colunas garantem um e-mail de cada tipo por pedido.

alter table public.orders
  add column if not exists payment_failed_at timestamptz,
  add column if not exists payment_failed_email_at timestamptz,
  add column if not exists payment_reminder_email_at timestamptz;

create index if not exists orders_pending_payment_idx
  on public.orders (created_at)
  where status = 'pending' and payment_method = 'mercadopago';

-- Agendamento (a função é pública e idempotente: só envia o que já venceu).
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'order-payment-reminders',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://xvkciqwxjvcimkxhripp.supabase.co/functions/v1/order-payment-reminders',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  );
  $$
);
