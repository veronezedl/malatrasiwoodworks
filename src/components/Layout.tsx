import { Outlet } from "react-router-dom";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { PageTransition } from "@/components/PageTransition";
import { CartBar } from "@/components/CartBar";
import { WhatsAppButton } from "@/components/WhatsAppButton";

export function Layout() {
  return (
    <div className="flex min-h-screen flex-col pb-[var(--cartbar-h,0px)]">
      <Header />
      <main className="flex-1">
        <PageTransition>
          <Outlet />
        </PageTransition>
      </main>
      <Footer />
      <CartBar />
      <WhatsAppButton />
    </div>
  );
}
