// Supabase Edge Function: claim-guest-customer
//
// Liga à conta do cliente (e-mail já confirmado) as compras feitas sem
// login com o mesmo e-mail. Chamada ao entrar na conta (uma vez por login),
// ao ativar a conta e ao definir a senha.
//   · Conta sem ficha de cliente: adota a ficha sem conta do pedido mais
//     recente (claimed: true).
//   · Em todos os casos: move para a ficha da conta os pedidos, orçamentos
//     e mensagens das demais fichas sem conta com o mesmo e-mail.
//
// Feito aqui (service role) e não por RLS: um UPDATE "email = ..." direto
// ligaria várias fichas duplicadas à mesma conta e quebraria as buscas por
// auth_user_id no resto do site.
//
// Variáveis de ambiente: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (automáticas).

import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    const token = authHeader?.replace("Bearer ", "");
    if (!token) {
      return new Response(JSON.stringify({ error: "Não autenticado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (userError || !userData.user || !userData.user.email) {
      return new Response(JSON.stringify({ error: "Não autenticado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Só vincula compras de convidado a quem já provou ser dono do e-mail
    // (link de ativação ou convite) — senão bastaria criar conta com o
    // e-mail de outra pessoa para ver os pedidos e o endereço dela.
    if (!userData.user.email_confirmed_at) {
      return new Response(JSON.stringify({ claimed: false }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Todas as fichas sem conta com o mesmo e-mail (compras feitas sem
    // login, rascunhos do checkout). O "_" é comum em e-mail e é curinga no
    // ilike: escapa antes de comparar sem diferenciar maiúsculas.
    const email = userData.user.email.trim();
    const pattern = email.replace(/[\\%_]/g, (c) => `\\${c}`);
    const { data: guests, error: guestsError } = await supabase
      .from("customers")
      .select("id, created_at")
      .ilike("email", pattern)
      .is("auth_user_id", null)
      .order("created_at", { ascending: false })
      .limit(50);
    if (guestsError) throw guestsError;
    if (!guests || guests.length === 0) return json({ claimed: false, movedOrders: 0 });

    const guestIds = guests.map((g) => g.id as string);
    const { data: guestOrders } = await supabase
      .from("orders")
      .select("customer_id, created_at")
      .in("customer_id", guestIds)
      .order("created_at", { ascending: false });

    // Ficha que já é da conta, se houver.
    const { data: mine } = await supabase
      .from("customers")
      .select("id")
      .eq("auth_user_id", userData.user.id)
      .maybeSingle();

    let targetId = mine?.id as string | undefined;
    let claimed = false;
    if (!targetId) {
      // Sem ficha ainda: adota a ficha do pedido mais recente (ou o
      // rascunho mais novo, se não houver pedido).
      targetId = (guestOrders?.[0]?.customer_id as string | undefined) ?? guestIds[0];
      const { error: linkError } = await supabase
        .from("customers")
        .update({ auth_user_id: userData.user.id })
        .eq("id", targetId)
        .is("auth_user_id", null);
      if (linkError) throw linkError;
      claimed = true;
    }

    // Traz para a ficha da conta os pedidos, orçamentos e mensagens das
    // outras fichas sem conta com o mesmo e-mail.
    const others = guestIds.filter((id) => id !== targetId);
    let movedOrders = 0;
    if (others.length > 0) {
      const { data: moved, error: moveError } = await supabase
        .from("orders")
        .update({ customer_id: targetId })
        .in("customer_id", others)
        .select("id");
      if (moveError) throw moveError;
      movedOrders = moved?.length ?? 0;
      await supabase.from("quote_requests").update({ customer_id: targetId }).in("customer_id", others);
      await supabase.from("support_requests").update({ customer_id: targetId }).in("customer_id", others);
    }

    const { data: customer } = await supabase
      .from("customers")
      .select()
      .eq("id", targetId)
      .single();

    return json({ claimed, movedOrders, customer });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Erro desconhecido" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
