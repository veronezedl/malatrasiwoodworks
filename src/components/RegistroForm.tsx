import * as React from "react";
import { useNavigate } from "react-router-dom";
import { MailCheck } from "lucide-react";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { ensureCustomerProfile } from "@/lib/api/customers";
import {
  initialCustomerForm,
  loadSavedCustomer,
  saveCustomerLocally,
  toCustomerRow,
  prefillPatch,
  validateCustomerForm,
  type CustomerFormErrors,
  type CustomerFormValues,
} from "@/lib/customerForm";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { AddressFields, ContactFields, Field, FormSection } from "@/components/CustomerFields";
import { useCustomerPrefill } from "@/hooks/use-customer-prefill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmailSuggestion } from "@/components/EmailSuggestion";

interface RegistroFormProps {
  idPrefix?: string;
  // Se false (uso em popup), não navega para outra página ao terminar:
  // deixa o caller decidir o que fazer via onSuccess.
  redirect?: boolean;
  onSuccess?: () => void;
  onLoginClick?: () => void;
  // No carrinho: enquanto a conta não é ativada pelo e-mail, o cliente pode
  // finalizar a compra sem conta (com os mesmos dados já preenchidos).
  onContinueAsGuest?: () => void;
}

// Para onde o link de ativação do e-mail leva o cliente. Precisa estar na
// lista "Redirect URLs" do Supabase (Authentication → URL Configuration).
function confirmationRedirect() {
  return `${window.location.origin}/conta`;
}

