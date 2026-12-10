import * as React from "react";
import type { Product } from "@/data/products";
import type { ComboWithItems, DbAddon, PriceTier } from "@/types/database";
import { unitPriceForQty } from "@/lib/pricing";

export interface CartItem {
  // Identifica a LINHA do carrinho. O mesmo produto pode ter várias linhas
  // (ex.: 3 tábuas com cabo queimado e 3 sem), então o slug não basta.
  // Ausente nos carrinhos salvos antes disso: vira o próprio slug ao ler.
  lineId: string;
  id: string;
  // Chave da linha no carrinho: o slug do produto, ou "combo:<id>" para kits.
  slug: string;
  // Ausente nos carrinhos salvos antes dos kits existirem = produto.
  kind?: "product" | "combo";
  name: string;
  // Preço base do produto (as faixas progressivas se aplicam sobre ele) ou o
  // preço fechado do kit.
  price: number;
  // Preço da promoção ativa (substitui o preço base enquanto durar).
  promoPrice?: number | null;
  // Peso de uma unidade (kg); null/ausente = peso não cadastrado.
  unitWeightKg?: number | null;
  priceTiers?: PriceTier[];
  components?: { name: string; quantity: number }[];
  // Adicionais escolhidos para esta linha; o valor de cada um é multiplicado
  // pela quantidade da linha.
  addons?: { id: string; name: string; price: number }[];
  image: string;
  quantity: number;
}

// Peso total do carrinho; `complete` é falso se algum item não tem peso cadastrado.
export function cartWeight(items: CartItem[]): { kg: number; complete: boolean } {
  let kg = 0;
  let complete = true;
  for (const item of items) {
    if (item.unitWeightKg == null) complete = false;
    else kg += item.unitWeightKg * item.quantity;
  }
  return { kg: Math.round(kg * 1000) / 1000, complete };
}

// Peso de um kit = soma dos pesos dos produtos que o compõem.
function comboWeightKg(combo: ComboWithItems): number | null {
  let kg = 0;
  for (const ci of combo.items) {
    if (ci.product?.weight_kg == null) return null;
    kg += Number(ci.product.weight_kg) * ci.quantity;
  }
  return kg;
}

// Soma dos adicionais da linha, por unidade.
export function cartItemAddonUnit(item: CartItem): number {
  return (item.addons ?? []).reduce((sum, a) => sum + a.price, 0);
}

// Quantidade total do mesmo produto somando todas as linhas dele: a faixa
// progressiva conta o conjunto, não cada linha separada.
export function cartProductQuantity(items: CartItem[], item: CartItem): number {
  if (item.kind === "combo") return item.quantity;
  return items.reduce(
    (sum, i) => (i.kind !== "combo" && i.id === item.id ? sum + i.quantity : sum),
    0,
  );
}

// Preço unitário efetivo da linha (já com a faixa progressiva atingida pela
// quantidade total do produto no carrinho).
export function cartItemUnitPrice(item: CartItem, items: CartItem[] = [item]): number {
  if (item.kind === "combo") return item.price;
  return unitPriceForQty(
    item.promoPrice ?? item.price,
    item.priceTiers,
    cartProductQuantity(items, item),
  );
}

function newLineId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// Chave do conjunto de adicionais da linha (independe da ordem).
function addonSetKey(addons: { id: string }[] | undefined): string {
  return (addons ?? [])
    .map((a) => a.id)
    .sort()
    .join(",");
}

// Junta linhas do mesmo produto/kit com exatamente os mesmos adicionais.
function mergeIdenticalLines(items: CartItem[]): CartItem[] {
  const result: CartItem[] = [];
  for (const item of items) {
    const key = addonSetKey(item.addons);
    const twin = result.find(
      (r) => r.slug === item.slug && addonSetKey(r.addons) === key,
    );
    if (twin) {
      result[result.indexOf(twin)] = { ...twin, quantity: twin.quantity + item.quantity };
    } else {
      result.push(item);
    }
  }
  return result;
}

interface CartContextValue {
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  addonsTotal: number;
  addItem: (product: Product, quantity?: number) => boolean;
  addCombo: (combo: ComboWithItems) => boolean;
  syncPrices: (
    products: Product[],
    combos: ComboWithItems[],
    addons: DbAddon[],
  ) => void;
  setItemAddons: (lineId: string, addons: DbAddon[]) => void;
  // Divide uma linha em duas (metade das unidades vai para uma linha nova, sem
  // adicionais), para o cliente diferenciar unidades do mesmo produto.
  splitItem: (lineId: string) => void;
  removeItem: (lineId: string) => void;
  setQuantity: (lineId: string, quantity: number) => void;
  clearCart: () => void;
}

const CartContext = React.createContext<CartContextValue | null>(null);
const STORAGE_KEY = "malatrasi-woodworks-cart";

