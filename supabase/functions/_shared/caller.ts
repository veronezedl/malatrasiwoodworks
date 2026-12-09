// Quem está chamando a função: o próprio servidor (service role), um admin
// ou um cliente logado. Usado pelas funções de e-mail para que um visitante
// qualquer não consiga disparar mensagens.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type Caller =
  | { kind: "server" }
  | { kind: "user"; userId: string; isAdmin: boolean }
  | { kind: "anonymous" };

export async function identifyCaller(supabase: SupabaseClient, req: Request): Promise<Caller> {
  const token = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
  if (token && token === Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return { kind: "server" };
  if (!token) return { kind: "anonymous" };
  const { data } = await supabase.auth.getUser(token);
  if (!data.user) return { kind: "anonymous" };
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();
  return { kind: "user", userId: data.user.id, isAdmin: profile?.role === "admin" };
}
