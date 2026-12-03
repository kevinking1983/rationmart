// The owner's morning page, Reports > Store scorecard and Reports > What-if (reports build, 0142; the
// owner's review points 7, 8 and 9). Console 1 = Console 2: Console 2 shows the same pages, the morning
// page and the scorecard with its real-figures filter (report cores with its lists).
//
// Morning page and scorecard: plain figures from the database (admin_morning, admin_store_scorecard),
// red / amber / green only against the levels and targets the owner sets in Settings. No AI.
//
// What-if: an AI feature by the company's definition (a forecasting model). Its results are estimates
// labelled AI that change nothing; "Use this value" goes to Pricing and margins through
// createPricingApi(...).useThisValue only after the admin's yes in the Console's confirmation box, then
// markUsed records the decision under the admin. parseWhatIfText reads a typed change into the form's
// fields with fixed rules (it is not AI); the admin checks the fields before trying.
import { formatInr } from "@ration/shared";

import type { Client } from "./client";
import { errorMessage } from "./errors";
import type { PricingKey, PricingProposal } from "./pricing";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
// The what-if function's errors in the same shape as the database's ("AI_OFF:…"), as invokeAdmin does
// (kept here so this file stays free of the order code, for the node tests).
const invoke = async <T>(client: Client, name: string, body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await client.functions.invoke<T>(name, { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const reply = ctx && typeof ctx.json === "function" ? ((await ctx.json().catch(() => null)) as { error?: string; message?: string } | null) : null;
    if (reply?.error) throw new Error(reply.message && reply.message !== reply.error ? `${reply.error}:${reply.message}` : reply.error);
    throw new Error(error.message);
  }
  return data as T;
};
const ok = async <T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

// ---------------------------------------------------------------------------------------------
// The morning page
// ---------------------------------------------------------------------------------------------
export type MorningKey = "orders" | "sales" | "true_profit" | "on_time" | "problems" | "new_customers" | "returning_customers" | "avg_basket" | "wastage";
type Unit = "count" | "paise" | "pct";

export type MorningWhy =
  | { kind: "window"; store_id: string; store_name: string; from_hour: number; to_hour: number; count: number; of: number; main?: "missing_items" | "refunds" | "failed_deliveries" }
  | { kind: "most"; store_id: string; store_name: string; amount: number; item: string | null }
  | { kind: "drop" | "lowest"; store_id: string; store_name: string; value: number; last: number; loss_orders: number | null };

export interface MorningNumber {
  key: MorningKey;
  value: number | null;
  last: number | null;
  /** The owner's level (paise, % or a count); null: never red. */
  level: number | null;
  /** Red below the level (else above). */
  below: boolean;
  /** One store's page: only the per-order levels (on time, average basket) apply. */
  level_applies: boolean;
  red: boolean;
  why: MorningWhy | null;
}

export type MorningNeedKey = "approvals" | "failed_deliveries" | "purchase_orders" | "low_stock" | "paused_stores";
export interface MorningNeed {
  key: MorningNeedKey;
  count: number;
  href: string;
}

export interface MorningStoreRow {
  store_id: string;
  name: string;
  code: string;
  kind: string;
  orders: number;
  sales: number;
  true_profit: number;
  on_time: number | null;
  problems: number;
  wastage: number;
}

export interface MorningReport {
  /** The India day shown (yesterday) and the same weekday a week before. */
  day: string;
  compare_day: string;
  store_id: string | null;
  numbers: MorningNumber[];
  problems: { missing_items: number; refunds: number; failed_deliveries: number };
  problems_last: { missing_items: number; refunds: number; failed_deliveries: number };
  /** Delivered orders with a line sold without a known cost (true profit may be high). */
  cost_unknown: number;
  per_store: MorningStoreRow[];
  needs_you: MorningNeed[];
}

export const MORNING_NUMBERS: { key: MorningKey; label: string; unit: Unit; sub?: string }[] = [
  { key: "orders", label: "Orders", unit: "count", sub: "delivered" },
  { key: "sales", label: "Sales", unit: "paise", sub: "items and fees, less discounts" },
  { key: "true_profit", label: "True profit", unit: "paise", sub: "sale less costs, delivery, discounts and bags; payment fee left out for now" },
  { key: "on_time", label: "On-time deliveries", unit: "pct" },
  { key: "problems", label: "Problems", unit: "count" },
  { key: "new_customers", label: "New customers", unit: "count", sub: "first delivered order" },
  { key: "returning_customers", label: "Returning customers", unit: "count" },
  { key: "avg_basket", label: "Average basket", unit: "paise" },
  { key: "wastage", label: "Wastage", unit: "paise", sub: "thrown out, at cost" },
];
const unitOf = (key: MorningKey): Unit => MORNING_NUMBERS.find((n) => n.key === key)?.unit ?? "count";

const count = (n: number) => Math.round(n).toLocaleString("en-IN");
const money = (paise: number) => (paise < 0 ? `−${formatInr(-paise)}` : formatInr(paise));

/** "412", "₹1,84,630", "91 %", "—" when there is nothing to work it out from. */
export const formatMorningValue = (key: MorningKey, v: number | null | undefined): string => {
  if (v === null || v === undefined) return "—";
  const u = unitOf(key);
  return u === "paise" ? money(v) : u === "pct" ? `${Number(v.toFixed(1))} %` : count(v);
};

/** "Wednesday" for a YYYY-MM-DD day. */
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" });

/** "last Wednesday: 388 · +6 %" (percentage points for on time; the difference for problems). */
export const morningCompare = (n: Pick<MorningNumber, "key" | "value" | "last">, compareDay: string): string => {
  const base = `last ${weekdayOf(compareDay)}: ${formatMorningValue(n.key, n.last)}`;
  if (n.value === null || n.last === null) return base;
  const d = n.value - n.last;
  const sign = d > 0 ? "+" : d < 0 ? "−" : "±";
  if (unitOf(n.key) === "pct") return `${base} · ${sign}${Number(Math.abs(d).toFixed(1))} pts`;
  if (n.key === "problems") return `${base} · ${sign}${Math.abs(d)}`;
  if (n.last === 0) return base;
  return `${base} · ${sign}${Math.round((Math.abs(d) * 100) / Math.abs(n.last))} %`;
};

/** "7 to 9 pm", "11 am to 1 pm", "12 to 2 am" (India time). */
export const hourRange = (from: number, to: number): string => {
  const part = (h: number) => (h % 24 < 12 ? "am" : "pm");
  const twelve = (h: number) => (h % 12 === 0 ? 12 : h % 12);
  return part(from) === part(to % 24) && to - from < 12 ? `${twelve(from)} to ${twelve(to)} ${part(from)}` : `${twelve(from)} ${part(from)} to ${twelve(to)} ${part(to % 24)}`;
};

const PROBLEM_WORDS = { missing_items: "missing items", refunds: "refunds", failed_deliveries: "failed deliveries" } as const;

/** "Below your level of 93 %." */
export const morningLevelLine = (n: MorningNumber): string | null =>
  n.level === null || !n.level_applies ? null : `${n.below ? "Below" : "Above"} your level of ${formatMorningValue(n.key, n.level)}.`;

/** The one line on where and when for a red number. */
export const morningWhyLine = (n: MorningNumber): string | null => {
  const w = n.why;
  if (!w) return null;
  if (w.kind === "window") {
    if (n.key === "on_time") return `${w.store_name}, ${hourRange(w.from_hour, w.to_hour)}: ${w.count} of ${w.of} late.`;
    return `${w.store_name}, ${hourRange(w.from_hour, w.to_hour)}: ${w.count} of ${w.of}${w.main ? `, mostly ${PROBLEM_WORDS[w.main]}` : ""}.`;
  }
  if (w.kind === "most") return `Most at ${w.store_name}: ${money(w.amount)}${w.item ? `, mostly ${w.item}` : ""}.`;
  const losses = n.key === "true_profit" && w.loss_orders ? `; ${w.loss_orders} order${w.loss_orders === 1 ? "" : "s"} lost money` : "";
  if (w.kind === "drop") return `${w.store_name}: ${formatMorningValue(n.key, w.value)}, against ${formatMorningValue(n.key, w.last)} a week before${losses}.`;
  return `Lowest at ${w.store_name}: ${formatMorningValue(n.key, w.value)}${losses}.`;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "Needs you today": the line and its link's words. */
export const morningNeedLine = (n: MorningNeed): { text: string; link: string } => {
  switch (n.key) {
    case "approvals": return { text: `${plural(n.count, "refund waits", "refunds wait")} for a second person`, link: "Approvals" };
    case "failed_deliveries": return { text: `${plural(n.count, "failed delivery waits", "failed deliveries wait")} for a decision`, link: "Approvals" };
    case "purchase_orders": return { text: `${plural(n.count, "purchase order", "purchase orders")} to receive today or overdue`, link: "Purchase orders" };
    case "low_stock": return { text: `${plural(n.count, "item", "items")} at or below ${n.count === 1 ? "its" : "their"} low-stock level`, link: "Low-stock levels" };
    case "paused_stores": return { text: `${plural(n.count, "store has", "stores have")} 10-minute orders paused now`, link: "Store open/close and busy log" };
  }
};

// ---------------------------------------------------------------------------------------------
// The store scorecard
// ---------------------------------------------------------------------------------------------
export type ScorecardKey = "packing_minutes" | "on_time_pct" | "fill_pct" | "check_pct" | "wastage_pct" | "cash_diff" | "busy_pauses";
export type ScorecardStatus = "green" | "amber" | "red";

export interface ScorecardWeek {
  week_start: string;
  orders: number;
  packing_minutes: number | null;
  on_time_pct: number | null;
  fill_pct: number | null;
  check_pct: number | null;
  wastage_pct: number | null;
  wastage: number;
  cash_diff: number | null;
  busy_pauses: number | null;
}

export interface ScorecardStore {
  store_id: string;
  name: string;
  code: string;
  kind: string;
  weeks: ScorecardWeek[];
  last: Record<ScorecardKey, { value: number | null; status: ScorecardStatus | null }>;
  counts: { green: number; amber: number; red: number };
}

export interface ScorecardTarget {
  key: ScorecardKey;
  target: number;
  amber: number;
  lower_better: boolean;
  updated_at: string;
  updated_by_name: string | null;
}

export interface ScorecardReport {
  weeks: string[];
  /** The last day of the last whole week (a Sunday). */
  to: string;
  /** Console 2's real figures: cash differences need no lists, so they show "—". */
  lists: boolean;
  targets: ScorecardTarget[];
  stores: ScorecardStore[];
}

export const SCORECARD_MEASURES: { key: ScorecardKey; label: string; what: string }[] = [
  { key: "packing_minutes", label: "Packing time", what: "median minutes" },
  { key: "on_time_pct", label: "On-time rate", what: "% of orders" },
  { key: "fill_pct", label: "Fill rate", what: "% of items packed as ordered" },
  { key: "check_pct", label: "Item-check accuracy", what: "% of checks that matched" },
  { key: "wastage_pct", label: "Wastage", what: "% of sales, at cost" },
  { key: "cash_diff", label: "Cash differences", what: "₹ a week" },
  { key: "busy_pauses", label: "Busy pauses", what: "times a week" },
];

/** "4.2 min", "94 %", "1.4 %", "₹120", "3", "—". */
export const formatMeasure = (key: ScorecardKey, v: number | null | undefined): string => {
  if (v === null || v === undefined) return "—";
  if (key === "packing_minutes") return `${Number(v.toFixed(1))} min`;
  if (key === "cash_diff") return formatInr(v);
  if (key === "busy_pauses") return String(v);
  return `${Number(v.toFixed(key === "wastage_pct" ? 2 : 1))} %`;
};

/** "target ≤ 5 min" / "target ≥ 93 %". */
export const targetLine = (t: Pick<ScorecardTarget, "key" | "target" | "lower_better">): string => `target ${t.lower_better ? "≤" : "≥"} ${formatMeasure(t.key, t.target)}`;

/** The colour a value gets against a target (as core.scorecard_status). */
export const scorecardStatus = (t: Pick<ScorecardTarget, "target" | "amber" | "lower_better">, v: number | null): ScorecardStatus | null => {
  if (v === null) return null;
  if (t.lower_better) return v <= t.target ? "green" : v <= t.amber ? "amber" : "red";
  return v >= t.target ? "green" : v >= t.amber ? "amber" : "red";
};

// ---------------------------------------------------------------------------------------------
// Levels and targets (Settings > Reports)
// ---------------------------------------------------------------------------------------------
export interface MorningLevel {
  key: MorningKey;
  level: number | null;
  below: boolean;
  updated_at: string;
  updated_by_name: string | null;
}
export interface ReportLevels {
  morning: MorningLevel[];
  scorecard: ScorecardTarget[];
}

/** What the admin types for a level or target (rupees for money) as the stored number, or null when it is not a number. */
export const parseLevelInput = (unit: "paise" | "number", text: string): number | null => {
  const t = text.trim().replace(/[₹,%\s]/g, "").replace(/(min|pts)$/, "");
  if (!t || !/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return unit === "paise" ? Math.round(n * 100) : n;
};
export const levelInputText = (unit: "paise" | "number", v: number | null): string => (v === null ? "" : unit === "paise" ? String(v / 100) : String(v));
export const morningLevelUnit = (key: MorningKey): "paise" | "number" => (unitOf(key) === "paise" ? "paise" : "number");
export const scorecardUnit = (key: ScorecardKey): "paise" | "number" => (key === "cash_diff" ? "paise" : "number");

// ---------------------------------------------------------------------------------------------
// What-if
// ---------------------------------------------------------------------------------------------
export type WhatIfSection = "ten_min" | "two_day";
export type FeeField = "min_order" | "small_cart_fee" | "small_cart_below" | "delivery_fee" | "free_delivery_from";
export type WhatIfFees = Record<FeeField, number>;

export type WhatIfChange =
  | { type: "fees"; section: WhatIfSection; store_id: string | null; values: Partial<WhatIfFees> }
  | { type: "riders"; store_id: string | null; from_hour: number; to_hour: number; extra: number }
  | { type: "new_store"; name: string; households: number; riders: number }
  | { type: "prices"; category_id: string; category_name: string; pct: number; share: number | null };

export interface WhatIfRange {
  low: number;
  mid: number;
  high: number;
  now: number;
}
export interface WhatIfResults {
  orders: WhatIfRange;
  basket: WhatIfRange;
  profit: WhatIfRange;
  on_time: WhatIfRange;
  lost_orders: { mid: number; now: number };
  stores: string[];
  weeks: number;
  margin_source: "real" | "assumption";
}
export interface WhatIfRun {
  id: string;
  recommendation_id: string;
  label: string;
  change: WhatIfChange;
  results: WhatIfResults;
  weeks: number;
  on_assumptions: boolean;
  service: string;
  version: string;
  saved: boolean;
  saved_at: string | null;
  used_at: string | null;
  used_by_name: string | null;
  created_at: string;
  created_by_name: string | null;
}

export type AssumptionKey =
  | "customers_per_area" | "ten_min_per_week" | "two_day_per_month" | "basket_ten_min" | "basket_two_day" | "fee_sensitivity"
  | "free_delivery_pull" | "minimum_top_up" | "small_cart_top_up" | "item_price_sensitivity" | "group_share" | "riders_per_hour"
  | "rider_deliveries_per_hour" | "on_time_base" | "late_loss" | "distance_km" | "extra_rider_hour_cost" | "bag_share"
  | "store_week_cost" | "item_margin_pct" | "order_hours";

export interface WhatIfAssumption {
  key: AssumptionKey;
  value: unknown;
  seed: unknown;
  source: "test_set" | "judgement" | "owner";
  seed_source: "test_set" | "judgement";
  updated_at: string;
  updated_by_name: string | null;
}
export interface WhatIfStore {
  id: string;
  name: string;
  code: string;
  kind: "dark_store" | "godown";
  section: WhatIfSection;
  fees: WhatIfFees;
  orders_28d: number;
  avg_basket_28d: number | null;
}
export interface WhatIfCategory {
  id: string;
  name: string;
  parent_name: string | null;
  share: number | null;
}
export interface WhatIfInputs {
  open: boolean;
  assumptions: WhatIfAssumption[];
  real: {
    rider_pay: { per_drop: number; per_km: number; minimum: number; company_per_drop: number; company_per_km: number };
    bag_fee: number | null;
    bag_cost: number | null;
    fees: Record<WhatIfSection, WhatIfFees>;
    cost_items: number;
    costed_lines: number;
    margin_pct: number | null;
    market_prices: number;
    market_prices_on: string | null;
  };
  stores: WhatIfStore[];
  categories: WhatIfCategory[];
}

/** A field of an assumption as the Edit form shows it (money in rupees). */
export interface AssumptionField {
  path: string; // "" for a plain number, else the field ("low", "share", "dark_store", "stores.<id>")
  label: string;
  unit: "paise" | "number";
}

export const ASSUMPTIONS: { key: AssumptionKey; label: string; group: string; fields: (stores: Pick<WhatIfStore, "id" | "name" | "kind">[]) => AssumptionField[] }[] = [
  { key: "customers_per_area", label: "Customers per area", group: "Customers", fields: (stores) => [
    { path: "dark_store", label: "A dark store's area (households that order)", unit: "number" },
    { path: "godown", label: "A godown's 2-day area", unit: "number" },
    ...stores.map((s) => ({ path: `stores.${s.id}`, label: `${s.name} (empty: as above)`, unit: "number" as const })),
  ] },
  { key: "ten_min_per_week", label: "How often they order: 10-minute", group: "Customers", fields: () => [{ path: "", label: "Orders a household places a week", unit: "number" }] },
  { key: "two_day_per_month", label: "How often they order: 2-day", group: "Customers", fields: () => [{ path: "", label: "Orders a household places a month", unit: "number" }] },
  { key: "basket_ten_min", label: "Basket size: 10-minute", group: "Baskets", fields: () => [{ path: "low", label: "Half the baskets from (₹)", unit: "paise" }, { path: "high", label: "to (₹)", unit: "paise" }] },
  { key: "basket_two_day", label: "Basket size: 2-day", group: "Baskets", fields: () => [{ path: "low", label: "Half the baskets from (₹)", unit: "paise" }, { path: "high", label: "to (₹)", unit: "paise" }] },
  { key: "fee_sensitivity", label: "Price sensitivity: fees", group: "Price sensitivity", fields: () => [{ path: "", label: "% fewer orders for each ₹10 more in fees", unit: "number" }] },
  { key: "free_delivery_pull", label: "Free delivery pulls baskets up", group: "Price sensitivity", fields: () => [{ path: "share", label: "% of baskets close below the limit that add items", unit: "number" }, { path: "within", label: "close below: within (₹)", unit: "paise" }] },
  { key: "minimum_top_up", label: "Below the minimum order", group: "Price sensitivity", fields: () => [{ path: "", label: "% that add items (the rest do not order)", unit: "number" }] },
  { key: "small_cart_top_up", label: "Below the small cart limit", group: "Price sensitivity", fields: () => [{ path: "", label: "% that add items to avoid the fee", unit: "number" }] },
  { key: "item_price_sensitivity", label: "Price sensitivity: items", group: "Price sensitivity", fields: () => [{ path: "", label: "% fewer sold when 1 % dearer", unit: "number" }] },
  { key: "group_share", label: "A group's share of a basket", group: "Price sensitivity", fields: () => [{ path: "", label: "% of a basket, when real sales do not say", unit: "number" }] },
  { key: "riders_per_hour", label: "Riders on shift", group: "Delivery", fields: () => [{ path: "", label: "Riders at a dark store in each open hour", unit: "number" }] },
  { key: "rider_deliveries_per_hour", label: "Deliveries per rider", group: "Delivery", fields: () => [{ path: "", label: "Deliveries one rider makes in an hour", unit: "number" }] },
  { key: "on_time_base", label: "On time with enough riders", group: "Delivery", fields: () => [{ path: "", label: "% on time while riders have room", unit: "number" }] },
  { key: "late_loss", label: "Late deliveries cost orders", group: "Delivery", fields: () => [{ path: "", label: "% fewer orders for each point of on time lost", unit: "number" }] },
  { key: "distance_km", label: "Distance to the door", group: "Delivery", fields: () => [{ path: "", label: "Kilometres on average", unit: "number" }] },
  { key: "order_hours", label: "When customers order", group: "Delivery", fields: () => Array.from({ length: 24 }, (_, h) => ({ path: `h${h}`, label: `${hourRange(h, h + 1)} (%)`, unit: "number" as const })) },
  { key: "extra_rider_hour_cost", label: "An extra rider's hour", group: "Costs", fields: () => [{ path: "", label: "Cost of an extra rider for an hour (₹)", unit: "paise" }] },
  { key: "bag_share", label: "Carry bags taken", group: "Costs", fields: () => [{ path: "", label: "% of orders with carry bags", unit: "number" }] },
  { key: "store_week_cost", label: "A new store's own costs", group: "Costs", fields: () => [{ path: "", label: "Rent, staff and power a week (₹)", unit: "paise" }] },
  { key: "item_margin_pct", label: "Item margin until cost prices are known", group: "Costs", fields: () => [{ path: "", label: "% of sales", unit: "number" }] },
];

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const rupees = (paise: number) => formatInr(Math.round(paise));

/** A field's value from an assumption's value. */
export const assumptionFieldValue = (value: unknown, path: string): number | null => {
  if (path === "") return num(value);
  if (path.startsWith("h")) return Array.isArray(value) ? num(value[Number(path.slice(1))]) : null;
  if (path.startsWith("stores.")) {
    const v = (value as { stores?: Record<string, number> })?.stores?.[path.slice(7)];
    return v === undefined ? null : num(v);
  }
  const v = (value as Record<string, unknown>)?.[path];
  return v === undefined ? null : num(v);
};

/** The assumption's value with the fields typed in (anything empty or unreadable keeps the old one; a store's empty field drops it). */
export const assumptionWithFields = (value: unknown, fields: AssumptionField[], typed: Record<string, string>): unknown => {
  const read = (f: AssumptionField) => {
    const t = typed[f.path];
    if (t === undefined) return undefined;
    const n = parseLevelInput(f.unit, t);
    return n === null ? (t.trim() === "" ? null : undefined) : n;
  };
  if (fields.length === 1 && fields[0].path === "") {
    const n = read(fields[0]);
    return typeof n === "number" ? n : value;
  }
  if (Array.isArray(value)) {
    return value.map((v, h) => {
      const n = read({ path: `h${h}`, label: "", unit: "number" });
      return typeof n === "number" ? n : v;
    });
  }
  const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  const stores: Record<string, number> = { ...((out.stores as Record<string, number>) ?? {}) };
  for (const f of fields) {
    const n = read(f);
    if (n === undefined) continue;
    if (f.path.startsWith("stores.")) {
      if (n === null) delete stores[f.path.slice(7)];
      else stores[f.path.slice(7)] = n;
    } else if (n !== null) out[f.path] = n;
  }
  if ("stores" in out || Object.keys(stores).length) out.stores = stores;
  return out;
};

/** How an assumption reads in the panel. */
export const describeAssumption = (key: AssumptionKey, value: unknown, stores: Pick<WhatIfStore, "id" | "name">[] = []): string => {
  const v = value as Record<string, unknown>;
  switch (key) {
    case "customers_per_area": {
      const own = Object.entries((v.stores as Record<string, number>) ?? {}).map(([id, n]) => `${stores.find((s) => s.id === id)?.name ?? "a store"} ${count(n)}`);
      return `${count(num(v.dark_store))} households a dark store, ${count(num(v.godown))} a godown's 2-day area${own.length ? `; ${own.join(" · ")}` : ""}`;
    }
    case "ten_min_per_week": return `${num(value)} orders a week each`;
    case "two_day_per_month": return `${num(value)} orders a month each`;
    case "basket_ten_min":
    case "basket_two_day": return `half the baskets between ${rupees(num(v.low))} and ${rupees(num(v.high))}`;
    case "fee_sensitivity": return `${num(value)} % fewer orders for each ₹10 more in fees`;
    case "free_delivery_pull": return `${num(v.share)} % of baskets within ${rupees(num(v.within))} below the limit add items to reach it`;
    case "minimum_top_up": return `${num(value)} % add items; the rest do not order`;
    case "small_cart_top_up": return `${num(value)} % add items to avoid the fee`;
    case "item_price_sensitivity": return `1 % dearer: about ${num(value)} % fewer sold`;
    case "group_share": return `${num(value)} % of a basket`;
    case "riders_per_hour": return `${num(value)} riders an hour at a dark store`;
    case "rider_deliveries_per_hour": return `${num(value)} deliveries a rider an hour`;
    case "on_time_base": return `${num(value)} % on time while riders have room`;
    case "late_loss": return `${num(value)} % fewer orders for each point of on time lost`;
    case "distance_km": return `${num(value)} km on average`;
    case "order_hours": {
      const hs = Array.isArray(value) ? value.map(num) : [];
      const top = hs.map((x, h) => [x, h] as const).sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, h]) => hourRange(h, h + 1));
      return top.length ? `busiest ${top.join(" and ")}` : "—";
    }
    case "extra_rider_hour_cost": return `${rupees(num(value))} an hour`;
    case "bag_share": return `${num(value)} % of orders`;
    case "store_week_cost": return `${rupees(num(value))} a week`;
    case "item_margin_pct": return `${num(value)} % of sales`;
  }
};

