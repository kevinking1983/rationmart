"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "./supabase";

// b2bprice build (0174): automatic B2B prices from authentic sources. A fixed rule the owner sets in
// Settings, not AI: the government's published prices (Agmarknet mandi, DCA retail) plus a margin per group,
// never above MRP, never below cost; a big move waits for a person. Admins only (the database checks it on
// every call). The functions are newer than the generated types: an untyped client.
const db = supabase as unknown as SupabaseClient;

export type PriceSource = "agmarknet" | "dca";
export const SOURCE_NAMES: Record<PriceSource, string> = { agmarknet: "Agmarknet mandi price", dca: "DCA retail price" };
/** Where the prices come from, credited wherever they are shown (Government Open Data License - India). */
export const SOURCE_CREDIT =
  "Prices: Agmarknet (Ministry of Agriculture and Farmers Welfare) through data.gov.in, and the Department of Consumer Affairs' Price Monitoring Division, under the Government Open Data License - India.";
export const ROUNDINGS: { value: number; label: string }[] = [
  { value: 1, label: "No rounding" },
  { value: 50, label: "To 50 paise" },
  { value: 100, label: "To the rupee" },
  { value: 500, label: "To 5 rupees" },
  { value: 1000, label: "To 10 rupees" },
];

export interface B2bPriceGroup {
  key: string;
  name: string;
  source: PriceSource;
  margin_pct: number;
  round_to: number;
  commodities: string[];
  labels: string[];
}

export interface B2bAutoPriceSettings {
  enabled: boolean;
  every_hours: number;
  /** money build (0189): the hour of the day (India time, 0-23) the readings are counted from; 16 to start. */
  at_hour: number;
  /** The next reading time (the hourly job starts it within that hour). */
  next_at: string | null;
  hold_move_pct: number;
  updated_at: string;
  groups: B2bPriceGroup[];
  commodities: { key: string; label: string; per: "kg" | "litre"; mandi: boolean; dca: boolean }[];
}

export interface B2bPriceRun {
  id: number;
  trigger: "schedule" | "button";
  asked_at: string;
  asked_by_name: string | null;
  finished_at: string | null;
  rule_on: boolean | null;
  key_present: boolean | null;
  sources: { area?: string; name: string; url?: string; ok: boolean; error: string | null; quotes: number; date: string | null }[];
  quotes: number;
  changed: number;
  held: number;
  same: number;
  not_updated: number;
  no_source: number;
  capped: number;
}

export interface B2bRate {
  area: string;
  area_name: string;
  commodity: string;
  label: string;
  per: "kg" | "litre";
  source: PriceSource;
  /** A group uses this source for this commodity. */
  used: boolean;
  price_date: string;
  price: number;
  places: number;
  place: string;
  source_url: string | null;
}

export type Cap = "mrp" | "cost" | "cost_above_mrp";
export type Outcome = "changed" | "same" | "held" | "no_source" | "accepted" | "rejected" | "typed";

export interface B2bAutoItem {
  store_id: string;
  store_code: string;
  store_name: string;
  product_id: string;
  name: string;
  unit_label: string;
  commodity: string;
  label: string;
  per: "kg" | "litre";
  group_key: string;
  group_name: string;
  source: PriceSource;
  place: string | null;
  source_date: string | null;
  source_price: number | null;
  formula_price: number | null;
  rule_price: number | null;
  cap: Cap | null;
  outcome: Outcome | null;
  checked_at: string | null;
  changed_at: string | null;
  price: number;
  mrp: number;
  cost: number | null;
  hold_id: number | null;
}

export interface B2bPriceHold {
  id: number;
  store_id: string;
  store_code: string;
  store_name: string;
  product_id: string;
  name: string;
  unit_label: string;
  label: string | null;
  per: "kg" | "litre" | null;
  source: PriceSource;
  place: string | null;
  source_date: string;
  source_price: number;
  price_before: number;
  proposed_price: number;
  move_pct: number;
  cap: Cap | null;
  reason: "move" | "cost_above_mrp";
  status: "pending" | "accepted" | "rejected" | "typed" | "superseded";
  decided_price: number | null;
  decided_by_name: string | null;
  decided_at: string | null;
  note: string | null;
  created_at: string;
  price: number;
  mrp: number;
  cost: number | null;
}

export interface B2bPriceChange {
  id: number;
  at: string;
  store_code: string;
  name: string;
  unit_label: string;
  before: number | null;
  after: number | null;
  rule: string | null;
  hold_id: number | null;
  by_name: string | null;
  by_phone: string | null;
}

export interface B2bAutoPrices {
  settings: B2bAutoPriceSettings;
  today: string;
  /** Whether the last run had the data.gov.in key: only Present or Missing, never the key. */
  key: "present" | "missing" | "not_checked";
  /** Whether the database can start the function (pg_net and the functions' address): false while a system is set up. */
  kickable: boolean;
  runs: B2bPriceRun[];
  rates: B2bRate[];
  items: B2bAutoItem[];
  holds: B2bPriceHold[];
  changes: B2bPriceChange[];
}

