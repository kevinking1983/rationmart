import type { AddSource } from "@ration/api";
import { useState } from "react";

import { useAddSource } from "@/lib/addSource";
import { catalogApi, type Product } from "@/lib/api/catalog";
import { tapFeedback } from "@/lib/haptics";
import { MAX_PER_LINE, useCart } from "@/stores/cart";
import { catalogSourceNow } from "@/stores/location";

/** A line to add: a product (by id) at its quantity (a combo's usual quantity, a recipe's packs). */
export interface WantedLine {
  product_id: string;
  quantity: number;
}

/**
 * Adds a product `quantity` times through the cart store (the same path as the ADD button), never
 * more than the store has or the cart allows. Returns how many went in.
 */
// search build (0191): `source`, where the add came from (a Home place, a dish, a list), goes with each add.
export function addProduct(product: Product, quantity: number, storeId: string, source?: AddSource | null): number {
  const before = useCart.getState().lines[product.id]?.quantity ?? 0;
  const times = Math.max(0, Math.min(quantity, MAX_PER_LINE - before, product.available - before));
  for (let i = 0; i < times; i++) useCart.getState().add(product, storeId, source);
  return (useCart.getState().lines[product.id]?.quantity ?? 0) - before;
}

/**
 * Adds several lines the customer chose (Add all, Add the 2, Add ticked items): each product is
 * read again at the store being shopped (today's price and stock), then added at its quantity.
 * Lines the store cannot sell now are skipped and counted, so the screen can say so.
 */
export async function addLines(lines: readonly WantedLine[], source?: AddSource | null): Promise<{ added: number; skipped: number }> {
  const storeId = catalogSourceNow();
  if (!storeId || !lines.length) return { added: 0, skipped: lines.length };
  const products = await catalogApi.byIds(storeId, [...new Set(lines.map((l) => l.product_id))]);
  const byId = new Map(products.map((p) => [p.id, p]));
  let added = 0;
  let skipped = 0;
  for (const l of lines) {
    const p = byId.get(l.product_id);
    const n = p && p.orderable !== false && p.available > 0 ? addProduct(p, l.quantity, storeId, source) : 0;
    if (n > 0) added += 1;
    else skipped += 1;
  }
  if (added) tapFeedback();
  return { added, skipped };
}

/** Products already priced at the store (a combo's items): added at their quantities, no lookup. */
export function addProducts(items: readonly (Product & { quantity: number })[], source?: AddSource | null): { added: number; skipped: number } {
  const storeId = catalogSourceNow();
  if (!storeId) return { added: 0, skipped: items.length };
  let added = 0;
  for (const p of items) if (addProduct(p, p.quantity, storeId, source) > 0) added += 1;
  if (added) tapFeedback();
  return { added, skipped: items.length - added };
}

/** A short answer after adding ("Added to your cart", "Added 2; 1 is not in stock here now"). */
export const addedNote = ({ added, skipped }: { added: number; skipped: number }): string =>
  added === 0
    ? "Those aren't in stock here right now."
    : skipped === 0
      ? "Added to your cart."
      : `Added ${added}. ${skipped === 1 ? "1 item isn't" : `${skipped} items aren't`} in stock here right now.`;

/** One button's adding state: busy while it looks up prices, then the note for a few seconds. */
export function useAdder() {
  // search build (0191): the source of the screen part this button is in (a Home place), for its adds.
  const source = useAddSource();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const run = async (fn: () => Promise<{ added: number; skipped: number }> | { added: number; skipped: number }) => {
    setBusy(true);
    try {
      const r = await fn();
      setNote(addedNote(r));
    } catch {
      setNote("Couldn't add those just now. Please try again.");
    } finally {
      setBusy(false);
      setTimeout(() => setNote(null), 4000);
    }
  };
  return { busy, note, run, source };
}
