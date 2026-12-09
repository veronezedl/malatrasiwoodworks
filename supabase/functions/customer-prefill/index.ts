// Supabase Edge Function: customer-prefill
//
// Quando o cliente digita e-mail + CPF/CNPJ no cadastro (ou no checkout sem
// conta) e já existe um pedido/pré-cadastro feito sem conta com esse mesmo
// par, devolve nome, telefone e endereço para preencher o formulário.
//
// Exige os DOIS juntos de propósito: só o CPF permitiria a qualquer pessoa
// que soubesse o CPF de outra ver o endereço e o telefone dela (LGPD). Só
// procura fichas de convidado (auth_user_id nulo) — contas já criadas
// nunca são expostas por aqui. Quando o e-mail pertence a uma conta, só
// avisa (hasAccount) para o site sugerir o login, que traz os dados salvos.
//
// Variáveis de ambiente: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (injetadas).

import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function formatCpfCnpj(d: string): string {
  return d.length === 11
    ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4")
    : d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { email, cpfCnpj, excludeId } = await req.json();
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const digits = typeof cpfCnpj === "string" ? cpfCnpj.replace(/\D/g, "") : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || (digits.length !== 11 && digits.length !== 14)) {
      return json({ found: false });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // CPF pode estar salvo com máscara (cadastros novos) ou só dígitos (antigos).
    let query = supabase
      .from("customers")
      .select("id, email, full_name, phone, postal_code, address_line1, address_number, address_line2, neighborhood, city, region")
      .is("auth_user_id", null)
      .in("cpf_cnpj", [digits, formatCpfCnpj(digits)])
      .order("updated_at", { ascending: false })
      .limit(10);
    if (typeof excludeId === "string" && excludeId) query = query.neq("id", excludeId);

    const { data } = await query;
    const matches = (data ?? []).filter(
      (c) => (c.email ?? "").trim().toLowerCase() === cleanEmail,
    );
    // Prefere a ficha mais completa (com endereço); senão, a mais recente.
    const best = matches.find((c) => c.address_line1) ?? matches[0];
    if (!best) {
      const pattern = cleanEmail.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      const { data: account } = await supabase
        .from("customers")
        .select("id")
        .not("auth_user_id", "is", null)
        .ilike("email", pattern)
        .limit(1)
        .maybeSingle();
      return json({ found: false, hasAccount: Boolean(account) });
    }

    const { id: _id, email: _email, ...fields } = best;
    return json({ found: true, customer: fields });
  } catch {
    return json({ found: false });
  }
});
