import type { Client } from "./client";

/**
 * Real prices and market-price recommendations (0078), for Console 1 (admins): the price review file
 * (export, then import what was researched), the government market prices per store, the price
 * suggestions (AI, labelled, Accept / Edit / Reject), price areas, and the owner's guard limits and
 * staffing settings. Accept sets the price through the function a person uses on Inventory, as the
 * admin, in the database (admin_decide_price_suggestion). Money in paise.
 */

// Newer than the generated database types: called through a narrow untyped rpc.
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** One row of "Export for price review": a store (or a default list, counted as the default area) and an item it sells. */
export interface PriceReviewRow {
  row_type: "store" | "default_list";
  /** Store code, or DEFAULT-dark_store / DEFAULT-godown. */
  target: string;
  target_name: string;
  kind: string;
  price_area: string;
  area_name: string;
  lat: number | null;
  lng: number | null;
  product_id: string;
  item_code: string | null;
  product: string;
  brand: string | null;
  size: string;
  group: string | null;
  loose: boolean;
  price_now: number;
  mrp: number;
  cost: number | null;
  sold_28d: number;
  own_item: boolean;
  following_stores: number | null;
}

/** A row of the researched file, back for import (price in paise). */
export interface PriceImportRow {
  line: number;
  target: string;
  product_id: string;
  price: number | null;
  source: string;
  source_url?: string | null;
  source_date: string;
  note?: string | null;
}

export interface PriceImportResult {
  recommendation_id: string | null;
  rows: number;
  stored: number;
  /** Rows whose price, within the guard limits, is the price now: nothing to decide. */
  unchanged: number;
  blank: number;
  errors: { line: number; error: string }[];
}

export interface PriceTarget {
  id: number;
  store_id: string | null;
  section: "dark_store" | "godown" | null;
  code: string;
  name: string;
  kind: string;
  /** A store following its default list (accepting another price customises it). */
  follows_list: boolean | null;
  /** A default list: how many stores follow it (they take an accepted price with it). */
  following_stores: number | null;
  feature: string;
  recommendation_id: string;
  wait_until: string | null;
  created_at: string;
}

export interface PriceReason {
  kind: string;
  text: string;
}

/** A grouped row: the same item, price area, current price, suggested price, source and date. */
export interface PriceSuggestionGroup {
  key: number;
  ids: number[];
  product_id: string;
  name: string;
  unit_label: string;
  item_code: string | null;
  group_id: string | null;
  group_name: string | null;
  loose: boolean | null;
  size_sort: number;
  branded: boolean;
  mrp: number;
  price_area: string;
  area_name: string | null;
  price_now: number;
  suggested_price: number;
  change_pct: number | null;
  /** What the source said, before the guard limits. */
  market_price: number | null;
  source: string;
  source_url: string | null;
  source_date: string;
  feature: "price_review" | "market_prices" | "admin_pricing" | string;
  reasons: PriceReason[];
  expected: Record<string, unknown> | null;
  guard_notes: string[];
  surge: boolean;
  clearing: boolean;
  targets: PriceTarget[];
}

/** The latest suggestion beside a price field: this store's own, or one for the same item in its area. */
export interface PriceSuggestionHere {
  id: number;
  for_this_store: boolean;
  store_id: string | null;
  section: string | null;
  suggested_price: number;
  market_price: number | null;
  price_now: number | null;
  source: string;
  source_url: string | null;
  source_date: string;
  feature: string;
  reasons: PriceReason[];
  guard_notes: string[];
  price_area: string;
  wait_until: string | null;
}

export interface PricingSettings {
  max_step_pct: number;
  min_days_between: number;
  profit_floor_pct: number;
  clearing_days: number;
  staples_never_surged: boolean;
  updated_at: string;
}
export interface StaffingSettings {
  min_orders: number;
  weeks: number;
  packer_orders_per_hour: number;
  rider_orders_per_hour: number;
  updated_at: string;
}
export interface PriceArea {
  code: string;
  name: string;
  state: string;
  dca_centre: string | null;
  mandi_district: string | null;
  lat: number;
  lng: number;
  radius_km: number;
  is_default: boolean;
  stores: number;
}
export interface StorePriceArea {
  store_id: string;
  price_area: string;
  area_name: string;
  state: string;
  set_by_admin: boolean;
  set_by: string | null;
  from_map: string;
  lat: number | null;
  lng: number | null;
}
export interface MarketRate {
  commodity: string;
  label: string;
  source: "dca" | "agmarknet";
  place: string;
  price_date: string;
  price: number;
  min_price: number | null;
  max_price: number | null;
  per: "kg" | "litre";
  source_url: string | null;
  fetched_at: string;
}
/** What the Market prices button fetched (ai-assist market_prices). */
export interface MarketPricesResult {
  store_id: string;
  price_area: string;
  area_name: string;
  sources: { name: string; url: string; ok: boolean; error: string | null; quotes: number; date: string | null }[];
  quotes: unknown[];
  matched: { product_id: string; name: string; unit_label: string; commodity: string; price: number;
             retail: { date: string; price: number; for_size: number } | null; mandi: { date: string; price: number; for_size: number; markets: number } | null }[];
  unmatched: string[];
  price_lines: unknown[];
  price_lines_stored?: number;
}

