import * as React from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  BellRing,
  CheckCheck,
  CircleDollarSign,
  CircleX,
  MessageSquare,
  Ruler,
  ShoppingBag,
  Star,
  UserPlus,
  Volume2,
  VolumeX,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  countUnreadAdminNotifications,
  listAdminNotifications,
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
  type AdminNotification,
} from "@/lib/api/adminNotifications";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

const SOUND_KEY = "mww-admin-notification-sound";
const LIST_LIMIT = 40;

// Toque curto (dois tons) gerado no navegador — sem arquivo de áudio.
function playChime() {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.16;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.32);
    });
    setTimeout(() => ctx.close(), 900);
  } catch {
    // navegador sem áudio liberado: só não toca
  }
}

function browserNotificationsSupported() {
  return typeof window !== "undefined" && "Notification" in window;
}

// Estado da central: lista, não lidas e a inscrição Realtime. Deve ser
// usado uma única vez (no AdminLayout) — dois subscribe() no mesmo canal
// derrubam o app.
export function useAdminNotifications() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [items, setItems] = React.useState<AdminNotification[]>([]);
  const [unread, setUnread] = React.useState(0);
  const [loaded, setLoaded] = React.useState(false);
  const [soundOn, setSoundOn] = React.useState(
    () => typeof window === "undefined" || window.localStorage.getItem(SOUND_KEY) !== "off",
  );
  const [permission, setPermission] = React.useState<NotificationPermission | "unsupported">(() =>
    browserNotificationsSupported() ? Notification.permission : "unsupported",
  );

  const soundRef = React.useRef(soundOn);
  soundRef.current = soundOn;
  const navigateRef = React.useRef(navigate);
  navigateRef.current = navigate;
  const toastRef = React.useRef(showToast);
  toastRef.current = showToast;

  const load = React.useCallback(async () => {
    try {
      const [list, count] = await Promise.all([
        listAdminNotifications(LIST_LIMIT),
        countUnreadAdminNotifications(),
      ]);
      setItems(list);
      setUnread(count);
    } catch {
      // tabela ainda não criada ou sem conexão: a central fica vazia
    } finally {
      setLoaded(true);
    }
  }, []);

  React.useEffect(() => {
    load();

    function alertNew(n: AdminNotification) {
      toastRef.current(n.title, n.body ?? undefined);
      if (soundRef.current) playChime();
      // Aviso do sistema quando o painel está em outra aba/janela.
      if (browserNotificationsSupported() && Notification.permission === "granted" && document.hidden) {
        try {
          const notification = new Notification(n.title, {
            body: n.body ?? undefined,
            icon: "/icon-192.png",
            tag: n.id,
          });
          notification.onclick = () => {
            window.focus();
            if (n.link) navigateRef.current(n.link);
            markAdminNotificationRead(n.id);
            notification.close();
          };
        } catch {
          // alguns navegadores móveis só permitem via service worker
        }
      }
    }

    const channel = supabase
      .channel("admin-notifications")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "admin_notifications" },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const n = payload.new as AdminNotification;
            setItems((prev) =>
              prev.some((p) => p.id === n.id) ? prev : [n, ...prev].slice(0, LIST_LIMIT),
            );
            setUnread((u) => u + 1);
            alertNew(n);
          } else {
            // lida/apagada em outro aparelho: sincroniza
            load();
          }
        },
      )
      .subscribe();

    function onFocus() {
      load();
    }
    window.addEventListener("focus", onFocus);
    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const markRead = React.useCallback((id: string) => {
    setItems((prev) =>
      prev.map((n) => (n.id === id && !n.read_at ? { ...n, read_at: new Date().toISOString() } : n)),
    );
    setUnread((u) => Math.max(0, u - 1));
    markAdminNotificationRead(id);
  }, []);

  const markAllRead = React.useCallback(async () => {
    const now = new Date().toISOString();
    setItems((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: now })));
    setUnread(0);
    await markAllAdminNotificationsRead();
  }, []);

  const toggleSound = React.useCallback(() => {
    setSoundOn((on) => {
      const next = !on;
      window.localStorage.setItem(SOUND_KEY, next ? "on" : "off");
      if (next) playChime();
      return next;
    });
  }, []);

  const requestBrowserAlerts = React.useCallback(async () => {
    if (!browserNotificationsSupported()) return;
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === "granted") {
      new Notification("Alertas ativados", {
        body: "Você vai receber os avisos da loja mesmo com o painel em outra aba.",
        icon: "/icon-192.png",
      });
    }
  }, []);

  return {
    items,
    unread,
    loaded,
    soundOn,
    permission,
    markRead,
    markAllRead,
    toggleSound,
    requestBrowserAlerts,
  };
}

export type AdminNotificationCenter = ReturnType<typeof useAdminNotifications>;

