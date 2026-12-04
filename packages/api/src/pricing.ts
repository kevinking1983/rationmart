// Console > Pricing and margins, the delivery-fee model and true profit per order (pricing build,
// 0141; the owner's review points 3 and 14). Fixed values the team sets (allowed automation, not AI).
//
// Customers: feeRules gives each store's fees and minimum (pricing_fee_rules) for the cart; the
// server works the same numbers out again when the order is placed (place_order), so it stays the
// source of truth.
//
// Admins: margins() reads every value in its section with its store overrides and its "to review"
// mark; setValue / clearOverride / markReviewed change them (each change in the settings log).
//
// "Use this value" (the What-if page, reports build): call useThisValue ONLY after the admin said
// yes in the Console's confirmation box. Its `confirmed: true` argument is there so a caller cannot
// skip the box by accident; the change is made as the admin who confirmed, logged in the settings
// log with "from: What-if page", and the value keeps its "to review" mark. To send the admin to
// Pricing and margins with the values to look at first (the page's What-if banner, "Use these
// values…"), link to pricingProposalHref(values) instead.
import { formatInr } from "@ration/shared";
import type { FeeRules } from "@ration/shared";

import type { Client } from "./client";
import { errorMessage } from "./errors";

export type PricingSection = "ten_min" | "two_day" | "b2b" | "morning" | "shared";
export type PricingUnit = "paise" | "pct" | "m" | "count";

/** Every value in Pricing and margins (pricing_keys). Rider pay is the same value as Riders > Delivery rules. */
export type PricingKey =
  | "ten_min.min_order" | "ten_min.small_cart_fee" | "ten_min.small_cart_below" | "ten_min.delivery_fee" | "ten_min.free_delivery_from"
  | "two_day.min_order" | "two_day.small_cart_fee" | "two_day.small_cart_below" | "two_day.delivery_fee" | "two_day.free_delivery_from"
  | "two_day.van_min_order" | "two_day.van_nearby_m"
  | "b2b.min_order" | "b2b.delivery_fee" | "b2b.free_delivery_from"
  | "morning.stop_cost" | "morning.margin_pct" | "morning.free_from_deliveries" | "morning.break_even_override"
  | "shared.bag_fee" | "shared.bag_cost"
  | "shared.rider_own_per_drop" | "shared.rider_own_per_km" | "shared.rider_own_minimum"
  | "shared.rider_company_per_drop" | "shared.rider_company_per_km" | "shared.rider_company_minimum";

export const PRICING_SECTIONS: { key: PricingSection; title: string; sub: string }[] = [
  { key: "ten_min", title: "10-minute", sub: "Dark stores: the minimum order, the small cart fee and delivery." },
  { key: "two_day", title: "2-day", sub: "Godowns: the minimum order (lower in a slot where a van already passes nearby) and delivery." },
  { key: "b2b", title: "B2B", sub: "Our own deliveries to shops. A shop that delivers itself keeps its own minimum and fee." },
  { key: "morning", title: "Morning deliveries", sub: "The values the morning delivery fee is worked out from." },
  { key: "shared", title: "Shared values", sub: "Carry bags and rider pay, for every section." },
];

export interface PricingOverride {
  store_id: string;
  store_name: string;
  store_code: string;
  value: number | null;
  to_review: boolean;
  source: "migration" | "console" | "what_if";
  updated_at: string;
  updated_by_name: string | null;
}

export interface PricingValue {
  key: PricingKey;
  section: PricingSection;
  label: string;
  hint: string | null;
  unit: PricingUnit;
  min_value: number;
  max_value: number;
  nullable: boolean;
  store_override: boolean;
  /** Rider pay: the value of Riders > Delivery rules (one source). */
  linked: boolean;
  /** The city-wide value in force (paise, %, metres or a count); null: not set. */
  value: number | null;
  to_review: boolean;
  source: "migration" | "console" | "what_if" | null;
  updated_at: string | null;
  updated_by_name: string | null;
  overrides: PricingOverride[];
}

export interface PricingStore {
  id: string;
  name: string;
  code: string;
  kind: "dark_store" | "godown" | "retailer";
  delivery_mode: "ration" | "self";
  /** The sections this store can hold overrides for. */
  sections: PricingSection[];
}

