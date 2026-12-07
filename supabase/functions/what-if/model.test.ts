import { assert, assertAlmostEquals, assertEquals, assertRejects } from "jsr:@std/assert@1";

import { HttpError } from "../_shared/http.ts";
import { type DbInputs, handleWhatIf, handleWhatIfPiece, handleWhatIfRequest } from "./handler.ts";
import { combinePieces, inputsCheck, PIECE_WEEKS, pieceKey, planOf, runPiece, type SignedPiece } from "./pieces.ts";
import {
  averageMorningFee,
  type Assumptions,
  type B2BChange,
  b2bApplies,
  b2bOrdersPerBusiness,
  basketMean,
  feeLoad,
  lateShare,
  type ModelInput,
  MODEL_VERSION,
  morningFee,
  type MorningValues,
  NO_RANGE,
  poisson,
  readChange,
  rng,
  shareBelow,
  simulate,
  type StoreIn,
  sureKeys,
  sureSpan,
  triangular,
  withAssumption,
  withoutFeeGst,
} from "./model.ts";

// The starting assumptions as migration 0142 seeds them (the test set's patterns and the owner's judgement).
const SEED: Assumptions = {
  customers_per_area: { dark_store: 1000, godown: 5000, stores: {} },
  ten_min_per_week: 0.71,
  two_day_per_month: 0.07,
  basket_ten_min: { low: 22000, high: 61000 },
  basket_two_day: { low: 80000, high: 200000 },
  fee_sensitivity: 3,
  free_delivery_pull: { share: 40, within: 10000 },
  minimum_top_up: 60,
  small_cart_top_up: 30,
  item_price_sensitivity: 0.8,
  group_share: 10,
  riders_per_hour: 6,
  rider_deliveries_per_hour: 2.5,
  on_time_base: 95,
  late_loss: 0.5,
  distance_km: 1.4,
  extra_rider_hour_cost: 10000,
  bag_share: 85,
  store_week_cost: 5000000,
  item_margin_pct: 15,
  order_hours: [1.0, 0.7, 0.3, 0, 0, 0.6, 3.1, 6.2, 7.0, 5.6, 4.4, 4.0, 4.4, 3.1, 3.0, 3.4, 4.6, 7.0, 9.0, 9.8, 8.9, 6.7, 4.5, 2.7],
};
const TEN = { min_order: 9900, small_cart_fee: 2000, small_cart_below: 14900, delivery_fee: 3000, free_delivery_from: 34900 };
const STORES: StoreIn[] = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Madhapur", kind: "dark_store", fees: TEN },
  { id: "22222222-2222-4222-8222-222222222222", name: "Kondapur", kind: "dark_store", fees: TEN },
  { id: "33333333-3333-4333-8333-333333333333", name: "Gachibowli godown", kind: "godown", fees: { min_order: 49900, small_cart_fee: 0, small_cart_below: 0, delivery_fee: 0, free_delivery_from: 0 } },
];
const REAL = { rider_pay: { per_drop: 2500, per_km: 900 }, bag_fee: 500, bag_cost: 0, margin_pct: null, costed_lines: 0 };
const input = (change: ModelInput["change"], over: Partial<ModelInput> = {}): ModelInput => ({ assumptions: SEED, real: REAL, stores: STORES, change, weeks: 200, ...over });

Deno.test("the random source and Poisson draws are seeded and sensible", () => {
  const a = rng(7);
  const b = rng(7);
  for (let i = 0; i < 5; i++) assertEquals(a(), b());
  const r = rng(1);
  const xs = Array.from({ length: 4000 }, () => poisson(r, 12));
  assertAlmostEquals(xs.reduce((x, y) => x + y, 0) / xs.length, 12, 0.4);
  const big = Array.from({ length: 2000 }, () => poisson(r, 700));
  assertAlmostEquals(big.reduce((x, y) => x + y, 0) / big.length, 700, 3);
});

Deno.test("baskets: half lie between low and high; the fee load follows the limits", () => {
  assertAlmostEquals(shareBelow(SEED.basket_ten_min, 22000), 0.25, 0.001);
  assertAlmostEquals(shareBelow(SEED.basket_ten_min, 61000), 0.75, 0.001);
  assert(basketMean(SEED.basket_ten_min) > Math.sqrt(22000 * 61000));
  // Free from ₹0 (no limit): the fee on every order.
  assertEquals(feeLoad(SEED.basket_ten_min, { ...TEN, free_delivery_from: 0, small_cart_below: 0 }), 3000);
  // A lower free-delivery limit: less paid on average.
  assert(feeLoad(SEED.basket_ten_min, { ...TEN, free_delivery_from: 29900 }) < feeLoad(SEED.basket_ten_min, TEN));
});

Deno.test("late share: the base while riders have room, up to 95 % when swamped", () => {
  assertAlmostEquals(lateShare(5, 6, 2.5, 95), 0.05, 1e-9);
  assertAlmostEquals(lateShare(10.5, 6, 2.5, 95), 0.05, 1e-9); // u = 0.7
  assert(lateShare(15, 6, 2.5, 95) > 0.3);
  assertEquals(lateShare(100, 6, 2.5, 95), 0.95);
  assertEquals(lateShare(3, 0, 2.5, 95), 0.95);
});

