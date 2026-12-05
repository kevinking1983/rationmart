// The morning page's, the store scorecard's and the What-if page's words and helpers (reports build,
// 0142; packages/api reportsNext.ts): the numbers and their comparison, the line on where and when,
// "Needs you today", the scorecard's colours, the assumptions' fields, the idea's name, "Use this
// value" and the typed-change reader (fixed rules, not AI). supabase/tests/reports-next.sql checks the
// database side, supabase/functions/what-if the simulation.
// Run: node --test scripts/reports-next.test.mjs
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
const R = await import("../packages/api/src/reportsNext.ts");

const KON = "22222222-2222-4222-8222-222222222222";
const STORES = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Madhapur dark store", code: "HYD01", kind: "dark_store" },
  { id: KON, name: "Kondapur dark store", code: "HYD03", kind: "dark_store" },
  { id: "33333333-3333-4333-8333-333333333333", name: "Gachibowli godown", code: "HYDG1", kind: "godown" },
];
const CATS = [{ id: "44444444-4444-4444-8444-444444444444", name: "Atta, Rice and Dals" }, { id: "55555555-5555-4555-8555-555555555555", name: "Dairy" }];

test("the nine numbers: values and the same day last week", () => {
  assert.equal(R.MORNING_NUMBERS.length, 9);
  assert.equal(R.formatMorningValue("orders", 1412), "1,412");
  assert.equal(R.formatMorningValue("sales", 18463000), "₹1,84,630");
  assert.equal(R.formatMorningValue("true_profit", -50000), "−₹500");
  assert.equal(R.formatMorningValue("on_time", 91), "91 %");
  assert.equal(R.formatMorningValue("avg_basket", null), "—");
  assert.equal(R.weekdayOf("2026-11-25"), "Wednesday");
  assert.equal(R.morningCompare({ key: "orders", value: 412, last: 388 }, "2026-11-25"), "last Wednesday: 388 · +6 %");
  assert.equal(R.morningCompare({ key: "on_time", value: 91, last: 95 }, "2026-11-25"), "last Wednesday: 95 % · −4 pts");
  assert.equal(R.morningCompare({ key: "problems", value: 11, last: 6 }, "2026-11-25"), "last Wednesday: 6 · +5");
  assert.equal(R.morningCompare({ key: "orders", value: 5, last: 0 }, "2026-11-25"), "last Wednesday: 0");
});

test("red numbers: the level and the line on where and when", () => {
  assert.equal(R.hourRange(19, 21), "7 to 9 pm");
  assert.equal(R.hourRange(11, 13), "11 am to 1 pm");
  assert.equal(R.hourRange(0, 2), "12 to 2 am");
  assert.equal(R.hourRange(22, 24), "10 pm to 12 am");
  const late = { key: "on_time", value: 91, last: 95, level: 93, below: true, level_applies: true, red: true,
    why: { kind: "window", store_id: KON, store_name: "Kondapur", from_hour: 19, to_hour: 21, count: 14, of: 41 } };
  assert.equal(R.morningLevelLine(late), "Below your level of 93 %.");
  assert.equal(R.morningWhyLine(late), "Kondapur, 7 to 9 pm: 14 of 41 late.");
  const problems = { ...late, key: "problems", level: 8, below: false, why: { ...late.why, store_name: "Madhapur", from_hour: 18, to_hour: 20, count: 5, of: 11, main: "missing_items" } };
  assert.equal(R.morningLevelLine(problems), "Above your level of 8.");
  assert.equal(R.morningWhyLine(problems), "Madhapur, 6 to 8 pm: 5 of 11, mostly missing items.");
  assert.equal(R.morningWhyLine({ ...late, key: "wastage", why: { kind: "most", store_name: "Kondapur", amount: 84000, item: "Amul Curd" } }), "Most at Kondapur: ₹840, mostly Amul Curd.");
  assert.equal(R.morningWhyLine({ ...late, key: "true_profit", why: { kind: "drop", store_name: "Kondapur", value: 461000, last: 620000, loss_orders: 12 } }),
    "Kondapur: ₹4,610, against ₹6,200 a week before; 12 orders lost money.");
  assert.equal(R.morningWhyLine({ ...late, key: "sales", why: { kind: "lowest", store_name: "Godown", value: 3834000, last: 3000000, loss_orders: null } }), "Lowest at Godown: ₹38,340.");
  // A store's page: a total's level is not shown.
  assert.equal(R.morningLevelLine({ ...problems, level_applies: false }), null);
});

