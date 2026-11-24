/**
 * Price suggestions from context (the admin assistant's "price changes", feature admin_pricing):
 * not a fixed target margin, but what RATION's own figures say about each item at a location
 * (ai_admin_price_context): demand against the forecast, stock and expiry, the measured price
 * sensitivity, the cost trend, staples, similar items, unmet demand and the government market rates.
 * Each suggestion carries its reasons, its numbers and the expected effect, and stays within the
 * owner's guard limits (pricing_settings): at most max_step_pct a step, one change every
 * min_days_between days, the profit floor over cost (clearing stock near expiry excepted), never
 * above MRP, a surge only up to MRP and never on a staple. The database clamps every line again
 * when it is stored (price_guard_clamp) and refuses an Accept or Edit beyond the limits. Pure
 * functions, tested in price_rules_test.ts.
 */
import { num, percentForPrice, type PriceItem, type Row, rs } from "./admin_rules.ts";

export type Guard = { max_step_pct: number; min_days_between: number; profit_floor_pct: number; clearing_days: number; staples_never_surged: boolean };
export const DEFAULT_GUARD: Guard = { max_step_pct: 10, min_days_between: 7, profit_floor_pct: 8, clearing_days: 7, staples_never_surged: true };

export type Reason = { kind: string; text: string; pct: number };
export type PriceLine = {
  store_id: string; product_id: string; price: number; source: string; source_date: string;
  surge: boolean; clearing: boolean; reasons: { kind: string; text: string }[]; expected: Row;
};
export type Ask = { percent: number | null; direction: 1 | -1; product: string | null };

/** Elasticity used when none was measured (units move as much as the price, the other way). */
export const ASSUMED_ELASTICITY = -1;
export const CONTEXT_SOURCE = "RATION (demand, stock, cost and market)";

const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const nullable = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export const guardOf = (g: unknown): Guard => {
  const r = (g ?? {}) as Row;
  return {
    max_step_pct: num(r.max_step_pct) || DEFAULT_GUARD.max_step_pct,
    min_days_between: r.min_days_between === undefined ? DEFAULT_GUARD.min_days_between : num(r.min_days_between),
    profit_floor_pct: r.profit_floor_pct === undefined ? DEFAULT_GUARD.profit_floor_pct : num(r.profit_floor_pct),
    clearing_days: num(r.clearing_days) || DEFAULT_GUARD.clearing_days,
    staples_never_surged: r.staples_never_surged === undefined ? true : !!r.staples_never_surged,
  };
};

/**
 * The guard limits on a wanted price (paise): the step, the profit floor (unless clearing), MRP,
 * to the rupee without breaking a limit or turning a raise into a cut. Mirrors price_guard_clamp.
 */
export const clampPrice = (now: number, wanted: number, mrp: number, cost: number | null, guard: Guard, clearing: boolean): { price: number; notes: string[] } => {
  const notes: string[] = [];
  const lo = Math.ceil((now * (100 - guard.max_step_pct)) / 100);
  const hi = Math.floor((now * (100 + guard.max_step_pct)) / 100);
  let min = lo;
  if (cost !== null && !clearing) {
    const floor = Math.ceil((cost * (100 + guard.profit_floor_pct)) / 100);
    min = Math.max(lo, Math.min(floor, now));
  }
  let p = wanted;
  if (p < min) {
    notes.push(min > lo ? `Kept at the ${guard.profit_floor_pct}% profit floor over cost` : `At most ${guard.max_step_pct}% a step`);
    p = min;
  } else if (p > hi) {
    notes.push(`At most ${guard.max_step_pct}% a step`);
    p = hi;
  }
  if (p > mrp) {
    notes.push("Never above MRP");
    p = mrp;
  }
  const bLo = p >= now ? now : min;
  const bHi = p <= now ? now : Math.min(hi, mrp);
  const down = Math.floor(p / 100) * 100;
  const up = Math.ceil(p / 100) * 100;
  const ok = (x: number) => x > 0 && x >= bLo && x <= bHi;
  if (p - down <= up - p && ok(down)) p = down;
  else if (ok(up)) p = up;
  else if (ok(down)) p = down;
  return { price: Math.round(p), notes };
};