Deno.test("the same input gives the same answer; today's values tried give today's figures", () => {
  const same = input({ type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 3000 } });
  assertEquals(simulate(same), simulate(same));
  const r = simulate(same);
  assertEquals(r.orders.mid, r.orders.now);
  assertEquals(r.profit!.mid, r.profit!.now);
  assert(r.orders.low <= r.orders.mid && r.orders.mid <= r.orders.high);
  assertEquals(r.weeks, 200);
  assertEquals(r.stores.length, 2); // 10-minute: the two dark stores
  assertEquals(r.margin_source, "assumption");
});

Deno.test("a lower delivery fee and free-delivery limit: more orders, no bigger basket", () => {
  const r = simulate(input({ type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 2500, free_delivery_from: 29900 } }));
  assert(r.orders.mid > r.orders.now, `orders ${JSON.stringify(r.orders)}`);
  assert(r.basket.mid <= r.basket.now, `basket ${JSON.stringify(r.basket)}`);
});

Deno.test("a minimum order above most baskets: fewer orders, more lost", () => {
  const r = simulate(input({ type: "fees", section: "ten_min", store_id: null, values: { min_order: 40000 } }));
  assert(r.orders.mid < r.orders.now);
  assert(r.lost_orders.mid > r.lost_orders.now);
  assert(r.basket.mid > r.basket.now);
});

Deno.test("one store only: the change and the figures are that store's", () => {
  const r = simulate(input({ type: "fees", section: "ten_min", store_id: STORES[1].id, values: { delivery_fee: 2000 } }));
  assertEquals(r.stores, [STORES[1].id]);
});

Deno.test("extra riders where riders are short: more on time, at a cost", () => {
  // A busy store: 2,000 households and 4 riders an hour.
  const busy = { ...SEED, customers_per_area: { dark_store: 2000, godown: 5000, stores: {} }, riders_per_hour: 4 };
  const r = simulate(input({ type: "riders", store_id: STORES[0].id, from_hour: 17, to_hour: 22, extra: 3 }, { assumptions: busy }));
  assert(r.on_time!.mid > r.on_time!.now, `on time ${JSON.stringify(r.on_time)}`);
  // Nothing short: extra riders only cost money.
  const calm = simulate(input({ type: "riders", store_id: STORES[0].id, from_hour: 10, to_hour: 12, extra: 1 }));
  assertEquals(calm.on_time!.mid, calm.on_time!.now);
  assert(calm.profit!.mid < calm.profit!.now);
});

Deno.test("a new store's area adds its orders and its weekly costs", () => {
  const r = simulate(input({ type: "new_store", name: "Kukatpally", households: 1500, riders: 6 }));
  assert(r.orders.mid > r.orders.now * 1.5);
  assertEquals(r.stores.includes("new"), true);
});

Deno.test("a group 5 % dearer: a bigger basket, the same number of orders", () => {
  const r = simulate(input({ type: "prices", category_id: "44444444-4444-4444-8444-444444444444", category_name: "Dals", pct: 5, share: 20 }));
  assert(r.basket.mid > r.basket.now);
  assertEquals(r.stores.length, 3);
});

Deno.test("real cost prices replace the margin assumption once there are enough", () => {
  const r = simulate(input({ type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 3000 } }, { real: { ...REAL, margin_pct: 22, costed_lines: 500 } }));
  assertEquals(r.margin_source, "real");
});

Deno.test("changes the function refuses", () => {
  assertEquals(readChange({ type: "fees", section: "ten_min", values: {} }), null);
  assertEquals(readChange({ type: "fees", section: "b2b", values: { delivery_fee: 1 } }), null);
  assertEquals(readChange({ type: "fees", section: "ten_min", values: { delivery_fee: -5 } }), null);
  assertEquals(readChange({ type: "riders", from_hour: 20, to_hour: 18, extra: 1 }), null);
  assertEquals(readChange({ type: "prices", category_id: "x", pct: 3 }), null);
  assertEquals(readChange({ type: "nonsense" }), null);
  assertEquals(readChange({ type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 2500 } }), { type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 2500 } });
});

const DB: DbInputs = {
  open: true,
  assumptions: Object.entries(SEED).map(([key, value]) => ({ key, value, source: "test_set" })),
  real: { rider_pay: { per_drop: 2500, per_km: 900 }, bag_fee: 500, bag_cost: 0, margin_pct: null, costed_lines: 0 },
  stores: STORES.map((s) => ({ ...s, fees: { ...s.fees } })),
};

