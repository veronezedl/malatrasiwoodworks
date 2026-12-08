import * as React from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlert, CircleCheck } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { authRedirect, type AuthRedirect } from "@/lib/auth-redirect";

interface Notice {
  ok: boolean;
  title: string;
  text: string;
  primary: { label: string; to: string };
  secondary?: { label: string; to: string };
}

function noticeFor(r: AuthRedirect): Notice | null {
  if (r.errorCode || r.error) {
    const expired = r.errorCode === "otp_expired" || /expired|invalid/i.test(r.error ?? "");
    return {
      ok: false,
      title: expired ? "Este link não vale mais" : "Não foi possível abrir o link",
      text: expired
        ? "O link do e-mail venceu ou já foi usado. Se você já ativou sua conta, é só entrar com seu e-mail e senha. Se esqueceu a senha, peça um link novo."
        : "Algo deu errado ao abrir o link do e-mail. Tente entrar com seu e-mail e senha ou peça um link novo.",
      primary: { label: "Entrar", to: "/login" },
      secondary: { label: "Esqueci minha senha", to: "/recuperar-senha" },
    };
  }
  if (r.type === "signup") {
    return {
      ok: true,
      title: "Conta ativada!",
      text: "Seu e-mail foi confirmado e sua conta na Malatrasi WoodWorks está pronta. Você já entrou e pode acompanhar seus pedidos e orçamentos por lá.",
      primary: { label: "Ir para minha conta", to: "/conta" },
      secondary: { label: "Ver produtos", to: "/produtos" },
    };
  }
  if (r.type === "email_change") {
    return {
      ok: true,
      title: "E-mail confirmado",
      text: "A troca do e-mail da sua conta foi confirmada. Use o novo e-mail nos próximos acessos.",
      primary: { label: "Ir para minha conta", to: "/conta" },
    };
  }
  return null;
}

// Links que levam à tela de criar/trocar senha.
const PASSWORD_TYPES = new Set(["recovery", "invite"]);
let passwordRedirectHandled = false;

// Mensagem ao voltar de um link de e-mail do Supabase (ativação de conta,
// troca de e-mail ou link vencido). Aparece em qualquer página em que o
// cliente cair, mesmo se o Supabase mandar para a home.
export function AuthRedirectNotice() {
  const navigate = useNavigate();
  const [notice, setNotice] = React.useState<Notice | null>(() =>
    authRedirect ? noticeFor(authRedirect) : null,
  );

  // Link de "Esqueci minha senha" ou de convite: se o Supabase devolveu o
  // cliente para outra página (ex.: a home), leva direto para a tela de
  // nova senha. Só uma vez — sem a trava o cliente ficaria preso nela.
  React.useEffect(() => {
    if (passwordRedirectHandled) return;
    passwordRedirectHandled = true;
    if (
      authRedirect?.type &&
      PASSWORD_TYPES.has(authRedirect.type) &&
      !authRedirect.errorCode &&
      window.location.pathname !== "/redefinir-senha"
    ) {
      // mantém o #access_token=... caso o Supabase ainda não tenha lido
      navigate({ pathname: "/redefinir-senha", hash: window.location.hash }, { replace: true });
    }
  }, [navigate]);

  React.useEffect(() => {
    // O Supabase só limpa o endereço quando o link deu certo: no erro,
    // tira o #error=... da barra de endereço aqui.
    if (notice && !notice.ok && window.location.hash.includes("error")) {
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
  }, [notice]);

  function go(to: string) {
    setNotice(null);
    navigate(to);
  }

  return (
    <Dialog open={!!notice} onOpenChange={(open) => !open && setNotice(null)}>
      {notice && (
        <DialogContent className="max-w-sm text-center">
          <div className="flex justify-center">
            {notice.ok ? (
              <CircleCheck className="size-12 text-success" />
            ) : (
              <CircleAlert className="size-12 text-accent" />
            )}
          </div>
          <DialogHeader>
            <DialogTitle className="text-center">{notice.title}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-text-muted">{notice.text}</p>
          <div className="mt-2 flex flex-col gap-2">
            <Button onClick={() => go(notice.primary.to)}>{notice.primary.label}</Button>
            {notice.secondary && (
              <Button variant="outline" onClick={() => go(notice.secondary!.to)}>
                {notice.secondary.label}
              </Button>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
