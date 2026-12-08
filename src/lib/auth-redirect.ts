// Retorno dos links dos e-mails do Supabase Auth (ativação de conta,
// redefinição de senha, convite, troca de e-mail). O Supabase volta para o
// site com o resultado no endereço (#access_token=...&type=signup ou
// #error=...&error_code=otp_expired) e limpa esse trecho logo ao iniciar.
// Por isso a leitura acontece aqui, no carregamento do módulo, antes de o
// cliente do Supabase ser criado (importado no topo de lib/supabase.ts).
export interface AuthRedirect {
  type: string | null;
  errorCode: string | null;
  error: string | null;
}

function read(): AuthRedirect | null {
  if (typeof window === "undefined") return null;
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  const type = hash.get("type") || query.get("type");
  const errorCode = hash.get("error_code") || query.get("error_code");
  const error =
    hash.get("error_description") || query.get("error_description") || hash.get("error");
  if (!type && !errorCode && !error) return null;
  return { type, errorCode, error };
}

export const authRedirect = read();