Deno.test("the request: checked, switched off in AI features, recorded as the service's recommendation", async () => {
  const deps = (db: DbInputs, seen: Record<string, unknown>[] = []) => ({
    begin: () => Promise.resolve(null),
    inputs: () => Promise.resolve(db),
    record: (run: unknown) => (seen.push(run as Record<string, unknown>), Promise.resolve("rec-1")),
  });
  await assertRejects(() => handleWhatIf({ change: { type: "fees" }, weeks: 100, label: "x" }, deps(DB)), HttpError, "BAD_REQUEST");
  await assertRejects(() => handleWhatIf({ change: { type: "fees", section: "ten_min", values: { delivery_fee: 2500 } }, weeks: 5, label: "x" }, deps(DB)), HttpError, "BAD_REQUEST");
  await assertRejects(() => handleWhatIf({ change: { type: "fees", section: "ten_min", values: { delivery_fee: 2500 } }, weeks: 100, label: "x" }, deps({ ...DB, open: false })), HttpError, "What-if is switched off");
  const seen: Record<string, unknown>[] = [];
  const out = await handleWhatIf({ change: { type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 2500 } }, weeks: 50, label: " fee ₹25 " }, deps(DB, seen));
  assertEquals(seen.length, 1);
  const rec = seen[0] as { p_feature: string; p_model: string; p_service_version: string; p_provider: string; p_input_summary: { label: string; weeks: number; on_assumptions: boolean } };
  assertEquals([rec.p_feature, rec.p_model, rec.p_service_version, rec.p_provider], ["what_if", "whatif-sim", MODEL_VERSION, "local"]);
  assertEquals(rec.p_input_summary.label, "fee ₹25");
  assertEquals(rec.p_input_summary.weeks, 50);
  assertEquals(rec.p_input_summary.on_assumptions, true);
  assertEquals(out.id, "rec-1");
  assertEquals(out.saved, false);
  assertEquals(out.results.weeks, 50);
});

// console build (R29): What-if goes through ai_begin like every AI feature; a refusal stops it before anything runs.
Deno.test("the request: ai_begin's limits come first (too fast, the daily allowance, switched off)", async () => {
  const calls: string[] = [];
  const deps = {
    begin: () => (calls.push("begin"), Promise.reject(new HttpError(429, "AI_TOO_FAST"))),
    inputs: () => (calls.push("inputs"), Promise.resolve(DB)),
    record: () => (calls.push("record"), Promise.resolve("rec-x")),
  };
  await assertRejects(() => handleWhatIf({ change: { type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 2500 } }, weeks: 50, label: "x" }, deps), HttpError, "AI_TOO_FAST");
  assertEquals(calls, ["begin"]);
  // Allowed: begin, then the inputs, then the record.
  calls.length = 0;
  await handleWhatIf({ change: { type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 2500 } }, weeks: 50, label: "x" }, { ...deps, begin: () => (calls.push("begin"), Promise.resolve(null)) });
  assertEquals(calls, ["begin", "inputs", "record"]);
});

// ---------------------------------------------------------------------------------------------
// B2B (b2bbill build, 0155)
// ---------------------------------------------------------------------------------------------
const B2B_SEED: Assumptions = {
  ...SEED,
  b2b_businesses_per_area: { shop: 100, stores: {} },
  b2b_orders_per_week: { kirana: 1, restaurant: 1.5, tiffin: 2, bakery: 1.5, tea_cafe: 1, caterer: 1, hostel_pg: 1, office_pantry: 0.5, other: 1 },
  basket_b2b: { low: 250000, high: 1200000 },
  standing_share: 30,
};
const B2B_FEES = { min_order: 150000, small_cart_fee: 0, small_cart_below: 0, delivery_fee: 5000, free_delivery_from: 500000 };
const SHOPS = [
  { id: "44444444-4444-4444-8444-444444444444", name: "Sri Balaji Wholesale", self_delivery: false, fees: B2B_FEES },
  { id: "55555555-5555-4555-8555-555555555555", name: "Laxmi Traders", self_delivery: true, fees: { ...B2B_FEES, delivery_fee: 0 } },
];
const b2b = (over: Partial<B2BChange> = {}): B2BChange => ({ type: "b2b", store_id: null, values: {}, group: null, standing_share: null, ...over });
const b2bInput = (change: B2BChange, over: Partial<ModelInput> = {}): ModelInput => ({ assumptions: B2B_SEED, real: REAL, stores: STORES, shops: SHOPS, change, weeks: 200, ...over });

Deno.test("B2B: orders a business places, weighed by the saved types", () => {
  const per = B2B_SEED.b2b_orders_per_week!;
  assertAlmostEquals(b2bOrdersPerBusiness(per), 10.5 / 9, 1e-9);
  assertEquals(b2bOrdersPerBusiness(per, { tiffin: 3, kirana: 1 }), 1.75);
  assertEquals(b2bOrdersPerBusiness(per, { unknown: 5 }), b2bOrdersPerBusiness(per));
  assertEquals(b2bOrdersPerBusiness({}), 0);
});

Deno.test("B2B: today's values tried give today's figures; no profit, sales instead", () => {
  const r = simulate(b2bInput(b2b({ values: { delivery_fee: 5000 } })));
  assertEquals(r.section, "b2b");
  assertEquals(r.profit, null);
  assertEquals(r.margin_source, null);
  assertEquals(r.orders.mid, r.orders.now);
  assertEquals(r.sales!.mid, r.sales!.now);
  assertEquals(r.stores, SHOPS.map((s) => s.id));
  assert(r.orders.mid > 150 && r.orders.mid < 300, `orders ${r.orders.mid}`); // 2 shops x 100 businesses x ~1.17
  assertEquals(simulate(b2bInput(b2b({ values: { delivery_fee: 5000 } }))), r);
});

