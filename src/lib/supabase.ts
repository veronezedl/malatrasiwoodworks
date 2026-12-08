// Precisa vir antes do createClient: lê o retorno dos links de e-mail
// antes de o Supabase limpar o endereço.
import "./auth-redirect";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

if (!isSupabaseConfigured) {
  // eslint-disable-next-line no-console
  console.warn(
    "Supabase não está configurado (faltam VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY). " +
      "O cadastro de clientes, o painel admin e os pedidos não funcionarão até configurar.",
  );
}

export const supabase = createClient(
  supabaseUrl || "https://placeholder.supabase.co",
  supabaseAnonKey || "placeholder-anon-key",
);