export function RegistroForm({
  idPrefix = "registro",
  redirect = true,
  onSuccess,
  onLoginClick,
  onContinueAsGuest,
}: RegistroFormProps) {
  const navigate = useNavigate();
  const { showToast } = useToast();
  // Se já há uma sessão ativa (ex. após redefinir a senha de uma conta que
  // nunca completou a ficha de cliente), não faz sentido criar um usuário
  // novo do Supabase Auth — só falta salvar os dados de cliente.
  const { session } = useAuth();
  const hasSession = !!session;
  const [form, setForm] = React.useState<CustomerFormValues>(() =>
    initialCustomerForm(session?.user.email ? { email: session.user.email } : {}),
  );
  const [remembered] = React.useState(() => !hasSession && !!loadSavedCustomer()?.fullName);
  const [password, setPassword] = React.useState("");
  const [passwordError, setPasswordError] = React.useState<string | null>(null);
  const [marketingOptIn, setMarketingOptIn] = React.useState(false);
  const [errors, setErrors] = React.useState<CustomerFormErrors>({});
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = React.useState<string | null>(null);
  const [resending, setResending] = React.useState(false);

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
  const { searching: searchingPrefill, hasAccount: emailHasAccount } = useCustomerPrefill({
    email: form.email,
    cpfCnpj: form.cpfCnpj,
    onFound: (found) => {
      const patch = prefillPatch(formRef.current, found);
      if (Object.keys(patch).length === 0) return;
      handleChange(patch);
      setPrefilled(true);
    },
  });
  const cpfHint = searchingPrefill ? (
    "Procurando um pedido anterior..."
  ) : prefilled ? (
    "Trouxemos os dados do seu pedido anterior. Confira abaixo."
  ) : emailHasAccount ? (
    <span className="text-text">
      Este e-mail já tem conta na loja.{" "}
      {onLoginClick ? (
        <button type="button" onClick={onLoginClick} className="font-semibold text-accent underline">
          Entre para usar seus dados salvos
        </button>
      ) : (
        "Entre na sua conta para usar seus dados salvos."
      )}
    </span>
  ) : undefined;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const nextErrors = validateCustomerForm(form, { requireEmail: !hasSession });
    const nextPasswordError =
      !hasSession && password.length < 8 ? "A senha deve ter pelo menos 8 caracteres." : null;
    setErrors(nextErrors);
    setPasswordError(nextPasswordError);
    if (nextPasswordError || Object.keys(nextErrors).length > 0) {
      const first = nextErrors.email
        ? "email"
        : nextPasswordError
          ? "password"
          : Object.keys(nextErrors)[0];
      document.getElementById(`${idPrefix}-${first}`)?.focus();
      return;
    }

    if (!isSupabaseConfigured) {
      setFormError(
        "O cadastro ainda não está disponível: falta configurar a conexão com o banco de dados.",
      );
      return;
    }

    // Lembra os dados neste aparelho (checkout sem conta, próximo cadastro).
    saveCustomerLocally(form);
    const row = toCustomerRow(form, marketingOptIn);

    setSubmitting(true);
    try {
      let user = session?.user ?? null;

      if (!hasSession) {
        const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
          email: form.email.trim(),
          password,
          options: {
            emailRedirectTo: confirmationRedirect(),
            // Guardados no usuário: quando ele ativar a conta pelo link do
            // e-mail, a ficha de cliente nasce com esses dados (ver
            // ensureCustomerProfile) — sem precisar digitar de novo.
            data: { full_name: row.full_name, customer_profile: row },
          },
        });
        if (signUpError) throw signUpError;

        if (signUpData.user && signUpData.user.identities?.length === 0) {
          throw new Error("Já existe uma conta com este email. Faça login para continuar.");
        }

        if (!signUpData.session) {
          setPendingEmail(form.email.trim());
          return;
        }
        user = signUpData.user;
      }

      if (!user) throw new Error("Não foi possível completar o cadastro. Tente novamente.");
      await ensureCustomerProfile(user, row);

      showToast("Conta criada com sucesso", "Agora você já pode ver seus pedidos.");
      if (redirect) navigate(hasSession ? "/conta" : "/");
      onSuccess?.();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Não foi possível completar o cadastro. Tente novamente.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    if (!pendingEmail) return;
    setResending(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: pendingEmail,
      options: { emailRedirectTo: confirmationRedirect() },
    });
    setResending(false);
    showToast(
      error ? "Não foi possível reenviar" : "E-mail reenviado",
      error ? error.message : `Confira a caixa de entrada (e o spam) de ${pendingEmail}.`,
    );
  }

  if (pendingEmail) {
    return (
      <div className="flex flex-col items-center py-2 text-center">
        <div className="flex size-14 items-center justify-center rounded-full bg-success/10">
          <MailCheck className="size-7 text-success" />
        </div>
        <h2 className="mt-4 font-heading text-xl font-bold text-primary">Falta só ativar sua conta</h2>
        <p className="mt-2 max-w-md text-sm text-text-muted">
          Enviamos um link de ativação para <strong className="text-text">{pendingEmail}</strong>.
          Clique nele para entrar — seus dados de contato e endereço já ficam salvos na conta, não
          precisa digitar de novo.
        </p>
        <p className="mt-2 text-xs text-text-muted">Não chegou? Confira o spam ou reenvie.</p>
        <div className="mt-5 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          {onContinueAsGuest && (
            <Button variant="accent" onClick={onContinueAsGuest}>
              Finalizar compra agora
            </Button>
          )}
          <Button variant="outline" onClick={handleResend} disabled={resending}>
            {resending ? "Reenviando..." : "Reenviar e-mail"}
          </Button>
        </div>
        {onContinueAsGuest && (
          <p className="mt-3 max-w-md text-xs text-text-muted">
            A compra fica vinculada à sua conta assim que você ativá-la.
          </p>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {formError && (
        <div className="rounded-brand bg-accent/10 px-4 py-3 text-sm font-medium text-accent">
          {formError}
        </div>
      )}

      {remembered && (
        <div className="rounded-brand bg-success/10 px-4 py-3 text-sm text-text">
          Preenchemos com os dados da sua última compra. Confira e crie sua senha.
        </div>
      )}

      {hasSession ? (
        <p className="text-sm text-text-muted">
          Sessão iniciada como <strong>{session!.user.email}</strong>. Só precisamos de mais alguns
          dados para completar sua conta.
        </p>
      ) : (
        <FormSection step={1} title="Acesso" description="Você entra na loja com este e-mail e senha.">
          <Field
            id={`${idPrefix}-email`}
            label="Email"
            required
            error={errors.email}
            className="sm:col-span-3"
          >
            <Input
              id={`${idPrefix}-email`}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={form.email}
              onChange={(e) => handleChange({ email: e.target.value.trim() })}
              aria-invalid={!!errors.email}
              aria-required="true"
            />
            <EmailSuggestion email={form.email} onAccept={(email) => handleChange({ email })} />
          </Field>
          <Field
            id={`${idPrefix}-password`}
            label="Senha"
            required
            error={passwordError ?? undefined}
            hint="Mínimo de 8 caracteres."
            className="sm:col-span-3"
          >
            <Input
              id={`${idPrefix}-password`}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setPasswordError(null);
              }}
              aria-invalid={!!passwordError}
              aria-required="true"
            />
          </Field>
        </FormSection>
      )}

      <FormSection step={hasSession ? 1 : 2} title="Seus dados">
        <ContactFields
          idPrefix={idPrefix}
          values={form}
          errors={errors}
          onChange={handleChange}
          showEmail={false}
          cpfHint={cpfHint}
        />
      </FormSection>

      <FormSection
        step={hasSession ? 2 : 3}
        title="Endereço de entrega"
        description="Digite o CEP que completamos o resto."
      >
        <AddressFields
          idPrefix={idPrefix}
          values={form}
          errors={errors}
          onChange={handleChange}
          lookupOnMount={!form.addressLine1}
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
          {submitting ? "Criando conta..." : hasSession ? "Salvar dados" : "Criar conta"}
        </Button>
        <p className="mt-2 text-center text-xs text-text-muted">
          <span className="text-accent">*</span> Campos obrigatórios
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
