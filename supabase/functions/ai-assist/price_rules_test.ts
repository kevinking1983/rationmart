import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.14";

import { staffingPlan } from "./admin_rules.ts";
import { clampPrice, contextSuggestions, DEFAULT_GUARD, expectedEffect, guardOf, reasonsFor } from "./price_rules.ts";
import { FIXED_RATES, ratesInUse } from "./staffing_rules.ts";

const G = DEFAULT_GUARD;
const STORE = { id: "s1", code: "RC01", price_area: "hyderabad" };
const item = (x: Record<string, unknown>) => ({
  product_id: "p1", name: "Toor Dal", unit_label: "1 kg", mrp: 18000, price: 16000, unit_cost: 12000, available: 40, sold_7d: 14, sold_28d: 56,
  forecast_past_7d: null, expiring_qty: 0, expiring_days: null, staple: false, elasticity: null, per_unit: null, similar_per_unit: null, similar_items: 0,
  size_unit: "g", market: null, last_change_at: null, wanted_while_out: 0, hours_out_28d: 0, cost_recent: null, cost_before: null, ...x,
});
const ctx = (items: Record<string, unknown>[], guard: Record<string, unknown> = {}) => ({ store: STORE, guard: { ...G, ...guard }, today: "2026-11-15", items });
const none = { percent: null, direction: -1 as const, product: null };

Deno.test("guard limits: the step, the profit floor (clearing excepted), MRP, to the rupee without flipping", () => {
  assertEquals(clampPrice(10000, 15000, 20000, null, G, false), { price: 11000, notes: ["At most 10% a step"] });
  assertEquals(clampPrice(10000, 5000, 20000, null, G, false), { price: 9000, notes: ["At most 10% a step"] });
  assertEquals(clampPrice(10000, 10900, 10500, null, G, false), { price: 10500, notes: ["Never above MRP"] });
  // Cost 9500: 8% over it is 10260, so a cut stops there; clearing stock near expiry may go lower.
  assertEquals(clampPrice(11000, 9900, 20000, 9500, G, false), { price: 10300, notes: ["Kept at the 8% profit floor over cost"] });
  assertEquals(clampPrice(11000, 9900, 20000, 9500, G, true).price, 9900);
  // Already below the floor: never lower than now.
  assertEquals(clampPrice(9800, 9000, 20000, 9500, G, false).price, 9800);
  // A raise of 30 paise is not rounded down into a cut.
  assertEquals(clampPrice(4550, 4580, 5000, null, G, false).price, 4600);
  assertEquals(guardOf({ max_step_pct: 5, min_days_between: 0 }), { ...G, max_step_pct: 5, min_days_between: 0 });
});

Deno.test("context: high demand against the forecast is a surge, never for a staple", () => {
  const hot = reasonsFor(item({ sold_7d: 26, forecast_past_7d: 14 }), G);
  assert(hot.surge);
  assertEquals(hot.reasons.map((r) => [r.kind, r.pct]), [["demand", 8.6]]);
  const staple = reasonsFor(item({ sold_7d: 26, forecast_past_7d: 14, staple: true }), G);
  assertEquals([staple.surge, staple.reasons.length], [false, 0]);
  assertStringIncludes(staple.info[0], "a staple is never raised for a surge");
  const r = contextSuggestions(ctx([item({ sold_7d: 26, forecast_past_7d: 14 })]), none);
  assertEquals(r.price_lines.map((l) => [l.price, l.surge]), [[17400, true]]);
  assertEquals(contextSuggestions(ctx([item({ sold_7d: 26, forecast_past_7d: 14, staple: true })]), none).price_lines, []);
  // In a surge only back up towards MRP, never above it.
  assertEquals(contextSuggestions(ctx([item({ sold_7d: 40, forecast_past_7d: 14, price: 17500 })]), none).price_lines[0].price, 18000);
});

Deno.test("context: expiring stock clears below the floor; weak demand and overstock cut; unmet demand blocks cuts", () => {
  const clear = contextSuggestions(ctx([item({ expiring_qty: 30, expiring_days: 2, unit_cost: 15500 })]), none);
  assertEquals([clear.price_lines[0].clearing, clear.price_lines[0].price], [true, 14400]);
  const weak = reasonsFor(item({ sold_7d: 4, forecast_past_7d: 10, available: 300 }), G);
  assertEquals(weak.reasons.map((r) => r.kind), ["demand", "stock"]);
  const wanted = reasonsFor(item({ sold_7d: 4, forecast_past_7d: 10, available: 300, wanted_while_out: 6, hours_out_28d: 30 }), G);
  assertEquals(wanted.reasons, []);
  assertStringIncludes(wanted.info[0], "Restock first");
});

