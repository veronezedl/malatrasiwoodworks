import { MessageCircle } from "lucide-react";
import { useSiteSettings, whatsappLink } from "@/lib/api/siteSettings";

// Botão flutuante para o cliente chamar a loja no WhatsApp. Número e frase
// inicial vêm do admin (/admin/whatsapp). Sobe junto com a barra do carrinho
// no celular (--cartbar-h) para não ficar por baixo dela.
export function WhatsAppButton() {
  const settings = useSiteSettings();
  if (!settings?.whatsapp_enabled || !settings.whatsapp_number) return null;

  return (
    <a
      href={whatsappLink(settings.whatsapp_number, settings.whatsapp_message)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Falar com a loja no WhatsApp"
      title="Fale com a gente no WhatsApp"
      className="fixed bottom-[calc(1rem+var(--cartbar-h,0px))] right-4 z-40 flex size-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg transition hover:scale-105 hover:shadow-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25D366] sm:bottom-6 sm:right-6"
    >
      <MessageCircle className="size-7" />
    </a>
  );
}
