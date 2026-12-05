// Explore from the default list, before a location is set (0098, decided 25 Nov 2026).
//
// The catalogue screens read from a "catalogue source": the serving store's id once the customer
// has a location, else (10-minute and 2-day only) the section's ACTIVE default list, written
// "list:dark_store" or "list:godown". createCatalogApi takes either wherever it takes a store id.
// Everything that needs a real store (coupons, slots, freshness, AI, orders, analytics) takes
// storeIdOf(source), which is null for a list.
//
// The cart keeps the source its lines were priced at. When the source changes (a location is set,
// the address changes, the section switches) the cart moves instead of emptying: each line takes
// the new source's price, and a line that store has not got stays, marked, until removed.
import type { Product } from "./catalog";
import type { Section } from "./stores";

/** The default lists customers may browse: the dark stores' (10-minute) and the godowns' (2-day). */
export type ListSection = "dark_store" | "godown";

const LIST = "list:";

/** The section's default list, or null for B2B (never a default list). */
export const listSectionFor = (section: Section): ListSection | null => (section === "ten_min" ? "dark_store" : section === "two_day" ? "godown" : null);

/**
 * What the catalogue screens show: the serving store, else with no location yet the section's
 * active default list. Null while a location is being resolved, where it is not served, and for
 * B2B without a chosen shop (those screens explain themselves).
 */
export const catalogSource = (section: Section, store: { id: string } | null | undefined, located: boolean): string | null => {
  if (store) return store.id;
  const list = located ? null : listSectionFor(section);
  return list ? LIST + list : null;
};

/** The default list a source stands for, or null for a store. */
export const listSectionOf = (source: string | null | undefined): ListSection | null => {
  if (!source?.startsWith(LIST)) return null;
  const s = source.slice(LIST.length);
  return s === "dark_store" || s === "godown" ? s : null;
};

/** The store id of a source (null for a default list): for everything that needs a real store. */
export const storeIdOf = (source: string | null | undefined): string | null => (source && !source.startsWith(LIST) ? source : null);

/** Without a store there is no stock: every product on the list can be added, up to an order line's most. */
export const LIST_AVAILABLE = 50;

/** Why a cart line cannot be ordered at the cart's store (it stays in the cart, marked, until removed). */
export type CartLineIssue = "out_of_stock" | "not_sold";

export interface MovableLine {
  productId: string;
  name: string;
  price: number;
  mrp: number;
  quantity: number;
  available: number;
  issue?: CartLineIssue | null;
  /**
   * customer build (R44): what the customer had asked for when the store's stock cut the line down
   * (the cart says so); cleared when they change the quantity themselves.
   */
  cutFrom?: number | null;
}

/**
 * The cart's lines at a source, from that source's products (catalog.byIds): each at its price
 * there, never more than it has; out of stock there, or not sold there (not offered, not on its
 * list, or not orderable), marked and kept. Pure; both apps' carts use it.
 */
export const linesAt = <L extends MovableLine>(
  lines: Record<string, L>,
  products: Pick<Product, "id" | "name" | "price" | "mrp" | "available" | "listed" | "orderable">[],
): { lines: Record<string, L>; changed: boolean } => {
  const fresh = new Map(products.map((p) => [p.id, p]));
  const out: Record<string, L> = {};
  let changed = false;
  for (const [id, line] of Object.entries(lines)) {
    const p = fresh.get(id);
    const next: L = !p || p.listed === false || p.orderable === false
      ? { ...line, ...(p ? { name: p.name, price: p.price, mrp: p.mrp } : {}), available: 0, issue: "not_sold" }
      : p.available <= 0
        ? { ...line, name: p.name, price: p.price, mrp: p.mrp, available: 0, issue: "out_of_stock" }
        : { ...line, name: p.name, price: p.price, mrp: p.mrp, available: p.available, quantity: Math.min(line.quantity, p.available), issue: null,
            // customer build (R44): cut to what the store has: remember what was asked for, so the cart can say so.
            // rvcust (review finding 3): forgotten as soon as the store has more than the cart holds (not only
            // once it has all that was asked for), so the note never says "The store has 3" when it has 4; the
            // quantity is not raised by itself (the customer can add them back), as when the stock is all back.
            cutFrom: line.quantity > p.available ? (line.cutFrom ?? line.quantity) : line.cutFrom && line.quantity >= p.available ? line.cutFrom : null };
    changed ||= next.price !== line.price || next.mrp !== line.mrp || next.available !== line.available || next.name !== line.name
      || next.quantity !== line.quantity || (next.issue ?? null) !== (line.issue ?? null) || (next.cutFrom ?? null) !== (line.cutFrom ?? null);
    out[id] = next;
  }
  return { lines: out, changed };
};

/** The mark on a line that cannot be ordered ("Out of stock at your store"), or null. */
export const cartLineIssueText = (line: Pick<MovableLine, "available" | "issue">, atStore = true): string | null => {
  if (line.available > 0) return null;
  if (!atStore) return "No longer available";
  return line.issue === "not_sold" ? "Not available at your store" : "Out of stock at your store";
};

/**
 * customer build (R44): the line the store's stock cut down, said plainly (a message the customer waits
 * for: exactly what happened), or null. "The store has 3 of these now, so your cart has 3 (you added 5)."
 */
export const cartLineCutText = (line: Pick<MovableLine, "quantity" | "available" | "cutFrom">): string | null =>
  // rvcust (finding 3): said only while the store has exactly what the cart holds (what the words say).
  line.available > 0 && line.available <= line.quantity && line.cutFrom && line.cutFrom > line.quantity
    ? `The store has ${line.quantity} of ${line.quantity === 1 ? "this" : "these"} now, so your cart has ${line.quantity} (you added ${line.cutFrom}).`
    : null;

/** Why checkout waits while marked lines are in the cart, or null. */
export const cartIssuesBlock = (lines: Pick<MovableLine, "available" | "issue">[]): string | null => {
  const marked = lines.filter((l) => l.available <= 0);
  if (!marked.length) return null;
  const notSold = marked.some((l) => l.issue === "not_sold");
  const outOfStock = marked.some((l) => l.issue !== "not_sold");
  return notSold && outOfStock
    ? "Remove the items that are out of stock or not available at your store."
    : notSold
      ? "Remove the items not available at your store."
      : "Remove the items that are out of stock.";
};
