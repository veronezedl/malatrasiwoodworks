// Supabase Edge Function: admin-push
//
// Envia as notificações da central do admin como push (Web Push) para os
// aparelhos em que algum admin ativou os avisos — chega mesmo com o
// navegador fechado ou a tela do celular apagada.
//
//   { id }    chamado pelo gatilho de admin_notifications (migração 0020).
//             Lê a notificação no banco e marca pushed_at antes de enviar:
//             cada notificação vai uma vez só e o texto nunca vem de fora.
//   { test }  "Enviar teste" do painel: só para admin logado, só para os
//             aparelhos dele.
//
// Precisa do secret VAPID_KEYS (par de chaves VAPID em JWK, JSON). A chave
// pública correspondente fica no site em VITE_VAPID_PUBLIC_KEY.

import { createClient } from "jsr:@supabase/supabase-js@2";
import * as webpush from "jsr:@negrel/webpush@0.5.0";
import { corsHeaders } from "../_shared/cors.ts";
import { identifyCaller } from "../_shared/caller.ts";

const CONTACT = "mailto:contato@malatrasiwoodworks.com.br";
// Notificação velha (ex.: função fora do ar na hora) não vira push atrasado.
const MAX_AGE_MS = 10 * 60 * 1000;

interface SubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface PushPayload {
  title: string;
  body: string | null;
  link: string | null;
  tag: string;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

let appServerPromise: Promise<webpush.ApplicationServer> | null = null;
function appServer() {
  if (!appServerPromise) {
    const raw = Deno.env.get("VAPID_KEYS");
    if (!raw) throw new Error("VAPID_KEYS não configurado.");
    appServerPromise = webpush
      .importVapidKeys(JSON.parse(raw), { extractable: false })
      .then((vapidKeys) => webpush.ApplicationServer.new({ contactInformation: CONTACT, vapidKeys }));
  }
  return appServerPromise;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let body: { id?: string; test?: boolean };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corpo inválido." }, 400);
  }

  let payload: PushPayload;
  let subsQuery = supabase.from("admin_push_subscriptions").select("id, endpoint, p256dh, auth");

  if (body.test) {
    const caller = await identifyCaller(supabase, req);
    if (caller.kind !== "user" || !caller.isAdmin) return json({ error: "Só para admin." }, 403);
    subsQuery = subsQuery.eq("user_id", caller.userId);
    payload = {
      title: "Notificações ativas",
      body: "Este aparelho vai receber os avisos de pedidos, pagamentos e mensagens da loja.",
      link: "/admin",
      tag: `test-${Date.now()}`,
    };
  } else {
    if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) {
      return json({ error: "id inválido." }, 400);
    }
    // Reserva a notificação: só segue quem marcar pushed_at primeiro.
    const { data: n, error } = await supabase
      .from("admin_notifications")
      .update({ pushed_at: new Date().toISOString() })
      .eq("id", body.id)
      .is("pushed_at", null)
      .select("id, title, body, link, created_at")
      .maybeSingle();
    if (error) return json({ error: error.message }, 500);
    if (!n) return json({ sent: 0, skipped: "já enviada ou inexistente" });
    if (Date.now() - new Date(n.created_at).getTime() > MAX_AGE_MS) {
      return json({ sent: 0, skipped: "antiga" });
    }
    payload = { title: n.title, body: n.body, link: n.link, tag: n.id };
  }

  const { data: subs, error: subsError } = await subsQuery;
  if (subsError) return json({ error: subsError.message }, 500);
  if (!subs?.length) return json({ sent: 0, devices: 0 });

  let server: webpush.ApplicationServer;
  try {
    server = await appServer();
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "VAPID inválido." }, 500);
  }

  const message = JSON.stringify(payload);
  const gone: string[] = [];
  const delivered: string[] = [];
  const failures: string[] = [];

  await Promise.all(
    (subs as SubscriptionRow[]).map(async (s) => {
      try {
        await server
          .subscribe({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } })
          .pushTextMessage(message, { urgency: webpush.Urgency.High, ttl: 24 * 60 * 60 });
        delivered.push(s.id);
      } catch (err) {
        const status = err instanceof webpush.PushMessageError ? err.response.status : 0;
        // Aparelho desativou/desinstalou: tira da lista.
        if (status === 404 || status === 410) gone.push(s.id);
        else failures.push(`${status || "erro"}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }),
  );

  if (gone.length) await supabase.from("admin_push_subscriptions").delete().in("id", gone);
  if (delivered.length) {
    await supabase
      .from("admin_push_subscriptions")
      .update({ last_used_at: new Date().toISOString() })
      .in("id", delivered);
  }
  if (failures.length) console.error("admin-push falhas:", failures);

  return json({ sent: delivered.length, removed: gone.length, failed: failures.length });
});
