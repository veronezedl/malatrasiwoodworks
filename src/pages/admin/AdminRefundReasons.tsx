import * as React from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { listRefundReasons } from "@/lib/api/orders";
import type { DbRefundReason } from "@/types/database";
import { useSeo } from "@/hooks/use-seo";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Motivos de estorno: a lista que aparece ao estornar um pedido. Desativar
// esconde o motivo dos próximos estornos sem apagar o histórico.
export function AdminRefundReasons() {
  useSeo(
    "Motivos de estorno · Admin Malatrasi WoodWorks",
    "Lista de motivos usada ao estornar um pedido.",
  );
  const { showToast } = useToast();
  const [rows, setRows] = React.useState<DbRefundReason[] | null>(null);
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [usage, setUsage] = React.useState<Record<string, number>>({});

  const load = React.useCallback(async () => {
    try {
      const [reasons, { data: used }] = await Promise.all([
        listRefundReasons(),
        supabase.from("orders").select("refund_reason_id").not("refund_reason_id", "is", null),
      ]);
      setRows(reasons);
      const count: Record<string, number> = {};
      for (const o of (used ?? []) as { refund_reason_id: string }[]) {
        count[o.refund_reason_id] = (count[o.refund_reason_id] ?? 0) + 1;
      }
      setUsage(count);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar os motivos.");
      setRows([]);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    const next = Math.max(0, ...(rows ?? []).map((r) => r.sort_order)) + 1;
    const { error: err } = await supabase.from("refund_reasons").insert({ name: n, sort_order: next });
    setBusy(false);
    if (err) return setError(err.message);
    setName("");
    setError(null);
    showToast("Motivo adicionado", n);
    load();
  }

  async function update(r: DbRefundReason, patch: Partial<DbRefundReason>) {
    setRows((prev) => prev?.map((x) => (x.id === r.id ? { ...x, ...patch } : x)) ?? null);
    const { error: err } = await supabase.from("refund_reasons").update(patch).eq("id", r.id);
    if (err) {
      setError(err.message);
      load();
    }
  }

  async function move(index: number, dir: -1 | 1) {
    if (!rows) return;
    const a = rows[index];
    const b = rows[index + dir];
    if (!a || !b) return;
    await Promise.all([
      supabase.from("refund_reasons").update({ sort_order: b.sort_order }).eq("id", a.id),
      supabase.from("refund_reasons").update({ sort_order: a.sort_order }).eq("id", b.id),
    ]);
    // empate na ordem: garante posições distintas
    if (a.sort_order === b.sort_order) {
      await supabase.from("refund_reasons").update({ sort_order: b.sort_order + dir }).eq("id", a.id);
    }
    load();
  }

  async function remove(r: DbRefundReason) {
    if (usage[r.id]) {
      // já usado em pedidos: só desativa, para não perder o histórico
      update(r, { active: false });
      showToast(
        "Motivo desativado",
        "Ele já foi usado em estornos, por isso fica guardado no histórico.",
      );
      return;
    }
    if (!window.confirm(`Excluir o motivo "${r.name}"?`)) return;
    const { error: err } = await supabase.from("refund_reasons").delete().eq("id", r.id);
    if (err) return setError(err.message);
    load();
  }

  if (rows === null) return <p className="text-text-muted">Carregando...</p>;

  return (
    <div className="max-w-2xl">
      <h1 className="font-heading text-2xl font-bold text-primary">Motivos de estorno</h1>
      <p className="mt-1 text-sm text-text-muted">
        Lista que aparece ao estornar um pedido. O motivo escolhido fica gravado no pedido e na
        linha do tempo que o cliente vê.
      </p>
      {error && (
        <p className="mt-4 rounded-brand bg-accent/10 px-3 py-2 text-sm text-text">{error}</p>
      )}

      <form onSubmit={add} className="mt-5 flex gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Novo motivo (ex.: Cliente comprou o item errado)"
          maxLength={120}
        />
        <Button type="submit" disabled={busy || !name.trim()}>
          <Plus className="size-4" /> Adicionar
        </Button>
      </form>

      <div className="mt-5 divide-y divide-black/5 rounded-brand border border-black/10 bg-white">
        {rows.length === 0 && <p className="p-4 text-sm text-text-muted">Nenhum motivo cadastrado.</p>}
        {rows.map((r, i) => (
          <div key={r.id} className="flex items-center gap-2 p-3">
            <div className="flex flex-col">
              <button
                type="button"
                className="text-text-muted hover:text-primary disabled:opacity-30"
                onClick={() => move(i, -1)}
                disabled={i === 0}
                aria-label="Subir"
              >
                <ArrowUp className="size-4" />
              </button>
              <button
                type="button"
                className="text-text-muted hover:text-primary disabled:opacity-30"
                onClick={() => move(i, 1)}
                disabled={i === rows.length - 1}
                aria-label="Descer"
              >
                <ArrowDown className="size-4" />
              </button>
            </div>
            <Input
              defaultValue={r.name}
              className={r.active ? "" : "opacity-60"}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== r.name) update(r, { name: v });
              }}
            />
            <span className="hidden w-20 shrink-0 text-center text-xs text-text-muted sm:block">
              {usage[r.id] ? `${usage[r.id]} uso(s)` : "sem uso"}
            </span>
            <label className="flex shrink-0 items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                className="size-4 accent-accent"
                checked={r.active}
                onChange={(e) => update(r, { active: e.target.checked })}
              />
              Ativo
            </label>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-9 shrink-0"
              onClick={() => remove(r)}
              aria-label="Excluir"
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-text-muted">
        Motivo já usado em algum estorno não pode ser excluído: ao clicar na lixeira, ele é só
        desativado.
      </p>
    </div>
  );
}