Deno.test("B2B: a higher minimum or fee loses one-off orders, only where we deliver", () => {
  const fee = simulate(b2bInput(b2b({ values: { delivery_fee: 15000 } })));
  assert(fee.orders.mid < fee.orders.now, `fee ${fee.orders.mid} vs ${fee.orders.now}`);
  const min = simulate(b2bInput(b2b({ values: { min_order: 500000 } })));
  assert(min.orders.mid < min.orders.now);
  assert(min.lost_orders.mid > min.lost_orders.now);
  assert(min.basket.mid > min.basket.now);
  // The shop that delivers itself keeps its own minimum and fee: nothing changes there.
  const own = simulate(b2bInput(b2b({ store_id: SHOPS[1].id, values: { min_order: 500000 } })));
  assertEquals(own.orders.mid, own.orders.now);
  assertEquals(b2bApplies(b2b({ values: { min_order: 1 } }), [SHOPS[1]]), false);
  assertEquals(b2bApplies(b2b({ standing_share: 50 }), [SHOPS[1]]), true);
});

Deno.test("B2B: more standing orders, fewer lost below the minimum and better on time", () => {
  const more = simulate(b2bInput(b2b({ standing_share: 80 })));
  assert(more.on_time!.mid > more.on_time!.now, `on time ${more.on_time!.mid} vs ${more.on_time!.now}`);
  assert(more.lost_orders.mid < more.lost_orders.now);
});

Deno.test("B2B: dearer group, larger sales on the same orders", () => {
  const g = simulate(b2bInput(b2b({ group: { category_id: "66666666-6666-4666-8666-666666666666", category_name: "Oils", pct: 10, share: 30 } })));
  assert(g.basket.mid > g.basket.now);
  assert(g.sales!.mid > g.sales!.now);
});

Deno.test("B2B: changes the function accepts and refuses", () => {
  assertEquals(readChange({ type: "b2b", store_id: null, values: { min_order: 200000 } }), b2b({ values: { min_order: 200000 } }));
  assertEquals(readChange({ type: "b2b", standing_share: 50 }), b2b({ standing_share: 50 }));
  assertEquals(
    readChange({ type: "b2b", group: { category_id: "66666666-6666-4666-8666-666666666666", category_name: "Oils", pct: -5 } }),
    b2b({ group: { category_id: "66666666-6666-4666-8666-666666666666", category_name: "Oils", pct: -5, share: null } }),
  );
  assertEquals(readChange({ type: "b2b" }), null);
  assertEquals(readChange({ type: "b2b", values: { small_cart_fee: 100 } }), null);
  assertEquals(readChange({ type: "b2b", values: { min_order: -1 } }), null);
  assertEquals(readChange({ type: "b2b", standing_share: 120 }), null);
  assertEquals(readChange({ type: "b2b", group: { category_id: "x", pct: 5 } }), null);
  assertEquals(readChange({ type: "b2b", group: { category_id: "66666666-6666-4666-8666-666666666666", pct: 0 } }), null);
});

Deno.test("B2B: the request needs a shop it applies to", async () => {
  const deps = { begin: () => Promise.resolve(null), inputs: () => Promise.resolve(DB_B2B), record: () => Promise.resolve("rec-2") };
  const out = await handleWhatIf({ change: { type: "b2b", values: { min_order: 200000 } }, weeks: 50, label: "B2B minimum" }, deps);
  assertEquals(out.results.section, "b2b");
  await assertRejects(
    () => handleWhatIf({ change: { type: "b2b", store_id: SHOPS[1].id, values: { min_order: 200000 } }, weeks: 50, label: "x" }, deps),
    HttpError,
    "no B2B shop",
  );
  await assertRejects(
    () => handleWhatIf({ change: { type: "b2b", standing_share: 50 }, weeks: 50, label: "x" }, { ...deps, inputs: () => Promise.resolve({ ...DB_B2B, b2b_shops: [] }) }),
    HttpError,
    "no B2B shop",
  );
});

const DB_B2B: DbInputs = {
  ...DB,
  assumptions: Object.entries(B2B_SEED).map(([key, value]) => ({ key, value, source: "test_set" })),
  real: { ...DB.real, b2b: { types: { tiffin: 2, kirana: 1 } } },
  b2b_shops: SHOPS.map((s) => ({ ...s, fees: { ...s.fees } })),
};

// money build (0161, R4): profit without GST: a fee with 18 % GST in it counts what we keep.
Deno.test("fees count without their GST in the profit", () => {
  assertEquals(withoutFeeGst(11800), 10000);
  assertEquals(withoutFeeGst(0), 0);
  assertAlmostEquals(withoutFeeGst(3000), 2542.37, 0.01);
  assertEquals(MODEL_VERSION, "4");
});

