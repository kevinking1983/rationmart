import type { OrderItem } from "@ration/api";

/**
 * "Reorder these items": what was actually delivered goes back into the cart, as in the app
 * (apps/mobile components/orders/reorder.ts). Lines the shop removed are left out: a line swapped for
 * a substitute stays on the order as "removed" with its quantity (hunt-customer: the website put both
 * the sold-out original and its substitute back in the cart), and a line taken off has quantity 0.
 */
export const reorderLines = <T extends Pick<OrderItem, "product_id" | "quantity" | "change">>(items: readonly T[]): T[] =>
  items.filter((i) => !!i.product_id && i.quantity > 0 && i.change !== "removed");