/** Where an assumption comes from, in words. */
export const ASSUMPTION_SOURCE: Record<WhatIfAssumption["source"], string> = {
  test_set: "test set's patterns",
  judgement: "owner's judgement",
  owner: "changed here",
};

export const FEE_FIELDS: { key: FeeField; label: string }[] = [
  { key: "delivery_fee", label: "Delivery fee" },
  { key: "free_delivery_from", label: "Free delivery from" },
  { key: "small_cart_fee", label: "Small cart fee" },
  { key: "small_cart_below", label: "Small cart fee below" },
  { key: "min_order", label: "Minimum order" },
];
const FEE_SHORT: Record<FeeField, string> = {
  delivery_fee: "fee",
  free_delivery_from: "free from",
  small_cart_fee: "small cart fee",
  small_cart_below: "small cart below",
  min_order: "minimum",
};

/** The idea's name: "fee ₹25, free from ₹299", "2 more riders 7 to 9 pm, Kondapur", "Dals 3 % cheaper". */
export const whatIfLabel = (c: WhatIfChange, stores: Pick<WhatIfStore, "id" | "name">[] = []): string => {
  const where = (id: string | null) => (id ? `, ${stores.find((s) => s.id === id)?.name ?? "one store"}` : "");
  if (c.type === "fees") {
    const parts = FEE_FIELDS.filter((f) => c.values[f.key] !== undefined).map((f) => `${FEE_SHORT[f.key]} ${formatInr(c.values[f.key] as number)}`);
    return `${c.section === "two_day" ? "2-day " : ""}${parts.join(", ")}${where(c.store_id)}`;
  }
  if (c.type === "riders") return `${c.extra === 1 ? "one more rider" : `${c.extra} more riders`} ${hourRange(c.from_hour, c.to_hour)}${where(c.store_id)}`;
  if (c.type === "new_store") return `new store area, ${c.name}`;
  return `${c.category_name || "a group"} ${Math.abs(c.pct)} % ${c.pct < 0 ? "cheaper" : "dearer"}`;
};

