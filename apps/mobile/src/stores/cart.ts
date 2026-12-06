import AsyncStorage from "@react-native-async-storage/async-storage";
import { useMemo } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { addSourcePayload, linesAt, storeIdOf, type AddSource, type CartLineIssue } from "@ration/api";

import { analytics } from "@/lib/analytics";
import { recordAtPaint } from "@/lib/speed";

import type { Product } from "@/lib/api/catalog";
import type { Section } from "@/lib/api/sections";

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
  /** Set when the cart's store cannot sell it: out of stock there, or not sold there (it stays, marked, until removed). */
  issue?: CartLineIssue | null;
  /** customer build (R44): what was asked for before the store's stock cut the line down (the cart says so). */
  cutFrom?: number | null;
}

/** One section's cart; the inactive sections' carts wait in `saved`. */
interface SectionCart {
  /** The catalogue source the lines are priced at: a store's id, or a default list before a location is set (0098). */
  storeId: string | null;
  lines: Record<string, CartLine>;
  couponCode: string | null;
  tip: number;
}

const EMPTY: SectionCart = { storeId: null, lines: {}, couponCode: null, tip: 0 };

interface CartState {
  section: Section;
  saved: Partial<Record<Section, SectionCart>>;
  storeId: string | null;
  lines: Record<string, CartLine>;
  couponCode: string | null;
  tip: number;
  /** The payment method the customer asked the assistant for; the cart preselects it once (not saved). */
  prefillPay: "online" | "cod" | "ration_wallet" | null;
  setPrefillPay: (pay: "online" | "cod" | "ration_wallet" | null) => void;
  /** search build (0191): `source`, where the add came from (search, a Home place, Mira, a dish, a list), for Reports > Search quality. */
  add: (product: Product, storeId: string, source?: AddSource | null) => void;
  increment: (productId: string, source?: AddSource | null) => void;
  decrement: (productId: string) => void;
  remove: (productId: string) => void;
  setCoupon: (code: string | null) => void;
  setTip: (paise: number) => void;
  /**
   * The lines `ids` priced at a store (or default list) from its products there (catalog.byIds): its
   * price, never more than it has, and lines it cannot sell kept, marked (linesAt). A different
   * store moves the cart there instead of emptying it (a location was set, the address or section
   * changed). Lines added meanwhile are left as they are.
   */
  priceAt: (storeId: string, ids: string[], products: Product[]) => void;
  clear: () => void;
  /** Logout: every section's cart emptied, so the phone keeps nothing of the account. */
  reset: () => void;
  /** Called by the location store when the shopper changes section. */
  switchSection: (section: Section) => void;
}

export const MAX_PER_LINE = 50;

/** Cart changes go to RATION's shopping reports (what was added or taken out, and where). */
// search build (0191): an add carries where it came from (addSourcePayload), if the screen said.
const trackLine = (state: { section: Section; storeId: string | null }, productId: string, quantity: number, added: boolean, source?: AddSource | null) =>
  analytics.track({ event: added ? "add_to_cart" : "remove_from_cart", product_id: productId, quantity, section: state.section, store_id: storeIdOf(state.storeId), payload: added ? addSourcePayload(source) : null });

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      section: "ten_min",
      saved: {},
      storeId: null,
      lines: {},
      couponCode: null,
      tip: 0,
      prefillPay: null,
      setPrefillPay: (prefillPay) => set({ prefillPay }),

      add: (p, storeId, source) => {
        const t0 = Date.now(); // speed build (0152)
        const current = get();
        // The cart keeps its lines when the store changes: CartFollowsStore moves them (moveTo).
        const lines = { ...current.lines };
        const cartStore = Object.keys(lines).length ? (current.storeId ?? storeId) : storeId;
        const existing = lines[p.id];
        if (existing) {
          const quantity = Math.min(existing.quantity + 1, existing.available, MAX_PER_LINE);
          // customer build (R44): the customer's own change ends the "the store has N" note.
          lines[p.id] = { ...existing, quantity, cutFrom: quantity !== existing.quantity ? null : existing.cutFrom };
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
            issue: null,
          };
        }
        set({ lines, storeId: cartStore });
        if (lines[p.id] && lines[p.id].quantity !== existing?.quantity) {
          trackLine({ section: get().section, storeId }, p.id, lines[p.id].quantity, true, source);
          // speed build (0152): from the tap to the cart changing on screen.
          recordAtPaint("add_to_cart", t0);
        }
      },

      increment: (id, source) => {
        const line = get().lines[id];
        if (!line) return;
        const quantity = Math.min(line.quantity + 1, line.available, MAX_PER_LINE);
        set({ lines: { ...get().lines, [id]: { ...line, quantity, cutFrom: quantity !== line.quantity ? null : line.cutFrom } } });
        if (quantity !== line.quantity) trackLine(get(), id, quantity, true, source);
      },

      decrement: (id) => {
        const line = get().lines[id];
        if (!line) return;
        if (line.quantity <= 1) return get().remove(id);
        set({ lines: { ...get().lines, [id]: { ...line, quantity: line.quantity - 1, cutFrom: null } } });
        trackLine(get(), id, line.quantity - 1, false);
      },

      remove: (id) => {
        const { [id]: removed, ...rest } = get().lines;
        set({ lines: rest });
        if (removed) trackLine(get(), id, 0, false);
      },

      priceAt: (storeId, ids, products) => {
        const asked = new Set(ids);
        const all = get().lines;
        const { lines, changed } = linesAt(Object.fromEntries(Object.entries(all).filter(([id]) => asked.has(id))), products);
        if (changed || get().storeId !== storeId) set({ lines: { ...all, ...lines }, storeId });
      },
      setCoupon: (couponCode) => set({ couponCode }),
      setTip: (tip) => set({ tip }),
      clear: () => set({ lines: {}, couponCode: null, tip: 0 }),
      reset: () => set({ ...EMPTY, saved: {}, prefillPay: null }),
      switchSection: (section) => {
        const s = get();
        if (section === s.section) return;
        const current: SectionCart = { storeId: s.storeId, lines: s.lines, couponCode: s.couponCode, tip: s.tip };
        set({ ...(s.saved[section] ?? EMPTY), section, saved: { ...s.saved, [s.section]: current, [section]: undefined } });
      },
    }),
    // Normal storage (point 20): the cart's items and choices only, named one by one so nothing else
    // slips in (scripts/phone-safe.test.mjs checks the list). The payment choice is never saved.
    {
      name: "ration.cart",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ section: s.section, saved: s.saved, storeId: s.storeId, lines: s.lines, couponCode: s.couponCode, tip: s.tip }),
    },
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
