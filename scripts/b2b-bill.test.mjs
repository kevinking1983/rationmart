// The B2B tax invoice's words and checks, the scorecard's B2B measures and the What-if page's B2B
// change (b2bbill build, 0155; packages/api taxInvoice.ts and reportsNext.ts). supabase/tests/b2b-bill.sql
// checks the database side, supabase/functions/tax-invoice the PDF, supabase/functions/what-if the simulation.
// Run: node --test scripts/b2b-bill.test.mjs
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
const T = await import("../packages/api/src/taxInvoice.ts");
const R = await import("../packages/api/src/reportsNext.ts");

const SBW = "44444444-4444-4444-8444-444444444444";
const OILS = "66666666-6666-4666-8666-666666666666";
const SHOPS = [{ id: SBW, name: "Sri Balaji Wholesale", code: "SBW", kind: "retailer" }];

test("tax invoice: when the button is on, off or not there", () => {
  assert.equal(T.taxInvoiceState({ channel: "b2b", status: "delivered" }), "ready");
  assert.equal(T.taxInvoiceState({ channel: "b2b", status: "refunded", delivered_at: "2026-12-03T02:10:00Z" }), "ready");
  assert.equal(T.taxInvoiceState({ channel: "b2b", status: "out_for_delivery" }), "after");
  assert.equal(T.taxInvoiceState({ channel: "b2b", status: "awaiting_confirmation" }), "after");
  assert.equal(T.taxInvoiceState({ channel: "b2b", status: "cancelled" }), null);
  assert.equal(T.taxInvoiceState({ channel: "b2b", status: "refunded", delivered_at: null }), null);
  assert.equal(T.taxInvoiceState({ channel: "app", status: "delivered" }), null);
  assert.equal(T.TAX_INVOICE_WORDS.after, "Tax invoice after delivery");
});

test("tax invoice: file name, series line, the shop's details as typed", () => {
  assert.equal(T.invoiceFileName("SBW/26-27/000001"), "Tax invoice SBW-26-27-000001.pdf");
  assert.equal(T.invoiceSeriesLine({ prefix_now: "SBW", fy: "26-27", issued_this_year: 0, last_number: null }), "The first one this year: SBW/26-27/000001.");
  assert.match(T.invoiceSeriesLine({ prefix_now: "SBW", fy: "26-27", issued_this_year: 12, last_number: "SBW/26-27/000012" }), /12 given this year \(2026-27\), the last SBW\/26-27\/000012/);
  assert.equal(T.invoicePrefixProblem(""), null);
  assert.equal(T.invoicePrefixProblem("sbw"), null);
  assert.ok(T.invoicePrefixProblem("S"));
  assert.ok(T.invoicePrefixProblem("SB-W"));
  assert.ok(T.invoicePrefixProblem("TOOLONG7"));
  assert.equal(T.legalNameProblem(""), null);
  assert.equal(T.legalNameProblem("Sri Balaji Wholesale Pvt Ltd"), null);
  assert.ok(T.legalNameProblem("x"));
});

test("tax invoice: refusals in words", () => {
  assert.match(T.describeTaxInvoiceError(new Error("NOT_READY")), /when the order is delivered/);
  assert.match(T.describeTaxInvoiceError(new Error("SELLER_GSTIN_MISSING")), /no GSTIN/);
  assert.match(T.describeTaxInvoiceError(new Error("FORBIDDEN")), /Only the business/);
  assert.match(T.describeTaxInvoiceError(new Error("BAD_PREFIX")), /2 to 6/);
  assert.match(T.describeTaxInvoiceError(new Error("boom")), /Could not make/);
});

test("scorecard: the B2B shops' five measures", () => {
  assert.deepEqual(R.B2B_SCORECARD_MEASURES.map((m) => m.key), ["b2b_confirm_minutes", "b2b_fill_pct", "b2b_on_time_pct", "b2b_standing_pct", "b2b_cancelled_pct"]);
  assert.equal(R.formatMeasure("b2b_confirm_minutes", 12.25), "12.3 min");
  assert.equal(R.formatMeasure("b2b_fill_pct", 97.5), "97.5 %");
  assert.equal(R.targetLine({ key: "b2b_cancelled_pct", target: 1, lower_better: true }), "target ≤ 1 %");
  assert.equal(R.targetLine({ key: "b2b_standing_pct", target: 98, lower_better: false }), "target ≥ 98 %");
  assert.equal(R.scorecardUnit("b2b_confirm_minutes"), "number");
});