test("Needs you today: one line each, with its link's words", () => {
  assert.deepEqual(R.morningNeedLine({ key: "approvals", count: 4, href: "/support/approvals" }), { text: "4 refunds wait for a second person", link: "Approvals" });
  assert.deepEqual(R.morningNeedLine({ key: "approvals", count: 1, href: "/support/approvals" }), { text: "1 refund waits for a second person", link: "Approvals" });
  assert.equal(R.morningNeedLine({ key: "low_stock", count: 6, href: "" }).text, "6 items at or below their low-stock level");
  assert.equal(R.morningNeedLine({ key: "paused_stores", count: 1, href: "" }).text, "1 store has 10-minute orders paused now");
});

test("the scorecard: measures, targets and colours", () => {
  assert.equal(R.SCORECARD_MEASURES.length, 7);
  assert.equal(R.formatMeasure("packing_minutes", 4.2), "4.2 min");
  assert.equal(R.formatMeasure("on_time_pct", 94), "94 %");
  assert.equal(R.formatMeasure("wastage_pct", 1.4), "1.4 %");
  assert.equal(R.formatMeasure("cash_diff", 12000), "₹120");
  assert.equal(R.formatMeasure("busy_pauses", null), "—");
  assert.equal(R.targetLine({ key: "packing_minutes", target: 5, lower_better: true }), "target ≤ 5 min");
  assert.equal(R.targetLine({ key: "on_time_pct", target: 93, lower_better: false }), "target ≥ 93 %");
  const pack = { target: 5, amber: 6, lower_better: true };
  assert.equal(R.scorecardStatus(pack, 5), "green");
  assert.equal(R.scorecardStatus(pack, 5.6), "amber");
  assert.equal(R.scorecardStatus(pack, 7), "red");
  const ot = { target: 93, amber: 90, lower_better: false };
  assert.equal(R.scorecardStatus(ot, 94), "green");
  assert.equal(R.scorecardStatus(ot, 91), "amber");
  assert.equal(R.scorecardStatus(ot, 86), "red");
  assert.equal(R.scorecardStatus(ot, null), null);
  assert.equal(R.parseLevelInput("paise", "₹3,000"), 300000);
  assert.equal(R.parseLevelInput("number", "93 %"), 93);
  assert.equal(R.parseLevelInput("number", "lots"), null);
  assert.equal(R.levelInputText("paise", 300000), "3000");
});

test("assumptions: how they read and how the Edit fields change them", () => {
  assert.equal(R.ASSUMPTIONS.length, 32); // b2bbill (0155): four B2B assumptions; whatif (0177): seven more
  assert.equal(R.describeAssumption("basket_ten_min", { low: 22000, high: 61000 }), "half the baskets between ₹220 and ₹610");
  assert.equal(R.describeAssumption("customers_per_area", { dark_store: 1000, godown: 5000, stores: { [KON]: 2700 } }, STORES),
    "1,000 households a dark store, 5,000 a godown's 2-day area; Kondapur dark store 2,700");
  const area = R.ASSUMPTIONS.find((a) => a.key === "customers_per_area");
  const fields = area.fields(STORES);
  assert.equal(fields.length, 5);
  assert.deepEqual(R.assumptionWithFields({ dark_store: 1000, godown: 5000, stores: { [KON]: 2700 } }, fields, { dark_store: "1200", [`stores.${KON}`]: "" }),
    { dark_store: 1200, godown: 5000, stores: {} });
  const basket = R.ASSUMPTIONS.find((a) => a.key === "basket_ten_min").fields([]);
  assert.deepEqual(R.assumptionWithFields({ low: 22000, high: 61000 }, basket, { low: "250" }), { low: 25000, high: 61000 });
  assert.equal(R.assumptionWithFields(3, R.ASSUMPTIONS.find((a) => a.key === "fee_sensitivity").fields([]), { "": "4.5" }), 4.5);
  assert.equal(R.assumptionFieldValue([1, 2, 3], "h2"), 3);
  assert.equal(R.assumptionFieldValue({ stores: {} }, `stores.${KON}`), null);
});

