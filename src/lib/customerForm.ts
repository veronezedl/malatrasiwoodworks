import { formatCep } from "@/lib/cep";
import { formatPhone, isValidCpfCnpj, isValidPhone, onlyDigits } from "@/lib/masks";

// Campos de contato e endereço compartilhados pelo checkout sem cadastro,
// pelo cadastro e pelo perfil do cliente.
export interface CustomerFormValues {
  fullName: string;
  email: string;
  phone: string;
  cpfCnpj: string;
  postalCode: string;
  addressLine1: string;
  number: string;
  addressLine2: string;
  neighborhood: string;
  city: string;
  region: string;
}

export type CustomerFormErrors = Partial<Record<keyof CustomerFormValues, string>>;

export const emptyCustomerForm: CustomerFormValues = {
  fullName: "",
  email: "",
  phone: "",
  cpfCnpj: "",
  postalCode: "",
  addressLine1: "",
  number: "",
  addressLine2: "",
  neighborhood: "",
  city: "",
  region: "",
};

export function validateCustomerForm(
  values: CustomerFormValues,
  { requireEmail = true, requireCpf = true }: { requireEmail?: boolean; requireCpf?: boolean } = {},
): CustomerFormErrors {
  const errors: CustomerFormErrors = {};
  if (requireEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))
    errors.email = "Email inválido.";
  if (!values.cpfCnpj.trim()) {
    if (requireCpf) errors.cpfCnpj = "Informe o CPF ou CNPJ.";
  } else if (!isValidCpfCnpj(values.cpfCnpj)) {
    errors.cpfCnpj = "CPF ou CNPJ inválido.";
  }
  if (!values.fullName.trim()) errors.fullName = "Informe seu nome completo.";
  if (!values.phone.trim()) errors.phone = "Informe um telefone de contato.";
  else if (!isValidPhone(values.phone)) errors.phone = "Telefone incompleto. Use DDD + número.";
  if (values.postalCode.replace(/\D/g, "").length !== 8) errors.postalCode = "Informe o CEP.";
  if (!values.addressLine1.trim()) errors.addressLine1 = "Informe seu endereço.";
  if (!values.number.trim()) errors.number = "Informe o número.";
  if (!values.neighborhood.trim()) errors.neighborhood = "Informe o bairro.";
  if (!values.city.trim()) errors.city = "Informe sua cidade.";
  if (!values.region) errors.region = "Selecione o estado.";
  return errors;
}

// Formato da tabela customers (sem auth_user_id/email, que cada fluxo define).
export interface CustomerRow {
  full_name: string;
  phone: string;
  cpf_cnpj: string | null;
  address_line1: string;
  address_number: string;
  address_line2: string | null;
  neighborhood: string;
  postal_code: string;
  city: string;
  region: string | null;
  country_code: string;
  marketing_opt_in?: boolean;
}

export function toCustomerRow(values: CustomerFormValues, marketingOptIn?: boolean): CustomerRow {
  return {
    full_name: values.fullName.trim(),
    phone: values.phone,
    cpf_cnpj: values.cpfCnpj || null,
    address_line1: values.addressLine1.trim(),
    address_number: values.number.trim(),
    address_line2: values.addressLine2.trim() || null,
    neighborhood: values.neighborhood.trim(),
    postal_code: values.postalCode,
    city: values.city.trim(),
    region: values.region || null,
    country_code: "BR",
    ...(marketingOptIn !== undefined ? { marketing_opt_in: marketingOptIn } : {}),
  };
}

// Dados lembrados neste aparelho: quem já comprou (ou começou o cadastro)
// não precisa digitar tudo de novo na próxima compra nem ao criar a conta.
const STORAGE_KEY = "mww-customer-data";

export function loadSavedCustomer(): Partial<CustomerFormValues> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomerFormValues>;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCustomerLocally(values: Partial<CustomerFormValues>) {
  if (typeof window === "undefined") return;
  try {
    const current = loadSavedCustomer() ?? {};
    const next: Partial<CustomerFormValues> = { ...current };
    for (const [key, value] of Object.entries(values) as [keyof CustomerFormValues, string][]) {
      if (typeof value === "string" && value.trim()) next[key] = value;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Sem localStorage (modo privado antigo etc.): só não lembra os dados.
  }
}

export function clearSavedCustomer() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignora.
  }
}

// Valores iniciais de um formulário: o que já foi lembrado neste aparelho.
export function initialCustomerForm(overrides: Partial<CustomerFormValues> = {}): CustomerFormValues {
  const saved = loadSavedCustomer() ?? {};
  const merged: CustomerFormValues = { ...emptyCustomerForm };
  for (const key of Object.keys(emptyCustomerForm) as (keyof CustomerFormValues)[]) {
    const value = overrides[key] || saved[key];
    if (typeof value === "string") merged[key] = value;
  }
  return merged;
}

// Dados de um pedido anterior sem conta (ver customer-prefill).
export interface PrefillCustomer {
  full_name: string | null;
  phone: string | null;
  postal_code: string | null;
  address_line1: string | null;
  address_number: string | null;
  address_line2: string | null;
  neighborhood: string | null;
  city: string | null;
  region: string | null;
}

// Só preenche o que ainda está vazio no formulário — nunca apaga o que o
// cliente já digitou.
export function prefillPatch(
  values: CustomerFormValues,
  found: PrefillCustomer,
): Partial<CustomerFormValues> {
  const map: [keyof CustomerFormValues, string | null][] = [
    ["fullName", found.full_name],
    ["phone", found.phone ? formatPhone(found.phone) : null],
  ];
  // O endereço anterior só vale se o cliente ainda não digitou outro CEP
  // (ex.: o CEP do carrinho é de outro endereço de entrega).
  const formCep = onlyDigits(values.postalCode);
  const foundCep = onlyDigits(found.postal_code ?? "");
  if (foundCep && (!formCep || formCep === foundCep)) {
    map.push(
      ["postalCode", formatCep(foundCep)],
      ["addressLine1", found.address_line1],
      ["number", found.address_number],
      ["addressLine2", found.address_line2],
      ["neighborhood", found.neighborhood],
      ["city", found.city],
      ["region", found.region],
    );
  }
  const patch: Partial<CustomerFormValues> = {};
  for (const [key, value] of map) {
    if (value && !values[key].trim()) patch[key] = value;
  }
  return patch;
}