/** What one item's context says: the reasons, each with the change it argues for (percent). */
export const reasonsFor = (item: Row, guard: Guard): { reasons: Reason[]; surge: boolean; clearing: boolean; info: string[] } => {
  const reasons: Reason[] = [];
  const info: string[] = [];
  const price = num(item.price);
  const step = guard.max_step_pct;
  const sold7 = num(item.sold_7d);
  const sold28 = num(item.sold_28d);
  const daily = sold28 / 28;
  const available = num(item.available);
  const staple = !!item.staple;
  let surge = false;
  let clearing = false;

  // Demand against the forecast (the last 7 days).
  const forecast = nullable(item.forecast_past_7d);
  if (forecast !== null && forecast >= 3) {
    const ratio = sold7 / forecast;
    if (ratio >= 1.3) {
      if (staple && guard.staples_never_surged) {
        info.push(`Selling ${round1(ratio)} times the forecast (${sold7} against ${round1(forecast)}), but a staple is never raised for a surge.`);
      } else {
        surge = true;
        reasons.push({ kind: "demand", pct: Math.min(step, round1((ratio - 1) * 10)), text: `Sold ${sold7} in 7 days against a forecast of ${round1(forecast)} (${round1(ratio)} times): demand is high.` });
      }
    } else if (ratio <= 0.7 && available > 0) {
      reasons.push({ kind: "demand", pct: -Math.min(5, round1((1 - ratio) * 10)), text: `Sold ${sold7} in 7 days against a forecast of ${round1(forecast)}: demand is below the forecast.` });
    }
  }
  // Stock near expiry that will not sell in time at today's pace: clear it (below the floor if need be).
  const expiring = num(item.expiring_qty);
  const left = nullable(item.expiring_days);
  if (expiring > 0 && left !== null) {
    const sellable = Math.floor(daily * Math.max(1, left));
    if (expiring > sellable) {
      clearing = true;
      reasons.push({ kind: "expiry", pct: -step, text: `${expiring} expire within ${Math.max(0, left)} day(s); at ${round1(daily)} a day about ${sellable} would sell in time.` });
    }
  }
  // Too much stock, or none selling.
  if (sold28 === 0 && available > 20) {
    reasons.push({ kind: "stock", pct: -5, text: `Nothing sold in 28 days with ${available} in stock.` });
  } else if (daily > 0 && available / daily > 45) {
    reasons.push({ kind: "stock", pct: -3, text: `${available} in stock is about ${Math.round(available / daily)} days of sales.` });
  }
  // The cost trend (goods received in the last 4 weeks against the 2 months before).
  const costNow = nullable(item.cost_recent);
  const costBefore = nullable(item.cost_before);
  if (costNow !== null && costBefore !== null && costBefore > 0) {
    const change = round1(((costNow - costBefore) * 100) / costBefore);
    if (change >= 5) reasons.push({ kind: "cost", pct: Math.min(step, change), text: `Cost rose ${change}% (${rs(costBefore)} to ${rs(costNow)}).` });
    else if (change <= -5) reasons.push({ kind: "cost", pct: Math.max(-step, round1(change / 2)), text: `Cost fell ${-change}% (${rs(costBefore)} to ${rs(costNow)}): room to pass some on.` });
  }
  // Margin under the floor.
  const cost = nullable(item.unit_cost);
  if (cost !== null && price > 0 && !clearing) {
    const floor = Math.ceil((cost * (100 + guard.profit_floor_pct)) / 100);
    if (price < floor) reasons.push({ kind: "margin", pct: Math.min(step, round1(((floor - price) * 100) / price)), text: `${rs(price)} is below the ${guard.profit_floor_pct}% floor over cost (${rs(cost)}): at least ${rs(floor)}.` });
  }
  // Similar items (same category and unit) per kg, litre or piece.
  const per = nullable(item.per_unit);
  const similar = nullable(item.similar_per_unit);
  if (per !== null && similar !== null && similar > 0 && num(item.similar_items) >= 3) {
    const unit = item.size_unit === "g" ? "kg" : item.size_unit === "ml" ? "litre" : "piece";
    const ratio = per / similar;
    if (ratio > 1.15) reasons.push({ kind: "similar", pct: -3, text: `${rs(per)} a ${unit} against ${rs(similar)} for similar items here.` });
    else if (ratio < 0.85 && !staple) reasons.push({ kind: "similar", pct: 3, text: `${rs(per)} a ${unit}, cheaper than similar items here (${rs(similar)}).` });
  }
  // The government's market rate for this item and size (Market prices).
  const market = (item.market ?? null) as Row | null;
  if (market && num(market.price) > 0 && price > 0) {
    const gap = round1(((num(market.price) - price) * 100) / price);
    if (Math.abs(gap) >= 3) {
      reasons.push({ kind: "market", pct: clamp(gap, -step, step), text: `${market.source} on ${market.source_date}: ${rs(market.price)} for this size (${gap > 0 ? "+" : ""}${gap}% against ${rs(price)}).` });
    }
  }
  // Unmet demand: people wanted it while it was out of stock. Restock first; a cut would not sell more.
  if (num(item.wanted_while_out) > 0 || num(item.hours_out_28d) >= 24) {
    info.push(`Out of stock ${num(item.hours_out_28d)} hours in 28 days; ${num(item.wanted_while_out)} people wanted it then. Restock first.`);
    for (const r of reasons) if (r.pct < 0 && r.kind !== "expiry") r.pct = 0;
  }
  // Measured price sensitivity: cuts sell more on elastic items, raises cost more units.
  const e = nullable(item.elasticity);
  if (e !== null) {
    const elastic = Math.abs(e) > 1.5;
    const rigid = Math.abs(e) < 0.5;
    for (const r of reasons) {
      if (elastic && r.pct > 0 && r.kind !== "margin") r.pct = round1(r.pct / 2);
      if (rigid && r.pct < 0 && r.kind !== "expiry") r.pct = round1(r.pct / 2);
    }
    if (elastic) info.push(`Price sensitive: units moved ${Math.abs(e)} times the price change last time (${item.elasticity_confidence ?? "low"} confidence).`);
    if (rigid) info.push(`Units hardly moved with price last time (elasticity ${e}).`);
  }
  return { reasons: reasons.filter((r) => r.pct !== 0), surge, clearing, info };
};

