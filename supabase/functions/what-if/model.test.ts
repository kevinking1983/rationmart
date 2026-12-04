import { assert, assertAlmostEquals, assertEquals, assertRejects } from "jsr:@std/assert@1";

import { HttpError } from "../_shared/http.ts";
import { type DbInputs, handleWhatIf } from "./handler.ts";
import {
  type Assumptions,
  type B2BChange,
  b2bApplies,
  b2bOrdersPerBusiness,
  basketMean,
  feeLoad,
  lateShare,
  type ModelInput,
  MODEL_VERSION,
  poisson,
  readChange,
  rng,
  shareBelow,
  simulate,
  type StoreIn,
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
  assert(r.on_time.mid > r.on_time.now, `on time ${JSON.stringify(r.on_time)}`);
  // Nothing short: extra riders only cost money.
  const calm = simulate(input({ type: "riders", store_id: STORES[0].id, from_hour: 10, to_hour: 12, extra: 1 }));
  assertEquals(calm.on_time.mid, calm.on_time.now);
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
  assert(more.on_time.mid > more.on_time.now, `on time ${more.on_time.mid} vs ${more.on_time.now}`);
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
  assertEquals(MODEL_VERSION, "3");
});
