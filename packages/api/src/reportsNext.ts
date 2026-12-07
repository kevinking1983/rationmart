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
// b2bbill build (0155): the business types' names for the What-if B2B assumptions.
import { BUSINESS_TYPES } from "./b2bOrders";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
// The what-if function's errors in the same shape as the database's ("AI_OFF:…"), as invokeAdmin does
// (kept here so this file stays free of the order code, for the node tests).
// aiwait build (To-discuss #318): the server stopping a request that used too much of its time or memory (the
// edge runtime's 546 WORKER_LIMIT, a gateway timeout) is a try too big, never "check your internet connection".
const TOO_BIG_STATUS = new Set([413, 502, 503, 504, 546]);
const invokeWhatIf = async <T>(client: Client, body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await client.functions.invoke<T>("what-if", { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const status = ctx && typeof ctx.status === "number" ? ctx.status : null;
    const reply = ctx && typeof ctx.json === "function" ? ((await ctx.json().catch(() => null)) as { error?: string; message?: string; code?: string } | null) : null;
    if (reply?.error) throw new Error(reply.message && reply.message !== reply.error ? `${reply.error}:${reply.message}` : reply.error);
    if ((status !== null && TOO_BIG_STATUS.has(status)) || reply?.code === "WORKER_LIMIT") throw new Error("TOO_BIG");
    // No answer at all (the connection dropped as the server stopped it): too big, unless the browser says it is offline.
    const offline = typeof navigator !== "undefined" && (navigator as { onLine?: boolean }).onLine === false;
    throw new Error(offline || status !== null ? error.message : "TOO_BIG");
  }
  return data as T;
};

/** One piece of a try as the function answers it (signed; sent back as it is to put the try together). */
export interface WhatIfPiece {
  piece: number;
  pieces: number;
  check: string;
  data: unknown;
  sig: string;
}

/**
 * aiwait build (To-discuss #317): a try in pieces of 100 weeks. The first piece says how many there are; the rest go
 * two at a time; then the pieces go back to be put together and recorded as one try (the same answer as one run).
 * progress(done, of) after each piece.
 */
export const runWhatIfInPieces = async (
  send: (body: Record<string, unknown>) => Promise<unknown>,
  body: { change: WhatIfChange; weeks: number; label: string },
  progress?: (done: number, of: number) => void,
): Promise<WhatIfRun> => {
  const first = (await send({ ...body, piece: 0 })) as WhatIfPiece;
  const of = first.pieces;
  const got: WhatIfPiece[] = [first];
  progress?.(1, of + 1);
  let next = 1;
  const worker = async () => {
    while (next < of) {
      const k = next++;
      got.push((await send({ ...body, piece: k })) as WhatIfPiece);
      progress?.(got.length, of + 1);
    }
  };
  await Promise.all([worker(), worker()]);
  const run = (await send({ ...body, pieces: got.sort((a, b) => a.piece - b.piece) })) as WhatIfRun;
  progress?.(of + 1, of + 1);
  return run;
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

// b2bbill build (0155): the B2B shops' five measures (Reports > Store scorecard, "B2B shops").
export type B2BScorecardKey = "b2b_confirm_minutes" | "b2b_fill_pct" | "b2b_on_time_pct" | "b2b_standing_pct" | "b2b_cancelled_pct";
/** Every measure with a target in Settings > Reports. */
export type ScorecardTargetKey = ScorecardKey | B2BScorecardKey;

export interface ScorecardShopWeek {
  week_start: string;
  /** Business orders placed that week, and delivered. */
  orders: number;
  delivered: number;
  b2b_confirm_minutes: number | null;
  b2b_fill_pct: number | null;
  b2b_on_time_pct: number | null;
  b2b_standing_pct: number | null;
  b2b_cancelled_pct: number | null;
}

/** A B2B shop on the scorecard (b2bbill build, 0155). */
export interface ScorecardShop {
  store_id: string;
  name: string;
  code: string;
  kind: "retailer";
  delivery_mode: string | null;
  order_mode: string | null;
  weeks: ScorecardShopWeek[];
  last: Record<B2BScorecardKey, { value: number | null; status: ScorecardStatus | null }>;
  counts: { green: number; amber: number; red: number };
}

export interface ScorecardTarget {
  key: ScorecardTargetKey;
  /** A B2B shops' measure (b2bbill build, 0155). */
  b2b?: boolean;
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
  /** The B2B shops (b2bbill build, 0155): all, the one chosen, or none when a store is chosen. */
  shops?: ScorecardShop[];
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

// b2bbill build (0155): the B2B shops' measures; targets in Settings > Reports (the B2B rows).
export const B2B_SCORECARD_MEASURES: { key: B2BScorecardKey; label: string; what: string }[] = [
  { key: "b2b_confirm_minutes", label: "Confirm time", what: "median minutes to answer an order" },
  { key: "b2b_fill_pct", label: "Fill rate", what: "% of lines delivered as ordered" },
  { key: "b2b_on_time_pct", label: "On time in receiving hours", what: "% inside the time the business chose" },
  { key: "b2b_standing_pct", label: "Standing orders that came", what: "% of standing order days due" },
  { key: "b2b_cancelled_pct", label: "Cancelled by the shop", what: "% of orders placed" },
];

/** "4.2 min", "94 %", "1.4 %", "₹120", "3", "—". */
export const formatMeasure = (key: ScorecardTargetKey, v: number | null | undefined): string => {
  if (v === null || v === undefined) return "—";
  if (key === "packing_minutes" || key === "b2b_confirm_minutes") return `${Number(v.toFixed(1))} min`;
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
export const scorecardUnit = (key: ScorecardTargetKey): "paise" | "number" => (key === "cash_diff" ? "paise" : "number");

// ---------------------------------------------------------------------------------------------
// What-if
// ---------------------------------------------------------------------------------------------
export type WhatIfSection = "ten_min" | "two_day";
export type FeeField = "min_order" | "small_cart_fee" | "small_cart_below" | "delivery_fee" | "free_delivery_from";
export type WhatIfFees = Record<FeeField, number>;

/** whatif build (0177): the morning delivery prices (Pricing and margins' morning values). break_even_override 0: from costs. */
export type MorningField = "stop_cost" | "margin_pct" | "free_from_deliveries" | "break_even_override";
export type WhatIfMorningValues = Record<MorningField, number>;

export type WhatIfChange =
  // whatif build (0177): a 2-day change may carry the van minimum too (information only: not sent by "Use this value").
  | { type: "fees"; section: WhatIfSection; store_id: string | null; values: Partial<WhatIfFees> & { van_min_order?: number } }
  | { type: "riders"; store_id: string | null; from_hour: number; to_hour: number; extra: number }
  | { type: "new_store"; name: string; households: number; riders: number }
  | { type: "prices"; category_id: string; category_name: string; pct: number; share: number | null }
  | WhatIfB2BChange
  // whatif build (0177): the morning delivery prices and the carry-bag price (all stores, or one).
  | { type: "morning"; store_id: string | null; values: Partial<WhatIfMorningValues> }
  | { type: "bags"; store_id: string | null; bag_fee: number };

/**
 * A change for the B2B shops (b2bbill build, 0155): our own deliveries' minimum and fee (a shop that delivers
 * itself keeps its own), a price change on a group, standing orders' share. Any of them, at least one.
 */
export interface WhatIfB2BChange {
  type: "b2b";
  store_id: string | null;
  values: { min_order?: number; delivery_fee?: number };
  group: { category_id: string; category_name: string; pct: number; share: number | null } | null;
  standing_share: number | null;
}

export interface WhatIfRange {
  low: number;
  mid: number;
  high: number;
  now: number;
}
/** whatif build (0177): one line of "What moves this answer most" (the answer's middle at each end of the range). */
export interface WhatIfDriver {
  key: AssumptionKey;
  from: number;
  to: number;
  at_from: number;
  at_to: number;
}
export interface WhatIfResults {
  orders: WhatIfRange;
  basket: WhatIfRange;
  /** null for B2B (b2bbill build, 0155): the margin on a B2B order is the shop's; sales instead. */
  profit: WhatIfRange | null;
  /** null for morning deliveries (whatif build, 0177). */
  on_time: WhatIfRange | null;
  lost_orders: { mid: number; now: number };
  stores: string[];
  weeks: number;
  margin_source: "real" | "assumption" | null;
  section?: "b2b" | "morning";
  /** B2B: items and fees the shops take a week. */
  sales?: WhatIfRange;
  /** whatif build (0177): morning deliveries' fee a morning on average; the assumptions drawn within their
   *  "how sure" and what moves the answer most (biggest first; absent from tries before it). */
  fee?: WhatIfRange;
  unsure?: AssumptionKey[];
  drivers?: WhatIfDriver[];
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
  | "store_week_cost" | "item_margin_pct" | "order_hours"
  // b2bbill build (0155)
  | "b2b_businesses_per_area" | "b2b_orders_per_week" | "basket_b2b" | "standing_share"
  // whatif build (0177)
  | "van_nearby_share" | "bag_price_sensitivity" | "morning_households" | "morning_days_per_week" | "morning_value"
  | "morning_booking_mix" | "morning_stop_real";

/** How sure (whatif build, 0177): a plain number's range in its unit; several numbers: % of each. */
export interface WhatIfSure {
  from: number;
  to: number;
}

export interface WhatIfAssumption {
  key: AssumptionKey;
  value: unknown;
  seed: unknown;
  source: "test_set" | "judgement" | "owner";
  seed_source: "test_set" | "judgement";
  updated_at: string;
  updated_by_name: string | null;
  /** whatif build (0177): null: taken as exact. */
  sure?: WhatIfSure | null;
}
export interface WhatIfStore {
  id: string;
  name: string;
  code: string;
  kind: "dark_store" | "godown";
  section: WhatIfSection;
  /** whatif build (0177): van_min_order for a godown. */
  fees: WhatIfFees & { van_min_order?: number | null };
  /** whatif build (0177): the store's carry-bag price; a dark store's morning prices and whether it takes bookings. */
  bag_fee?: number | null;
  morning?: (Record<MorningField, number | null> & { on: boolean }) | null;
  orders_28d: number;
  avg_basket_28d: number | null;
}
// b2bbill build (0155): a B2B shop. self_delivery: it delivers itself and keeps its own minimum and fee.
export interface WhatIfShop {
  id: string;
  name: string;
  code: string;
  kind: "retailer";
  section: "b2b";
  self_delivery: boolean;
  fees: WhatIfFees;
  orders_28d: number;
  avg_basket_28d: number | null;
}
export interface WhatIfCategory {
  id: string;
  name: string;
  parent_name: string | null;
  share: number | null;
  /** Of B2B sales (b2bbill build, 0155). */
  b2b_share?: number | null;
}
export interface WhatIfInputs {
  open: boolean;
  assumptions: WhatIfAssumption[];
  real: {
    rider_pay: { per_drop: number; per_km: number; minimum: number; company_per_drop: number; company_per_km: number };
    bag_fee: number | null;
    bag_cost: number | null;
    fees: { ten_min: WhatIfFees; two_day: WhatIfFees & { van_min_order?: number | null }; b2b?: WhatIfFees };
    cost_items: number;
    costed_lines: number;
    margin_pct: number | null;
    market_prices: number;
    market_prices_on: string | null;
    /** b2bbill build (0155): saved businesses by type; B2B orders delivered in the last 28 days. */
    b2b?: { types: Record<string, number>; orders_28d: number; avg_order_28d: number | null; standing_pct_28d: number | null };
    /** whatif build (0177): Pricing and margins' morning values, the items' margin from costs, the bookings running. */
    morning?: Record<MorningField, number | null> & {
      cost_rate: number | null;
      unknown_cost_margin_pct: number;
      bookings: number;
      avg_morning: number | null;
      avg_fee: number | null;
    };
  };
  stores: WhatIfStore[];
  /** b2bbill build (0155). */
  b2b_shops?: WhatIfShop[];
  categories: WhatIfCategory[];
}

/** A field of an assumption as the Edit form shows it (money in rupees). */
export interface AssumptionField {
  path: string; // "" for a plain number, else the field ("low", "share", "dark_store", "stores.<id>")
  label: string;
  unit: "paise" | "number";
}

/** The stores and B2B shops an assumption's fields can name (the shops: b2bbill build, 0155). */
type FieldPlace = { id: string; name: string; kind: string };

export const ASSUMPTIONS: { key: AssumptionKey; label: string; group: string; fields: (stores: FieldPlace[]) => AssumptionField[] }[] = [
  { key: "customers_per_area", label: "Customers per area", group: "Customers", fields: (stores) => [
    { path: "dark_store", label: "A dark store's area (households that order)", unit: "number" },
    { path: "godown", label: "A godown's 2-day area", unit: "number" },
    ...stores.filter((s) => s.kind !== "retailer").map((s) => ({ path: `stores.${s.id}`, label: `${s.name} (empty: as above)`, unit: "number" as const })),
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
  // b2bbill build (0155): the B2B shops' business customers.
  { key: "b2b_businesses_per_area", label: "Businesses per B2B shop", group: "B2B shops", fields: (stores) => [
    { path: "shop", label: "A B2B shop's area (businesses that order)", unit: "number" },
    ...stores.filter((s) => s.kind === "retailer").map((s) => ({ path: `stores.${s.id}`, label: `${s.name} (empty: as above)`, unit: "number" as const })),
  ] },
  { key: "b2b_orders_per_week", label: "How often businesses order", group: "B2B shops", fields: () =>
    BUSINESS_TYPES.map((t) => ({ path: t.value, label: `${t.label}: orders a week`, unit: "number" as const })) },
  { key: "basket_b2b", label: "Order size: B2B", group: "B2B shops", fields: () => [{ path: "low", label: "Half the orders from (₹)", unit: "paise" }, { path: "high", label: "to (₹)", unit: "paise" }] },
  { key: "standing_share", label: "Standing orders' share", group: "B2B shops", fields: () => [{ path: "", label: "% of B2B orders from standing orders", unit: "number" }] },
  // whatif build (0177): the van minimum, the carry-bag price and morning deliveries.
  { key: "van_nearby_share", label: "A van already passes nearby", group: "Customers", fields: () => [{ path: "", label: "% of 2-day orders in such a slot (they get the van minimum)", unit: "number" }] },
  { key: "bag_price_sensitivity", label: "Price sensitivity: carry bags", group: "Price sensitivity", fields: () => [{ path: "", label: "Points fewer orders keep the bags for each ₹1 more", unit: "number" }] },
  { key: "morning_households", label: "Households with morning deliveries", group: "Morning deliveries", fields: () => [{ path: "", label: "% of a dark store's households with a booking running", unit: "number" }] },
  { key: "morning_days_per_week", label: "Mornings a week", group: "Morning deliveries", fields: () => [{ path: "", label: "Mornings a booking delivers a week", unit: "number" }] },
  { key: "morning_value", label: "A morning's items", group: "Morning deliveries", fields: () => [{ path: "low", label: "Half the mornings from (₹)", unit: "paise" }, { path: "high", label: "to (₹)", unit: "paise" }] },
  { key: "morning_booking_mix", label: "How long bookings are", group: "Morning deliveries", fields: () =>
    MORNING_LENGTHS.map((d) => ({ path: d, label: `${d} deliveries (% of bookings)`, unit: "number" as const })) },
  { key: "morning_stop_real", label: "What a morning stop really costs", group: "Morning deliveries", fields: () => [{ path: "", label: "Rider's drop pay, a share of the round, the bag (₹)", unit: "paise" }] },
];

/** whatif build (0177): the booking lengths the mix is kept for (the test set's). */
const MORNING_LENGTHS = ["7", "10", "14", "30"];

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
    // b2bbill build (0155)
    case "b2b_businesses_per_area": {
      const own = Object.entries((v.stores as Record<string, number>) ?? {}).map(([id, n]) => `${stores.find((s) => s.id === id)?.name ?? "a shop"} ${count(n)}`);
      return `${count(num(v.shop))} businesses a shop's area${own.length ? `; ${own.join(" · ")}` : ""}`;
    }
    case "b2b_orders_per_week": {
      const xs = BUSINESS_TYPES.filter((t) => v?.[t.value] !== undefined).map((t) => ({ n: num(v[t.value]), name: t.label.toLowerCase() }));
      if (!xs.length) return "—";
      const lo = xs.reduce((a, b) => (b.n < a.n ? b : a));
      const hi = xs.reduce((a, b) => (b.n > a.n ? b : a));
      return lo.n === hi.n ? `${lo.n} orders a week each` : `${lo.n} a week (${lo.name}) to ${hi.n} (${hi.name})`;
    }
    case "basket_b2b": return `half the orders between ${rupees(num(v.low))} and ${rupees(num(v.high))}`;
    case "standing_share": return `${num(value)} % of B2B orders`;
    // whatif build (0177)
    case "van_nearby_share": return `${num(value)} % of 2-day orders`;
    case "bag_price_sensitivity": return `${num(value)} points fewer keep the bags for each ₹1 more`;
    case "morning_households": return `${num(value)} % of a dark store's households`;
    case "morning_days_per_week": return `${num(value)} mornings a week`;
    case "morning_value": return `half the mornings between ${rupees(num(v.low))} and ${rupees(num(v.high))}`;
    case "morning_booking_mix": return MORNING_LENGTHS.filter((d) => v?.[d] !== undefined).map((d) => `${d} deliveries ${num(v[d])} %`).join(", ") || "—";
    case "morning_stop_real": return `${rupees(num(value))} a stop`;
  }
};

// ---------------------------------------------------------------------------------------------
// How sure (whatif build, 0177; review point 131)
// ---------------------------------------------------------------------------------------------
/** Assumptions without "how sure" (a pattern: scaling it changes nothing). */
export const NO_SURE: AssumptionKey[] = ["order_hours", "morning_booking_mix"];
/** The plain assumptions given in %, whose range stops at 100. */
const PCT_KEYS: AssumptionKey[] = ["fee_sensitivity", "minimum_top_up", "small_cart_top_up", "group_share", "on_time_base", "bag_share", "item_margin_pct",
  "late_loss", "standing_share", "van_nearby_share", "morning_households", "bag_price_sensitivity"];

/**
 * How an assumption's "how sure" is typed: a plain number in its own unit (rupees for money), several numbers
 * as % of the values; null where there is none.
 */
export const sureUnit = (key: AssumptionKey, value: unknown): { kind: "plain"; unit: "paise" | "number"; max: number } | { kind: "share"; max: number } | null => {
  if (NO_SURE.includes(key)) return null;
  if (typeof value === "number") {
    const spec = ASSUMPTIONS.find((a) => a.key === key)?.fields([])[0];
    return { kind: "plain", unit: spec?.unit ?? "number", max: PCT_KEYS.includes(key) ? 100 : key === "morning_days_per_week" ? 7 : 100000000 };
  }
  return value && typeof value === "object" && !Array.isArray(value) ? { kind: "share", max: 1000 } : null;
};

/** "how sure: 1 to 6", "₹15 to ₹35", "70 % to 150 % of these"; "" when taken as exact. */
export const describeSure = (key: AssumptionKey, value: unknown, sure: WhatIfSure | null | undefined): string => {
  const u = sureUnit(key, value);
  if (!sure || !u) return "";
  if (u.kind === "share") return `how sure: ${sure.from} % to ${sure.to} % of these`;
  const f = (x: number) => (u.unit === "paise" ? rupees(x) : String(Number(x.toFixed(2))));
  return `how sure: ${f(sure.from)} to ${f(sure.to)}`;
};

/**
 * The "how sure" typed in the Edit form (from, to as text): null to take it as exact (both empty), the range,
 * or a sentence on what is wrong.
 */
export const readSure = (key: AssumptionKey, value: unknown, from: string, to: string): { sure: WhatIfSure | null } | { error: string } => {
  const u = sureUnit(key, value);
  if (!u) return { sure: null };
  if (!from.trim() && !to.trim()) return { sure: null };
  const unit = u.kind === "plain" ? u.unit : "number";
  const a = parseLevelInput(unit, from);
  const b = parseLevelInput(unit, to);
  const name = ASSUMPTIONS.find((x) => x.key === key)?.label ?? key;
  if (a === null || b === null) return { error: `${name}: type both ends of how sure, or neither.` };
  if (a < 0 || b < a) return { error: `${name}: how sure goes from the lower to the higher.` };
  if (b > u.max) return { error: `${name}: how sure stops at ${u.max}${u.kind === "share" || u.max === 100 ? " %" : ""}.` };
  return { sure: { from: a, to: b } };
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

/** whatif build (0177): the morning delivery prices as the form shows them. */
export const MORNING_FIELDS: { key: MorningField; label: string; unit: "paise" | "number" }[] = [
  { key: "stop_cost", label: "Stop cost (estimate)", unit: "paise" },
  { key: "margin_pct", label: "Small margin (% of the stop cost)", unit: "number" },
  { key: "free_from_deliveries", label: "Free delivery from (deliveries in a booking)", unit: "number" },
  { key: "break_even_override", label: "Break-even override (0: from real costs)", unit: "paise" },
];
const MORNING_SHORT: Record<MorningField, (v: number) => string> = {
  stop_cost: (v) => `stop cost ${formatInr(v)}`,
  margin_pct: (v) => `small margin ${v} %`,
  free_from_deliveries: (v) => `free from ${v} deliveries`,
  break_even_override: (v) => (v > 0 ? `break-even ${formatInr(v)}` : "break-even from costs"),
};

/** The idea's name: "fee ₹25, free from ₹299", "2 more riders 7 to 9 pm, Kondapur", "Dals 3 % cheaper". */
export const whatIfLabel = (c: WhatIfChange, stores: Pick<WhatIfStore, "id" | "name">[] = []): string => {
  const where = (id: string | null) => (id ? `, ${stores.find((s) => s.id === id)?.name ?? "one store"}` : "");
  // whatif build (0177): "Mornings: stop cost ₹25, free from 14 deliveries", "Carry bags ₹7".
  if (c.type === "morning") return `Mornings: ${MORNING_FIELDS.filter((f) => c.values[f.key] !== undefined).map((f) => MORNING_SHORT[f.key](c.values[f.key] as number)).join(", ")}${where(c.store_id)}`;
  if (c.type === "bags") return `Carry bags ${formatInr(c.bag_fee)}${where(c.store_id)}`;
  if (c.type === "fees") {
    const parts = [
      ...FEE_FIELDS.filter((f) => c.values[f.key] !== undefined).map((f) => `${FEE_SHORT[f.key]} ${formatInr(c.values[f.key] as number)}`),
      ...(c.values.van_min_order !== undefined ? [`van minimum ${formatInr(c.values.van_min_order)}`] : []),
    ];
    return `${c.section === "two_day" ? "2-day " : ""}${parts.join(", ")}${where(c.store_id)}`;
  }
  if (c.type === "riders") return `${c.extra === 1 ? "one more rider" : `${c.extra} more riders`} ${hourRange(c.from_hour, c.to_hour)}${where(c.store_id)}`;
  if (c.type === "new_store") return `new store area, ${c.name}`;
  if (c.type === "b2b") {
    // b2bbill build (0155): "B2B: minimum ₹2,000, Oils 5 % dearer, standing orders 50 %, Sri Balaji".
    const parts = [
      ...(c.values.min_order !== undefined ? [`minimum ${formatInr(c.values.min_order)}`] : []),
      ...(c.values.delivery_fee !== undefined ? [`fee ${formatInr(c.values.delivery_fee)}`] : []),
      ...(c.group ? [`${c.group.category_name || "a group"} ${Math.abs(c.group.pct)} % ${c.group.pct < 0 ? "cheaper" : "dearer"}`] : []),
      ...(c.standing_share !== null ? [`standing orders ${c.standing_share} %`] : []),
    ];
    return `B2B: ${parts.join(", ")}${where(c.store_id)}`;
  }
  return `${c.category_name || "a group"} ${Math.abs(c.pct)} % ${c.pct < 0 ? "cheaper" : "dearer"}`;
};

/** "Use this value": the Pricing and margins values a delivery-values change would set (only those that differ from today). */
export const whatIfProposal = (c: WhatIfChange, today?: Partial<WhatIfFees>): PricingProposal[] => {
  if (c.type === "b2b") {
    // b2bbill build (0155): our deliveries' B2B minimum and fee (all shops we deliver for, or the one shop's own).
    return (["min_order", "delivery_fee"] as const).flatMap((k) => {
      const v = c.values[k];
      if (v === undefined || (today && today[k] === v)) return [];
      return [{ key: `b2b.${k}` as PricingKey, value: v, storeId: c.store_id }];
    });
  }
  if (c.type !== "fees") return [];
  return FEE_FIELDS.flatMap((f) => {
    const v = c.values[f.key];
    if (v === undefined || (today && today[f.key] === v)) return [];
    return [{ key: `${c.section}.${f.key}` as PricingKey, value: v, storeId: c.store_id }];
  });
};

/** A range as the page shows it: "2,890 to 3,060". */
export const formatRange = (kind: "orders" | "basket" | "profit" | "on_time" | "sales" | "fee", r: Pick<WhatIfRange, "low" | "high">): string => {
  const f = (v: number) => (kind === "orders" ? count(v) : kind === "on_time" ? `${Number(v.toFixed(1))} %` : money(v));
  return r.low === r.high ? f(r.low) : `${f(r.low)} to ${f(r.high)}`;
};
export const formatNow = (kind: "orders" | "basket" | "profit" | "on_time" | "sales" | "fee", v: number): string =>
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
export const parseWhatIfText = (
  text: string,
  ctx: { stores: Pick<WhatIfStore, "id" | "name" | "code" | "kind">[]; categories: Pick<WhatIfCategory, "id" | "name">[]; shops?: Pick<WhatIfShop, "id" | "name" | "code">[] },
): ParsedWhatIf => {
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
  const cat = ctx.categories.find((c) => {
    const n = c.name.toLowerCase();
    const words = n.split(/[\s,&]+/).filter((w) => w.length > 3 && w !== "and");
    return t.includes(n) || words.some((w) => t.includes(` ${w} `) || t.includes(` ${w.replace(/s$/, "")} `));
  });
  // b2bbill build (0155): a B2B change, "B2B minimum ₹2,000 at Sri Balaji", "standing orders 50 %", "B2B oils 5 % dearer".
  if (/ b2b |business|standing order/.test(t)) {
    const values: WhatIfB2BChange["values"] = {};
    const min = t.match(/minimum(?: order)?(?: of| to| at| =)? ([₹rs. ]*\d[\d,.]*)/);
    const fee = t.match(/(?:^| )(?:delivery )?fee(?: of| to| at| =)? ([₹rs. ]*\d[\d,.]*)/);
    if (min && rupeesIn(min[1]) !== null) values.min_order = rupeesIn(min[1])!;
    if (fee && rupeesIn(fee[1]) !== null) values.delivery_fee = rupeesIn(fee[1])!;
    const st = t.match(/standing(?: orders?)?(?: share)?(?: of| to| at| =)? (\d+(?:\.\d+)?) ?%/);
    const group = pm && cat ? { category_id: cat.id, category_name: cat.name, pct: Number(pm[1]) * (/cheaper|off|less|down/.test(pm[2]) ? -1 : 1), share: null } : null;
    const standing = st ? Math.min(100, Number(st[1])) : null;
    if (Object.keys(values).length || group || standing !== null) {
      const shop = (ctx.shops ?? []).find((x) => t.includes(` ${x.code.toLowerCase()} `) || t.includes(x.name.toLowerCase())) ?? null;
      const change: WhatIfB2BChange = { type: "b2b", store_id: shop?.id ?? null, values, group, standing_share: standing };
      read.push(whatIfLabel(change, ctx.shops ?? []));
      return { change, read };
    }
  }
  if (pm) {
    const down = /cheaper|off|less|down/.test(pm[2]);
    const pct = Number(pm[1]) * (down ? -1 : 1);
    if (cat) {
      read.push(`${cat.name} ${Math.abs(pct)} % ${down ? "cheaper" : "dearer"}`);
      return { change: { type: "prices", category_id: cat.id, category_name: cat.name, pct, share: null }, read };
    }
  }
  // whatif build (0177): "carry bags ₹7 at Kondapur".
  const bag = t.match(/(?:carry )?bags?(?: price| fee| at| to| =)? ([₹rs. ]*\d[\d,.]*)/);
  if (/ bags? /.test(t) && bag && rupeesIn(bag[1]) !== null) {
    const change: WhatIfChange = { type: "bags", store_id: storeNamed?.id ?? null, bag_fee: rupeesIn(bag[1])! };
    read.push(whatIfLabel(change, ctx.stores));
    return { change, read };
  }
  // whatif build (0177): "morning stop cost ₹25", "mornings free from 14 deliveries", "morning small margin 30 %".
  if (/ mornings? /.test(t)) {
    const values: Partial<WhatIfMorningValues> = {};
    const stop = t.match(/stop cost(?: of| to| at| =)? ([₹rs. ]*\d[\d,.]*)/);
    const margin = t.match(/(?:small )?margin(?: of| to| at| =)? (\d+(?:\.\d+)?) ?%/);
    const free = t.match(/free (?:delivery )?from (\d+) (?:deliveries|mornings|days)/);
    const be = t.match(/break[- ]even(?: override)?(?: of| to| at| =)? ([₹rs. ]*\d[\d,.]*)/);
    if (stop && rupeesIn(stop[1]) !== null) values.stop_cost = rupeesIn(stop[1])!;
    if (margin) values.margin_pct = Number(margin[1]);
    if (free) values.free_from_deliveries = Number(free[1]);
    if (be && rupeesIn(be[1]) !== null) values.break_even_override = rupeesIn(be[1])!;
    if (Object.keys(values).length) {
      const store = storeNamed && storeNamed.kind === "dark_store" ? storeNamed : null;
      const change: WhatIfChange = { type: "morning", store_id: store?.id ?? null, values };
      read.push(whatIfLabel(change, ctx.stores));
      return { change, read };
    }
  }
  // Delivery values and minimums.
  const section: WhatIfSection = /2[- ]?day|two[- ]day|godown| van /.test(t) ? "two_day" : "ten_min";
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
  // whatif build (0177): "van minimum ₹249" is the 2-day van minimum, not the minimum order.
  const van = t.match(/van (?:nearby )?minimum(?: order)?(?: of| to| at| =)? ([₹rs. ]*\d[\d,.]*)/);
  const vanMin = van ? rupeesIn(van[1]) : null;
  grab(/(?<!van |nearby )minimum(?: order)?(?: of| to| at| =)? ([₹rs. ]*\d[\d,.]*)/, "min_order");
  grab(/(?:^| )(?:delivery )?fee(?: of| to| at| =)? ([₹rs. ]*\d[\d,.]*)/, "delivery_fee");
  if (/free delivery on every order|delivery free/.test(t)) values.delivery_fee = 0;
  // "small cart fee ₹15" also matches "fee ₹15": the small cart fee wins.
  if (values.small_cart_fee !== undefined && values.delivery_fee === values.small_cart_fee && !/delivery fee/.test(t) && (t.match(/ fee /g) ?? []).length < 2) {
    delete values.delivery_fee;
  }
  if (!Object.keys(values).length && vanMin === null) return { change: null, read };
  const store = storeNamed && storeNamed.kind === (section === "ten_min" ? "dark_store" : "godown") ? storeNamed : null;
  const change: WhatIfChange = { type: "fees", section, store_id: store?.id ?? null, values: vanMin !== null ? { ...values, van_min_order: vanMin } : values };
  read.push(whatIfLabel(change, ctx.stores));
  return { change, read };
};

export const describeReportsError = (e: unknown): string => {
  const m = errorMessage(e);
  if (m.startsWith("FORBIDDEN")) return "Only admins can see this page.";
  if (m.startsWith("AI_OFF")) return "What-if is switched off in AI features.";
  // console build (R29): What-if's limits, as every AI feature's.
  if (m.startsWith("AI_TOO_FAST")) return "Too many tries in a minute. Wait a moment and try again.";
  if (m.startsWith("AI_LIMIT_REACHED")) return "You have used What-if a lot today. Try again tomorrow.";
  if (m.startsWith("AI_BUDGET_REACHED")) return "What-if has used its budget for the month (AI features).";
  if (m.startsWith("BAD_VALUE")) return "That value is outside what this setting allows.";
  if (m.startsWith("UNKNOWN_VALUE")) return "That setting does not exist.";
  if (m.startsWith("NO_STORES")) {
    // b2bbill build (0155): a B2B minimum or fee changes only shops we deliver for.
    if (m.includes("B2B")) return "There is no B2B shop this change applies to (a minimum or fee: only shops we deliver for).";
    // whatif build (0177): morning deliveries are tried on the dark stores ticked in Settings > Morning deliveries.
    if (m.includes("morning")) return "No store this change applies to takes morning bookings (Settings › Morning deliveries).";
    return "There is no store this change applies to.";
  }
  if (m.startsWith("BAD_REQUEST")) return "Check the values: something is missing or outside what can be tried.";
  if (m.startsWith("NOT_FOUND")) return "That idea is no longer there.";
  if (m.startsWith("NOT_A_PRICE")) return "Only delivery values and minimums go to Pricing and margins.";
  // aiwait build (To-discuss #318): the server stopped it; never "check your internet connection".
  if (m.startsWith("TOO_BIG")) return "This try was too big: use fewer weeks.";
  if (m.startsWith("INPUTS_CHANGED")) return "The values changed while the try ran. Try again.";
  return "Could not load. Check your internet connection and try again.";
};

export const createReportsNextApi = (client: Client) => {
  const rpc = (client as unknown as { rpc: Rpc }).rpc.bind(client);
  return {
    /** The morning page for an India day (yesterday when not given), all stores or one. */
    morning: (day: string | null, storeId: string | null): Promise<MorningReport> => ok<MorningReport>(rpc("admin_morning", { p_day: day, p_store_id: storeId })),
    /** The store scorecard: the last whole weeks (4 to 26), all stores and B2B shops or one (b2bbill: a shop too). */
    scorecard: (weeks: number, storeId: string | null): Promise<ScorecardReport> => ok<ScorecardReport>(rpc("admin_store_scorecard", { p_weeks: weeks, p_store_id: storeId })),
    levels: (): Promise<ReportLevels> => ok<ReportLevels>(rpc("admin_report_levels")),
    setMorningLevel: (key: MorningKey, level: number | null): Promise<ReportLevels> => ok<ReportLevels>(rpc("admin_set_morning_level", { p_key: key, p_level: level })),
    setScorecardTarget: (key: ScorecardTargetKey, target: number, amber: number): Promise<ReportLevels> =>
      ok<ReportLevels>(rpc("admin_set_scorecard_target", { p_key: key, p_target: target, p_amber: amber })),
    whatIf: {
      inputs: (): Promise<WhatIfInputs> => ok<WhatIfInputs>(rpc("admin_whatif_inputs")),
      setAssumptions: (values: Partial<Record<AssumptionKey, unknown>>): Promise<WhatIfInputs> => ok<WhatIfInputs>(rpc("admin_whatif_set_assumptions", { p_values: values })),
      resetAssumptions: (): Promise<WhatIfInputs> => ok<WhatIfInputs>(rpc("admin_whatif_reset_assumptions")),
      /** whatif build (0177): each assumption's "how sure" ({key: {from, to}}, or null to take it as exact). */
      setSure: (values: Partial<Record<AssumptionKey, WhatIfSure | null>>): Promise<WhatIfInputs> => ok<WhatIfInputs>(rpc("admin_whatif_set_sure", { p_sure: values })),
      /**
       * Try it: the simulation (Edge Function what-if) runs in pieces of 100 weeks and stores the result once (not yet
       * saved to compare). aiwait build: progress(done, of) after each piece.
       */
      run: (change: WhatIfChange, weeks: number, label: string, progress?: (done: number, of: number) => void): Promise<WhatIfRun> =>
        runWhatIfInPieces((body) => invokeWhatIf(client, body), { change, weeks, label }, progress),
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
