-- ─────────────────────────────────────────────────────────────────────────
-- 0021 · Cliente edita o orçamento enquanto o status é "Novo"
--
-- Até agora só o admin atualizava quote_requests. Agora o dono do orçamento
-- (cliente com conta) pode corrigir os dados do pedido — descrição, madeira,
-- medidas, modelo de alça e imagem — mas só enquanto o status for "novo".
-- Quando o admin muda o status (em análise, orçamento enviado...), o pedido
-- fica travado para o cliente.
--
--   · policy de UPDATE do dono, restrita a status = 'novo'
--   · gatilho que impede o cliente de mexer em status, preço, notas do admin,
--     dono ou pedido vinculado (só admin altera esses campos)
--   · aviso ao admin quando o cliente altera o orçamento
-- ─────────────────────────────────────────────────────────────────────────

drop policy if exists "quote_requests_update_own_novo" on public.quote_requests;
create policy "quote_requests_update_own_novo" on public.quote_requests
  for update
  using (
    status = 'novo'
    and customer_id in (select id from public.customers where auth_user_id = auth.uid())
  )
  with check (
    status = 'novo'
    and customer_id in (select id from public.customers where auth_user_id = auth.uid())
  );

-- Trava os campos que só o admin pode mexer.
create or replace function public.tg_quotes_customer_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() or auth.uid() is null then
    return new; -- admin, service role e gatilhos internos seguem livres
  end if;
  if new.status is distinct from old.status
     or new.quoted_price is distinct from old.quoted_price
     or new.admin_notes is distinct from old.admin_notes
     or new.customer_id is distinct from old.customer_id
     or new.converted_order_id is distinct from old.converted_order_id then
    raise exception 'Você só pode alterar os dados do pedido de orçamento.';
  end if;
  return new;
end;
$$;

drop trigger if exists quote_requests_customer_guard on public.quote_requests;
create trigger quote_requests_customer_guard
  before update on public.quote_requests
  for each row execute function public.tg_quotes_customer_guard();

-- Avisa o admin quando o cliente altera o pedido (notify_admin ignora o
-- próprio admin agindo no painel).
create or replace function public.tg_quotes_updated_admin_notification()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.description is distinct from old.description
     or new.wood_type is distinct from old.wood_type
     or new.dimensions is distinct from old.dimensions
     or new.reference_image_url is distinct from old.reference_image_url
     or new.product_type is distinct from old.product_type
     or new.width_cm is distinct from old.width_cm
     or new.length_cm is distinct from old.length_cm
     or new.height_cm is distinct from old.height_cm
     or new.handle_model_id is distinct from old.handle_model_id then
    perform public.notify_admin(
      'quote_updated',
      'Orçamento alterado pelo cliente',
      public.customer_label(new.customer_id) || ' · ' || left(new.description, 120),
      '/admin/orcamentos'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists quote_requests_updated_admin_notification on public.quote_requests;
create trigger quote_requests_updated_admin_notification
  after update on public.quote_requests
  for each row execute function public.tg_quotes_updated_admin_notification();