test("the idea's name and Use this value", () => {
  const fees = { type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 2500, free_delivery_from: 29900 } };
  assert.equal(R.whatIfLabel(fees), "fee ₹25, free from ₹299");
  assert.equal(R.whatIfLabel({ ...fees, store_id: KON }, STORES), "fee ₹25, free from ₹299, Kondapur dark store");
  assert.equal(R.whatIfLabel({ type: "riders", store_id: KON, from_hour: 19, to_hour: 21, extra: 1 }, STORES), "one more rider 7 to 9 pm, Kondapur dark store");
  assert.equal(R.whatIfLabel({ type: "prices", category_id: CATS[0].id, category_name: "Dals", pct: -3, share: null }), "Dals 3 % cheaper");
  assert.deepEqual(R.whatIfProposal(fees, { delivery_fee: 3000, free_delivery_from: 34900 }), [
    { key: "ten_min.delivery_fee", value: 2500, storeId: null },
    { key: "ten_min.free_delivery_from", value: 29900, storeId: null },
  ]);
  // A value equal to today's is not sent.
  assert.deepEqual(R.whatIfProposal({ ...fees, store_id: KON }, { delivery_fee: 2500, free_delivery_from: 34900 }), [{ key: "ten_min.free_delivery_from", value: 29900, storeId: KON }]);
  assert.deepEqual(R.whatIfProposal({ type: "riders", store_id: null, from_hour: 1, to_hour: 2, extra: 1 }), []);
  assert.equal(R.formatRange("orders", { low: 2890, high: 3060 }), "2,890 to 3,060");
  assert.equal(R.formatRange("profit", { low: 5840000, high: 7190000 }), "₹58,400 to ₹71,900");
});

test("a typed change read into the fields (fixed rules)", () => {
  const ctx = { stores: STORES, categories: CATS };
  let p = R.parseWhatIfText("free delivery from ₹299 at Kondapur, fee ₹25", ctx);
  assert.deepEqual(p.change, { type: "fees", section: "ten_min", store_id: KON, values: { free_delivery_from: 29900, delivery_fee: 2500 } });
  assert.deepEqual(p.read, ["fee ₹25, free from ₹299, Kondapur dark store"]);
  p = R.parseWhatIfText("2-day minimum 399", ctx);
  assert.deepEqual(p.change, { type: "fees", section: "two_day", store_id: null, values: { min_order: 39900 } });
  p = R.parseWhatIfText("small cart fee ₹15", ctx);
  assert.deepEqual(p.change.values, { small_cart_fee: 1500 });
  p = R.parseWhatIfText("one more rider 7 to 9 pm at Kondapur", ctx);
  assert.deepEqual(p.change, { type: "riders", store_id: KON, from_hour: 19, to_hour: 21, extra: 1 });
  p = R.parseWhatIfText("2 extra riders from 18 to 22", ctx);
  assert.deepEqual(p.change, { type: "riders", store_id: null, from_hour: 18, to_hour: 22, extra: 2 });
  p = R.parseWhatIfText("new store at Kukatpally with 1,500 households", ctx);
  assert.deepEqual(p.change, { type: "new_store", name: "Kukatpally", households: 1500, riders: 6 });
  p = R.parseWhatIfText("dals 3% cheaper", ctx);
  assert.deepEqual(p.change, { type: "prices", category_id: CATS[0].id, category_name: "Atta, Rice and Dals", pct: -3, share: null });
  assert.equal(R.parseWhatIfText("make it better", ctx).change, null);
});

test("errors in plain words", () => {
  assert.equal(R.describeReportsError(new Error("AI_OFF")), "What-if is switched off in AI features.");
  assert.equal(R.describeReportsError(new Error("FORBIDDEN")), "Only admins can see this page.");
});
