import { suggestEmail } from "@/lib/emailTypos";

// "Você quis dizer fulano@gmail.com?" abaixo do campo de e-mail, com um
// botão que corrige na hora.
export function EmailSuggestion({
  email,
  onAccept,
}: {
  email: string;
  onAccept: (fixed: string) => void;
}) {
  const suggestion = suggestEmail(email);
  if (!suggestion) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 rounded-brand bg-accent/10 px-2.5 py-1.5 text-xs text-text" role="status">
      <span>
        Você quis dizer <strong className="font-semibold">{suggestion}</strong>?
      </span>
      <button
        type="button"
        onClick={() => onAccept(suggestion)}
        className="font-semibold text-primary underline underline-offset-2 hover:text-accent"
      >
        Corrigir
      </button>
    </p>
  );
}