function readStoredCart(): CartItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const stored = raw ? (JSON.parse(raw) as (Omit<CartItem, "lineId"> & { lineId?: string })[]) : [];
    return stored.map((i) => ({ ...i, lineId: i.lineId ?? i.slug }));
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<CartItem[]>(readStoredCart);

  React.useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }, [items]);

  const addItem = React.useCallback((product: Product, quantity = 1): boolean => {
    setItems((prev) => {
      // Soma só na linha do mesmo produto SEM adicionais; se a única linha dele
      // tem adicionais, nasce uma linha nova (variação diferente).
      const existing = prev.find((i) => i.slug === product.slug && !i.addons?.length);
      if (existing) {
        return prev.map((i) =>
          i === existing
            ? { ...i, quantity: i.quantity + quantity, promoPrice: product.promoPrice }
            : i,
        );
      }
      return [
        ...prev,
        {
          lineId: newLineId(),
          id: product.id,
          slug: product.slug,
          name: product.name,
          price: product.price,
          unitWeightKg: product.weightKg,
          promoPrice: product.promoPrice,
          priceTiers: product.priceTiers,
          image: product.images[0] ?? "",
          quantity,
        },
      ];
    });
    return true;
  }, []);

  const addCombo = React.useCallback((combo: ComboWithItems): boolean => {
    const key = `combo:${combo.id}`;
    setItems((prev) => {
      const existing = prev.find((i) => i.slug === key && !i.addons?.length);
      if (existing) {
        return prev.map((i) => (i === existing ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [
        ...prev,
        {
          lineId: newLineId(),
          id: combo.id,
          slug: key,
          kind: "combo",
          name: combo.name,
          price: combo.price,
          unitWeightKg: comboWeightKg(combo),
          components: combo.items.map((ci) => ({
            name: ci.product?.name ?? "Produto",
            quantity: ci.quantity,
          })),
          image: combo.image_url ?? "",
          quantity: 1,
        },
      ];
    });
    return true;
  }, []);

  // Atualiza preços/faixas dos itens do carrinho com o catálogo atual, para
  // não mostrar um valor antigo guardado no localStorage.
  const syncPrices = React.useCallback(
    (products: Product[], combos: ComboWithItems[], addons: DbAddon[]) => {
      setItems((prev) => {
        let changed = false;
        const next = prev.map((baseItem) => {
          let item = baseItem;
          if (item.addons?.length) {
            const fresh = item.addons
              .map((a) => addons.find((x) => x.id === a.id))
              .filter((a): a is DbAddon => !!a)
              .map((a) => ({ id: a.id, name: a.name, price: a.price }));
            if (JSON.stringify(fresh) !== JSON.stringify(item.addons)) {
              changed = true;
              item = { ...item, addons: fresh };
            }
          }
          if (item.kind === "combo") {
            const combo = combos.find((c) => c.id === item.id);
            const weight = combo ? comboWeightKg(combo) : null;
            if (combo && (combo.price !== item.price || weight !== (item.unitWeightKg ?? null))) {
              changed = true;
              return { ...item, price: combo.price, unitWeightKg: weight };
            }
            return item;
          }
          const product = products.find((p) => p.id === item.id);
          if (
            product &&
            (product.price !== item.price ||
              product.promoPrice !== (item.promoPrice ?? null) ||
              product.weightKg !== (item.unitWeightKg ?? null) ||
              JSON.stringify(product.priceTiers) !== JSON.stringify(item.priceTiers ?? []))
          ) {
            changed = true;
            return {
              ...item,
              price: product.price,
              promoPrice: product.promoPrice,
              unitWeightKg: product.weightKg,
              priceTiers: product.priceTiers,
            };
          }
          return item;
        });
        return changed ? next : prev;
      });
    },
    [],
  );

  const setItemAddons = React.useCallback((lineId: string, addons: DbAddon[]) => {
    setItems((prev) =>
      mergeIdenticalLines(
        prev.map((i) =>
          i.lineId === lineId
            ? { ...i, addons: addons.map((a) => ({ id: a.id, name: a.name, price: a.price })) }
            : i,
        ),
      ),
    );
  }, []);

  const splitItem = React.useCallback((lineId: string) => {
    setItems((prev) => {
      const index = prev.findIndex((i) => i.lineId === lineId);
      if (index < 0 || prev[index].quantity < 2) return prev;
      const source = prev[index];
      const moved = Math.floor(source.quantity / 2);
      const next = [...prev];
      next[index] = { ...source, quantity: source.quantity - moved };
      next.splice(index + 1, 0, { ...source, lineId: newLineId(), quantity: moved, addons: [] });
      return next;
    });
  }, []);

  const removeItem = React.useCallback((lineId: string) => {
    setItems((prev) => prev.filter((i) => i.lineId !== lineId));
  }, []);

  const setQuantity = React.useCallback((lineId: string, quantity: number) => {
    setItems((prev) => {
      if (quantity <= 0) return prev.filter((i) => i.lineId !== lineId);
      return prev.map((i) => (i.lineId === lineId ? { ...i, quantity } : i));
    });
  }, []);

  const clearCart = React.useCallback(() => setItems([]), []);

  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = items.reduce((sum, i) => sum + i.quantity * cartItemUnitPrice(i, items), 0);
  const addonsTotal = items.reduce((sum, i) => sum + i.quantity * cartItemAddonUnit(i), 0);

  const value = React.useMemo(
    () => ({
      items,
      itemCount,
      subtotal,
      addonsTotal,
      addItem,
      addCombo,
      syncPrices,
      setItemAddons,
      splitItem,
      removeItem,
      setQuantity,
      clearCart,
    }),
    [
      items,
      itemCount,
      subtotal,
      addonsTotal,
      addItem,
      addCombo,
      syncPrices,
      setItemAddons,
      splitItem,
      removeItem,
      setQuantity,
      clearCart,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = React.useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within a CartProvider");
  return ctx;
}