const KIND_STYLE: Record<string, { icon: React.ElementType; className: string }> = {
  order_new: { icon: ShoppingBag, className: "bg-primary/10 text-primary" },
  payment_paid: { icon: CircleDollarSign, className: "bg-success/15 text-success" },
  payment_failed: { icon: CircleX, className: "bg-accent/15 text-accent" },
  quote_new: { icon: Ruler, className: "bg-amber-100 text-amber-700" },
  support_new: { icon: MessageSquare, className: "bg-sky-100 text-sky-700" },
  review_new: { icon: Star, className: "bg-amber-100 text-amber-600" },
  customer_new: { icon: UserPlus, className: "bg-violet-100 text-violet-700" },
};

function timeAgo(iso: string) {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const min = Math.floor(diff / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  if (d === 1) return "ontem";
  if (d < 7) return `há ${d} dias`;
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

// Re-renderiza a cada minuto para o "há X min" andar sozinho.
function useMinuteTick(active: boolean) {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setTick((t) => t + 1), 60000);
    return () => clearInterval(id);
  }, [active]);
}

export function AdminNotificationBell({
  center,
  className,
}: {
  center: AdminNotificationCenter;
  className?: string;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = React.useState(false);
  useMinuteTick(open);
  const { items, unread, loaded, soundOn, permission } = center;

  function openItem(n: AdminNotification) {
    if (!n.read_at) center.markRead(n.id);
    if (n.link) {
      setOpen(false);
      navigate(n.link);
    }
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={unread > 0 ? `Notificações (${unread} não lidas)` : "Notificações"}
        className={cn(
          "relative rounded-brand p-2 text-primary transition-colors hover:bg-bg-muted",
          className,
        )}
      >
        {unread > 0 ? <BellRing className="size-5" /> : <Bell className="size-5" />}
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      <SheetContent side="right" className="w-full max-w-md gap-0 p-0 sm:w-[26rem]">
        <SheetHeader className="border-b border-black/10 px-5 pb-3 pt-5 pr-12">
          <SheetTitle className="flex items-center gap-2">
            Notificações
            {unread > 0 && (
              <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-white">
                {unread}
              </span>
            )}
          </SheetTitle>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <button
              type="button"
              onClick={center.markAllRead}
              disabled={unread === 0}
              className="flex items-center gap-1 font-medium text-text-muted hover:text-primary disabled:opacity-40"
            >
              <CheckCheck className="size-3.5" /> Marcar todas como lidas
            </button>
            <button
              type="button"
              onClick={center.toggleSound}
              className="flex items-center gap-1 font-medium text-text-muted hover:text-primary"
            >
              {soundOn ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
              Som {soundOn ? "ligado" : "desligado"}
            </button>
          </div>
        </SheetHeader>

        {permission === "default" && (
          <div className="mx-5 mt-4 rounded-brand bg-primary/5 px-4 py-3 text-sm">
            <p className="font-medium text-primary">Receber avisos mesmo em outra aba?</p>
            <p className="mt-0.5 text-xs text-text-muted">
              Com o painel aberto no navegador, cada pedido novo aparece como alerta do sistema.
            </p>
            <button
              type="button"
              onClick={center.requestBrowserAlerts}
              className="mt-2 rounded-brand bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary/90"
            >
              Ativar alertas do navegador
            </button>
          </div>
        )}
        {permission === "denied" && (
          <p className="mx-5 mt-4 rounded-brand bg-bg-muted px-4 py-2 text-xs text-text-muted">
            Os alertas do navegador estão bloqueados. Libere em Configurações do site (ícone de
            cadeado na barra de endereço) para recebê-los em outra aba.
          </p>
        )}

        <div className="flex-1 overflow-y-auto px-2 py-2">
          {!loaded ? (
            <p className="px-3 py-10 text-center text-sm text-text-muted">Carregando...</p>
          ) : items.length === 0 ? (
            <div className="px-3 py-14 text-center">
              <Bell className="mx-auto size-8 text-text-muted/50" />
              <p className="mt-3 text-sm font-medium text-primary">Nenhuma notificação ainda</p>
              <p className="mt-1 text-xs text-text-muted">
                Pedidos, pagamentos, orçamentos e mensagens aparecem aqui na hora.
              </p>
            </div>
          ) : (
            <ul className="space-y-1">
              {items.map((n) => {
                const style = KIND_STYLE[n.kind] ?? { icon: Bell, className: "bg-bg-muted text-primary" };
                const Icon = style.icon;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openItem(n)}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-brand px-3 py-3 text-left transition-colors hover:bg-bg-muted",
                        !n.read_at && "bg-accent/5",
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-full",
                          style.className,
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span
                            className={cn(
                              "text-sm leading-snug text-primary",
                              !n.read_at ? "font-semibold" : "font-medium",
                            )}
                          >
                            {n.title}
                          </span>
                          <span className="shrink-0 pt-0.5 text-[11px] text-text-muted">
                            {timeAgo(n.created_at)}
                          </span>
                        </span>
                        {n.body && (
                          <span className="mt-0.5 line-clamp-2 block text-xs text-text-muted">
                            {n.body}
                          </span>
                        )}
                      </span>
                      {!n.read_at && (
                        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" aria-label="Não lida" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