/** "Use this value": the Pricing and margins values a delivery-values change would set (only those that differ from today). */
export const whatIfProposal = (c: WhatIfChange, today?: Partial<WhatIfFees>): PricingProposal[] => {
  if (c.type !== "fees") return [];
  return FEE_FIELDS.flatMap((f) => {
    const v = c.values[f.key];
    if (v === undefined || (today && today[f.key] === v)) return [];
    return [{ key: `${c.section}.${f.key}` as PricingKey, value: v, storeId: c.store_id }];
  });
};

/** A range as the page shows it: "2,890 to 3,060". */
export const formatRange = (kind: "orders" | "basket" | "profit" | "on_time", r: Pick<WhatIfRange, "low" | "high">): string => {
  const f = (v: number) => (kind === "orders" ? count(v) : kind === "on_time" ? `${Number(v.toFixed(1))} %` : money(v));
  return r.low === r.high ? f(r.low) : `${f(r.low)} to ${f(r.high)}`;
};
export const formatNow = (kind: "orders" | "basket" | "profit" | "on_time", v: number): string =>
  kind === "orders" ? count(v) : kind === "on_time" ? `${Number(v.toFixed(1))} %` : money(v);

export interface ParsedWhatIf {
  change: WhatIfChange | null;
  /** What was read, for the line under the box ("Read: delivery fee ₹25, Kondapur"). */
  read: string[];
}

