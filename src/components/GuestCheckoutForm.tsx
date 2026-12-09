import * as React from "react";
import { saveGuestDraft, type GuestCustomerInput } from "@/lib/api/guestCheckout";
import {
  clearSavedCustomer,
  emptyCustomerForm,
  initialCustomerForm,
  loadSavedCustomer,
  saveCustomerLocally,
  toCustomerRow,
  prefillPatch,
  validateCustomerForm,
  type CustomerFormErrors,
  type CustomerFormValues,
} from "@/lib/customerForm";
import { AddressFields, ContactFields } from "@/components/CustomerFields";
import { useCustomerPrefill } from "@/hooks/use-customer-prefill";

// Checkout sem cadastro dividido em etapas: "Seus dados" (contato) e
// "Entrega" (endereço). O estado fica neste hook, no carrinho, para as
// etapas compartilharem o mesmo formulário e o mesmo rascunho.

// Mapeia cada campo do formulário para a coluna real de customers, usado
// pelo autosave (ver saveGuestDraft em lib/api/guestCheckout.ts).
const FIELD_KEY_MAP: Record<keyof CustomerFormValues, keyof GuestCustomerInput> = {
  fullName: "full_name",
  email: "email",
  phone: "phone",
  cpfCnpj: "cpf_cnpj",
  addressLine1: "address_line1",
  number: "address_number",
  addressLine2: "address_line2",
  neighborhood: "neighborhood",
  postalCode: "postal_code",
  city: "city",
  region: "region",
};

export const CONTACT_KEYS: (keyof CustomerFormValues)[] = ["email", "cpfCnpj", "fullName", "phone"];
export const ADDRESS_FORM_KEYS: (keyof CustomerFormValues)[] = [
  "postalCode",
  "addressLine1",
  "number",
  "addressLine2",
  "neighborhood",
  "city",
  "region",
];

// Campos que o CEP preenche (apagados quando o CEP do carrinho é outro).
const CEP_FILLED_KEYS: (keyof CustomerFormValues)[] = [
  "addressLine1",
  "number",
  "addressLine2",
  "neighborhood",
  "city",
  "region",
];

// Uma visita nova deve começar um rascunho limpo, não reabrir um lead
// antigo que o admin já possa ter contactado — por isso sessionStorage, não
// localStorage.
const DRAFT_STORAGE_KEY = "mww-guest-checkout-draft-id";

// Estado inicial: dados lembrados da última compra neste aparelho e, se o
// cliente já digitou outro CEP no carrinho, o endereço desse CEP.
function buildInitialState(initialPostalCode?: string) {
  const values = initialCustomerForm();
  const cartCep = (initialPostalCode ?? "").replace(/\D/g, "");
  if (cartCep.length === 8 && cartCep !== values.postalCode.replace(/\D/g, "")) {
    values.postalCode = initialPostalCode!;
    for (const key of CEP_FILLED_KEYS) values[key] = "";
  }
  return values;
}

function pickErrors(errors: CustomerFormErrors, keys: (keyof CustomerFormValues)[]) {
  const picked: CustomerFormErrors = {};
  for (const key of keys) if (errors[key]) picked[key] = errors[key];
  return picked;
}

