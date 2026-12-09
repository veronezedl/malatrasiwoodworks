import * as React from "react";
import { QrCode } from "lucide-react";
import {
  DEFAULT_PAYMENT_SETTINGS,
  getPaymentSettings,
  savePaymentSettings,
  type PaymentSettings,
} from "@/lib/api/paymentSettings";
import { useSeo } from "@/hooks/use-seo";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function Check({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-start gap-3 ${disabled ? "opacity-50" : ""}`}>
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-accent"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="text-sm">
        <span className="font-medium text-primary">{label}</span>
        {hint && <span className="block text-xs text-text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function AdminPaymentSettings() {
  useSeo(
    "Pagamento · Admin Malatrasi WoodWorks",
    "Desconto para pagamento no Pix e regra de cálculo.",
  );
  const { showToast } = useToast();
  const [settings, setSettings] = React.useState<PaymentSettings>(DEFAULT_PAYMENT_SETTINGS);
  const [percentText, setPercentText] = React.useState("0");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    getPaymentSettings()
      .then((s) => {
        setSettings(s);
        setPercentText(String(s.pix_discount_percent).replace(".", ","));
      })
      .catch((err) =>
        showToast("Não foi possível carregar", err instanceof Error ? err.message : undefined),
      )
      .finally(() => setLoading(false));
  }, [showToast]);

  const set = <K extends keyof PaymentSettings>(key: K, value: PaymentSettings[K]) =>
    setSettings((prev) => ({ ...prev, [key]: value }));

  const percent = Number(percentText.replace(",", "."));
  const percentValid = Number.isFinite(percent) && percent > 0 && percent <= 100;

  // Exemplo ao vivo com a regra marcada na tela.
  const example = {
    normal: 150,
    promo: 50,
    combo: 100,
    addon: 20,
    shipping: 30,
  };
  const base =
    example.normal +
    (settings.pix_apply_to_promo_products ? example.promo : 0) +
    (settings.pix_apply_to_combos ? example.combo : 0) +
    (settings.pix_apply_to_addons ? example.addon : 0) +
    (settings.pix_apply_to_shipping ? example.shipping : 0);
  const orderTotal = example.normal + example.promo + example.combo + example.addon + example.shipping;
  const discount = percentValid ? Math.round(base * percent) / 100 : 0;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (settings.pix_discount_enabled && !percentValid) {
      showToast("Confira o percentual", "Informe um valor maior que 0 e até 100.");
      return;
    }
    setSaving(true);
    try {
      await savePaymentSettings({
        ...settings,
        pix_discount_percent: percentValid ? Math.round(percent * 100) / 100 : 0,
      });
      showToast("Configurações de pagamento salvas");
    } catch (err) {
      showToast("Não foi possível salvar", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm text-text-muted">Carregando...</p>;

  return (
    <div className="max-w-2xl">
      <h1 className="font-heading text-2xl font-bold text-primary">Pagamento</h1>
      <p className="mt-1 text-sm text-text-muted">
        Defina o desconto para quem paga no Pix e sobre o que ele vale. O cliente escolhe a forma
        de pagamento na última etapa da compra e o valor é calculado pelo servidor.
      </p>

      <form onSubmit={handleSave} className="mt-6 space-y-6 rounded-brand border border-black/10 bg-white p-5">
        <div className="flex items-center gap-2">
          <QrCode className="size-5 text-accent" />
          <h2 className="font-heading text-lg font-semibold text-primary">Desconto no Pix</h2>
        </div>

        <Check
          checked={settings.pix_discount_enabled}
          onChange={(v) => set("pix_discount_enabled", v)}
          label="Oferecer desconto para pagamento no Pix"
          hint="Desligado, o cliente paga o valor cheio em qualquer forma de pagamento."
        />

        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="pix-percent">Percentual de desconto (%)</Label>
          <Input
            id="pix-percent"
            inputMode="decimal"
            placeholder="Ex: 5"
            value={percentText}
            disabled={!settings.pix_discount_enabled}
            onChange={(e) => setPercentText(e.target.value)}
          />
        </div>

        <fieldset className="space-y-3" disabled={!settings.pix_discount_enabled}>
          <legend className="text-sm font-semibold text-primary">Sobre o que o desconto vale</legend>
          <p className="text-xs text-text-muted">
            Produtos com preço de tabela sempre entram no cálculo. Marque o que mais deve receber o
            desconto:
          </p>
          <Check
            checked={settings.pix_apply_to_promo_products}
            onChange={(v) => set("pix_apply_to_promo_products", v)}
            label="Produtos em promoção"
            hint="Desmarcado, itens com preço promocional ficam de fora do desconto."
            disabled={!settings.pix_discount_enabled}
          />
          <Check
            checked={settings.pix_apply_to_combos}
            onChange={(v) => set("pix_apply_to_combos", v)}
            label="Kits e combos"
            disabled={!settings.pix_discount_enabled}
          />
          <Check
            checked={settings.pix_apply_to_addons}
            onChange={(v) => set("pix_apply_to_addons", v)}
            label="Adicionais (gravação, embalagem etc.)"
            disabled={!settings.pix_discount_enabled}
          />
          <Check
            checked={settings.pix_apply_to_shipping}
            onChange={(v) => set("pix_apply_to_shipping", v)}
            label="Frete"
            hint="Marcado, o percentual também reduz o valor da entrega."
            disabled={!settings.pix_discount_enabled}
          />
        </fieldset>

        {settings.pix_discount_enabled && percentValid && (
          <div className="rounded-brand bg-bg-muted p-4 text-sm">
            <p className="text-xs font-semibold uppercase tracking-widest2 text-text-muted">
              Exemplo com esta regra
            </p>
            <p className="mt-2 text-text-muted">
              Pedido com produto de tabela {currency.format(example.normal)}, produto em promoção{" "}
              {currency.format(example.promo)}, kit {currency.format(example.combo)}, adicional{" "}
              {currency.format(example.addon)} e frete {currency.format(example.shipping)} (total{" "}
              {currency.format(orderTotal)}).
            </p>
            <p className="mt-2 text-primary">
              Desconto de {percent}% sobre {currency.format(base)} ={" "}
              <strong>{currency.format(discount)}</strong> · paga no Pix{" "}
              <strong>{currency.format(orderTotal - discount)}</strong>
            </p>
          </div>
        )}

        <p className="text-xs text-text-muted">
          A mudança vale para os próximos pedidos. Pedidos já criados mantêm a regra de quando foram
          feitos.
        </p>

        <Button type="submit" variant="accent" disabled={saving}>
          {saving ? "Salvando..." : "Salvar"}
        </Button>
      </form>
    </div>
  );
}