/** Expected effect of a price change: units a day (elasticity, measured or assumed) and the margin a week. */
export const expectedEffect = (item: Row, now: number, next: number): Row => {
  const pct = now > 0 ? ((next - now) * 100) / now : 0;
  const measured = nullable(item.elasticity);
  const e = measured ?? ASSUMED_ELASTICITY;
  const daily = num(item.sold_28d) / 28;
  const dailyNext = Math.max(0, daily * (1 + (e * pct) / 100));
  const cost = nullable(item.unit_cost);
  const weekMargin = (p: number, d: number) => (cost === null ? null : Math.round((p - cost) * d * 7));
  return {
    price_change_pct: round1(pct),
    elasticity: e, elasticity_measured: measured !== null,
    units_a_day_now: round1(daily), units_a_day_after: round1(dailyNext),
    margin_a_week_now: weekMargin(now, daily), margin_a_week_after: weekMargin(next, dailyNext),
    sales_a_week_now: Math.round(now * daily * 7), sales_a_week_after: Math.round(next * dailyNext * 7),
  };
};

export const effectText = (x: Row) =>
  `About ${x.units_a_day_now} to ${x.units_a_day_after} a day (elasticity ${x.elasticity}${x.elasticity_measured ? ", measured" : ", assumed"})` +
  (x.margin_a_week_now === null ? "." : `; margin ${rs(x.margin_a_week_now)} to ${rs(x.margin_a_week_after)} a week.`);

/**
 * The suggestions for a location from its context. An admin's explicit ask ("toor dal up 5%")
 * replaces the context's direction for the items asked about, still within the limits.
 */
export const contextSuggestions = (ctx: Row, ask: Ask): {
  type: "price_change"; items: PriceItem[]; price_lines: PriceLine[]; skipped: { name: string; why: string }[]; guard: Guard;
} => {
  const guard = guardOf(ctx.guard);
  const store = (ctx.store ?? {}) as Row;
  const today = String(ctx.today ?? new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)); // the India day
  const items: PriceItem[] = [];
  const lines: PriceLine[] = [];
  const skipped: { name: string; why: string }[] = [];
  for (const item of (Array.isArray(ctx.items) ? ctx.items : []) as Row[]) {
    const name = `${item.name}${item.unit_label ? ` ${item.unit_label}` : ""}`;
    const now = num(item.price);
    const mrp = num(item.mrp);
    if (now <= 0 || mrp <= 0) continue;
    const ctxReasons = reasonsFor(item, guard);
    let reasons = ctxReasons.reasons;
    if (ask.percent !== null && ask.product) reasons = [{ kind: "asked", pct: ask.direction * ask.percent, text: `${ask.direction > 0 ? "Up" : "Down"} ${ask.percent}% as asked.` }];
    if (!reasons.length) continue;
    const last = item.last_change_at ? String(item.last_change_at).slice(0, 10) : null;
    if (last && guard.min_days_between > 0 && days(last, today) < guard.min_days_between) {
      skipped.push({ name, why: `Its price changed on ${last}: one change every ${guard.min_days_between} days.` });
      continue;
    }
    const pct = clamp(reasons.reduce((n, r) => n + r.pct, 0), -guard.max_step_pct, guard.max_step_pct);
    const cost = nullable(item.unit_cost);
    const wanted = Math.round(now * (1 + pct / 100));
    const clamped = clampPrice(now, wanted, mrp, cost, guard, ctxReasons.clearing);
    if (Math.abs(clamped.price - now) < 100) {
      if (clamped.notes.length) skipped.push({ name, why: clamped.notes.join("; ") });
      continue;
    }
    if (ctxReasons.surge && clamped.price > now && !!item.staple && guard.staples_never_surged) continue;
    const expected = expectedEffect(item, now, clamped.price);
    const all = [...reasons.map((r) => ({ kind: r.kind, text: r.text })), ...ctxReasons.info.map((t) => ({ kind: "info", text: t })),
                 ...clamped.notes.map((t) => ({ kind: "guard", text: t }))];
    lines.push({
      store_id: String(store.id), product_id: String(item.product_id), price: clamped.price, source: CONTEXT_SOURCE, source_date: today,
      surge: ctxReasons.surge, clearing: ctxReasons.clearing, reasons: all, expected,
    });
    items.push({
      store_id: String(store.id), store_code: String(store.code), product_id: String(item.product_id), name: String(item.name), unit_label: String(item.unit_label ?? ""),
      mrp, price_now: now, new_price: clamped.price, percent_off_mrp: percentForPrice(mrp, clamped.price), unit_cost: cost, below_cost: cost !== null && clamped.price < cost,
      why: `${all.filter((r) => r.kind !== "guard").map((r) => r.text).join(" ")} ${effectText(expected)}`.trim(),
    });
  }
  return { type: "price_change", items: items.slice(0, 20), price_lines: lines.slice(0, 20), skipped, guard };
};
