import * as React from "react";
import { MessageCircle } from "lucide-react";
import {
  DEFAULT_SITE_SETTINGS,
  formatWhatsappNumber,
  getSiteSettings,
  isValidWhatsappNumber,
  normalizeWhatsappNumber,
  saveSiteSettings,
  whatsappLink,
  type SiteSettings,
} from "@/lib/api/siteSettings";
import { useSeo } from "@/hooks/use-seo";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const MAX_MESSAGE = 500;

export function AdminWhatsapp() {
  useSeo(
    "WhatsApp · Admin Malatrasi WoodWorks",
    "Número e mensagem do botão de WhatsApp do site.",
  );
  const { showToast } = useToast();
  const [enabled, setEnabled] = React.useState(DEFAULT_SITE_SETTINGS.whatsapp_enabled);
  const [number, setNumber] = React.useState("");
  const [message, setMessage] = React.useState(DEFAULT_SITE_SETTINGS.whatsapp_message);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    getSiteSettings()
      .then((s) => {
        setEnabled(s.whatsapp_enabled);
        setNumber(s.whatsapp_number ? formatWhatsappNumber(s.whatsapp_number) : "");
        setMessage(s.whatsapp_message);
      })
      .catch((err) =>
        showToast("Não foi possível carregar", err instanceof Error ? err.message : undefined),
      )
      .finally(() => setLoading(false));
  }, [showToast]);

  const normalized = normalizeWhatsappNumber(number);
  const numberValid = isValidWhatsappNumber(normalized);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (enabled && !numberValid) {
      showToast("Confira o número", "Informe o DDD e o número, ex.: (15) 99128-8556.");
      return;
    }
    setSaving(true);
    try {
      const settings: SiteSettings = {
        whatsapp_enabled: enabled,
        whatsapp_number: numberValid ? normalized : "",
        whatsapp_message: message.trim(),
      };
      await saveSiteSettings(settings);
      if (numberValid) setNumber(formatWhatsappNumber(normalized));
      showToast("WhatsApp salvo", "Recarregue o site para ver a mudança.");
    } catch (err) {
      showToast("Não foi possível salvar", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm text-text-muted">Carregando...</p>;

  return (
    <div className="max-w-2xl">
      <h1 className="font-heading text-2xl font-bold text-primary">WhatsApp</h1>
      <p className="mt-1 text-sm text-text-muted">
        Botão verde flutuante no site: o cliente toca e abre uma conversa com a loja, com a frase
        abaixo já escrita.
      </p>

      <form onSubmit={handleSave} className="mt-6 space-y-5 rounded-brand border border-black/10 bg-white p-5">
        <div className="flex items-center gap-2">
          <MessageCircle className="size-5 text-accent" />
          <h2 className="font-heading text-lg font-semibold text-primary">Botão de WhatsApp</h2>
        </div>

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-accent"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span className="text-sm">
            <span className="font-medium text-primary">Mostrar o botão no site</span>
            <span className="block text-xs text-text-muted">
              Desligado, o botão some de todas as páginas.
            </span>
          </span>
        </label>

        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="wa-number">Número da loja (com DDD)</Label>
          <Input
            id="wa-number"
            inputMode="tel"
            placeholder="(15) 99128-8556"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
          />
          {number && !numberValid && (
            <p className="text-xs text-accent">Número incompleto: informe DDD + número.</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="wa-message">Frase de chamada (mensagem inicial)</Label>
          <Textarea
            id="wa-message"
            rows={3}
            maxLength={MAX_MESSAGE}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Olá! Vim pelo site da Malatrasi WoodWorks e gostaria de mais informações."
          />
          <p className="text-xs text-text-muted">
            É o texto que já aparece escrito na conversa do cliente; ele só precisa enviar.{" "}
            {message.length}/{MAX_MESSAGE}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {numberValid ? (
            <a
              href={whatsappLink(normalized, message)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-accent hover:underline"
            >
              Testar no WhatsApp (abre uma conversa com a loja)
            </a>
          ) : (
            <span />
          )}
          <Button type="submit" disabled={saving}>
            {saving ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </form>
    </div>
  );
}