Deno.test("context: cost trend, margin floor, similar items and the market rate each a reason", () => {
  assertEquals(reasonsFor(item({ cost_recent: 13200, cost_before: 12000 }), G).reasons.map((r) => [r.kind, r.pct]), [["cost", 10]]);
  assertEquals(reasonsFor(item({ unit_cost: 15500 }), G).reasons.map((r) => r.kind), ["margin"]);
  assertEquals(reasonsFor(item({ per_unit: 16000, similar_per_unit: 12000, similar_items: 4 }), G).reasons.map((r) => [r.kind, r.pct]), [["similar", -3]]);
  const m = reasonsFor(item({ market: { price: 15000, source: "DCA retail price, Hyderabad", source_date: "2026-11-15" } }), G);
  assertEquals(m.reasons.map((r) => [r.kind, r.pct]), [["market", -6.2]]);
  assertStringIncludes(m.reasons[0].text, "DCA retail price, Hyderabad on 2026-11-15: Rs 150");
  // Measured sensitivity halves a raise on a price-sensitive item.
  assertEquals(reasonsFor(item({ cost_recent: 13200, cost_before: 12000, elasticity: -2.4 }), G).reasons[0].pct, 5);
});

Deno.test("context suggestions: reasons, numbers and expected effect; one change a week; an admin's ask", () => {
  const r = contextSuggestions(ctx([item({ market: { price: 15000, source: "DCA", source_date: "2026-11-15" }, elasticity: -1.5 })]), none);
  const line = r.price_lines[0];
  assertEquals([line.store_id, line.product_id, line.price, line.source_date], ["s1", "p1", 15000, "2026-11-15"]);
  assertEquals(line.expected.units_a_day_now, 2);
  assertEquals(line.expected.units_a_day_after, 2.2);
  assertEquals(line.expected.elasticity_measured, true);
  assertStringIncludes(r.items[0].why, "a day (elasticity -1.5, measured)");
  // Changed 3 days ago: skipped, and said why.
  const recent = contextSuggestions(ctx([item({ market: { price: 15000, source: "DCA", source_date: "2026-11-15" }, last_change_at: "2026-11-12T10:00:00Z" })]), none);
  assertEquals(recent.price_lines, []);
  assertStringIncludes(recent.skipped[0].why, "one change every 7 days");
  // "Toor dal up 5%": the ask replaces the context, within the limits.
  const asked = contextSuggestions(ctx([item({ price: 16500, unit_cost: 9000 })]), { percent: 5, direction: 1, product: "toor dal" });
  assertEquals(asked.items.map((i) => [i.price_now, i.new_price]), [[16500, 17300]]);
  assertEquals(contextSuggestions(ctx([item({ price: 16500 })]), { percent: 40, direction: 1, product: "toor dal" }).items[0].new_price, 18000);
  // With no reason there is nothing to suggest.
  assertEquals(contextSuggestions(ctx([item({})]), none).price_lines, []);
  const effect = expectedEffect(item({ elasticity: null, unit_cost: null }), 10000, 11000);
  assertEquals([effect.elasticity, effect.elasticity_measured, effect.margin_a_week_now], [-1, false, null]);
});

Deno.test("staffing: fixed 12 / 4 until enough orders, then the store's learned rates, and which is in use", () => {
  assertEquals(ratesInUse(null), FIXED_RATES);
  const few = ratesInUse({ learned: false, orders_measured: 12, needed: 50, weeks: 4, packer: 12, rider: 4 });
  assertEquals([few.packer, few.rider, few.learned], [12, 4, false]);
  assertStringIncludes(few.why, "until 50 orders in 4 weeks");
  const learned = ratesInUse({ learned: true, orders_measured: 80, needed: 50, weeks: 4, packer: 15, rider: 2.5, pick_minutes: 4, delivery_minutes: 12 });
  assertEquals([learned.packer, learned.rider, learned.learned], [15, 2.5, true]);
  assertStringIncludes(learned.why, "Learned from 80 delivered orders");
  const busy = { days: 28, store: { id: "s", code: "RC01" }, hours: [{ hour: 18, orders_per_day: 9.5, busiest_day: 26 }], staff: 1, riders: 5 };
  assertEquals(staffingPlan(busy).hours[0], { hour: 18, orders_per_day: 9.5, busiest_day: 26, packers: 3, riders: 7 });
  const plan = staffingPlan(busy, learned);
  assertEquals([plan.hours[0].packers, plan.hours[0].riders, plan.rates.learned], [2, 11, true]);
  assertStringIncludes(plan.why, "learned from this store's order times");
});
