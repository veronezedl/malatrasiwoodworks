-- ─────────────────────────────────────────────────────────────────────────
-- 0024 · Estorno pelo painel (mesmo comportamento da R4 Games)
--
--   · motivos de estorno configuráveis no admin (refund_reasons)
--   · dados do estorno no pedido (motivo, observação, valor, data, quem fez)
--   · observação na linha do tempo do pedido (order_status_events.note)
--   · pedido estornado ou cancelado fica encerrado: o banco trava mudanças
--     (única exceção: cancelado que recebeu pagamento atrasado pode ser
--     estornado)
--
-- Rodar DEPOIS da 0023.
-- ─────────────────────────────────────────────────────────────────────────

-- 1) motivos de estorno, configuráveis no admin
create table if not exists public.refund_reasons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.refund_reasons enable row level security;
drop policy if exists refund_reasons_admin on public.refund_reasons;
create policy refund_reasons_admin on public.refund_reasons
  for all using (public.is_admin()) with check (public.is_admin());

insert into public.refund_reasons (name, sort_order)
select v.name, v.ord from (values
  ('Desistência do cliente', 1),
  ('Produto com defeito', 2),
  ('Prazo de produção não atendido', 3),
  ('Pedido duplicado', 4),
  ('Erro no valor ou no frete', 5),
  ('Atraso na entrega', 6),
  ('Outro', 99)
) as v(name, ord)
where not exists (select 1 from public.refund_reasons);

-- 2) dados do estorno no pedido
alter table public.orders
  add column if not exists refund_reason_id uuid references public.refund_reasons (id) on delete set null,
  add column if not exists refund_reason text,   -- nome do motivo no momento do estorno
  add column if not exists refund_note text,     -- observação do admin
  add column if not exists refund_amount numeric(10, 2),
  add column if not exists refunded_at timestamptz,
  add column if not exists refunded_by uuid references auth.users (id) on delete set null;

-- 3) observação na linha do tempo (o cliente vê o motivo do estorno)
alter table public.order_status_events add column if not exists note text;

-- 4) pedido encerrado (estornado ou cancelado) fica travado
create or replace function public.lock_closed_orders()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if old.status = 'refunded' then
    -- um aviso atrasado do Mercado Pago não pode reabrir o pedido
    new.payment_status := old.payment_status;
    if new.status is distinct from old.status then
      raise exception 'Pedido % está estornado e não pode mais ser alterado.', old.order_number;
    end if;
  elsif old.status = 'cancelled' then
    if new.status is distinct from old.status and new.status <> 'refunded' then
      raise exception 'Pedido % está cancelado e não pode mais ser alterado.', old.order_number;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_zz_lock_closed on public.orders;
create trigger orders_zz_lock_closed
  before update on public.orders
  for each row execute function public.lock_closed_orders();
