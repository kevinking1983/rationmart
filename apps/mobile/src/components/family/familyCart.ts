import { familyCartQuantities, type FamilyHandoff } from "@ration/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { catalogApi, type Product } from "@/lib/api/catalog";
import { accountKeys, familyCartApi } from "@/lib/api/myAccount";
import { useAuth } from "@/stores/auth";
import { MAX_PER_LINE, useCart, type CartLine } from "@/stores/cart";
import { catalogSourceNow } from "@/stores/location";

/**
 * The family cart for the signed-in person (0122), kept live: the household's realtime row
 * (household_pings) changes with every change, and the list is read again then (docs/family-cart.md).
 */
export function useFamilyCart() {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const qc = useQueryClient();
  const q = useQuery({ queryKey: accountKeys.familyCart(userId), queryFn: familyCartApi.get, enabled: !!userId });
  const householdId = q.data?.household?.id ?? null;
  useEffect(() => {
    if (!householdId) return;
    return familyCartApi.subscribe(householdId, () => void qc.invalidateQueries({ queryKey: accountKeys.familyCart(userId) }));
  }, [householdId, qc, userId]);
  return q;
}

export interface MovedToCart {
  /** Sizes now in the cart. */
  added: number;
  /** Sizes this store cannot sell now: they come back to the list after the order (or with Put back). */
  missing: number;
}

/**
 * The payer's "Move to my cart": the handoff's sizes go into the device's cart, priced at the
 * shopper's store (catalog.byIds), each at most 50 and never more than the store has
 * (familyCartQuantities). The cart lives on the phone, so this is where they land.
 */
export async function addHandoffToCart(handoff: FamilyHandoff): Promise<MovedToCart> {
  const source = catalogSourceNow();
  const ids = handoff.lines.map((l) => l.product_id);
  const products: Product[] = source && ids.length ? await catalogApi.byIds(source, ids) : [];
  const byId = new Map(products.map((p) => [p.id, p]));
  const cart = useCart.getState();
  const current = Object.fromEntries(Object.entries(cart.lines).map(([id, l]) => [id, l.quantity]));
  const wanted = familyCartQuantities(current, handoff.lines, MAX_PER_LINE);
  const lines: Record<string, CartLine> = { ...cart.lines };
  let added = 0;
  let missing = 0;
  for (const l of handoff.lines) {
    const p = byId.get(l.product_id);
    if (!p || p.available <= 0 || p.orderable === false) {
      missing += 1;
      continue;
    }
    const quantity = Math.max(1, Math.min(wanted[p.id] ?? l.quantity, p.available, MAX_PER_LINE));
    const existing = lines[p.id];
    lines[p.id] = existing
      ? { ...existing, quantity, price: p.price, mrp: p.mrp, available: p.available, issue: null }
      : { productId: p.id, slug: p.slug, name: p.name, unit_label: p.unit_label, image: p.images[0] ?? null, price: p.price, mrp: p.mrp, quantity, available: p.available, issue: null };
    added += 1;
  }
  // The cart's own add() takes one unit at a time; the family's quantities are set in one step, the
  // way add() keeps the cart's store (the cart moves with the location by itself).
  if (added) useCart.setState({ lines, storeId: Object.keys(cart.lines).length ? (cart.storeId ?? source) : source });
  return { added, missing };
}
