-- ─────────────────────────────────────────────────────────────────────────
-- 0025 · Botão flutuante de WhatsApp (configurado pelo admin)
--
--   site_settings · uma linha (id = 1):
--       whatsapp_enabled · mostra/esconde o botão no site
--       whatsapp_number  · número da loja, só dígitos com DDI (ex.: 5515991288556)
--       whatsapp_message · frase que já vem escrita na conversa do cliente
-- ─────────────────────────────────────────────────────────────────────────

create table if not exists public.site_settings (
  id integer primary key default 1 check (id = 1),
  whatsapp_enabled boolean not null default true,
  whatsapp_number text not null default '5515991288556',
  whatsapp_message text not null default 'Olá! Vim pelo site da Malatrasi WoodWorks e gostaria de mais informações.',
  updated_at timestamptz not null default now()
);

insert into public.site_settings (id) values (1) on conflict (id) do nothing;

drop trigger if exists site_settings_set_updated_at on public.site_settings;
create trigger site_settings_set_updated_at before update on public.site_settings
  for each row execute function public.set_updated_at();

alter table public.site_settings enable row level security;

-- Leitura pública (o site precisa do número); só admin altera.
drop policy if exists "site_settings_select_public" on public.site_settings;
create policy "site_settings_select_public" on public.site_settings
  for select using (true);
drop policy if exists "site_settings_write_admin" on public.site_settings;
create policy "site_settings_write_admin" on public.site_settings
  for all using (public.is_admin()) with check (public.is_admin());
