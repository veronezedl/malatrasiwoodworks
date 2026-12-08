import * as React from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { PageTransition } from "@/components/PageTransition";
import { useToast } from "@/hooks/use-toast";

// Links de e-mail do Supabase (ativação de conta, redefinição de senha)
// voltam com o erro no fragmento da URL quando estão vencidos ou já foram
// usados, ex: #error=access_denied&error_code=otp_expired. Em vez de deixar
// o cliente numa página sem explicação, avisa e leva para o login.
function useAuthLinkErrors() {
  const { showToast } = useToast();
  const navigate = useNavigate();

  React.useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash.includes("error")) return;
    const params = new URLSearchParams(hash);
    const code = params.get("error_code");
    if (!params.get("error")) return;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    showToast(
      "Este link não vale mais",
      code === "otp_expired"
        ? "O link do e-mail venceu ou já foi usado. Se a conta já foi ativada, é só entrar; senão, peça um novo link."
        : "Não foi possível validar o link do e-mail. Entre com seu e-mail e senha ou peça um novo link.",
    );
    navigate("/login", { replace: true });
    // Só na primeira carga da página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export function Layout() {
  useAuthLinkErrors();
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex-1">
        <PageTransition>
          <Outlet />
        </PageTransition>
      </main>
      <Footer />
    </div>
  );
}