export interface B2bBackupItem {
  store_id: string;
  store_code: string;
  store_name: string;
  product_id: string;
  name: string;
  brand: string;
  unit_label: string;
  mrp: number;
  price: number;
  cost: number | null;
  listed: boolean;
  own_item: boolean;
}

export interface B2bBackupLine {
  total: number;
  items: B2bBackupItem[];
  stores: { id: string; code: string; name: string }[];
}

const rpc = async <T>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
};

export const b2bPricesKey = ["b2b-auto-prices"] as const;
export const b2bBackupKey = (q: string, store: string, offset: number) => ["b2b-backup-line", q, store, offset] as const;

export const b2bPrices = {
  page: () => rpc<B2bAutoPrices>("admin_b2b_auto_prices"),
  backupLine: (query: string, storeId: string | null, offset = 0) =>
    rpc<B2bBackupLine>("admin_b2b_backup_line", { p_query: query || null, p_store_id: storeId || null, p_offset: offset }),
  setSettings: (patch: Partial<Pick<B2bAutoPriceSettings, "enabled" | "every_hours" | "at_hour" | "hold_move_pct">>) =>
    rpc<B2bAutoPriceSettings>("admin_set_b2b_auto_prices", { p_patch: patch }),
  setGroup: (key: string, patch: Partial<Pick<B2bPriceGroup, "name" | "source" | "margin_pct" | "round_to" | "commodities">>) =>
    rpc<B2bAutoPriceSettings>("admin_set_b2b_price_group", { p_key: key, p_patch: patch }),
  decide: (id: number, decision: "accept" | "reject" | "type", price?: number, note?: string) =>
    rpc<{ id: number; status: string; price: number }>("admin_b2b_price_hold_decide", { p_id: id, p_decision: decision, p_price: price ?? null, p_note: note ?? null }),
  setPrice: (storeId: string, productId: string, price: number) =>
    rpc<{ price: number }>("admin_b2b_set_price", { p_store_id: storeId, p_product_id: productId, p_price: price }),
  runNow: () => rpc<{ run_id: number }>("admin_b2b_prices_run_now"),
};

/** The database's refusals in plain words. */
export const describeB2bPriceError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : String(e ?? "");
  if (/FORBIDDEN/.test(m)) return "Only admins can do this.";
  if (/PRICE_ABOVE_MRP/.test(m)) return "That is above the MRP. B2B prices are never above MRP.";
  if (/BELOW_COST/.test(m)) return "That is below the item's cost. Type a price at or above the cost.";
  if (/INVALID_TRANSITION/.test(m)) return "Someone already decided this one, or a newer reading replaced it. The page is up to date now.";
  if (/COMMODITY_IN_OTHER_GROUP/.test(m)) return "That item is already in another group. Take it out of the other group first.";
  if (/UNKNOWN_COMMODITY/.test(m)) return "One of the items is not one the government sources publish.";
  if (/NOT_AVAILABLE/.test(m)) return "The server cannot start the reading yet (it is still being set up). The timed reading starts once it can.";
  if (/BUSY/.test(m)) return "A reading is running now. Look again in a minute.";
  if (/NOT_FOUND/.test(m)) return "That item is not on a wholesale shop's list any more.";
  if (/BAD_REQUEST/.test(m)) return "Check the numbers: every 1 to 24 hours, a move of 1 to 100%, a margin from -50 to 200%.";
  return m || "Something went wrong. Please try again.";
};

/** "₹12.50" from paise. */
export const inr = (paise: number | null | undefined) =>
  paise === null || paise === undefined ? "–" : `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** "5 Dec" from a date, India's calendar. */
export const dayWords = (iso: string | null | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) : "–";

/** How old a source's date is against today (India): "today", "yesterday", "3 days old". */
export const ageWords = (iso: string | null | undefined, today: string) => {
  if (!iso) return "";
  const days = Math.round((Date.parse(today.slice(0, 10)) - Date.parse(iso.slice(0, 10))) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days old`;
};

/** What the formula says in words: "Mandi price + 25%, to the rupee". */
export const formulaWords = (g: Pick<B2bPriceGroup, "source" | "margin_pct" | "round_to">) => {
  const m = Number(g.margin_pct);
  const margin = m === 0 ? "" : m > 0 ? ` + ${m}%` : ` − ${Math.abs(m)}%`;
  const round = ROUNDINGS.find((r) => r.value === g.round_to)?.label.toLowerCase() ?? "";
  return `${g.source === "agmarknet" ? "Mandi price" : "Retail price"}${margin}, ${round}`;
};

/** money build (0189): an hour of the day as the Console says it ("4 pm", "12 am"). */
export const hourWords = (h: number): string => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "am" : "pm"}`;

/** How often the sources are read, in words: "once a day at 4 pm" or "every 6 hours from 4 pm" (India time). */
export const readingWords = (everyHours: number, atHour: number): string =>
  everyHours >= 24 ? `once a day at ${hourWords(atHour)}` : `every ${everyHours === 1 ? "hour" : `${everyHours} hours`} from ${hourWords(atHour)}`;
