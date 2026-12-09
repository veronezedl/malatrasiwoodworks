import { supabase } from "@/lib/supabase";
import type { User } from "@supabase/supabase-js";
import type { DbCustomer } from "@/types/database";
import type { CustomerRow, PrefillCustomer } from "@/lib/customerForm";

export async function listCustomers(): Promise<DbCustomer[]> {
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function getCustomer(id: string): Promise<DbCustomer | null> {
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function fetchMyCustomer(
  authUserId: string,
): Promise<DbCustomer | null> {
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("auth_user_id", authUserId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function updateMyCustomer(
  customerId: string,
  updates: Partial<
    Pick<
      DbCustomer,
      | "full_name"
      | "phone"
      | "cpf_cnpj"
      | "address_line1"
      | "address_line2"
      | "address_number"
      | "neighborhood"
      | "postal_code"
      | "city"
      | "region"
      | "country_code"
      | "avatar_url"
    >
  >,
): Promise<DbCustomer> {
  const { data, error } = await supabase
    .from("customers")
    .update(updates)
    .eq("id", customerId)
    .select()
    .single();
  if (error || !data) throw error ?? new Error("Não foi possível atualizar o perfil.");
  return data;
}

export async function uploadAvatar(authUserId: string, file: File): Promise<string> {
  const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `${authUserId}/avatar.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from("avatars")
    .upload(path, file, { upsert: true, cacheControl: "3600" });
  if (uploadError) throw uploadError;
  const { data } = supabase.storage.from("avatars").getPublicUrl(path);
  return `${data.publicUrl}?t=${Date.now()}`;
}

// Admin: convida um cliente "pré-cadastro" (checkout de convidado, sem
// conta) a criar sua senha.
export async function inviteCustomerToRegister(customerId: string): Promise<void> {
  const { error } = await supabase.functions.invoke("invite-customer", {
    body: { customerId },
  });
  if (error) throw error;
}

// Vincula, se existir, um registro "pré-cadastro" (mesmo email, sem conta
// ainda) ao usuário recém-autenticado. Best-effort: no-op silencioso se não
// houver nada para reivindicar (caso normal de um reset de senha).
export async function claimGuestCustomer(): Promise<boolean> {
  const { data, error } = await supabase.functions.invoke("claim-guest-customer");
  if (error) return false;
  return Boolean((data as { claimed?: boolean } | null)?.claimed);
}

// Garante que o usuário logado tem a ficha de cliente (endereço etc.):
//  1. já existe → devolve;
//  2. comprou antes sem conta com o mesmo e-mail (já confirmado) → vincula
//     aquela ficha e os pedidos dela à conta (claim-guest-customer);
//  3. senão, cria a ficha com os dados digitados no cadastro, que ficam
//     guardados no usuário (user_metadata.customer_profile) enquanto ele
//     ainda não ativou a conta pelo e-mail.
// Em 2, os dados do cadastro (mais recentes) atualizam a ficha vinculada.
// Uma chamada por usuário de cada vez: o AuthProvider e o formulário de
// cadastro podem pedir ao mesmo tempo, e duas inserções criariam fichas
// duplicadas.
const ensureInFlight = new Map<string, Promise<DbCustomer | null>>();

export function ensureCustomerProfile(
  user: User,
  profile?: CustomerRow | null,
): Promise<DbCustomer | null> {
  const running = ensureInFlight.get(user.id);
  if (running) {
    return running.then((customer) =>
      customer || !profile ? customer : ensureCustomerProfile(user, profile),
    );
  }
  const promise = ensureCustomerProfileNow(user, profile).finally(() =>
    ensureInFlight.delete(user.id),
  );
  ensureInFlight.set(user.id, promise);
  return promise;
}

// Uma vez por login (a chave inclui last_sign_in_at): quem já tinha conta e
// comprou sem estar logado vê o pedido em "Meus pedidos" ao entrar de novo.
// Só com e-mail confirmado — o servidor também confere.
async function claimGuestOrdersOnce(user: User) {
  if (!user.email_confirmed_at || typeof window === "undefined") return;
  const key = `mww-guest-claim:${user.id}:${user.last_sign_in_at ?? ""}`;
  try {
    if (window.localStorage.getItem(key)) return;
    await supabase.functions.invoke("claim-guest-customer");
    window.localStorage.setItem(key, "1");
  } catch {
    // tenta de novo no próximo carregamento
  }
}

async function ensureCustomerProfileNow(
  user: User,
  profile?: CustomerRow | null,
): Promise<DbCustomer | null> {
  const existing = await fetchMyCustomer(user.id);
  if (existing) {
    // Compras feitas sem login com o mesmo e-mail passam para a conta.
    await claimGuestOrdersOnce(user);
    return existing;
  }

  const data =
    profile ?? (user.user_metadata?.customer_profile as CustomerRow | undefined) ?? null;

  const { data: claim } = await supabase.functions.invoke("claim-guest-customer");
  if (claim?.claimed && claim.customer?.id) {
    if (data) {
      const { marketing_opt_in: _optIn, ...fields } = data;
      await updateMyCustomer(claim.customer.id as string, fields);
    }
    return fetchMyCustomer(user.id);
  }

  if (!data) return null;
  const { error } = await supabase.from("customers").insert({
    ...data,
    auth_user_id: user.id,
    email: user.email,
  });
  if (error) throw error;
  return fetchMyCustomer(user.id);
}

// Pedido anterior feito sem conta com o mesmo e-mail + CPF/CNPJ (ver
// customer-prefill). Best-effort: qualquer falha vira "não encontrado".
export async function fetchCustomerPrefill(
  email: string,
  cpfCnpj: string,
  excludeId?: string | null,
): Promise<{ customer: PrefillCustomer | null; hasAccount: boolean }> {
  try {
    const { data, error } = await supabase.functions.invoke("customer-prefill", {
      body: { email, cpfCnpj, excludeId: excludeId ?? undefined },
    });
    if (error) return { customer: null, hasAccount: false };
    return {
      customer: data?.found ? (data.customer as PrefillCustomer) : null,
      hasAccount: Boolean(data?.hasAccount),
    };
  } catch {
    return { customer: null, hasAccount: false };
  }
}