export interface PricingMargins {
  values: PricingValue[];
  stores: PricingStore[];
}

/** One order's true profit (core.order_true_profit): money in paise. */
export interface OrderProfit {
  order_id: string;
  order_number: string;
  store_id: string;
  channel: string;
  status: string;
  placed_at: string;
  delivered_at: string | null;
  /** Items sold. */
  items: number;
  /** Delivery fee and small cart fee charged (an old order's handling fee too). */
  fees: number;
  bag_charge: number;
  discount: number;
  tip: number;
  total: number;
  item_cost: number;
  /** money build (0161): GST inside the sale (items and fees) and inside the item costs (claimed back).
   *  True profit leaves out sale_gst - cost_gst: that is the GST paid to the government. */
  sale_gst: number;
  cost_gst: number;
  /** Every line had a cost when it was sold. */
  cost_known: boolean;
  drop_pay: number;
  /** This order's part of the km pay (a shared trip split by distance). */
  km_pay: number;
  minimum_top_up: number;
  delivery_cost: number;
  shared_trip: boolean;
  trip_orders: number;
  bag_cost: number;
  profit: number;
}

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

/** "₹30", "₹1,500", "25%", "1000 m", "30", "Not set". */
export const formatPricingValue = (unit: PricingUnit, value: number | null | undefined): string => {
  if (value === null || value === undefined) return "Not set";
  if (unit === "paise") return formatInr(value);
  if (unit === "pct") return `${value}%`;
  if (unit === "m") return `${value} m`;
  return String(value);
};

