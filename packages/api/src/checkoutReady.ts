/**
 * The cart keeps checking the busy rule, and the payment page is made ready early (checkout build,
 * 3 Dec 2026; next-level review point 26 A and C). The website and the customer app share these, and
 * scripts/checkout.test.mjs checks them with plain Node. Fixed rules only: nothing here is AI.
 *
 * - Busy: once the cart has 10-minute items it asks the store's busy state (store_busy_states, 0081)
 *   when the cart opens and every minute while it stays open. While new 10-minute orders are paused the
 *   cart says why with "Your cart is saved." and Checkout is greyed; the next answer that says "taking
 *   orders" opens it again by itself. The order is still checked when placed (place_order keeps the
 *   busy rule as its final gate). 2-day and B2B carts never ask: the rule never applies to them.
 * - Payment page early: while the customer looks at the cart the payment options are fetched in the
 *   background (the same query the checkout reads), so Checkout opens with them ready, and the
 *   gateway's own page is warmed (its script on the website; the phone's browser on Android).
 */
import type { Client } from "./client";
import { busyNotice, type BusyState, type ServingStore } from "./stores";

/** How often the open cart asks again. */
export const BUSY_RECHECK_MS = 60_000;

/** Whether the cart keeps asking: a 10-minute cart with items, at a store. */
export const watchCartBusy = (p: { section: string | null | undefined; storeId: string | null | undefined; items: number }): boolean =>
  p.section === "ten_min" && !!p.storeId && p.items > 0;

/** One store's busy answer (store_busy_states' row). */
export interface BusyNow {
  id: string;
  state: BusyState;
  promise_from: number | null;
  promise_to: number | null;
  retry_minutes: number | null;
}

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

/** Asks one store's busy state (open without a login, as the store lists ask it). Null when it is not answered. */
export const fetchBusyNow = async (client: Client, storeId: string): Promise<BusyNow | null> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc("store_busy_states", { p_ids: [storeId] });
  if (error) throw error;
  return (Array.isArray(data) ? (data as BusyNow[]) : []).find((r) => r.id === storeId) ?? null;
};

type BusyFields = Pick<ServingStore, "id" | "busy_state" | "promise_from" | "promise_to" | "retry_minutes">;

/** The store with a fresher busy answer; the same object when the answer is for another store or changes nothing. */
export const withBusyNow = <T extends BusyFields>(store: T | null | undefined, row: BusyNow | null | undefined): T | null | undefined => {
  if (!store || !row || row.id !== store.id) return store;
  if (store.busy_state === row.state && store.promise_from === row.promise_from && store.promise_to === row.promise_to && (store.retry_minutes ?? null) === row.retry_minutes) {
    return store;
  }
  return { ...store, busy_state: row.state, promise_from: row.promise_from, promise_to: row.promise_to, retry_minutes: row.retry_minutes };
};

/**
 * The location's chosen store and its entry among the sections' stores, with the answer: what the
 * location store is set to (so Home and the cart agree), or null when nothing changes.
 */
export const locationWithBusy = <T extends BusyFields>(
  st: { store: T | null; stores: Partial<Record<string, T>> | null | undefined },
  row: BusyNow | null | undefined,
): { store: T | null; stores: Partial<Record<string, T>> } | null => {
  const store = withBusyNow(st.store, row) ?? null;
  const entries = Object.entries(st.stores ?? {});
  const fresh = entries.map(([k, v]) => [k, withBusyNow(v, row)] as const);
  const changed = store !== st.store || fresh.some(([k, v]) => v !== (st.stores ?? {})[k]);
  return changed ? { store, stores: Object.fromEntries(fresh) as Partial<Record<string, T>> } : null;
};

/**
 * What the cart says while new 10-minute orders are paused (riders busy, or none online), or null:
 * "All our riders are busy right now. Try again in about 10 minutes. Your cart is saved." A closed
 * store says closed instead (closedNotice).
 */
export const cartBusyText = (s: Pick<ServingStore, "open_state" | "busy_state" | "retry_minutes"> | null | undefined): string | null => {
  const busy = !s?.open_state || s.open_state === "open" ? busyNotice(s) : null;
  return busy ? `${busy} Your cart is saved.` : null;
};

/** The payment options' query, the same on the cart and at checkout (so a prefetch is what checkout reads). */
export const PAYMENT_OPTIONS_KEY = ["payment-options"] as const;
/** As the server's own Cache-Control (payment-options: 60 seconds). */
export const PAYMENT_OPTIONS_STALE_MS = 60_000;

/** Whether to fetch the payment options now: the cart has items and the options held are missing or old. */
export const prefetchPaymentsNow = (p: { items: number; fetchedAt: number | null | undefined; now?: number }): boolean =>
  p.items > 0 && (!p.fetchedAt || (p.now ?? Date.now()) - p.fetchedAt >= PAYMENT_OPTIONS_STALE_MS);

/**
 * Which gateway's page to make ready at checkout: the one the order will open (online payment on, its
 * provider known), never for a B2B order paid only after the shop confirms.
 */
export const gatewayToWarm = (
  options: { online: boolean; provider: "cashfree" | "razorpay" | null; app?: boolean } | null | undefined,
  p: { b2b?: boolean; acceptsAtOnce?: boolean; app?: boolean } = {},
): "cashfree" | "razorpay" | null => {
  if (!options?.online || !options.provider) return null;
  if (p.app && !options.app) return null;
  if (p.b2b && !p.acceptsAtOnce) return null;
  return options.provider;
};
