// Sugestão para erros de digitação no domínio do e-mail ("gmai.com",
// "hotmial.com", "gmail.con"...). Um e-mail errado faz o cliente não
// receber a confirmação do pedido e não ver o pedido na conta.

// Domínios mais usados no Brasil — os candidatos a sugestão.
const POPULAR = [
  "gmail.com",
  "hotmail.com",
  "outlook.com",
  "yahoo.com",
  "yahoo.com.br",
  "icloud.com",
  "live.com",
  "msn.com",
  "uol.com.br",
  "bol.com.br",
  "terra.com.br",
  "hotmail.com.br",
  "outlook.com.br",
  "ig.com.br",
  "globo.com",
  "me.com",
];

// Domínios reais parecidos com os populares: nunca "corrigir" estes.
const ALSO_VALID = new Set([
  "mail.com",
  "gmx.com",
  "ymail.com",
  "live.com.br",
  "email.com",
  "r7.com",
  "zipmail.com.br",
  "protonmail.com",
  "proton.me",
  "aol.com",
]);

// Domínios inexistentes que não estão a 1–2 letras do certo.
const KNOWN_TYPOS: Record<string, string> = {
  "gmail.com.br": "gmail.com",
  "gmal.com.br": "gmail.com",
  "gamil.com.br": "gmail.com",
  "icloud.com.br": "icloud.com",
  "hotmail.co": "hotmail.com",
  "outlook.co": "outlook.com",
  "uol.com": "uol.com.br",
  "bol.com": "bol.com.br",
  "terra.com": "terra.com.br",
  "ig.com": "ig.com.br",
};

// Distância de edição com troca de letras vizinhas ("hotmial" → 1).
function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

export function suggestEmail(email: string): string | null {
  const value = email.trim().toLowerCase();
  const at = value.lastIndexOf("@");
  if (at < 1 || at === value.length - 1) return null;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1).replace(/\.+$/, "");
  if (!domain.includes(".") && domain.length < 4) return null;
  if (POPULAR.includes(domain) || ALSO_VALID.has(domain)) return null;

  let best: string | null = KNOWN_TYPOS[domain] ?? null;
  if (!best) {
    let bestDistance = Infinity;
    for (const candidate of POPULAR) {
      const dist = distance(domain, candidate);
      if (dist < bestDistance) {
        bestDistance = dist;
        best = candidate;
      }
    }
    // Até 1 letra de diferença em domínios curtos, 2 nos longos.
    const limit = domain.length >= 11 ? 2 : 1;
    if (bestDistance > limit) best = null;
  }
  return best ? `${local}@${best}` : null;
}