// ---------------------------------------------------------------------------------------------
// whatif build (0177): every value on Pricing and margins (point 212) and how sure (point 131).
// All on the default seed: the same input gives the same answer.
// ---------------------------------------------------------------------------------------------
const NEW_SEED: Assumptions = {
  ...SEED,
  van_nearby_share: 30,
  bag_price_sensitivity: 3,
  morning_households: 2,
  morning_days_per_week: 5,
  morning_value: { low: 8000, high: 16000 },
  morning_booking_mix: { "7": 25, "10": 25, "14": 25, "30": 25 },
  morning_stop_real: 2000,
};
const MORNING: MorningValues = { stop_cost: 2000, margin_pct: 25, free_from_deliveries: 30, break_even_override: 0 };
const GODOWN_FEES = { min_order: 49900, small_cart_fee: 0, small_cart_below: 0, delivery_fee: 0, free_delivery_from: 0, van_min_order: 29900 };
const NEW_STORES: StoreIn[] = [
  { ...STORES[0], bag_fee: 500, morning: { ...MORNING, on: true } },
  { ...STORES[1], bag_fee: 500, morning: { ...MORNING, on: false } },
  { ...STORES[2], fees: GODOWN_FEES, bag_fee: 500 },
];
const NEW_REAL = { ...REAL, morning: { values: MORNING, cost_rate: 0.12, unknown_cost_margin_pct: 20 } };
const newInput = (change: ModelInput["change"], over: Partial<ModelInput> = {}): ModelInput => ({
  assumptions: NEW_SEED, real: NEW_REAL, stores: NEW_STORES, change, weeks: 200, ...over,
});

Deno.test("morning fee: the same steps as core.morning_fee and the test set's mornings", () => {
  // The test set's feeFor (ration-test generate.mjs) at a 12 % margin: need 2,500, break-even ₹210.
  const feeFor = (value: number, deliveries: number, rate: number) => {
    const breakEven = Math.ceil(2500 / rate / 1000) * 1000;
    if (deliveries >= 30 || value >= breakEven) return 0;
    const m = Math.floor(value * rate);
    if (m >= 2500) return 0;
    return Math.min(Math.ceil((Math.max(0, 2000 - m) + 500) / 500) * 500, 2500);
  };
  for (const value of [3000, 8000, 12000, 15000, 20000, 21000, 40000]) {
    for (const d of [7, 10, 14, 30]) assertEquals(morningFee(value, d, MORNING, 0.12, 20), feeFor(value, d, 0.12), `${value} x ${d}`);
  }
  assertEquals(morningFee(10000, 10, MORNING, 0.12, 20), 1500); // margin ₹12: gap ₹8 + ₹5 = ₹13, rounded up to ₹15
  assertEquals(morningFee(10000, 30, MORNING, 0.12, 20), 0); // free for 30+ deliveries
  assertEquals(morningFee(10000, null, MORNING, 0.12, 20), 1500); // an add-on day: no loyalty rule
  // No cost known: the setting for unknown costs (20 %): break-even ₹130.
  assertEquals(morningFee(13000, 7, MORNING, null, 20), 0);
  assertEquals(morningFee(12000, 7, MORNING, null, 20), 500);
  // The override: break-even at it, the rate need / override.
  assertEquals(morningFee(15000, 7, { ...MORNING, break_even_override: 15000 }, 0.12, 20), 0);
  assertEquals(morningFee(10000, 7, { ...MORNING, break_even_override: 15000 }, 0.12, 20), 1000);
  // A lower stop cost: a lower fee.
  assert(morningFee(10000, 10, { ...MORNING, stop_cost: 1000 }, 0.12, 20) < morningFee(10000, 10, MORNING, 0.12, 20));
  assert(averageMorningFee(NEW_SEED, { ...MORNING, free_from_deliveries: 7 }, 0.12, 20) === 0);
});

Deno.test("morning deliveries: today's values give today's figures; free from 7 deliveries brings more mornings, less fee", () => {
  const same = simulate(newInput({ type: "morning", store_id: null, values: { stop_cost: 2000 } }));
  assertEquals(same.section, "morning");
  assertEquals(same.on_time, null);
  assertEquals(same.stores, [NEW_STORES[0].id]); // only the dark store taking bookings
  assertEquals(same.orders.mid, same.orders.now);
  assertEquals(same.profit!.mid, same.profit!.now);
  // 1,000 households x 2 % x 5 mornings: about 100 mornings a week.
  assert(same.orders.mid > 70 && same.orders.mid < 130, `mornings ${same.orders.mid}`);
  assertEquals(simulate(newInput({ type: "morning", store_id: null, values: { stop_cost: 2000 } })), same);
  const free = simulate(newInput({ type: "morning", store_id: null, values: { free_from_deliveries: 7 } }));
  assertEquals(free.fee!.mid, 0);
  assert(free.fee!.now > 0);
  assert(free.orders.mid >= free.orders.now, `mornings ${free.orders.mid} vs ${free.orders.now}`);
  const dearer = simulate(newInput({ type: "morning", store_id: NEW_STORES[0].id, values: { stop_cost: 4000 } }));
  assert(dearer.fee!.mid > dearer.fee!.now);
});