export function useGuestCheckout({ initialPostalCode }: { initialPostalCode?: string }) {
  const [form, setForm] = React.useState<CustomerFormValues>(() =>
    buildInitialState(initialPostalCode),
  );
  const [remembered, setRemembered] = React.useState(() => !!loadSavedCustomer()?.fullName);
  const [marketingOptIn, setMarketingOptIn] = React.useState(false);
  const [errors, setErrors] = React.useState<CustomerFormErrors>({});
  const [addressKey, setAddressKey] = React.useState(0);
  const draftIdRef = React.useRef<string | null>(
    typeof window !== "undefined" ? window.sessionStorage.getItem(DRAFT_STORAGE_KEY) : null,
  );

  function persistDraftId(id: string | null) {
    draftIdRef.current = id;
    if (typeof window === "undefined") return;
    if (id) window.sessionStorage.setItem(DRAFT_STORAGE_KEY, id);
    else window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
  }

  async function autosave(fields: Partial<CustomerFormValues>) {
    const mapped: Partial<GuestCustomerInput> = {};
    for (const [key, value] of Object.entries(fields) as [keyof CustomerFormValues, string][]) {
      if (value) (mapped as Record<string, string>)[FIELD_KEY_MAP[key]] = value;
    }
    if (Object.keys(mapped).length === 0) return;
    const id = await saveGuestDraft(draftIdRef.current, mapped);
    if (id) persistDraftId(id);
  }

  function handleChange(patch: Partial<CustomerFormValues>) {
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      for (const key of Object.keys(patch) as (keyof CustomerFormValues)[]) delete next[key];
      return next;
    });
  }

  function handleBlur(key: keyof CustomerFormValues) {
    const value = form[key];
    if (!value.trim()) return;
    autosave({ [key]: value });
  }

  // Com e-mail + CPF válidos, completa o que falta com os dados de um
  // pedido anterior feito sem conta (só preenche campos vazios).
  const formRef = React.useRef(form);
  formRef.current = form;
  const [prefilled, setPrefilled] = React.useState(false);
  const prefill = useCustomerPrefill({
    email: form.email,
    cpfCnpj: form.cpfCnpj,
    excludeId: () => draftIdRef.current,
    onFound: (found) => {
      const patch = prefillPatch(formRef.current, found);
      if (Object.keys(patch).length === 0) return;
      handleChange(patch);
      setPrefilled(true);
      autosave(patch);
    },
  });

  function forget(postalCode: string) {
    clearSavedCustomer();
    setRemembered(false);
    setPrefilled(false);
    setForm({ ...emptyCustomerForm, postalCode });
    setErrors({});
    setAddressKey((k) => k + 1);
  }

  // Valida só os campos de uma etapa; devolve o primeiro campo com erro.
  function validate(keys: (keyof CustomerFormValues)[]): keyof CustomerFormValues | null {
    const stepErrors = pickErrors(validateCustomerForm(form), keys);
    setErrors((e) => {
      const next = { ...e };
      for (const key of keys) delete next[key];
      return { ...next, ...stepErrors };
    });
    return (keys.find((k) => stepErrors[k]) ?? null) as keyof CustomerFormValues | null;
  }

  function contactValid() {
    return Object.keys(pickErrors(validateCustomerForm(form), CONTACT_KEYS)).length === 0;
  }

  // Dados no formato do guest-checkout-order (e lembrados neste aparelho).
  function toInput(): GuestCustomerInput {
    saveCustomerLocally(form);
    const row = toCustomerRow(form, marketingOptIn);
    return {
      ...row,
      email: form.email.trim(),
      cpf_cnpj: row.cpf_cnpj ?? undefined,
      address_line2: row.address_line2 ?? undefined,
      region: row.region ?? undefined,
    };
  }

  return {
    form,
    errors,
    remembered,
    prefilled,
    prefillSearching: prefill.searching,
    emailHasAccount: prefill.hasAccount,
    marketingOptIn,
    setMarketingOptIn,
    addressKey,
    // O endereço aparece já completo a partir do CEP, se só ele estiver lá.
    lookupOnMount: form.postalCode.replace(/\D/g, "").length === 8 && !form.addressLine1.trim(),
    handleChange,
    handleBlur,
    autosave,
    forget,
    validate,
    contactValid,
    toInput,
    draftId: () => draftIdRef.current,
    // O pedido já nasceu com esses dados: um rascunho novo (se o cliente
    // voltar ao carrinho na mesma aba) não deve reaproveitar este cliente.
    resetDraft: () => persistDraftId(null),
  };
}

export type GuestCheckout = ReturnType<typeof useGuestCheckout>;

export function GuestContactSection({
  guest,
  idPrefix,
  onLoginClick,
  onForget,
}: {
  guest: GuestCheckout;
  idPrefix: string;
  onLoginClick: () => void;
  onForget: () => void;
}) {
  const cpfHint = guest.prefillSearching ? (
    "Procurando um pedido anterior..."
  ) : guest.prefilled ? (
    "Trouxemos os dados do seu pedido anterior. Confira abaixo."
  ) : guest.emailHasAccount ? (
    <span className="text-text">
      Este e-mail já tem conta na loja.{" "}
      <button type="button" onClick={onLoginClick} className="font-semibold text-accent underline">
        Entre para usar seus dados salvos
      </button>
    </span>
  ) : undefined;

  return (
    <div className="space-y-4">
      <p className="rounded-brand bg-bg-muted px-4 py-3 text-sm text-text-muted">
        Compre sem criar senha.{" "}
        <button type="button" onClick={onLoginClick} className="font-semibold text-accent underline">
          Já tenho conta
        </button>
      </p>

      {guest.remembered && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-brand bg-success/10 px-4 py-3 text-sm text-text">
          <span>Preenchemos com os dados da sua última compra. Confira antes de seguir.</span>
          <button
            type="button"
            onClick={onForget}
            className="text-xs font-medium text-text-muted underline hover:text-accent"
          >
            Não é você? Limpar
          </button>
        </div>
      )}

      <div className="grid grid-cols-6 gap-x-3 gap-y-4 sm:gap-x-4">
        <ContactFields
          idPrefix={idPrefix}
          values={guest.form}
          errors={guest.errors}
          onChange={guest.handleChange}
          onBlur={guest.handleBlur}
          cpfHint={cpfHint}
        />
      </div>

      <p className="text-xs text-text-muted">
        Enviamos a confirmação e cada atualização do pedido para este e-mail e WhatsApp.
      </p>

      <label className="flex items-start gap-2 text-xs text-text-muted">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-accent"
          checked={guest.marketingOptIn}
          onChange={(e) => guest.setMarketingOptIn(e.target.checked)}
        />
        Quero receber ofertas e novidades da Malatrasi WoodWorks por e-mail.
      </label>
    </div>
  );
}

export function GuestAddressSection({
  guest,
  idPrefix,
}: {
  guest: GuestCheckout;
  idPrefix: string;
}) {
  return (
    <div key={guest.addressKey} className="grid grid-cols-6 gap-x-3 gap-y-4 sm:gap-x-4">
      <AddressFields
        idPrefix={idPrefix}
        values={guest.form}
        errors={guest.errors}
        onChange={guest.handleChange}
        onBlur={guest.handleBlur}
        onAutofill={guest.autosave}
        lookupOnMount={guest.lookupOnMount}
      />
    </div>
  );
}
