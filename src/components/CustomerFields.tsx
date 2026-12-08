import * as React from "react";
import { BR_STATES } from "@/data/states";
import { formatCep } from "@/lib/cep";
import { formatCpfCnpj, formatPhone } from "@/lib/masks";
import { useCepLookup } from "@/hooks/use-cep-lookup";
import type { CustomerFormErrors, CustomerFormValues } from "@/lib/customerForm";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredMark } from "@/components/ui/required-mark";
import { Select } from "@/components/ui/select";
import { EmailSuggestion } from "@/components/EmailSuggestion";

type Key = keyof CustomerFormValues;

interface FieldsProps {
  idPrefix: string;
  values: CustomerFormValues;
  errors: CustomerFormErrors;
  onChange: (patch: Partial<CustomerFormValues>) => void;
  onBlur?: (key: Key) => void;
}

// Bloco numerado ("1 Seus dados", "2 Entrega") usado nos formulários longos
// de cadastro e checkout, para o cliente enxergar as etapas.
export function FormSection({
  step,
  title,
  description,
  children,
  className,
}: {
  step?: number;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-brand border border-black/10 bg-white p-4 sm:p-5", className)}>
      <div className="flex items-start gap-3">
        {step !== undefined && (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-primary">
            {step}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="font-heading text-base font-semibold text-primary">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-text-muted">{description}</p>}
        </div>
      </div>
      <div className="mt-4 grid grid-cols-6 gap-x-3 gap-y-4 sm:gap-x-4">{children}</div>
    </section>
  );
}

export function Field({
  id,
  label,
  required,
  error,
  hint,
  className,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  hint?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("col-span-6 space-y-1.5", className)}>
      <Label htmlFor={id}>
        {label}
        {required && <RequiredMark />}
      </Label>
      {children}
      {error ? (
        <p className="text-xs text-accent">{error}</p>
      ) : (
        hint && <p className="text-xs text-text-muted">{hint}</p>
      )}
    </div>
  );
}

export function ContactFields({
  idPrefix,
  values,
  errors,
  onChange,
  onBlur,
  showEmail = true,
  emailDisabled = false,
  cpfHint = "Com o CPF trazemos os dados de um pedido anterior.",
}: FieldsProps & { showEmail?: boolean; emailDisabled?: boolean; cpfHint?: React.ReactNode }) {
  const id = (key: Key) => `${idPrefix}-${key}`;
  const email = showEmail && (
    <Field id={id("email")} label="Email" required error={errors.email} className="sm:col-span-3">
      <Input
        id={id("email")}
        type="email"
        autoComplete="email"
        inputMode="email"
        value={values.email}
        disabled={emailDisabled}
        onChange={(e) => onChange({ email: e.target.value.trim() })}
        onBlur={() => onBlur?.("email")}
        aria-invalid={!!errors.email}
        aria-required="true"
      />
      {!emailDisabled && (
        <EmailSuggestion email={values.email} onAccept={(email) => onChange({ email })} />
      )}
    </Field>
  );
  const cpf = (
    <Field
      id={id("cpfCnpj")}
      label="CPF / CNPJ"
      required
      error={errors.cpfCnpj}
      hint={cpfHint}
      className="sm:col-span-3"
    >
      <Input
        id={id("cpfCnpj")}
        inputMode="numeric"
        placeholder="000.000.000-00"
        value={values.cpfCnpj}
        onChange={(e) => onChange({ cpfCnpj: formatCpfCnpj(e.target.value) })}
        onBlur={() => onBlur?.("cpfCnpj")}
        aria-invalid={!!errors.cpfCnpj}
        aria-required="true"
      />
    </Field>
  );
  const phone = (
    <Field
      id={id("phone")}
      label="Telefone (WhatsApp)"
      required
      error={errors.phone}
      className="sm:col-span-3"
    >
      <Input
        id={id("phone")}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        placeholder="(11) 99999-9999"
        value={values.phone}
        onChange={(e) => onChange({ phone: formatPhone(e.target.value) })}
        onBlur={() => onBlur?.("phone")}
        aria-invalid={!!errors.phone}
        aria-required="true"
      />
    </Field>
  );
  const name = (
    <Field
      id={id("fullName")}
      label="Nome completo"
      required
      error={errors.fullName}
      className={showEmail ? "sm:col-span-3" : undefined}
    >
      <Input
        id={id("fullName")}
        autoComplete="name"
        value={values.fullName}
        onChange={(e) => onChange({ fullName: e.target.value })}
        onBlur={() => onBlur?.("fullName")}
        aria-invalid={!!errors.fullName}
        aria-required="true"
      />
    </Field>
  );
  // E-mail + CPF vêm primeiro: são a chave para achar um pedido anterior
  // e completar o resto sozinho.
  return showEmail ? (
    <>
      {email}
      {cpf}
      {name}
      {phone}
    </>
  ) : (
    <>
      {cpf}
      {phone}
      {name}
    </>
  );
}

export function AddressFields({
  idPrefix,
  values,
  errors,
  onChange,
  onBlur,
  onAutofill,
  lookupOnMount = false,
}: FieldsProps & {
  // Chamado com os campos preenchidos pela busca do CEP (ex.: autosave).
  onAutofill?: (patch: Partial<CustomerFormValues>) => void;
  // Busca o endereço do CEP que já veio preenchido (ex.: CEP do carrinho).
  lookupOnMount?: boolean;
}) {
  const id = (key: Key) => `${idPrefix}-${key}`;
  const focusAfterLookupRef = React.useRef(false);

  const cep = useCepLookup((address) => {
    const patch: Partial<CustomerFormValues> = {
      ...(address.street ? { addressLine1: address.street } : {}),
      ...(address.neighborhood ? { neighborhood: address.neighborhood } : {}),
      ...(address.city ? { city: address.city } : {}),
      ...(address.uf ? { region: address.uf } : {}),
    };
    onChange(patch);
    onAutofill?.(patch);
    if (!focusAfterLookupRef.current) return;
    focusAfterLookupRef.current = false;
    document.getElementById(id(address.street ? "number" : "addressLine1"))?.focus();
  });

  React.useEffect(() => {
    if (lookupOnMount && values.postalCode.replace(/\D/g, "").length === 8) {
      cep.search(values.postalCode);
    }
    // Só no primeiro render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleCepChange(value: string) {
    const masked = formatCep(value);
    onChange({ postalCode: masked });
    focusAfterLookupRef.current = true;
    cep.search(masked);
  }

  const cepHint =
    cep.status === "loading" ? (
      "Buscando endereço..."
    ) : cep.status === "notfound" ? (
      "CEP não encontrado. Preencha o endereço."
    ) : cep.status === "error" ? (
      "Não foi possível buscar. Preencha o endereço."
    ) : (
      <a
        href="https://buscacepinter.correios.com.br/app/endereco/index.php"
        target="_blank"
        rel="noreferrer"
        className="hover:text-accent hover:underline"
      >
        Não sei meu CEP
      </a>
    );

  return (
    <>
      <Field
        id={id("postalCode")}
        label="CEP"
        required
        error={errors.postalCode}
        hint={cepHint}
        className="sm:col-span-2"
      >
        <Input
          id={id("postalCode")}
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder="00000-000"
          maxLength={9}
          value={values.postalCode}
          onChange={(e) => handleCepChange(e.target.value)}
          onBlur={() => onBlur?.("postalCode")}
          aria-invalid={!!errors.postalCode}
          aria-required="true"
        />
      </Field>
      <Field
        id={id("addressLine1")}
        label="Endereço"
        required
        error={errors.addressLine1}
        className="sm:col-span-4"
      >
        <Input
          id={id("addressLine1")}
          autoComplete="address-line1"
          placeholder="Rua, avenida..."
          value={values.addressLine1}
          onChange={(e) => onChange({ addressLine1: e.target.value })}
          onBlur={() => onBlur?.("addressLine1")}
          aria-invalid={!!errors.addressLine1}
          aria-required="true"
        />
      </Field>
      <Field id={id("number")} label="Número" required error={errors.number} className="col-span-2">
        <Input
          id={id("number")}
          placeholder="123 ou S/N"
          value={values.number}
          onChange={(e) => onChange({ number: e.target.value })}
          onBlur={() => onBlur?.("number")}
          aria-invalid={!!errors.number}
          aria-required="true"
        />
      </Field>
      <Field id={id("addressLine2")} label="Complemento" className="col-span-4">
        <Input
          id={id("addressLine2")}
          autoComplete="address-line2"
          placeholder="Apto, bloco (opcional)"
          value={values.addressLine2}
          onChange={(e) => onChange({ addressLine2: e.target.value })}
          onBlur={() => onBlur?.("addressLine2")}
        />
      </Field>
      <Field
        id={id("neighborhood")}
        label="Bairro"
        required
        error={errors.neighborhood}
        className="sm:col-span-2"
      >
        <Input
          id={id("neighborhood")}
          value={values.neighborhood}
          onChange={(e) => onChange({ neighborhood: e.target.value })}
          onBlur={() => onBlur?.("neighborhood")}
          aria-invalid={!!errors.neighborhood}
          aria-required="true"
        />
      </Field>
      <Field id={id("city")} label="Cidade" required error={errors.city} className="col-span-4 sm:col-span-2">
        <Input
          id={id("city")}
          autoComplete="address-level2"
          value={values.city}
          onChange={(e) => onChange({ city: e.target.value })}
          onBlur={() => onBlur?.("city")}
          aria-invalid={!!errors.city}
          aria-required="true"
        />
      </Field>
      <Field id={id("region")} label="Estado" required error={errors.region} className="col-span-2">
        <Select
          id={id("region")}
          autoComplete="address-level1"
          value={values.region}
          onChange={(e) => {
            onChange({ region: e.target.value });
            onAutofill?.({ region: e.target.value });
          }}
          aria-invalid={!!errors.region}
        >
          <option value="">UF</option>
          {BR_STATES.map((s) => (
            <option key={s.uf} value={s.uf}>
              {s.uf}
            </option>
          ))}
        </Select>
      </Field>
    </>
  );
}
