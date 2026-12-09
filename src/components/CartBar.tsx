import * as React from "react";
import { Link, useLocation } from "react-router-dom";
import { ShoppingCart } from "lucide-react";
import { useCart } from "@/hooks/use-cart";
import { Button } from "@/components/ui/button";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

// Páginas que já têm o próprio botão de seguir (ou em que a barra atrapalha).
const HIDDEN_ON = ["/carrinho", "/pagamento", "/pedido", "/pedido-confirmado", "/login", "/cadastro"];

// Atalho fixo no rodapé do celular para finalizar a compra, visível enquanto
// houver item no carrinho. Publica a própria altura em --cartbar-h para os
// avisos (toasts) subirem e não ficarem por baixo dela.
export function CartBar() {
  const { itemCount, subtotal, addonsTotal } = useCart();
  const { pathname } = useLocation();
  const ref = React.useRef<HTMLDivElement>(null);
  const visible = itemCount > 0 && !HIDDEN_ON.includes(pathname);

  React.useEffect(() => {
    const root = document.documentElement;
    const el = ref.current;
    if (!visible || !el) {
      root.style.removeProperty("--cartbar-h");
      return;
    }
    const sync = () => root.style.setProperty("--cartbar-h", `${el.offsetHeight}px`);
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--cartbar-h");
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      ref={ref}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-black/10 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-6px_20px_rgba(0,0,0,0.06)] lg:hidden"
    >
      <div className="flex items-center gap-3">
        <Link to="/carrinho" className="flex min-w-0 items-center gap-2.5" aria-label="Ver carrinho">
          <span className="relative">
            <ShoppingCart className="size-6 text-primary" />
            <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-primary">
              {itemCount}
            </span>
          </span>
          <span className="font-heading text-base font-bold text-primary">
            {currency.format(subtotal + addonsTotal)}
          </span>
        </Link>
        <Button asChild variant="accent" className="ml-auto flex-1">
          <Link to="/carrinho">Finalizar pedido</Link>
        </Button>
      </div>
    </div>
  );
}