Deno.test("the 2-day van minimum: a lower one loses fewer orders; nobody near a van, nothing changes", () => {
  const two = (values: Record<string, number>, a: Assumptions = NEW_SEED) =>
    simulate(newInput({ type: "fees", section: "two_day", store_id: null, values }, { assumptions: { ...a, basket_two_day: { low: 30000, high: 90000 } } }));
  const lower = two({ van_min_order: 9900 });
  assert(lower.lost_orders.mid < lower.lost_orders.now, `lost ${JSON.stringify(lower.lost_orders)}`);
  assert(lower.orders.mid > lower.orders.now);
  const nobody = two({ van_min_order: 9900 }, { ...NEW_SEED, van_nearby_share: 0 });
  assertEquals(nobody.orders.mid, nobody.orders.now);
  assertEquals(nobody.lost_orders.mid, nobody.lost_orders.now);
});

Deno.test("the carry-bag price: the same orders; ₹10 a bag keeps fewer bags and more money (bags cost us nothing yet)", () => {
  const r = simulate(newInput({ type: "bags", store_id: null, bag_fee: 1000 }));
  assertEquals(r.orders.mid, r.orders.now);
  assert(r.profit!.mid > r.profit!.now, `profit ${JSON.stringify(r.profit)}`);
  assertEquals(r.stores.length, 3);
  const same = simulate(newInput({ type: "bags", store_id: null, bag_fee: 500 }));
  assertEquals(same.profit!.mid, same.profit!.now);
  // Bags that cost us more than they bring: free bags lose money.
  const free = simulate(newInput({ type: "bags", store_id: STORES[0].id, bag_fee: 0 }, { real: { ...NEW_REAL, bag_cost: 300 } }));
  assert(free.profit!.mid < free.profit!.now);
  assertEquals(free.stores, [STORES[0].id]);
});

Deno.test("how sure: the triangular draw, the range stretched to take the value in", () => {
  assertEquals(triangular(0, 1, 2, 4), 1);
  assertEquals(triangular(1, 1, 2, 4), 4);
  assertAlmostEquals(triangular(1 / 3, 1, 2, 4), 2, 1e-9); // the mode sits a third of the way
  assertEquals(triangular(0.5, 3, 3, 3), 3);
  assertEquals(sureSpan(SEED, "fee_sensitivity", { from: 1, to: 6 }), { lo: 1, mode: 3, hi: 6 });
  assertEquals(sureSpan(SEED, "fee_sensitivity", { from: 4, to: 6 }), { lo: 3, mode: 3, hi: 6 });
  assertEquals(sureSpan(SEED, "customers_per_area", { from: 80, to: 130 }), { lo: 0.8, mode: 1, hi: 1.3 });
  const scaled = withAssumption({ ...SEED, customers_per_area: { dark_store: 1000, godown: 5000, stores: { x: 200 } } }, "customers_per_area", 1.5);
  assertEquals(scaled.customers_per_area, { dark_store: 1500, godown: 7500, stores: { x: 300 } });
  assertEquals(NO_RANGE.includes("order_hours"), true);
  const keys = sureKeys(input({ type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 2500 } }, {
    sure: { order_hours: { from: 1, to: 2 }, fee_sensitivity: { from: 1, to: 6 }, late_loss: { from: 2, to: 1 }, nonsense: { from: 1, to: 2 }, basket_ten_min: { from: 90, to: 110 } },
  }));
  assertEquals(keys, ["basket_ten_min", "fee_sensitivity"]);
});

Deno.test("how sure: the result range includes it, and the answer's movers come ranked", () => {
  const change = { type: "fees" as const, section: "ten_min" as const, store_id: null, values: { delivery_fee: 2000 } };
  const exact = simulate(input(change));
  assertEquals(exact.drivers, undefined);
  const sure = { customers_per_area: { from: 60, to: 140 }, fee_sensitivity: { from: 1, to: 6 }, late_loss: { from: 0.4, to: 0.6 } };
  const unsure = simulate(input(change, { sure }));
  assertEquals(simulate(input(change, { sure })), unsure); // seeded
  assertEquals(unsure.unsure, ["customers_per_area", "fee_sensitivity", "late_loss"]);
  assert(unsure.profit!.high - unsure.profit!.low > exact.profit!.high - exact.profit!.low, `${JSON.stringify(unsure.profit)} vs ${JSON.stringify(exact.profit)}`);
  assert(unsure.orders.high - unsure.orders.low > exact.orders.high - exact.orders.low);
  const d = unsure.drivers!;
  assertEquals(d.length, 3);
  // Households move profit most (40 % either way); more households, more profit.
  assertEquals(d[0].key, "customers_per_area");
  assertEquals([d[0].from, d[0].to], [60, 140]);
  assert(d[0].at_to > d[0].at_from);
  for (let i = 1; i < d.length; i++) assert(Math.abs(d[i - 1].at_to - d[i - 1].at_from) >= Math.abs(d[i].at_to - d[i].at_from));
  // B2B: the answer is the shops' sales.
  const b = simulate(b2bInput(b2b({ values: { delivery_fee: 6000 } }), { sure: { basket_b2b: { from: 80, to: 120 } } }));
  assertEquals(b.drivers!.map((x) => x.key), ["basket_b2b"]);
  assert(b.drivers![0].at_to > b.drivers![0].at_from);
  // Morning deliveries too.
  const m = simulate(newInput({ type: "morning", store_id: null, values: { stop_cost: 2500 } }, { sure: { morning_households: { from: 1, to: 4 } } }));
  assertEquals(m.drivers![0].key, "morning_households");
});

