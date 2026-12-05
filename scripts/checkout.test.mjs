// The cart keeps checking the busy rule, and the payment page is made ready early (checkout build,
// next-level review point 26 A and C; packages/api/src/checkoutReady.ts), with checks that the website's
// cart and checkout and the app's cart use them, and that the rider pick runs just after the order
// (the assign-riders function and the timetable).
// Run: node --test scripts/checkout.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { readScreen } from "./words/lib.mjs";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const C = await import("../packages/api/src/checkoutReady.ts");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// A screen's words come from the shared list (point 141): read it with its words put back.
const read = (p) => (p.endsWith(".tsx") ? readScreen(p) : fs.readFileSync(path.join(ROOT, p), "utf8"));

const store = { id: "s1", name: "RATION Central", code: "RC01", is_open: true, promised_minutes: 15, min_order_amount: 0, delivery_fee: 0, free_delivery_above: 0, opens_at: "00:00", closes_at: "00:00", distance_m: 100, open_state: "open", busy_state: "normal", promise_from: 10, promise_to: 15, retry_minutes: null };
const answer = (state, retry = null, extra = {}) => ({ id: "s1", state, promise_from: 10, promise_to: 15, retry_minutes: retry, ...extra });

test("only a 10-minute cart with items keeps asking; 2-day and B2B never do", () => {
  assert.equal(C.watchCartBusy({ section: "ten_min", storeId: "s1", items: 2 }), true);
  assert.equal(C.watchCartBusy({ section: "ten_min", storeId: "s1", items: 0 }), false, "an empty cart has nothing to check");
  assert.equal(C.watchCartBusy({ section: "ten_min", storeId: null, items: 2 }), false, "no store yet");
  assert.equal(C.watchCartBusy({ section: "two_day", storeId: "g1", items: 2 }), false);
  assert.equal(C.watchCartBusy({ section: "b2b", storeId: "r1", items: 2 }), false);
  assert.equal(C.BUSY_RECHECK_MS, 60_000, "every minute");
});

test("the cart's words while paused, with the cart saved; a closed store says closed instead", () => {
  assert.equal(C.cartBusyText({ open_state: "open", busy_state: "paused_busy", retry_minutes: 10 }), "All our riders are busy right now. Try again in about 10 minutes. Your cart is saved.");
  assert.equal(C.cartBusyText({ open_state: "open", busy_state: "paused_no_riders", retry_minutes: 15 }), "No riders are available right now. Try again in about 15 minutes. Your cart is saved.");
  assert.equal(C.cartBusyText({ busy_state: "paused_busy", retry_minutes: null }), "All our riders are busy right now. Try again in a few minutes. Your cart is saved.");
  assert.equal(C.cartBusyText({ open_state: "open", busy_state: "stretched" }), null, "stretched still takes orders");
  assert.equal(C.cartBusyText({ open_state: "open", busy_state: "normal" }), null);
  assert.equal(C.cartBusyText({ open_state: "closed_now", busy_state: "paused_busy", retry_minutes: 10 }), null);
  assert.equal(C.cartBusyText(null), null);
});

test("an answer changes the store only when something changed (no redraw every minute)", () => {
  assert.equal(C.withBusyNow(store, answer("normal")), store, "same answer, same object");
  assert.equal(C.withBusyNow(store, { ...answer("paused_busy", 10), id: "other" }), store, "another store's answer");
  assert.equal(C.withBusyNow(store, null), store);
  assert.equal(C.withBusyNow(null, answer("paused_busy", 10)), null);
  const paused = C.withBusyNow(store, answer("paused_busy", 10));
  assert.notEqual(paused, store);
  assert.equal(paused.busy_state, "paused_busy");
  assert.equal(paused.retry_minutes, 10);
  assert.equal(paused.name, "RATION Central", "the rest of the store stays");
  const stretched = C.withBusyNow(store, answer("stretched", null, { promise_from: 20, promise_to: 25 }));
  assert.deepEqual([stretched.promise_from, stretched.promise_to], [20, 25]);
});

test("every minute: busy greys Checkout, and the next clear answer opens it by itself (the location's store and its section entry agree)", () => {
  const godown = { ...store, id: "g1" };
  let st = { store, stores: { ten_min: store, two_day: godown } };
  const tick = (row) => {
    const next = C.locationWithBusy(st, row);
    if (next) st = { ...st, ...next };
    return next;
  };
  assert.equal(tick(answer("normal")), null, "nothing changed: the location store is left alone");
  assert.equal(C.cartBusyText(st.store), null);
  tick(answer("paused_busy", 10));
  assert.equal(C.cartBusyText(st.store), "All our riders are busy right now. Try again in about 10 minutes. Your cart is saved.");
  assert.equal(st.stores.ten_min.busy_state, "paused_busy", "Home's copy too");
  assert.equal(st.stores.two_day, godown, "the 2-day location is untouched");
  assert.equal(tick(answer("paused_busy", 10)), null, "still busy: no change");
  tick(answer("paused_no_riders", 15));
  assert.match(C.cartBusyText(st.store), /^No riders are available right now\. Try again in about 15 minutes\. Your cart is saved\.$/);
  tick(answer("normal"));
  assert.equal(C.cartBusyText(st.store), null, "reopened by itself");
  assert.equal(st.store.retry_minutes, null);
});

