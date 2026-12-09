-- ─────────────────────────────────────────────────────────────────────────
-- 0020 · Notificações push do admin (celular e computador)
--
-- O aviso em tempo real da central (0018) só aparece com o painel aberto e
-- em primeiro plano. No Android, com a tela apagada ou o Chrome em segundo
-- plano, nada chega. Com o push (Web Push), cada notificação nova da
-- central também vai para os aparelhos em que o admin ativou os avisos,
-- mesmo com o navegador fechado.
--
--   admin_push_subscriptions · um registro por aparelho/navegador ativado
--   admin_notifications.pushed_at · garante um push só por notificação
--   gatilho → função admin-push (pg_net), que envia para os aparelhos
-- ─────────────────────────────────────────────────────────────────────────

create table if not exists public.admin_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

alter table public.admin_push_subscriptions enable row level security;

-- Cada admin cuida só dos próprios aparelhos; o envio usa a service role.
drop policy if exists "admin_push_select" on public.admin_push_subscriptions;
create policy "admin_push_select" on public.admin_push_subscriptions
  for select using (public.is_admin() and user_id = auth.uid());
drop policy if exists "admin_push_insert" on public.admin_push_subscriptions;
create policy "admin_push_insert" on public.admin_push_subscriptions
  for insert with check (public.is_admin() and user_id = auth.uid());
drop policy if exists "admin_push_update" on public.admin_push_subscriptions;
create policy "admin_push_update" on public.admin_push_subscriptions
  for update using (public.is_admin() and user_id = auth.uid())
  with check (public.is_admin() and user_id = auth.uid());
drop policy if exists "admin_push_delete" on public.admin_push_subscriptions;
create policy "admin_push_delete" on public.admin_push_subscriptions
  for delete using (public.is_admin() and user_id = auth.uid());

alter table public.admin_notifications add column if not exists pushed_at timestamptz;

create extension if not exists pg_net with schema extensions;

-- Avisa a função admin-push de cada notificação nova. Só manda o id: a
-- função lê a notificação no banco e marca pushed_at antes de enviar, então
-- ninguém consegue usar a função para mandar outro texto nem repetir avisos.
create or replace function public.tg_admin_notifications_push()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := 'https://xvkciqwxjvcimkxhripp.supabase.co/functions/v1/admin-push',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := jsonb_build_object('id', new.id)
  );
  return new;
exception when others then
  -- o push nunca pode impedir a notificação (nem o pedido) de ser salvo
  raise warning 'admin push falhou: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists admin_notifications_push on public.admin_notifications;
create trigger admin_notifications_push
  after insert on public.admin_notifications
  for each row execute function public.tg_admin_notifications_push();
