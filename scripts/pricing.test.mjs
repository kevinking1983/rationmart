// The cart's bill from Pricing and margins (pricing build, 0141): packages/shared pricing.ts mirrors
// place_order (supabase/tests/pricing.sql checks the server side at the same thresholds), the bill's
// fee lines, and the Console's value helpers and What-if links (packages/api pricing.ts).
// Run: node --test scripts/pricing.test.mjs
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { if (s === "@ration/shared") return n(new URL("../packages/shared/src/index.ts", ${JSON.stringify(import.meta.url)}).href, c); try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) { try { return await n(s + ".ts", c); } catch { return n(s + "/index.ts", c); } } throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const P = await import("../packages/shared/src/pricing.ts");
const A = await import("../packages/api/src/pricing.ts");
const B = await import("../packages/api/src/bill.ts");

const TEN = { section: "ten_min", min_order: 9900, small_cart_fee: 2000, small_cart_below: 14900, delivery_fee: 3000, free_delivery_from: 34900, bag_fee: 500, van_min_order: null, van_slots: [], self_delivery: false };
const one = (price) => [{ price, mrp: price, quantity: 1 }];

test("10-minute at every threshold: the minimum, the small cart fee, delivery, carry bags", () => {
  let b = P.computeBill(one(9899), TEN, null);
  assert.equal(b.short_of_minimum, 1);
  assert.equal(b.min_order, 9900);
  b = P.computeBill(one(9900), TEN, null);
  assert.deepEqual([b.short_of_minimum, b.small_order_fee, b.delivery_fee, b.bag_fee, b.handling_fee, b.total], [0, 2000, 3000, 500, 0, 15400]);
  assert.equal(P.computeBill(one(14899), TEN, null).total, 14899 + 2000 + 3000 + 500);
  assert.equal(P.computeBill(one(14900), TEN, null).total, 14900 + 3000 + 500);
  assert.equal(P.computeBill(one(34899), TEN, null).total, 34899 + 3000 + 500);
  assert.equal(P.computeBill(one(34900), TEN, null).total, 34900 + 500);
  b = P.computeBill(one(34900), TEN, null, 0, { carryBags: false });
  assert.deepEqual([b.bag_fee, b.carry_bags, b.total], [0, false, 34900]);
});

test("a free-delivery coupon waives delivery; a flat one comes off the items", () => {
  const free = { code: "FREE", discount_type: "free_delivery", discount_value: 0, max_discount: null, min_order_amount: 0 };
  let b = P.computeBill(one(14900), TEN, free);
  assert.deepEqual([b.delivery_fee, b.discount, b.total], [0, 3000, 14900 + 500]);
  const flat = { code: "OFF50", discount_type: "flat", discount_value: 5000, max_discount: null, min_order_amount: 0 };
  b = P.computeBill(one(34900), TEN, flat, 1000);
  assert.equal(b.total, 34900 - 5000 + 500 + 1000);
});

test("2-day: the lower minimum only in a van-nearby slot (times compared as instants)", () => {
  const TWO = { ...TEN, section: "two_day", min_order: 49900, small_cart_fee: 0, small_cart_below: 0, delivery_fee: 0, free_delivery_from: 0, van_min_order: 29900, van_slots: ["2026-12-05T03:30:00+00:00"] };
  assert.equal(P.computeBill(one(29900), TWO, null, 0, { slotStart: "2026-12-05T09:00:00+05:30" }).short_of_minimum, 0);
  assert.equal(P.computeBill(one(29900), TWO, null, 0, { slotStart: "2026-12-05T14:00:00+05:30" }).short_of_minimum, 20000);
  assert.equal(P.computeBill(one(29900), TWO, null).total, 29900 + 500);
});

test("B2B: the minimum and delivery fee, no bags; old store numbers still work", () => {
  const B2B = { ...TEN, section: "b2b", min_order: 150000, small_cart_fee: 0, small_cart_below: 0, delivery_fee: 0, free_delivery_from: 0, bag_fee: 0 };
  assert.match(P.computeB2bBill(one(149999), B2B).coupon_error, /Minimum order is ₹1500/);
  assert.equal(P.computeB2bBill(one(150000), B2B).total, 150000);
  // The three legacy numbers (an answer without the rules): as before, ₹20 below the minimum, bags for the ₹5.
  const legacy = P.computeBill(one(9000), { min_order_amount: 9900, delivery_fee: 2500, free_delivery_above: 19900 }, null);
  assert.equal(legacy.total, 9000 + 2000 + 2500 + 500);
  assert.equal(legacy.short_of_minimum, 0);
});

test("the bill's fee lines: carry bags and the small cart fee by their part; old orders keep Handling fee", () => {
  assert.equal(B.billFeeLabel({ kind: "handling", part: "bags" }), "Carry bags");
  assert.equal(B.billFeeLabel({ kind: "handling", part: "small_cart" }), "Small cart fee");
  assert.equal(B.billFeeLabel({ kind: "handling" }), "Handling fee");
  assert.equal(B.billFeeLabel({ kind: "delivery", part: null }), "Delivery fee");
});

test("Console values: rupees in, paise stored; What-if links carry values to confirm", () => {
  assert.equal(A.parsePricingInput("paise", "30"), 3000);
  assert.equal(A.parsePricingInput("paise", "₹1,500.50"), 150050);
  assert.equal(A.parsePricingInput("pct", "25"), 25);
  assert.equal(A.parsePricingInput("m", "1000 m"), 1000);
  assert.equal(A.parsePricingInput("paise", "abc"), null);
  assert.equal(A.pricingInputText("paise", 34900), "349");
  assert.equal(A.formatPricingValue("pct", 25), "25%");
  assert.equal(A.formatPricingValue("paise", null), "Not set");
  const store = "0b6f8c1e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
  const href = A.pricingProposalHref([{ key: "ten_min.delivery_fee", value: 2500 }, { key: "ten_min.free_delivery_from", value: 39900, storeId: store }]);
  assert.match(href, /^\/pricing\?from=what_if&set=/);
  assert.deepEqual(A.parsePricingProposal(new URL(`https://x${href}`).searchParams), [
    { key: "ten_min.delivery_fee", value: 2500, storeId: null },
    { key: "ten_min.free_delivery_from", value: 39900, storeId: store },
  ]);
  assert.deepEqual(A.parsePricingProposal(new URLSearchParams("set=drop table&set=ten_min.x=-1")), []);
});

test("useThisValue refuses without the confirmation", async () => {
  const calls = [];
  const api = A.createPricingApi({ rpc: async (fn, args) => { calls.push([fn, args]); return { data: { key: args.p_key }, error: null }; } });
  await assert.rejects(() => api.useThisValue({ values: [{ key: "ten_min.delivery_fee", value: 2500 }], confirmed: false }), /NOT_CONFIRMED/);
  assert.equal(calls.length, 0);
  await api.useThisValue({ values: [{ key: "ten_min.delivery_fee", value: 2500 }], confirmed: true });
  assert.deepEqual(calls, [["admin_set_pricing_value", { p_key: "ten_min.delivery_fee", p_value: 2500, p_store_id: null, p_source: "what_if", p_reviewed: null }]]);
});
