import type { Product } from "@/lib/api/catalog";
import { MAX_PER_LINE, useCart } from "@/stores/cart";

/**
 * Several products into the cart, each at its quantity, through the cart's own add (the same path as
 * ADD: never more than the store has). Sold-out and coming-soon items are left out. Returns how many
 * lines went in.
 */
export function addQuantities(items: { product: Product; quantity: number }[], storeId: string): number {
  let added = 0;
  for (const { product, quantity } of items) {
    if (product.orderable === false || product.available <= 0 || quantity <= 0) continue;
    for (let i = 0; i < Math.min(quantity, MAX_PER_LINE); i++) useCart.getState().add(product, storeId);
    added += 1;
  }
  return added;
}