const rupeesIn = (s: string): number | null => {
  const m = s.match(/(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)/i);
  return m ? Math.round(Number(m[1].replace(/,/g, "")) * 100) : null;
};
const hourIn = (s: string, pmDefault: boolean): number | null => {
  const m = s.match(/^(\d{1,2})(?::\d\d)?\s*(am|pm)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const ap = m[2]?.toLowerCase();
  if (h > 24) return null;
  if (ap === "pm" && h < 12) h += 12;
  else if (ap === "am" && h === 12) h = 0;
  else if (!ap && pmDefault && h < 12 && h > 0) h += 12;
  return h;
};

/**
 * A typed change read into the form's fields with fixed rules (not AI): "free delivery from ₹299 at
 * Kondapur, fee ₹25", "2-day minimum 399", "one more rider 7 to 9 pm at Kondapur", "new store at
 * Kukatpally with 1500 households", "dals 3 % cheaper". null when nothing was understood.
 */
export const parseWhatIfText = (text: string, ctx: { stores: Pick<WhatIfStore, "id" | "name" | "code" | "kind">[]; categories: Pick<WhatIfCategory, "id" | "name">[] }): ParsedWhatIf => {
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ")} `;
  const read: string[] = [];
  const storeNamed = ctx.stores.find((s) => {
    const first = s.name.toLowerCase().split(/\s+/)[0];
    return t.includes(` ${s.code.toLowerCase()} `) || t.includes(s.name.toLowerCase()) || (first.length > 3 && t.includes(first));
  }) ?? null;
  const numWord = (w: string) => ({ one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5 } as Record<string, number>)[w] ?? Number(w);

  // A new store's area.
  const ns = t.match(/new (?:store|dark store)(?: area)?(?: at| in)? ([a-z][a-z ]*?)(?: with| ,|,| \d|$| )/);
  if (/new (?:store|dark store)/.test(t)) {
    const name = ns?.[1]?.trim().replace(/\b\w/g, (c) => c.toUpperCase()) || "New area";
    const hh = t.match(/(\d[\d,]*) (?:households|customers|homes)/);
    const rd = t.match(/(\d+) riders?/);
    read.push(`new store area ${name}`);
    return { change: { type: "new_store", name, households: hh ? Number(hh[1].replace(/,/g, "")) : 1000, riders: rd ? Number(rd[1]) : 6 }, read };
  }
  // Extra riders.
  const rm = t.match(/(one|a|an|two|three|four|five|\d+) (?:more|extra) riders?/);
  if (rm) {
    const extra = numWord(rm[1]);
    const hm = t.match(/(?:from |between )?(\d{1,2}(?::\d\d)?\s*(?:am|pm)?) (?:to|-|and|till|until) (\d{1,2}(?::\d\d)?\s*(?:am|pm)?)/);
    const pmHint = /pm|evening|night/.test(t);
    let from = hm ? hourIn(hm[1].trim(), pmHint) : null;
    let to = hm ? hourIn(hm[2].trim(), pmHint) : null;
    if (from === null || to === null || to <= from) {
      from = 19;
      to = 21;
    }
    read.push(`${extra} more rider${extra === 1 ? "" : "s"} ${hourRange(from, to)}${storeNamed ? `, ${storeNamed.name}` : ""}`);
    return { change: { type: "riders", store_id: storeNamed?.id ?? null, from_hour: from, to_hour: to, extra }, read };
  }
  // A price change on a group of items.
  const pm = t.match(/(\d+(?:\.\d+)?) ?% ?(cheaper|dearer|more expensive|off|less|more|up|down)/);
  if (pm) {
    const cat = ctx.categories.find((c) => {
      const n = c.name.toLowerCase();
      const words = n.split(/[\s,&]+/).filter((w) => w.length > 3 && w !== "and");
      return t.includes(n) || words.some((w) => t.includes(` ${w} `) || t.includes(` ${w.replace(/s$/, "")} `));
    });
    const down = /cheaper|off|less|down/.test(pm[2]);
    const pct = Number(pm[1]) * (down ? -1 : 1);
    if (cat) {
      read.push(`${cat.name} ${Math.abs(pct)} % ${down ? "cheaper" : "dearer"}`);
      return { change: { type: "prices", category_id: cat.id, category_name: cat.name, pct, share: null }, read };
    }
  }
  // Delivery values and minimums.
  const section: WhatIfSection = /2[- ]?day|two[- ]day|godown/.test(t) ? "two_day" : "ten_min";
  const values: Partial<WhatIfFees> = {};
  const grab = (re: RegExp, key: FeeField) => {
    const m = t.match(re);
    if (!m) return;
    const v = rupeesIn(m[1]);
    if (v !== null) values[key] = v;
  };
  grab(/free (?:delivery )?(?:from|above|over|at) ([₹rs. ]*\d[\d,.]*)/, "free_delivery_from");
  grab(/small cart fee (?:of |to |at |= ?)?([₹rs. ]*\d[\d,.]*)/, "small_cart_fee");
  grab(/small cart (?:below|under|limit) ([₹rs. ]*\d[\d,.]*)/, "small_cart_below");
  grab(/minimum(?: order)?(?: of| to| at| =)? ([₹rs. ]*\d[\d,.]*)/, "min_order");
  grab(/(?:^| )(?:delivery )?fee(?: of| to| at| =)? ([₹rs. ]*\d[\d,.]*)/, "delivery_fee");
  if (/free delivery on every order|delivery free/.test(t)) values.delivery_fee = 0;
  // "small cart fee ₹15" also matches "fee ₹15": the small cart fee wins.
  if (values.small_cart_fee !== undefined && values.delivery_fee === values.small_cart_fee && !/delivery fee/.test(t) && (t.match(/ fee /g) ?? []).length < 2) {
    delete values.delivery_fee;
  }
  if (!Object.keys(values).length) return { change: null, read };
  const store = storeNamed && storeNamed.kind === (section === "ten_min" ? "dark_store" : "godown") ? storeNamed : null;
  const change: WhatIfChange = { type: "fees", section, store_id: store?.id ?? null, values };
  read.push(whatIfLabel(change, ctx.stores));
  return { change, read };
};

export const describeReportsError = (e: unknown): string => {
  const m = errorMessage(e);
  if (m.startsWith("FORBIDDEN")) return "Only admins can see this page.";
  if (m.startsWith("AI_OFF")) return "What-if is switched off in AI features.";
  if (m.startsWith("BAD_VALUE")) return "That value is outside what this setting allows.";
  if (m.startsWith("UNKNOWN_VALUE")) return "That setting does not exist.";
  if (m.startsWith("NO_STORES")) return "There is no store this change applies to.";
  if (m.startsWith("BAD_REQUEST")) return "Check the values: something is missing or outside what can be tried.";
  if (m.startsWith("NOT_FOUND")) return "That idea is no longer there.";
  if (m.startsWith("NOT_A_PRICE")) return "Only delivery values and minimums go to Pricing and margins.";
  return "Could not load. Check your internet connection and try again.";
};

export const createReportsNextApi = (client: Client) => {
  const rpc = (client as unknown as { rpc: Rpc }).rpc.bind(client);
  return {
    /** The morning page for an India day (yesterday when not given), all stores or one. */
    morning: (day: string | null, storeId: string | null): Promise<MorningReport> => ok<MorningReport>(rpc("admin_morning", { p_day: day, p_store_id: storeId })),
    /** The store scorecard: the last whole weeks (4 to 26), all stores or one. */
    scorecard: (weeks: number, storeId: string | null): Promise<ScorecardReport> => ok<ScorecardReport>(rpc("admin_store_scorecard", { p_weeks: weeks, p_store_id: storeId })),
    levels: (): Promise<ReportLevels> => ok<ReportLevels>(rpc("admin_report_levels")),
    setMorningLevel: (key: MorningKey, level: number | null): Promise<ReportLevels> => ok<ReportLevels>(rpc("admin_set_morning_level", { p_key: key, p_level: level })),
    setScorecardTarget: (key: ScorecardKey, target: number, amber: number): Promise<ReportLevels> =>
      ok<ReportLevels>(rpc("admin_set_scorecard_target", { p_key: key, p_target: target, p_amber: amber })),
    whatIf: {
      inputs: (): Promise<WhatIfInputs> => ok<WhatIfInputs>(rpc("admin_whatif_inputs")),
      setAssumptions: (values: Partial<Record<AssumptionKey, unknown>>): Promise<WhatIfInputs> => ok<WhatIfInputs>(rpc("admin_whatif_set_assumptions", { p_values: values })),
      resetAssumptions: (): Promise<WhatIfInputs> => ok<WhatIfInputs>(rpc("admin_whatif_reset_assumptions")),
      /** Try it: the simulation (Edge Function what-if) runs and stores the result (not yet saved to compare). */
      run: (change: WhatIfChange, weeks: number, label: string): Promise<WhatIfRun> => invoke<WhatIfRun>(client, "what-if", { change, weeks, label }),
      saved: (): Promise<WhatIfRun[]> => ok<WhatIfRun[]>(rpc("admin_whatif_runs")),
      /** One try (its recommendation), saved or not. */
      get: (id: string): Promise<WhatIfRun> => ok<WhatIfRun>(rpc("admin_whatif_run", { p_id: id })),
      save: (id: string): Promise<WhatIfRun> => ok<WhatIfRun>(rpc("admin_whatif_save_run", { p_id: id })),
      remove: (ids: string[]): Promise<number> => ok<number>(rpc("admin_whatif_delete_runs", { p_ids: ids })),
      /** After pricing.useThisValue went through: the run is marked used under the admin. */
      markUsed: (id: string): Promise<WhatIfRun> => ok<WhatIfRun>(rpc("admin_whatif_mark_used", { p_id: id })),
    },
  };
};