Deno.test("whatif build: changes the function accepts and refuses", () => {
  assertEquals(readChange({ type: "fees", section: "two_day", store_id: null, values: { van_min_order: 24900 } }), { type: "fees", section: "two_day", store_id: null, values: { van_min_order: 24900 } });
  assertEquals(readChange({ type: "fees", section: "ten_min", values: { van_min_order: 24900 } }), null);
  assertEquals(readChange({ type: "morning", values: { stop_cost: 2500, free_from_deliveries: 20 } }), { type: "morning", store_id: null, values: { stop_cost: 2500, free_from_deliveries: 20 } });
  assertEquals(readChange({ type: "morning", values: {} }), null);
  assertEquals(readChange({ type: "morning", values: { free_from_deliveries: 61 } }), null);
  assertEquals(readChange({ type: "morning", values: { fee: 100 } }), null);
  assertEquals(readChange({ type: "bags", bag_fee: 700 }), { type: "bags", store_id: null, bag_fee: 700 });
  assertEquals(readChange({ type: "bags", bag_fee: 20000 }), null);
  assertEquals(readChange({ type: "bags" }), null);
});

Deno.test("whatif build: the request reads how sure and the new values, and needs a store taking mornings", async () => {
  const db: DbInputs = {
    ...DB,
    assumptions: Object.entries(NEW_SEED).map(([key, value]) => ({ key, value, source: "test_set", sure: key === "fee_sensitivity" ? { from: 1, to: 6 } : null })),
    real: { ...DB.real, morning: { stop_cost: 2000, margin_pct: 25, free_from_deliveries: 30, break_even_override: null, cost_rate: null, unknown_cost_margin_pct: 20 } },
    stores: NEW_STORES.map((s) => ({ id: s.id, name: s.name, kind: s.kind, fees: { ...s.fees }, bag_fee: 500, morning: s.morning ? { ...s.morning, break_even_override: null } : null })),
  };
  const seen: Record<string, unknown>[] = [];
  const deps = (x: DbInputs) => ({ begin: () => Promise.resolve(null), inputs: () => Promise.resolve(x), record: (run: unknown) => (seen.push(run as Record<string, unknown>), Promise.resolve("rec-3")) });
  const out = await handleWhatIf({ change: { type: "morning", values: { free_from_deliveries: 14 } }, weeks: 50, label: "morning free from 14" }, deps(db));
  assertEquals(out.results.section, "morning");
  assertEquals(out.results.unsure, ["fee_sensitivity"]);
  const summary = (seen[0] as { p_input_summary: { inputs: { assumptions: Record<string, { sure?: unknown }> } } }).p_input_summary;
  assertEquals(summary.inputs.assumptions.fee_sensitivity.sure, { from: 1, to: 6 });
  assertEquals(summary.inputs.assumptions.late_loss.sure, undefined);
  const bags = await handleWhatIf({ change: { type: "bags", bag_fee: 700 }, weeks: 50, label: "bags ₹7" }, deps(db));
  assertEquals(bags.results.stores.length, 3);
  await assertRejects(
    () => handleWhatIf({ change: { type: "morning", store_id: STORES[1].id, values: { stop_cost: 2500 } }, weeks: 50, label: "x" }, deps(db)),
    HttpError,
    "morning bookings",
  );
});

// ---------------------------------------------------------------------------------------------
// aiwait build (To-discuss #317 and #318): the try in pieces of 100 weeks, the same answer as one run
// ---------------------------------------------------------------------------------------------
const SECRET = "test-secret";
const allPieces = async (x: ModelInput): Promise<SignedPiece[]> => {
  const out: SignedPiece[] = [];
  for (let k = 0; k < planOf(x).length; k++) out.push(await runPiece(x, k, SECRET));
  return out;
};

Deno.test("aiwait: a 1,000-week try in pieces of 100 is the same answer as one run, each piece its own random start", async () => {
  const x = input({ type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 2500, free_delivery_from: 29900 } }, { weeks: 1000 });
  const plan = planOf(x);
  assertEquals(PIECE_WEEKS, 100);
  assertEquals(plan.length, 10);
  assertEquals(plan.map((p) => p.part === "weeks" ? [p.from, p.to] : null), Array.from({ length: 10 }, (_, i) => [i * 100, i * 100 + 100]));
  const pieces = await allPieces(x);
  const starts = pieces.map((p) => (p.data.part === "weeks" ? p.data.start : null));
  assertEquals(new Set(starts).size, 10, "each piece starts at its own random start");
  const { results, log } = await combinePieces(x, [...pieces].reverse(), SECRET);
  assertEquals(results, simulate(x));
  assertEquals(results.weeks, 1000);
  assertEquals(log.weeks.map((w) => w.start), starts);
  assertEquals(log.drivers, 0);
});

