-- Rastreio da entrega e link público do pedido.
--
-- public_token: chave secreta de cada pedido, usada no botão "Acompanhar
-- pedido" dos e-mails e na volta do Mercado Pago (ver order-public-status).
-- Quem tem o link vê o pedido sem precisar de conta; sem ele, ninguém abre
-- o pedido de outra pessoa só adivinhando o id. Pedidos existentes ganham a
-- chave na hora (default).
alter table public.orders
  add column if not exists public_token uuid not null default gen_random_uuid();

-- Preenchidos pelo admin ao marcar o pedido como "Enviado"; aparecem no
-- e-mail e nas telas do pedido. tracking_url é opcional (transportadora que
-- não seja os Correios, ou link direto).
alter table public.orders
  add column if not exists tracking_code text,
  add column if not exists tracking_url text;
