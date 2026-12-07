// Reports > What-if, whatif build (0177; review points 131 and 212): the words and checks of "how sure" per
// assumption, the new assumptions' fields, the three new values' labels, what "Use this value" sends (not them)
// and the typed changes (packages/api reportsNext.ts). supabase/tests/whatif.sql checks the database side,
// supabase/functions/what-if the simulation.
// Run: node --test scripts/whatif.test.mjs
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
const GOD = "33333333-3333-4333-8333-333333333333";
const ctx = {
  stores: [
    { id: KON, name: "Kondapur", code: "KON", kind: "dark_store" },
    { id: GOD, name: "Gachibowli godown", code: "GCG", kind: "godown" },
  ],
  categories: [{ id: "44444444-4444-4444-8444-444444444444", name: "Dals" }],
};

test("the seven new assumptions have fields and words", () => {
  const keys = R.ASSUMPTIONS.map((a) => a.key);
  for (const k of ["van_nearby_share", "bag_price_sensitivity", "morning_households", "morning_days_per_week", "morning_value", "morning_booking_mix", "morning_stop_real"]) {
    assert.ok(keys.includes(k), k);
  }
  assert.deepEqual(R.ASSUMPTIONS.find((a) => a.key === "morning_booking_mix").fields([]).map((f) => f.path), ["7", "10", "14", "30"]);
  assert.equal(R.ASSUMPTIONS.find((a) => a.key === "morning_stop_real").fields([])[0].unit, "paise");
  assert.equal(R.describeAssumption("morning_value", { low: 8000, high: 16000 }), "half the mornings between ₹80 and ₹160");
  assert.equal(R.describeAssumption("morning_booking_mix", { 7: 25, 10: 25, 14: 25, 30: 25 }), "7 deliveries 25 %, 10 deliveries 25 %, 14 deliveries 25 %, 30 deliveries 25 %");
  assert.equal(R.describeAssumption("van_nearby_share", 30), "30 % of 2-day orders");
  assert.equal(R.describeAssumption("morning_stop_real", 2000), "₹20 a stop");
});

test("how sure: typed in the assumption's unit, or as % of several values; none for a pattern", () => {
  assert.deepEqual(R.sureUnit("fee_sensitivity", 3), { kind: "plain", unit: "number", max: 100 });
  assert.deepEqual(R.sureUnit("store_week_cost", 5000000), { kind: "plain", unit: "paise", max: 100000000 });
  assert.deepEqual(R.sureUnit("morning_days_per_week", 5), { kind: "plain", unit: "number", max: 7 });
  assert.deepEqual(R.sureUnit("customers_per_area", { dark_store: 1000 }), { kind: "share", max: 1000 });
  assert.equal(R.sureUnit("order_hours", [1, 2]), null);
  assert.equal(R.sureUnit("morning_booking_mix", { 7: 25 }), null);

  assert.deepEqual(R.readSure("fee_sensitivity", 3, "1", "6"), { sure: { from: 1, to: 6 } });
  assert.deepEqual(R.readSure("store_week_cost", 5000000, "40,000", "60000"), { sure: { from: 4000000, to: 6000000 } });
  assert.deepEqual(R.readSure("customers_per_area", { dark_store: 1000 }, "80", "120"), { sure: { from: 80, to: 120 } });
  assert.deepEqual(R.readSure("fee_sensitivity", 3, "", " "), { sure: null });
  assert.match(R.readSure("fee_sensitivity", 3, "6", "1").error, /lower to the higher/);
  assert.match(R.readSure("fee_sensitivity", 3, "1", "").error, /both ends/);
  assert.match(R.readSure("bag_share", 85, "50", "120").error, /stops at 100 %/);
  assert.match(R.readSure("morning_days_per_week", 5, "3", "9").error, /stops at 7/);

  assert.equal(R.describeSure("fee_sensitivity", 3, { from: 1, to: 6 }), "how sure: 1 to 6");
  assert.equal(R.describeSure("store_week_cost", 5000000, { from: 4000000, to: 6000000 }), "how sure: ₹40,000 to ₹60,000");
  assert.equal(R.describeSure("customers_per_area", { dark_store: 1000 }, { from: 70, to: 150 }), "how sure: 70 % to 150 % of these");
  assert.equal(R.describeSure("fee_sensitivity", 3, null), "");
});

test("the new tries' names; Use this value sends none of the three (information only)", () => {
  assert.equal(R.whatIfLabel({ type: "morning", store_id: null, values: { stop_cost: 2500, free_from_deliveries: 14 } }), "Mornings: stop cost ₹25, free from 14 deliveries");
  assert.equal(R.whatIfLabel({ type: "morning", store_id: KON, values: { break_even_override: 0 } }, ctx.stores), "Mornings: break-even from costs, Kondapur");
  assert.equal(R.whatIfLabel({ type: "bags", store_id: null, bag_fee: 700 }), "Carry bags ₹7");
  const van = { type: "fees", section: "two_day", store_id: null, values: { min_order: 39900, van_min_order: 24900 } };
  assert.equal(R.whatIfLabel(van), "2-day minimum ₹399, van minimum ₹249");
  assert.deepEqual(R.whatIfProposal(van, { min_order: 49900 }), [{ key: "two_day.min_order", value: 39900, storeId: null }]);
  assert.deepEqual(R.whatIfProposal({ ...van, values: { van_min_order: 24900 } }), []);
  assert.deepEqual(R.whatIfProposal({ type: "bags", store_id: null, bag_fee: 700 }), []);
  assert.deepEqual(R.whatIfProposal({ type: "morning", store_id: null, values: { stop_cost: 2500 } }), []);
});

