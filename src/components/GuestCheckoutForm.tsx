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
import { AddressFields, ContactFields, FormSection } from "@/components/CustomerFields";
import { useCustomerPrefill } from "@/hooks/use-customer-prefill";
import { Button } from "@/components/ui/button";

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

const ADDRESS_KEYS: (keyof CustomerFormValues)[] = [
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

interface GuestCheckoutFormProps {
  idPrefix?: string;
  // CEP já informado no carrinho (pré-preenche e busca o endereço).
  initialPostalCode?: string;
  onLoginClick?: () => void;
  onSubmit: (customer: GuestCustomerInput, draftCustomerId: string | null) => Promise<void>;
}

// Monta o estado inicial: dados lembrados da última compra neste aparelho
// e, se o cliente digitou outro CEP no carrinho, o endereço desse CEP.
function buildInitialState(initialPostalCode?: string) {
  const values = initialCustomerForm();
  const cartCep = (initialPostalCode ?? "").replace(/\D/g, "");
  let lookup = values.postalCode.replace(/\D/g, "").length === 8 && !values.addressLine1;
  if (cartCep.length === 8 && cartCep !== values.postalCode.replace(/\D/g, "")) {
    values.postalCode = initialPostalCode!;
    for (const key of ADDRESS_KEYS) values[key] = "";
    lookup = true;
  }
  return { values, lookup };
}

export function GuestCheckoutForm({
  idPrefix = "guest",
  initialPostalCode,
  onLoginClick,
  onSubmit,
}: GuestCheckoutFormProps) {
  const [initial] = React.useState(() => buildInitialState(initialPostalCode));
  const [form, setForm] = React.useState<CustomerFormValues>(initial.values);
  const [remembered, setRemembered] = React.useState(() => !!loadSavedCustomer()?.fullName);
  const [marketingOptIn, setMarketingOptIn] = React.useState(false);
  const [errors, setErrors] = React.useState<CustomerFormErrors>({});
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [formKey, setFormKey] = React.useState(0);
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

  // Com e-mail + CPF válidos, completa o que falta com os dados de um
  // pedido anterior feito sem conta (só preenche campos vazios).
  const formRef = React.useRef(form);
  formRef.current = form;
  const [prefilled, setPrefilled] = React.useState(false);
  const { searching: searchingPrefill } = useCustomerPrefill({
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
  const cpfHint = searchingPrefill
    ? "Procurando um pedido anterior..."
    : prefilled
      ? "Trouxemos os dados do seu pedido anterior. Confira abaixo."
      : undefined;

  function handleBlur(key: keyof CustomerFormValues) {
    const value = form[key];
    if (!value.trim()) return;
    autosave({ [key]: value });
  }

  function handleForget() {
    clearSavedCustomer();
    setRemembered(false);
    setForm({ ...emptyCustomerForm, postalCode: initialPostalCode ?? "" });
    setErrors({});
    // Remonta os campos para refazer a busca do CEP do carrinho.
    setFormKey((k) => k + 1);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const nextErrors = validateCustomerForm(form);
    setErrors(nextErrors);
    const firstError = Object.keys(nextErrors)[0];
    if (firstError) {
      document.getElementById(`${idPrefix}-${firstError}`)?.focus();
      return;
    }

    // Lembra os dados antes de sair para o Mercado Pago: na próxima compra
    // (ou ao criar a conta) o cliente não digita tudo de novo.
    saveCustomerLocally(form);

    setSubmitting(true);
    try {
      const row = toCustomerRow(form, marketingOptIn);
      await onSubmit(
        {
          ...row,
          email: form.email.trim(),
          cpf_cnpj: row.cpf_cnpj ?? undefined,
          address_line2: row.address_line2 ?? undefined,
          region: row.region ?? undefined,
        },
        draftIdRef.current,
      );
      // O pedido já nasceu com esses dados — um rascunho novo (se reabrir o
      // checkout na mesma aba) não deve reaproveitar este cliente.
      persistDraftId(null);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Não foi possível concluir o pedido. Tente novamente.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4" key={formKey}>
      {formError && (
        <div className="rounded-brand bg-accent/10 px-4 py-3 text-sm font-medium text-accent">
          {formError}
        </div>
      )}

      {remembered && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-brand bg-success/10 px-4 py-3 text-sm text-text">
          <span>Preenchemos com os dados da sua última compra. Confira antes de seguir.</span>
          <button
            type="button"
            onClick={handleForget}
            className="text-xs font-medium text-text-muted underline hover:text-accent"
          >
            Não é você? Limpar
          </button>
        </div>
      )}

      <FormSection step={1} title="Seus dados" description="Para enviarmos a confirmação e falarmos com você sobre o pedido.">
        <ContactFields
          idPrefix={idPrefix}
          values={form}
          errors={errors}
          onChange={handleChange}
          onBlur={handleBlur}
          cpfHint={cpfHint}
        />
      </FormSection>

      <FormSection step={2} title="Endereço de entrega" description="Digite o CEP que completamos o resto.">
        <AddressFields
          idPrefix={idPrefix}
          values={form}
          errors={errors}
          onChange={handleChange}
          onBlur={handleBlur}
          onAutofill={autosave}
          lookupOnMount={initial.lookup || formKey > 0}
        />
      </FormSection>

      <label className="flex items-start gap-2 px-1 text-xs text-text-muted">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-accent"
          checked={marketingOptIn}
          onChange={(e) => setMarketingOptIn(e.target.checked)}
        />
        Quero receber ofertas e novidades da Malatrasi WoodWorks por email.
      </label>

      <div>
        <Button type="submit" variant="accent" size="lg" className="w-full" disabled={submitting}>
          {submitting ? "Processando..." : "Ir para o pagamento"}
        </Button>
        <p className="mt-2 text-center text-xs text-text-muted">
          <span className="text-accent">*</span> Campos obrigatórios · Você escolhe Pix, cartão ou
          boleto na próxima etapa, no Mercado Pago.
        </p>
      </div>

      {onLoginClick && (
        <p className="text-center text-sm text-text-muted">
          Já tem conta?{" "}
          <button type="button" onClick={onLoginClick} className="font-medium text-accent hover:underline">
            Entrar
          </button>
        </p>
      )}
    </form>
  );
}
