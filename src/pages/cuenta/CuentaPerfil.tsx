import * as React from "react";
import { useOutletContext } from "react-router-dom";
import { Camera, UserCircle } from "lucide-react";
import { updateMyCustomer, uploadAvatar } from "@/lib/api/customers";
import { formatCpfCnpj, formatPhone } from "@/lib/masks";
import {
  toCustomerRow,
  validateCustomerForm,
  type CustomerFormErrors,
  type CustomerFormValues,
} from "@/lib/customerForm";
import { AddressFields, ContactFields, FormSection } from "@/components/CustomerFields";
import type { CuentaContext } from "@/components/customer/CuentaLayout";
import { useSeo } from "@/hooks/use-seo";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";

export function CuentaPerfil() {
  useSeo("Meu perfil · Malatrasi WoodWorks", "Gerencie seus dados pessoais e endereço de entrega.");
  const { customer, refreshCustomer } = useOutletContext<CuentaContext>();
  const { showToast } = useToast();

  const [form, setForm] = React.useState<CustomerFormValues>(() => ({
    fullName: customer.full_name ?? "",
    email: customer.email ?? "",
    // Cadastros antigos podem ter o telefone/CPF sem máscara.
    phone: formatPhone(customer.phone ?? ""),
    cpfCnpj: formatCpfCnpj(customer.cpf_cnpj ?? ""),
    addressLine1: customer.address_line1 ?? "",
    addressLine2: customer.address_line2 ?? "",
    number: customer.address_number ?? "",
    neighborhood: customer.neighborhood ?? "",
    postalCode: customer.postal_code ?? "",
    city: customer.city ?? "",
    region: customer.region ?? "",
  }));
  const [errors, setErrors] = React.useState<CustomerFormErrors>({});
  const [saving, setSaving] = React.useState(false);
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  function handleChange(patch: Partial<CustomerFormValues>) {
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      for (const key of Object.keys(patch) as (keyof CustomerFormValues)[]) delete next[key];
      return next;
    });
  }

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !customer.auth_user_id) return;

    setUploadingAvatar(true);
    try {
      const avatarUrl = await uploadAvatar(customer.auth_user_id, file);
      await updateMyCustomer(customer.id, { avatar_url: avatarUrl });
      await refreshCustomer();
      showToast("Foto atualizada");
    } catch (err) {
      showToast(
        "Não foi possível enviar a foto",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const nextErrors = validateCustomerForm(form, { requireEmail: false });
    setErrors(nextErrors);
    const firstError = Object.keys(nextErrors)[0];
    if (firstError) {
      document.getElementById(`perfil-${firstError}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      const { marketing_opt_in: _optIn, ...fields } = toCustomerRow(form);
      await updateMyCustomer(customer.id, fields);
      await refreshCustomer();
      showToast("Perfil atualizado com sucesso");
    } catch (err) {
      showToast(
        "Não foi possível salvar",
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <h1 className="font-heading text-2xl font-bold text-primary">Meu perfil</h1>
      <p className="mt-1 text-sm text-text-muted">
        Gerencie sua foto, seus dados pessoais e seu endereço de entrega.
      </p>

      <div className="mt-6 flex items-center gap-4">
        <div className="relative">
          {customer.avatar_url ? (
            <img
              src={customer.avatar_url}
              alt={customer.full_name ?? ""}
              className="size-20 rounded-full object-cover"
            />
          ) : (
            <div className="flex size-20 items-center justify-center rounded-full bg-bg-muted">
              <UserCircle className="size-10 text-text-muted" />
            </div>
          )}
          <button
            type="button"
            aria-label="Trocar foto"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadingAvatar}
            className="absolute -right-1 -bottom-1 flex size-8 items-center justify-center rounded-full bg-accent text-white shadow-sm hover:bg-accent/90 disabled:opacity-50"
          >
            <Camera className="size-4" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleAvatarChange}
          />
        </div>
        <div>
          <p className="text-sm font-semibold text-primary">{customer.full_name || "Sem nome"}</p>
          <p className="text-xs text-text-muted">
            {uploadingAvatar ? "Enviando foto..." : "JPG ou PNG, até 5 MB"}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
        <FormSection title="Dados de contato">
          <ContactFields
            idPrefix="perfil"
            values={form}
            errors={errors}
            onChange={handleChange}
            emailDisabled
            cpfHint="Usado no pagamento e na nota fiscal."
          />
        </FormSection>

        <FormSection title="Endereço de entrega" description="Digite o CEP que completamos o resto.">
          <AddressFields idPrefix="perfil" values={form} errors={errors} onChange={handleChange} />
        </FormSection>

        <Button
          type="submit"
          variant="accent"
          size="lg"
          className="mt-6 w-full sm:w-auto"
          disabled={saving}
        >
          {saving ? "Salvando..." : "Salvar alterações"}
        </Button>
      </form>
    </div>
  );
}