test("the busy question is one store's row from store_busy_states", async () => {
  const calls = [];
  const client = { rpc: async (fn, args) => (calls.push([fn, args]), { data: [answer("paused_busy", 10)], error: null }) };
  assert.deepEqual(await C.fetchBusyNow(client, "s1"), answer("paused_busy", 10));
  assert.deepEqual(calls, [["store_busy_states", { p_ids: ["s1"] }]]);
  const none = { rpc: async () => ({ data: [], error: null }) };
  assert.equal(await C.fetchBusyNow(none, "s1"), null);
  const failing = { rpc: async () => ({ data: null, error: new Error("offline") }) };
  await assert.rejects(() => C.fetchBusyNow(failing, "s1"), /offline/);
});

test("the payment options are fetched while the cart has items, once a minute at most", () => {
  const now = 1_000_000;
  assert.equal(C.prefetchPaymentsNow({ items: 3, fetchedAt: null, now }), true, "never fetched");
  assert.equal(C.prefetchPaymentsNow({ items: 3, fetchedAt: now - 10_000, now }), false, "fresh: checkout reads it as it is");
  assert.equal(C.prefetchPaymentsNow({ items: 3, fetchedAt: now - 60_000, now }), true, "a minute old: again");
  assert.equal(C.prefetchPaymentsNow({ items: 0, fetchedAt: null, now }), false, "an empty cart fetches nothing");
  assert.deepEqual([...C.PAYMENT_OPTIONS_KEY], ["payment-options"]);
  assert.equal(C.PAYMENT_OPTIONS_STALE_MS, 60_000);
});

test("the gateway made ready is the one the order will open", () => {
  const cf = { online: true, provider: "cashfree", app: true };
  assert.equal(C.gatewayToWarm(cf), "cashfree");
  assert.equal(C.gatewayToWarm({ online: true, provider: "razorpay", app: true }), "razorpay");
  assert.equal(C.gatewayToWarm({ online: false, provider: "cashfree" }), null, "online payment off");
  assert.equal(C.gatewayToWarm({ online: true, provider: null }), null);
  assert.equal(C.gatewayToWarm(null), null);
  assert.equal(C.gatewayToWarm({ ...cf, app: false }, { app: true }), null, "the app cannot pay this way");
  assert.equal(C.gatewayToWarm(cf, { b2b: true, acceptsAtOnce: false }), null, "B2B paid after the shop confirms");
  assert.equal(C.gatewayToWarm(cf, { b2b: true, acceptsAtOnce: true }), "cashfree");
});

test("the website's cart and checkout and the app's cart use them", () => {
  const drawer = read("apps/web/src/components/cart/CartDrawer.tsx");
  assert.match(drawer, /useCartBusy\(lines\.length, open\)/);
  assert.match(drawer, /usePrefetchCheckout\(lines\.length, open\)/);
  assert.match(drawer, /aria-disabled="true"[\s\S]*Go to checkout/, "Checkout greyed while busy");
  const web = read("apps/web/src/app/checkout/page.tsx");
  assert.match(web, /useCartBusy\(lines\.length\)/);
  assert.match(web, /useWarmGateway\(paymentOptions/);
  assert.match(web, /!!closedNotice\(store\)/, "Place order stays greyed while the store's answer says paused");
  const app = read("apps/mobile/src/app/cart.tsx");
  assert.match(app, /useCartBusy\(lines\.length\)/);
  assert.match(app, /: busyText\s*\n\s*\? busyText/, "the busy words are the reason Place order is greyed");
  assert.match(read("apps/mobile/src/components/cart/CartBar.tsx"), /usePrefetchPayments\(count\)/);
  // Both read the options from the one query the prefetch fills.
  for (const f of ["apps/web/src/lib/payments.ts", "apps/mobile/src/lib/payments.ts"]) assert.match(read(f), /queryKey: \[\.\.\.PAYMENT_OPTIONS_KEY\]/, f);
});

test("the rider is picked just after the order: assign-riders with the service key, and the job every minute", () => {
  const sql = read("supabase/migrations/0156_checkout_speed.sql");
  assert.match(sql, /v_url \|\| '\/assign-riders'/);
  assert.match(sql, /cron\.schedule\('ration-rider-assign', '\* \* \* \* \*', 'select public\.run_rider_assign\(\)'\)/);
  assert.match(read("supabase/config.toml"), /\[functions\.assign-riders\]\nverify_jwt = false/);
  assert.match(read("scripts/system/stack.mjs"), /select public\.schedule_rider_assign_job\(\);/);
  // place_order is not replaced: the busy rule stays its final gate (0081's trigger).
  assert.doesNotMatch(sql, /function public\.place_order/);
});