export type PriceDecision = "accept" | "reject";

export const createPricesApi = (client: Client) => ({
  exportReview: () => call<PriceReviewRow[]>(client, "admin_price_review_export"),
  importReview: (file: string, rows: PriceImportRow[]) => call<PriceImportResult>(client, "admin_import_price_recommendations", { p_file: file, p_rows: rows }),
  /** Pending suggestions, grouped; one store's, or one recommendation's (the assistant's card). */
  suggestions: (opts: { storeId?: string | null; recommendationId?: string | null } = {}) =>
    call<PriceSuggestionGroup[]>(client, "admin_price_suggestions", { p_store_id: opts.storeId ?? null, p_recommendation_id: opts.recommendationId ?? null }),
  suggestionFor: (storeId: string, productId: string) => call<PriceSuggestionHere | null>(client, "admin_price_suggestion_for", { p_store_id: storeId, p_product_id: productId }),
  /** price: an edited price (paise); storeId: take an area suggestion for this store. */
  decide: (id: number, decision: PriceDecision, opts: { price?: number | null; note?: string | null; storeId?: string | null } = {}) =>
    call<{ id: number; status: string; price?: number }>(client, "admin_decide_price_suggestion",
      { p_id: id, p_decision: decision, p_price: opts.price ?? null, p_note: opts.note ?? null, p_store_id: opts.storeId ?? null }),
  /** Accept for all (or Edit or Reject) on a grouped row: default lists first, each store on its own. */
  decideGroup: (ids: number[], decision: PriceDecision, opts: { price?: number | null; note?: string | null } = {}) =>
    call<{ done: { id: number; status: string }[]; errors: { id: number; error: string }[] }>(client, "admin_decide_price_group",
      { p_ids: ids, p_decision: decision, p_price: opts.price ?? null, p_note: opts.note ?? null }),
  settings: () => call<{ pricing: PricingSettings; staffing: StaffingSettings; areas: PriceArea[] }>(client, "admin_pricing_settings"),
  setPricing: (patch: Partial<Omit<PricingSettings, "updated_at">>) => call<void>(client, "admin_set_pricing_settings", { p_patch: patch }),
  setStaffing: (patch: Partial<Omit<StaffingSettings, "updated_at">>) => call<void>(client, "admin_set_staffing_settings", { p_patch: patch }),
  saveArea: (code: string, patch: Partial<Omit<PriceArea, "code" | "is_default" | "stores">>) => call<void>(client, "admin_save_price_area", { p_code: code, p_patch: patch }),
  storeArea: (storeId: string) => call<StorePriceArea>(client, "admin_store_price_area", { p_store_id: storeId }),
  /** An admin's choice of a store's price area; null: from its map location again. */
  setStoreArea: (storeId: string, code: string | null) => call<string>(client, "admin_set_store_price_area", { p_store_id: storeId, p_code: code }),
  marketRates: (area: string) => call<MarketRate[]>(client, "admin_market_prices", { p_area: area }),
});

export type PricesApi = ReturnType<typeof createPricesApi>;

/** The database's refusals, in the Console's words. */
export const describePricesError = (message: string): string | null => {
  const [code, detail] = message.split(":");
  switch (code) {
    case "PRICE_CHANGED_RECENTLY": return `This price changed in the last few days. One change a week: it can change again from ${detail ?? "next week"}.`;
    case "PRICE_STEP_TOO_BIG": return `That is more than ${detail ?? "10"}% from the price now (your step limit, Settings > Price guard limits).`;
    case "BELOW_PROFIT_FLOOR": return `That is below your profit floor over cost${detail ? ` (at least ₹${(Number(detail) / 100).toFixed(2)})` : ""}.`;
    case "STAPLE_NOT_SURGED": return "A staple is never raised for a surge.";
    case "PRICE_ABOVE_MRP": return "The price cannot be above the MRP.";
    case "NOT_ON_LIST": return "This item is no longer on the default list.";
    case "OTHER_PRICE_AREA": return "That suggestion is for another price area.";
    case "INVALID_TRANSITION": return "This suggestion was already decided.";
    case "AI_OFF": return "Switch on the feature first (AI features).";
    default: return null;
  }
};
