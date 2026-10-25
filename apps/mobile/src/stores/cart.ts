import AsyncStorage from "@react-native-async-storage/async-storage";
import { useMemo } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { Product } from "@/lib/api/catalog";

export interface CartLine {
  productId: string;
  slug: string;
  name: string;
  unit_label: string;
  image: string | null;
  price: number;
  mrp: number;
  quantity: number;
  available: number;
}

interface CartState {
  storeId: string | null;
  lines: Record<string, CartLine>;
  couponCode: string | null;
  tip: number;
  add: (product: Product, storeId: string) => void;
  increment: (productId: string) => void;
  decrement: (productId: string) => void;
  remove: (productId: string) => void;
  setCoupon: (code: string | null) => void;
  setTip: (paise: number) => void;
  /** Updates saved lines to the store's current price and stock; lines no longer stocked show 0 available. */
  refreshPrices: (products: Product[]) => void;
  clear: () => void;
}

export const MAX_PER_LINE = 50;

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      storeId: null,
      lines: {},
      couponCode: null,
      tip: 0,

      add: (p, storeId) => {
        const current = get();
        // Switching dark store empties the cart: prices and stock are per store.
        const lines = current.storeId && current.storeId !== storeId ? {} : { ...current.lines };
        const existing = lines[p.id];
        if (existing) {
          lines[p.id] = { ...existing, quantity: Math.min(existing.quantity + 1, existing.available, MAX_PER_LINE) };
        } else if (p.available > 0) {
          lines[p.id] = {
            productId: p.id,
            slug: p.slug,
            name: p.name,
            unit_label: p.unit_label,
            image: p.images[0] ?? null,
            price: p.price,
            mrp: p.mrp,
            quantity: 1,
            available: p.available,
          };
        }
        set({ lines, storeId });
      },

      increment: (id) => {
        const line = get().lines[id];
        if (!line) return;
        set({ lines: { ...get().lines, [id]: { ...line, quantity: Math.min(line.quantity + 1, line.available, MAX_PER_LINE) } } });
      },

      decrement: (id) => {
        const line = get().lines[id];
        if (!line) return;
        if (line.quantity <= 1) return get().remove(id);
        set({ lines: { ...get().lines, [id]: { ...line, quantity: line.quantity - 1 } } });
      },

      remove: (id) => {
        const { [id]: _removed, ...rest } = get().lines;
        set({ lines: rest });
      },

      refreshPrices: (products) => {
        const fresh = new Map(products.map((p) => [p.id, p]));
        const lines: Record<string, CartLine> = {};
        let changed = false;
        for (const [id, line] of Object.entries(get().lines)) {
          const p = fresh.get(id);
          const next = p ? { ...line, name: p.name, price: p.price, mrp: p.mrp, available: p.available } : { ...line, available: 0 };
          changed ||= next.price !== line.price || next.mrp !== line.mrp || next.available !== line.available || next.name !== line.name;
          lines[id] = next;
        }
        if (changed) set({ lines });
      },
      setCoupon: (couponCode) => set({ couponCode }),
      setTip: (tip) => set({ tip }),
      clear: () => set({ lines: {}, couponCode: null, tip: 0 }),
    }),
    { name: "ration.cart", storage: createJSONStorage(() => AsyncStorage) },
  ),
);

/** Stable list of cart lines (a selector returning a new array each call re-renders endlessly). */
export const useCartLines = (): CartLine[] => {
  const lines = useCart((s) => s.lines);
  return useMemo(() => Object.values(lines), [lines]);
};
export const selectCount = (s: CartState) => Object.values(s.lines).reduce((n, l) => n + l.quantity, 0);
export const selectSubtotal = (s: CartState) => Object.values(s.lines).reduce((n, l) => n + l.price * l.quantity, 0);
export const selectMrpTotal = (s: CartState) => Object.values(s.lines).reduce((n, l) => n + l.mrp * l.quantity, 0);
export const selectQuantity = (productId: string) => (s: CartState) => s.lines[productId]?.quantity ?? 0;
