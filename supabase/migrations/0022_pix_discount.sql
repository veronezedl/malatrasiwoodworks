-- ─────────────────────────────────────────────────────────────────────────
-- 0022 · Desconto para pagamento no Pix (configurado pelo admin)
--
--   payment_settings · uma linha (id = 1) com a regra do desconto:
--       ligado/desligado, percentual e sobre o que ele incide
--       (produtos em promoção, kits, adicionais, frete)
--   orders.pix_discount_percent / pix_discount_amount · desconto "potencial"
--       calculado pelo servidor na criação do pedido, com a regra do momento
--   orders.discount_amount · desconto aplicado de fato (só quando o cliente
--       escolhe pagar no Pix); o total do pedido já vem com ele abatido
-- ─────────────────────────────────────────────────────────────────────────

create table if not exists public.payment_settings (
  id integer primary key default 1 check (id = 1),
  pix_discount_enabled boolean not null default false,
  pix_discount_percent numeric(5, 2) not null default 0
    check (pix_discount_percent >= 0 and pix_discount_percent <= 100),
  -- Sobre o que o percentual incide. Produtos "normais" (preço de tabela)
  -- sempre entram; os demais o admin escolhe.
  pix_apply_to_promo_products boolean not null default true,
  pix_apply_to_combos boolean not null default true,
  pix_apply_to_addons boolean not null default true,
  pix_apply_to_shipping boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.payment_settings (id) values (1) on conflict (id) do nothing;

drop trigger if exists payment_settings_set_updated_at on public.payment_settings;
create trigger payment_settings_set_updated_at before update on public.payment_settings
  for each row execute function public.set_updated_at();

alter table public.payment_settings enable row level security;

-- Leitura pública (o site mostra "X% de desconto no Pix"); só admin altera.
drop policy if exists "payment_settings_select_public" on public.payment_settings;
create policy "payment_settings_select_public" on public.payment_settings
  for select using (true);
drop policy if exists "payment_settings_write_admin" on public.payment_settings;
create policy "payment_settings_write_admin" on public.payment_settings
  for all using (public.is_admin()) with check (public.is_admin());

alter table public.orders
  add column if not exists pix_discount_percent numeric(5, 2),
  add column if not exists pix_discount_amount numeric(10, 2) not null default 0,
  add column if not exists discount_amount numeric(10, 2) not null default 0;
