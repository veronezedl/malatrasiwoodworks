import * as React from "react";
import { fetchCustomerPrefill } from "@/lib/api/customers";
import type { PrefillCustomer } from "@/lib/customerForm";
import { isValidCpfCnpj, onlyDigits } from "@/lib/masks";

// Assim que o cliente termina de digitar um e-mail e um CPF/CNPJ válidos,
// procura um pedido anterior feito sem conta com esse par e entrega os
// dados para preencher o formulário. Cada par é consultado uma vez só.
// Se o e-mail já tem conta, avisa (hasAccount) para o formulário sugerir o
// login — os dados de quem tem conta não são devolvidos por aqui.
export function useCustomerPrefill({
  email,
  cpfCnpj,
  excludeId,
  onFound,
}: {
  email: string;
  cpfCnpj: string;
  excludeId?: () => string | null;
  onFound: (customer: PrefillCustomer) => void;
}) {
  const lastKey = React.useRef("");
  const onFoundRef = React.useRef(onFound);
  onFoundRef.current = onFound;
  const excludeRef = React.useRef(excludeId);
  excludeRef.current = excludeId;
  const [searching, setSearching] = React.useState(false);
  const [hasAccount, setHasAccount] = React.useState(false);

  React.useEffect(() => {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || !isValidCpfCnpj(cpfCnpj)) {
      setHasAccount(false);
      return;
    }
    const key = `${cleanEmail}|${onlyDigits(cpfCnpj)}`;
    if (key === lastKey.current) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      lastKey.current = key;
      setSearching(true);
      const result = await fetchCustomerPrefill(cleanEmail, cpfCnpj, excludeRef.current?.());
      if (cancelled) return;
      setSearching(false);
      setHasAccount(result.hasAccount);
      if (result.customer) onFoundRef.current(result.customer);
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [email, cpfCnpj]);

  return { searching, hasAccount };
}