/** What the admin types (rupees for money) as the stored number (paise), or null when it is not a number. */
export const parsePricingInput = (unit: PricingUnit, text: string): number | null => {
  const t = text.trim().replace(/[₹,%\s]/g, "").replace(/m$/, "");
  if (!t || !/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return unit === "paise" ? Math.round(n * 100) : unit === "pct" ? n : Math.round(n);
};

/** The value as the admin types it: rupees for money. */
export const pricingInputText = (unit: PricingUnit, value: number | null): string =>
  value === null ? "" : unit === "paise" ? String(value / 100) : String(value);

/** A store's value: its override, else the city-wide one. */
export const pricingValueFor = (v: Pick<PricingValue, "value" | "overrides">, storeId?: string | null): number | null =>
  (storeId ? v.overrides.find((o) => o.store_id === storeId)?.value : undefined) ?? v.value;

export interface PricingProposal {
  key: PricingKey;
  value: number;
  storeId?: string | null;
}

/**
 * A link to Pricing and margins with values to look at first (the page's What-if banner, "Use these
 * values…" opens the confirmation box). Values in their stored unit (paise for money).
 */
export const pricingProposalHref = (values: PricingProposal[], from = "what_if"): string => {
  const q = new URLSearchParams();
  q.set("from", from);
  for (const v of values) q.append("set", `${v.key}=${v.value}${v.storeId ? `@${v.storeId}` : ""}`);
  return `/pricing?${q.toString()}`;
};

/** The values a pricingProposalHref link carries (anything unreadable is left out). */
export const parsePricingProposal = (params: URLSearchParams): PricingProposal[] =>
  params.getAll("set").flatMap((s) => {
    const m = s.match(/^([a-z0-9_]+\.[a-z0-9_]+)=(\d+(?:\.\d+)?)(?:@([0-9a-f-]{36}))?$/);
    return m ? [{ key: m[1] as PricingKey, value: Number(m[2]), storeId: m[3] ?? null }] : [];
  });

export const describePricingError = (e: unknown): string => {
  const m = errorMessage(e);
  if (m.startsWith("FORBIDDEN")) return "Only admins can change Pricing and margins.";
  if (m.startsWith("BAD_VALUE")) return "That value is outside what this setting allows.";
  if (m.startsWith("NOT_FOR_STORE")) return "This value cannot be set for that store.";
  if (m.startsWith("UNKNOWN_VALUE")) return "That value does not exist.";
  if (m.startsWith("NOT_FOUND")) return "That store has no override for this value.";
  if (m.startsWith("STORE_NOT_FOUND")) return "That store does not exist.";
  return "Could not save. Check your internet connection and try again.";
};

const ok = async <T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

/** A rules answer as the cart uses it (numbers, van slots as strings). */
const toRules = (r: Record<string, unknown>): FeeRules => ({
  store_id: String(r.store_id),
  section: r.section as FeeRules["section"],
  min_order: Number(r.min_order ?? 0),
  small_cart_fee: Number(r.small_cart_fee ?? 0),
  small_cart_below: Number(r.small_cart_below ?? 0),
  delivery_fee: Number(r.delivery_fee ?? 0),
  free_delivery_from: Number(r.free_delivery_from ?? 0),
  bag_fee: Number(r.bag_fee ?? 0),
  van_min_order: r.van_min_order === null || r.van_min_order === undefined ? null : Number(r.van_min_order),
  van_slots: Array.isArray(r.van_slots) ? (r.van_slots as unknown[]).map(String) : [],
  self_delivery: r.self_delivery === true,
});

export const createPricingApi = (client: Client) => {
  const rpc = (client as unknown as { rpc: Rpc }).rpc.bind(client);
  return {
    /** Customers (no login needed): each store's fees and minimum; with the customer's address, the van-nearby 2-day slots. */
    feeRules: async (storeIds: string[], addressId?: string | null): Promise<FeeRules[]> =>
      ((await ok<Record<string, unknown>[]>(rpc("pricing_fee_rules", { p_store_ids: storeIds, p_address_id: addressId ?? null }))) ?? []).map(toRules),
    /** One store's rules, or null. */
    forStore: async (storeId: string, addressId?: string | null): Promise<FeeRules | null> => {
      const rows = ((await ok<Record<string, unknown>[]>(rpc("pricing_fee_rules", { p_store_ids: [storeId], p_address_id: addressId ?? null }))) ?? []).map(toRules);
      return rows[0] ?? null;
    },
    /** Admins: every value, its overrides and the stores that can hold them. */
    margins: async (): Promise<PricingMargins> => ok<PricingMargins>(rpc("admin_pricing_margins")),
    /** Admins: set a value (city-wide, or a store's override); the "to review" mark stays unless reviewed is given. */
    setValue: async (a: { key: PricingKey; value: number | null; storeId?: string | null; reviewed?: boolean | null }): Promise<PricingValue> =>
      ok<PricingValue>(rpc("admin_set_pricing_value", { p_key: a.key, p_value: a.value, p_store_id: a.storeId ?? null, p_source: "console", p_reviewed: a.reviewed ?? null })),
    /**
     * "Use this value" from the What-if page: sets each value after the admin confirmed in the
     * Console's confirmation box (pass confirmed: true only from that box's yes). Each change is
     * logged under the admin with "from: What-if page"; the values keep their "to review" mark.
     */
    useThisValue: async (a: { values: PricingProposal[]; confirmed: true }): Promise<PricingValue[]> => {
      if (a.confirmed !== true) throw new Error("NOT_CONFIRMED");
      const out: PricingValue[] = [];
      for (const v of a.values) {
        out.push(await ok<PricingValue>(rpc("admin_set_pricing_value", { p_key: v.key, p_value: v.value, p_store_id: v.storeId ?? null, p_source: "what_if", p_reviewed: null })));
      }
      return out;
    },
    /** Admins: a store goes back to the city-wide value. */
    clearOverride: async (key: PricingKey, storeId: string): Promise<PricingValue> =>
      ok<PricingValue>(rpc("admin_clear_pricing_override", { p_key: key, p_store_id: storeId })),
    /** The owner's price review: mark a value reviewed (or back to "to review"). */
    markReviewed: async (key: PricingKey, storeId: string | null, reviewed: boolean): Promise<PricingValue> =>
      ok<PricingValue>(rpc("admin_mark_pricing_reviewed", { p_key: key, p_store_id: storeId, p_reviewed: reviewed })),
    /** Admins: one order's true profit (the order page's "Money on this order"). */
    orderProfit: async (orderId: string): Promise<OrderProfit | null> => ok<OrderProfit | null>(rpc("admin_order_profit", { p_order_id: orderId })),
  };
};