test("typed: carry bags, morning prices, the van minimum; the minimum order still reads as before", () => {
  assert.deepEqual(R.parseWhatIfText("carry bags ₹7 at Kondapur", ctx).change, { type: "bags", store_id: KON, bag_fee: 700 });
  assert.deepEqual(R.parseWhatIfText("mornings free from 14 deliveries", ctx).change, { type: "morning", store_id: null, values: { free_from_deliveries: 14 } });
  assert.deepEqual(R.parseWhatIfText("morning stop cost ₹25, small margin 30 %", ctx).change, { type: "morning", store_id: null, values: { stop_cost: 2500, margin_pct: 30 } });
  assert.deepEqual(R.parseWhatIfText("van minimum ₹249", ctx).change, { type: "fees", section: "two_day", store_id: null, values: { van_min_order: 24900 } });
  assert.deepEqual(R.parseWhatIfText("2-day minimum 399, van minimum 249", ctx).change.values, { min_order: 39900, van_min_order: 24900 });
  assert.deepEqual(R.parseWhatIfText("2-day minimum 399", ctx).change.values, { min_order: 39900 });
  assert.deepEqual(R.parseWhatIfText("minimum ₹149", ctx).change, { type: "fees", section: "ten_min", store_id: null, values: { min_order: 14900 } });
});

test("refusals in words: a morning try needs a store taking bookings", () => {
  assert.match(R.describeReportsError(new Error("NO_STORES: There is no store taking morning bookings this change applies to.")), /Settings › Morning deliveries/);
  assert.match(R.describeReportsError(new Error("NO_STORES")), /no store this change applies to/);
  assert.match(R.describeReportsError(new Error("BAD_VALUE:fee_sensitivity")), /outside what this setting allows/);
});

// aiwait build (To-discuss #317 and #318): the try in pieces of 100 weeks, put together once; a try the server
// stops says it was too big, never "check your internet connection".
test("a try goes in pieces, then is put together and recorded once", async () => {
  const sent = [];
  const send = async (body) => {
    sent.push(body);
    if (body.piece !== undefined) return { piece: body.piece, pieces: 10, check: "c", data: {}, sig: `s${body.piece}` };
    return { id: "rec", results: { weeks: 1000 } };
  };
  const seen = [];
  const run = await R.runWhatIfInPieces(send, { change: { type: "bags", store_id: null, bag_fee: 700 }, weeks: 1000, label: "bags" }, (d, of) => seen.push([d, of]));
  assert.equal(run.id, "rec");
  assert.equal(sent.filter((b) => b.piece !== undefined).length, 10, "every piece once");
  assert.deepEqual(sent.filter((b) => b.piece !== undefined).map((b) => b.piece).sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const last = sent.at(-1);
  assert.deepEqual(last.pieces.map((p) => p.piece), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], "the pieces go back in order");
  assert.equal(last.weeks, 1000);
  assert.deepEqual(seen.at(-1), [11, 11]);
  assert.equal(sent.filter((b) => b.pieces).length, 1, "recorded once");
});

test("a try the server stopped: too big, never the internet", async () => {
  const client = (status, body) => ({
    rpc: () => Promise.resolve({ data: null, error: null }),
    functions: { invoke: async () => ({ data: null, error: Object.assign(new Error("Edge Function returned a non-2xx status code"), { context: status === null ? undefined : new Response(body, { status }) }) }) },
  });
  const tryIt = (c) => R.createReportsNextApi(c).whatIf.run({ type: "bags", store_id: null, bag_fee: 700 }, 500, "bags").then(() => "ok", (e) => R.describeReportsError(e));
  assert.equal(await tryIt(client(546, '{"code":"WORKER_LIMIT","message":"Function failed due to not having enough compute resources"}')), "This try was too big: use fewer weeks.");
  assert.equal(await tryIt(client(504, "timeout")), "This try was too big: use fewer weeks.");
  assert.equal(await tryIt(client(null, "")), "This try was too big: use fewer weeks.", "the connection dropped as the server stopped it");
  assert.equal(await tryIt(client(429, '{"error":"AI_TOO_FAST","message":"AI_TOO_FAST"}')), "Too many tries in a minute. Wait a moment and try again.");
  assert.equal(await tryIt(client(409, '{"error":"INPUTS_CHANGED","message":"The values changed while the try ran. Try again."}')), "The values changed while the try ran. Try again.");
  assert.ok(!(await tryIt(client(546, "{}"))).includes("internet"));
});