test("What-if: the B2B assumptions' fields and words", () => {
  const keys = R.ASSUMPTIONS.map((a) => a.key);
  for (const k of ["b2b_businesses_per_area", "b2b_orders_per_week", "basket_b2b", "standing_share"]) assert.ok(keys.includes(k), k);
  const places = [{ id: "11111111-1111-4111-8111-111111111111", name: "Madhapur", kind: "dark_store" }, ...SHOPS];
  const per = R.ASSUMPTIONS.find((a) => a.key === "b2b_businesses_per_area").fields(places);
  assert.deepEqual(per.map((f) => f.path), ["shop", `stores.${SBW}`]);
  // The customers' areas list the stores only, not the shops.
  assert.deepEqual(R.ASSUMPTIONS.find((a) => a.key === "customers_per_area").fields(places).map((f) => f.path), ["dark_store", "godown", "stores.11111111-1111-4111-8111-111111111111"]);
  assert.equal(R.ASSUMPTIONS.find((a) => a.key === "b2b_orders_per_week").fields([]).length, 9);
  assert.equal(R.describeAssumption("b2b_businesses_per_area", { shop: 100, stores: { [SBW]: 140 } }, SHOPS), "100 businesses a shop's area; Sri Balaji Wholesale 140");
  assert.equal(R.describeAssumption("b2b_orders_per_week", { kirana: 1, tiffin: 2, office_pantry: 0.5 }), "0.5 a week (office pantry) to 2 (tiffin centre, mess or canteen)");
  assert.equal(R.describeAssumption("basket_b2b", { low: 250000, high: 1200000 }), "half the orders between ₹2,500 and ₹12,000");
  assert.equal(R.describeAssumption("standing_share", 30), "30 % of B2B orders");
  const typed = R.assumptionWithFields({ kirana: 1, tiffin: 2 }, R.ASSUMPTIONS.find((a) => a.key === "b2b_orders_per_week").fields([]), { tiffin: "2.5" });
  assert.deepEqual(typed, { kirana: 1, tiffin: 2.5 });
});

test("What-if: a B2B change's name, Use this value and the typed reader", () => {
  const c = { type: "b2b", store_id: SBW, values: { min_order: 200000, delivery_fee: 5000 }, group: { category_id: OILS, category_name: "Oils", pct: 5, share: null }, standing_share: 50 };
  assert.equal(R.whatIfLabel(c, SHOPS), "B2B: minimum ₹2,000, fee ₹50, Oils 5 % dearer, standing orders 50 %, Sri Balaji Wholesale");
  assert.deepEqual(R.whatIfProposal(c, { min_order: 150000, delivery_fee: 5000 }), [{ key: "b2b.min_order", value: 200000, storeId: SBW }]);
  assert.deepEqual(R.whatIfProposal({ ...c, values: {} }), []);
  assert.equal(R.formatRange("sales", { low: 41000000, high: 46000000 }), "₹4,10,000 to ₹4,60,000");
  const ctx = { stores: [], categories: [{ id: OILS, name: "Oils" }], shops: SHOPS };
  const p = R.parseWhatIfText("B2B minimum ₹2,000 at Sri Balaji Wholesale", ctx);
  assert.deepEqual(p.change, { type: "b2b", store_id: SBW, values: { min_order: 200000 }, group: null, standing_share: null });
  assert.deepEqual(R.parseWhatIfText("standing orders 50 %", ctx).change, { type: "b2b", store_id: null, values: {}, group: null, standing_share: 50 });
  assert.deepEqual(R.parseWhatIfText("b2b oils 5 % dearer", ctx).change.group, { category_id: OILS, category_name: "Oils", pct: 5, share: null });
  // Not B2B: as before.
  assert.equal(R.parseWhatIfText("oils 5 % dearer", ctx).change.type, "prices");
  assert.match(R.describeReportsError(new Error("NO_STORES:There is no B2B shop this change applies to.")), /only shops we deliver for/);
});

test("the terms and the privacy policy have a B2B part, marked for the lawyer's review", async () => {
  const L = await import("../packages/shared/src/legal.ts");
  const { COMPANY } = await import("../packages/shared/src/company.ts");
  for (const key of ["terms", "privacy"]) {
    const part = L.legalPage(key, COMPANY).sections.find((s) => s.id === "b2b");
    assert.ok(part, key);
    assert.equal(part.review, true);
    assert.match(part.body[0], /draft for review by our lawyer/);
    assert.match(part.body.join(" "), /GSTIN/);
    assert.match(part.body.join(" "), /tax invoice/);
    assert.ok(!/wallet/i.test(part.body.join(" ")));
  }
  for (const key of ["refunds", "shipping"]) assert.ok(!L.legalPage(key, COMPANY).sections.some((s) => s.id === "b2b"));
});
