import * as React from "react";
import { supabase } from "@/lib/supabase";

// Configurações gerais do site gerenciadas pelo admin (tabela site_settings,
// uma linha): hoje, o botão flutuante de WhatsApp.
export interface SiteSettings {
  whatsapp_enabled: boolean;
  whatsapp_number: string; // só dígitos, com DDI
  whatsapp_message: string;
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  whatsapp_enabled: true,
  whatsapp_number: "5515991288556",
  whatsapp_message: "Olá! Vim pelo site da Malatrasi WoodWorks e gostaria de mais informações.",
};

const COLUMNS = "whatsapp_enabled, whatsapp_number, whatsapp_message";

export async function getSiteSettings(): Promise<SiteSettings> {
  const { data, error } = await supabase
    .from("site_settings")
    .select(COLUMNS)
    .eq("id", 1)
    .maybeSingle();
  if (error) throw error;
  return (data as SiteSettings | null) ?? DEFAULT_SITE_SETTINGS;
}

export async function saveSiteSettings(input: SiteSettings): Promise<void> {
  const { error } = await supabase.from("site_settings").upsert({ id: 1, ...input });
  if (error) throw error;
  cached = null;
}

// Só dígitos; número brasileiro sem DDI (10 ou 11 dígitos) ganha o 55.
export function normalizeWhatsappNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  return digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
}

export function isValidWhatsappNumber(normalized: string): boolean {
  return /^\d{12,15}$/.test(normalized);
}

export function whatsappLink(number: string, message: string): string {
  const text = message.trim();
  return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

// "5515991288556" → "(15) 99128-8556"
export function formatWhatsappNumber(number: string): string {
  const m = number.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${number}`;
}

let cached: Promise<SiteSettings> | null = null;

// Lê uma vez por visita (o botão e a seção de contato usam o mesmo valor).
export function useSiteSettings(): SiteSettings | null {
  const [settings, setSettings] = React.useState<SiteSettings | null>(null);
  React.useEffect(() => {
    let active = true;
    cached ??= getSiteSettings().catch(() => {
      cached = null;
      return DEFAULT_SITE_SETTINGS;
    });
    cached.then((s) => active && setSettings(s));
    return () => {
      active = false;
    };
  }, []);
  return settings;
}