Deno.test("aiwait: pieces with how sure (the drivers in their own pieces), B2B and morning deliveries: the same answer", async () => {
  const sure = { fee_sensitivity: { from: 1, to: 6 }, late_loss: { from: 0.2, to: 1 }, item_margin_pct: { from: 12, to: 18 } };
  const tries = [
    input({ type: "fees", section: "ten_min", store_id: null, values: { min_order: 14900 } }, { weeks: 250, sure }),
    b2bInput(b2b({ values: { delivery_fee: 6000 } }), { weeks: 130, sure: { basket_b2b: { from: 80, to: 120 } } }),
    newInput({ type: "morning", store_id: null, values: { stop_cost: 2500 } }, { weeks: 120, sure: { morning_households: { from: 1, to: 4 } } }),
  ];
  for (const x of tries) {
    const plan = planOf(x);
    assert(plan.some((p) => p.part === "drivers"), "the drivers have pieces");
    assertEquals(plan.filter((p) => p.part === "weeks").length, Math.ceil(x.weeks / 100));
    const { results } = await combinePieces(x, await allPieces(x), SECRET);
    assertEquals(results, simulate(x));
  }
  // Three unsure assumptions with 50 weeks each: two to a piece (about 100 weeks of work).
  assertEquals(planOf(tries[0]).filter((p) => p.part === "drivers").map((p) => p.part === "drivers" ? p.keys.length : 0), [2, 1]);
});

Deno.test("aiwait: only the try's own pieces, all of them, signed here, from the inputs as they are now", async () => {
  const x = input({ type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 2000 } }, { weeks: 300 });
  const pieces = await allPieces(x);
  await assertRejects(() => combinePieces(x, pieces.slice(1), SECRET), HttpError, "BAD_REQUEST");
  await assertRejects(() => combinePieces(x, "nonsense", SECRET), HttpError, "BAD_REQUEST");
  await assertRejects(() => combinePieces(x, pieces, "another key"), HttpError, "BAD_REQUEST");
  const forged = structuredClone(pieces);
  if (forged[1].data.part === "weeks") forged[1].data.figures.t[0][0] += 1;
  await assertRejects(() => combinePieces(x, forged, SECRET), HttpError, "BAD_REQUEST");
  const twice = [pieces[0], pieces[0], pieces[2]];
  await assertRejects(() => combinePieces(x, twice, SECRET), HttpError, "BAD_REQUEST");
  // The values changed while it ran: the fingerprint no longer matches.
  const changed = { ...x, assumptions: { ...x.assumptions, fee_sensitivity: 4 } };
  assert((await inputsCheck(changed)) !== (await inputsCheck(x)));
  await assertRejects(() => combinePieces(changed, pieces, SECRET), HttpError, "values changed");
  await assertRejects(() => runPiece(x, 3, SECRET), HttpError, "BAD_REQUEST");
  await assertRejects(() => runPiece(x, 0, ""), HttpError, "cannot sign");
  assertEquals(await pieceKey(undefined), "");
  assert((await pieceKey("k1")) !== (await pieceKey("k2")));
});

Deno.test("aiwait: the request in pieces: each piece checked like a try, the try recorded once with its pieces", async () => {
  const calls: string[] = [];
  const seen: Record<string, unknown>[] = [];
  const deps = {
    begin: () => (calls.push("begin"), Promise.resolve(null)),
    inputs: () => Promise.resolve(DB),
    record: (run: unknown) => (calls.push("record"), seen.push(run as Record<string, unknown>), Promise.resolve("rec-p")),
    secret: () => Promise.resolve(SECRET),
  };
  const body = { change: { type: "fees", section: "ten_min", store_id: null, values: { delivery_fee: 2500 } }, weeks: 500, label: "fee ₹25" };
  const first = await handleWhatIfPiece({ ...body, piece: 0 }, deps);
  assertEquals(first.pieces, 5);
  const pieces = [first];
  for (let k = 1; k < first.pieces; k++) pieces.push((await handleWhatIfRequest({ ...body, piece: k }, deps)) as SignedPiece);
  assertEquals(calls, ["begin", "begin", "begin", "begin", "begin"], "nothing recorded for a piece");
  const out = await handleWhatIf({ ...body, pieces }, deps);
  assertEquals(calls.filter((c) => c === "record").length, 1, "one try");
  const one = await handleWhatIf(body, { ...deps, record: () => Promise.resolve("rec-1") });
  assertEquals(out.results, one.results, "the same answer as one run");
  const summary = (seen[0] as { p_input_summary: { weeks: number; pieces: { size: number; weeks: { from: number; start: number }[] } } }).p_input_summary;
  assertEquals(summary.weeks, 500);
  assertEquals(summary.pieces.size, 100);
  assertEquals(summary.pieces.weeks.map((w) => w.from), [0, 100, 200, 300, 400]);
  await assertRejects(() => handleWhatIf({ ...body, piece: 0 }, deps), HttpError, "BAD_REQUEST");
  await assertRejects(() => handleWhatIfPiece({ ...body, piece: 9 }, deps), HttpError, "BAD_REQUEST");
  await assertRejects(() => handleWhatIfPiece({ ...body, piece: -1 }, deps), HttpError, "BAD_REQUEST");
  await assertRejects(() => handleWhatIf({ ...body, pieces: "x" }, deps), HttpError, "BAD_REQUEST");
});
