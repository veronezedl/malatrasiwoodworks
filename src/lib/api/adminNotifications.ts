import { supabase } from "@/lib/supabase";

// Central de notificações do admin (tabela admin_notifications, alimentada
// por gatilhos no banco — ver migração 0018).
export type AdminNotificationKind =
  | "order_new"
  | "payment_paid"
  | "payment_failed"
  | "quote_new"
  | "support_new"
  | "review_new"
  | "customer_new";

export interface AdminNotification {
  id: string;
  kind: AdminNotificationKind | string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export async function listAdminNotifications(limit = 40): Promise<AdminNotification[]> {
  const { data, error } = await supabase
    .from("admin_notifications")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as AdminNotification[];
}

export async function countUnreadAdminNotifications(): Promise<number> {
  const { count, error } = await supabase
    .from("admin_notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  if (error) throw error;
  return count ?? 0;
}

export async function markAdminNotificationRead(id: string) {
  await supabase
    .from("admin_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .is("read_at", null);
}

export async function markAllAdminNotificationsRead() {
  await supabase
    .from("admin_notifications")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);
}
