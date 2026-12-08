-- ─────────────────────────────────────────────────────────────────────────
-- 0018 · Central de notificações do admin (tempo real)
--
-- Cada acontecimento importante da loja vira uma linha em
-- admin_notifications, gravada por gatilhos no próprio banco — assim nada
-- depende do site estar aberto nem de qual tela/função criou o registro:
--   · pedido novo, pagamento aprovado/recusado (inclui o webhook do MP)
--   · pedido de orçamento, mensagem de suporte, avaliação de produto
--   · cliente que criou/ativou a conta
-- O painel admin escuta a tabela pelo Realtime e mostra na hora.
-- Ações feitas pelo próprio admin no painel não geram aviso.
-- ─────────────────────────────────────────────────────────────────────────

create table if not exists public.admin_notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null,          -- order_new, payment_paid, payment_failed, quote_new, support_new, review_new, customer_new
  title text not null,
  body text,
  link text,                   -- rota do painel, ex: /admin/pedidos/<id>
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists admin_notifications_created_at_idx
  on public.admin_notifications (created_at desc);
create index if not exists admin_notifications_unread_idx
  on public.admin_notifications (created_at desc) where read_at is null;

alter table public.admin_notifications enable row level security;

-- Só admin lê, marca como lida e apaga. Ninguém insere pelo site: só os
-- gatilhos abaixo (security definer).
drop policy if exists "admin_notifications_select" on public.admin_notifications;
create policy "admin_notifications_select" on public.admin_notifications
  for select using (public.is_admin());
drop policy if exists "admin_notifications_update" on public.admin_notifications;
create policy "admin_notifications_update" on public.admin_notifications
  for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin_notifications_delete" on public.admin_notifications;
create policy "admin_notifications_delete" on public.admin_notifications
  for delete using (public.is_admin());

-- Realtime: o painel recebe cada notificação nova na hora.
do $$
begin
  alter publication supabase_realtime add table public.admin_notifications;
exception when duplicate_object then null;
end $$;

-- ─── Helpers ──────────────────────────────────────────────────────────────
create or replace function public.format_brl(_value numeric)
returns text language sql immutable as $$
  select 'R$ ' || translate(to_char(coalesce(_value, 0), 'FM999,999,990.00'), ',.', '.,');
$$;

-- Grava a notificação sem nunca atrapalhar a operação que a disparou
-- (um erro aqui não pode impedir um pedido de ser salvo).
create or replace function public.notify_admin(_kind text, _title text, _body text, _link text)
returns void language plpgsql security definer set search_path = public as $$
begin
  -- o próprio admin agindo no painel não precisa ser avisado
  if public.is_admin() then return; end if;
  insert into public.admin_notifications (kind, title, body, link)
  values (_kind, _title, nullif(_body, ''), _link);
  -- guarda só os últimos 90 dias
  delete from public.admin_notifications where created_at < now() - interval '90 days';
exception when others then
  raise warning 'notify_admin falhou: %', sqlerrm;
end;
$$;

revoke execute on function public.notify_admin(text, text, text, text) from public, anon, authenticated;

create or replace function public.customer_label(_customer_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(full_name, ''), email, 'Cliente') from public.customers where id = _customer_id;
$$;

revoke execute on function public.customer_label(uuid) from public, anon, authenticated;

-- ─── Pedidos ────────────────────────────────────────────────────────────
create or replace function public.tg_orders_admin_notification()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_admin(
      'order_new',
      'Novo pedido ' || new.order_number,
      new.shipping_full_name || ' · ' || public.format_brl(new.total)
        || case when new.payment_method = 'mercadopago' and new.payment_status = 'pending'
                then ' · aguardando pagamento' else '' end,
      '/admin/pedidos/' || new.id
    );
  elsif new.payment_status is distinct from old.payment_status then
    if new.payment_status = 'paid' then
      perform public.notify_admin(
        'payment_paid',
        'Pagamento aprovado · ' || new.order_number,
        new.shipping_full_name || ' · ' || public.format_brl(new.total),
        '/admin/pedidos/' || new.id
      );
    elsif new.payment_status = 'failed' then
      perform public.notify_admin(
        'payment_failed',
        'Pagamento recusado · ' || new.order_number,
        new.shipping_full_name || ' · ' || public.format_brl(new.total),
        '/admin/pedidos/' || new.id
      );
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_admin_notification on public.orders;
create trigger orders_admin_notification
  after insert or update of payment_status on public.orders
  for each row execute function public.tg_orders_admin_notification();

-- ─── Orçamentos ─────────────────────────────────────────────────────────
create or replace function public.tg_quotes_admin_notification()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_admin(
    'quote_new',
    'Novo pedido de orçamento',
    public.customer_label(new.customer_id) || ' · ' || left(new.description, 120),
    '/admin/orcamentos'
  );
  return new;
end;
$$;

drop trigger if exists quote_requests_admin_notification on public.quote_requests;
create trigger quote_requests_admin_notification
  after insert on public.quote_requests
  for each row execute function public.tg_quotes_admin_notification();

-- ─── Suporte ────────────────────────────────────────────────────────────
create or replace function public.tg_support_admin_notification()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_admin(
    'support_new',
    'Nova mensagem: ' || left(new.subject, 80),
    public.customer_label(new.customer_id) || ' · ' || left(new.message, 120),
    case when new.order_id is not null then '/admin/pedidos/' || new.order_id else '/admin/clientes' end
  );
  return new;
end;
$$;

drop trigger if exists support_requests_admin_notification on public.support_requests;
create trigger support_requests_admin_notification
  after insert on public.support_requests
  for each row execute function public.tg_support_admin_notification();

-- ─── Avaliações ─────────────────────────────────────────────────────────
create or replace function public.tg_reviews_admin_notification()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_product text;
begin
  select name into v_product from public.products where id = new.product_id;
  perform public.notify_admin(
    'review_new',
    'Nova avaliação ' || repeat('★', new.rating) || repeat('☆', 5 - new.rating),
    coalesce(nullif(new.customer_name, ''), 'Cliente') || ' · ' || coalesce(v_product, 'produto')
      || coalesce(' · “' || left(new.comment, 100) || '”', ''),
    '/admin/pedidos/' || new.order_id
  );
  return new;
end;
$$;

drop trigger if exists product_reviews_admin_notification on public.product_reviews;
create trigger product_reviews_admin_notification
  after insert on public.product_reviews
  for each row execute function public.tg_reviews_admin_notification();

-- ─── Clientes (conta criada/ativada) ─────────────────────────────────────
-- O checkout sem conta cria fichas sem login (rascunho); só avisa quando a
-- ficha ganha uma conta de acesso.
create or replace function public.tg_customers_admin_notification()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.auth_user_id is not null
     and (tg_op = 'INSERT' or old.auth_user_id is null) then
    perform public.notify_admin(
      'customer_new',
      'Novo cliente cadastrado',
      coalesce(nullif(new.full_name, ''), new.email, 'Cliente')
        || coalesce(' · ' || nullif(new.city, '') || coalesce('/' || nullif(new.region, ''), ''), ''),
      '/admin/clientes'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists customers_admin_notification on public.customers;
create trigger customers_admin_notification
  after insert or update of auth_user_id on public.customers
  for each row execute function public.tg_customers_admin_notification();
