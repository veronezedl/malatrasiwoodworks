import { supabase } from "@/lib/supabase";

// Notificações push do admin (Web Push): o aparelho se inscreve com a chave
// pública VAPID e a inscrição fica em admin_push_subscriptions; a função
// admin-push envia cada notificação nova da central para esses aparelhos.

const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() ?? "";

export type PushState =
  | "unsupported" // navegador sem push (ou chave não configurada)
  | "ios-install" // iPhone/iPad fora do app instalado: precisa "Adicionar à Tela de Início"
  | "denied" // o usuário bloqueou as notificações do site
  | "off" // pode ativar
  | "on"; // este aparelho recebe

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
}

function supported() {
  return (
    VAPID_PUBLIC_KEY.length > 0 &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function registration() {
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  return reg;
}

async function saveSubscription(sub: PushSubscription) {
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error("O navegador não devolveu uma inscrição válida.");
  }
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Entre no painel para ativar as notificações.");
  const { error } = await supabase.from("admin_push_subscriptions").upsert(
    {
      user_id: data.user.id,
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
      user_agent: navigator.userAgent.slice(0, 300),
    },
    { onConflict: "endpoint" },
  );
  if (error) throw error;
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function getPushState(): Promise<PushState> {
  if (!supported()) return isIos() && !isStandalone() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  return (await currentSubscription()) ? "on" : "off";
}

// Ao abrir o painel: com a permissão já dada, garante a inscrição e a
// reenvia ao banco (a do navegador pode ter sido renovada). Não pede nada.
export async function syncPushSubscription(): Promise<PushState> {
  if (!supported() || Notification.permission !== "granted") return getPushState();
  try {
    const reg = await registration();
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(VAPID_PUBLIC_KEY),
      }));
    await saveSubscription(sub);
    return "on";
  } catch {
    return getPushState();
  }
}

// Botão "Ativar notificações": pede a permissão e inscreve este aparelho.
export async function enablePush(): Promise<PushState> {
  if (!supported()) return getPushState();
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const reg = await registration();
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(VAPID_PUBLIC_KEY),
    }));
  await saveSubscription(sub);
  return "on";
}

export async function disablePush(): Promise<PushState> {
  const sub = await currentSubscription();
  if (sub) {
    await supabase.from("admin_push_subscriptions").delete().eq("endpoint", sub.endpoint);
    await sub.unsubscribe().catch(() => false);
  }
  return getPushState();
}

export async function sendTestPush(): Promise<number> {
  const { data, error } = await supabase.functions.invoke("admin-push", { body: { test: true } });
  if (error) throw new Error("Não foi possível enviar o teste.");
  return (data?.sent as number | undefined) ?? 0;
}
