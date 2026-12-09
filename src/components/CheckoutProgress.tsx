import { ArrowLeft, Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type CheckoutStep = "carrinho" | "dados" | "entrega" | "pagamento";

export const CHECKOUT_STEPS: { key: CheckoutStep; label: string }[] = [
  { key: "carrinho", label: "Carrinho" },
  { key: "dados", label: "Seus dados" },
  { key: "entrega", label: "Entrega" },
  { key: "pagamento", label: "Pagamento" },
];

// Cabeçalho do checkout em etapas: título da etapa, voltar e barra de
// progresso. As etapas já feitas podem ser tocadas para voltar a elas.
export function CheckoutProgress({
  current,
  onBack,
  onStepClick,
}: {
  current: CheckoutStep;
  onBack?: () => void;
  onStepClick?: (step: CheckoutStep) => void;
}) {
  const currentIndex = CHECKOUT_STEPS.findIndex((s) => s.key === current);
  return (
    <div>
      <div className="flex items-center gap-2">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="-ml-1.5 rounded-full p-1.5 text-text-muted transition-colors hover:bg-bg-muted hover:text-primary"
            aria-label="Voltar"
          >
            <ArrowLeft className="size-5" />
          </button>
        )}
        <h1 className="font-heading text-2xl font-bold text-primary sm:text-3xl">
          {current === "carrinho" ? "Seu carrinho" : CHECKOUT_STEPS[currentIndex].label}
        </h1>
      </div>
      <ol className="mt-4 grid grid-cols-4 gap-1.5" aria-label="Etapas da compra">
        {CHECKOUT_STEPS.map((step, i) => {
          const done = i < currentIndex;
          const active = i === currentIndex;
          const clickable = done && !!onStepClick;
          return (
            <li key={step.key}>
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && onStepClick?.(step.key)}
                aria-current={active ? "step" : undefined}
                className="flex w-full flex-col gap-1.5 text-left disabled:cursor-default"
              >
                <span
                  className={cn(
                    "h-1.5 w-full rounded-full transition-colors",
                    done ? "bg-success" : active ? "bg-accent" : "bg-black/10",
                  )}
                />
                <span
                  className={cn(
                    "flex items-center gap-1 text-[11px] font-medium leading-tight sm:text-xs",
                    active ? "text-primary" : done ? "text-text" : "text-text-muted",
                  )}
                >
                  {done && <Check className="size-3 shrink-0 text-success" />}
                  {step.label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
