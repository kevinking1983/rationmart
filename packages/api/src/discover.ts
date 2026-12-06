import type { SupabaseClient } from "@supabase/supabase-js";

import type { Product } from "./catalog";
import type { Client } from "./client";
import { listSectionOf } from "./explore";

/**
 * The data behind the home rows (0118, the customer redesign): every row is built from real orders,
 * prices and stock by fixed rules the owner sets in Console > Settings > Home rows (not AI, so no
 * AI label). Each row returns only products listed and in stock at the store, as product cards
 * (the apps' Product), and comes back empty when it has too few to fill a row: the screen then
 * leaves the row out ("never empty"). Customers only: without a login there is nothing to show.
 *
 * Without a location (explore from a default list, explore.ts) there is no store yet, so every
 * row is empty.
 */

/** Functions newer than the generated database types (0118). */
const raw = (client: Client) => client as unknown as SupabaseClient;

const ok = async <T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

/** A real store id, or null for a default list (no store: the rows are empty). */
const storeOf = (storeId: string | null | undefined): string | null => (storeId && !listSectionOf(storeId) ? storeId : null);

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

/** Which rows the owner has on, and how many items a row holds (Console > Settings > Home rows). */
export interface HomeRowSwitches {
  because: boolean;
  combos: boolean;
  trending: boolean;
  deals: boolean;
  fresh: boolean;
  brands: boolean;
  recent: boolean;
  top_up: boolean;
  row_items: number;
  row_min_items: number;
}

/** "Because you bought X": X (the customer's most recent notable purchase) and what goes with it here. */
export interface BecauseYouBought {
  product: { id: string; name: string; slug: string; unit_label: string; image: string | null };
  items: Product[];
}

/** People also bought (product page): how many orders here had both. */
export type AlsoBoughtItem = Product & { together_orders: number };

/** One item of a combo, at its usual quantity (the most common in the orders with the whole set). */
export type ComboItem = Product & { quantity: number };

/** "Combos people here buy together": at today's prices (no combo discount). */
export interface Combo {
  id: number;
  /** From the Console's combo names, matched by categories; else "Often bought together". */
  name: string;
  /** Orders here with the whole set (last 60 days). */
  orders: number;
  items: ComboItem[];
  /** Paise: each item's price times its quantity. */
  total: number;
  mrp_total: number;
}

/** "Trending near you": the reason in plain words ("3× more this week", "Morning favourite here"). */
export type TrendingItem = Product & { reason: string; morning: boolean; week_orders: number };

/** "Deals today": % off MRP, the saving in paise, and Lowest in 30 days only when the price history proves it. */
export type DealItem = Product & { off_pct: number; saving: number; lowest_in_30_days: boolean };

/**
 * "Packed today" / fresh: what the data backs. packed_for_order: a loose item weighed and packed by
 * the store for each order. arrived_on / arrived_today: when the batch sold first reached the store.
 * best_before: that batch's date. shelf_life: "2 days from packing". Packed items carry no packing
 * date, so only loose ones may say "packed for your order".
 */
export type FreshItem = Product & {
  packed_for_order: boolean;
  arrived_on: string | null;
  arrived_today: boolean;
  best_before: string | null;
  shelf_life: string | null;
};

/** "Brands you buy": the brand and two of its products in stock here. */
export interface BrandYouBuy {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  orders: number;
  products: Product[];
}

/** "Time to top up?": a usual item that is due, at the customer's usual quantity. */
export type TopUpItem = Product & { quantity: number };

// ---------------------------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------------------------

/** "Your savings" (paise), from the customer's delivered orders. combos: 0 while no combo discount exists. */
export interface CustomerSavings {
  period: "month" | "year";
  /** The first day counted (India date). */
  from: string;
  orders: number;
  on_mrp: number;
  coupons: number;
  combos: number;
  total: number;
}

/** The Account header. */
export interface AccountSummary {
  orders_this_year: number;
  saved_this_year: number;
  /** "Ordering with us since March". */
  first_order_at: string | null;
  /** The monthly list, when a ration plan is saved: its items, ready for the 1st of next month. */
  plan: { section: string; items: number; next_date: string } | null;
}

export type ProductRequestStatus = "open" | "added" | "declined";

export interface MyProductRequest {
  id: string;
  words: string;
  status: ProductRequestStatus;
  created_at: string;
  /** Set once added: "It's in". */
  product: { id: string; name: string; slug: string } | null;
}

export type OffersFrequency = "off" | "weekly" | "daily";

export interface NotificationPrefs {
  /** On unless switched off (the screen asks to confirm before switching off). */
  order_updates: boolean;
  offers: OffersFrequency;
  updated_at: string | null;
  /** leftovers build (0185): Business reminders (the b2b_ topics) on or off; until chosen, as Offers decides it. */
  business_messages?: boolean;
}

/** The one-tap rating card: the last delivered order still open for rating (14 days). */
export interface LastOrderToRate {
  order_id: string;
  order_number: string;
  delivered_at: string;
  /** "Delivered in 9 minutes" (10-minute orders only). */
  minutes: number | null;
  /** 1 to 5 once rated (Good: 5, Not great: 2). */
  rating: number | null;
  good: boolean | null;
}

// ---------------------------------------------------------------------------------------------
// Console
// ---------------------------------------------------------------------------------------------

export interface ComboName {
  id: number;
  name: string;
  category_slugs: string[];
  sort_order: number;
  active: boolean;
}

/** Console > Settings > Home rows. */
export interface HomeRowSettings {
  because_on: boolean;
  combos_on: boolean;
  trending_on: boolean;
  deals_on: boolean;
  fresh_on: boolean;
  brands_on: boolean;
  recent_on: boolean;
  top_up_on: boolean;
  pair_min_orders: number;
  combo_min_orders: number;
  trend_min_orders: number;
  trend_ratio: number;
  morning_share_pct: number;
  deal_min_pct: number;
  fresh_shelf_days: number;
  row_items: number;
  row_min_items: number;
  // home build (0148): the new places' switches, the numbers and word lists behind them, and the
  // packages' backstop.
  new_on: boolean;
  big_packs_on: boolean;
  regional_on: boolean;
  different_on: boolean;
  new_days: number;
  big_pack_min_g: number;
  big_pack_departments: string[];
  regional_words: string[];
  different_words: string[];
  festival_week_days: number;
  package_backstop_minutes: number;
  refreshed_at: string | null;
  updated_at: string;
  updated_by: string | null;
  counts: { pairs: number; combos: number; trending: number };
  combo_names: ComboName[];
}

export type HomeRowSettingsPatch = Partial<Omit<HomeRowSettings, "refreshed_at" | "updated_at" | "updated_by" | "counts" | "combo_names">>;

export interface ProductRequestGroup {
  /** The words in lower case with single spaces: one group. */
  key: string;
  /** The way it was most often written. */
  words: string;
  requests: number;
  customers: number;
  stores: string[];
  first_at: string;
  last_at: string;
  product: { id: string; name: string; unit_label: string } | null;
  decided_at: string | null;
}

export interface ProductRequestsView {
  groups: ProductRequestGroup[];
  /** Words asked most across open requests (demand). */
  words: { word: string; requests: number }[];
  open: number;
}

/** The customer's rating of an order (one tap or stars) and of its delivery, for the order page. */
export interface OrderFeedback {
  order: { rating: number; note: string | null; at: string } | null;
  delivery: { stars: number; tags: string[]; at: string } | null;
}

export const PRODUCT_REQUEST_STATUS_LABEL: Record<ProductRequestStatus, string> = { open: "Open", added: "Added", declined: "Declined" };

/** The trending row's title: the store's area when known ("Trending in Madhapur"); the reasons come from the database. */
export const trendingTitle = (area: string | null | undefined): string => (area?.trim() ? `Trending in ${area.trim()}` : "Trending near you");

/** "Good" or "Not great" from a rating (the one-tap card shows what was chosen). */
export const ratingChoice = (rating: number | null | undefined): "good" | "not_great" | null =>
  rating == null ? null : rating >= 4 ? "good" : "not_great";

export const createDiscoverApi = (client: Client) => {
  const rpc = <T>(fn: string, args?: Record<string, unknown>) => ok<T>(raw(client).rpc(fn, args));
  /** A row for a store: empty without one (default list) or when the server returns nothing. */
  const row = async <T>(fn: string, storeId: string | null | undefined, args: Record<string, unknown> = {}): Promise<T[]> => {
    const store = storeOf(storeId);
    if (!store) return [];
    return (await rpc<T[] | null>(fn, { p_store_id: store, ...args })) ?? [];
  };
  return {
    switches: () => rpc<HomeRowSwitches>("home_row_switches"),

    becauseYouBought: async (storeId: string | null | undefined): Promise<BecauseYouBought | null> => {
      const store = storeOf(storeId);
      return store ? ((await rpc<BecauseYouBought | null>("because_you_bought", { p_store_id: store })) ?? null) : null;
    },
    peopleAlsoBought: (storeId: string | null | undefined, productId: string, limit?: number) =>
      row<AlsoBoughtItem>("people_also_bought", storeId, { p_product_id: productId, p_limit: limit ?? null }),
    combos: (storeId: string | null | undefined, limit?: number) => row<Combo>("combos", storeId, { p_limit: limit ?? null }),
    trending: (storeId: string | null | undefined, limit?: number) => row<TrendingItem>("trending", storeId, { p_limit: limit ?? null }),
    deals: (storeId: string | null | undefined, limit?: number) => row<DealItem>("deals_today", storeId, { p_limit: limit ?? null }),
    fresh: (storeId: string | null | undefined, limit?: number) => row<FreshItem>("fresh_today", storeId, { p_limit: limit ?? null }),
    brands: (storeId: string | null | undefined, limit?: number) => row<BrandYouBuy>("brands_you_buy", storeId, { p_limit: limit ?? null }),
    topUp: (storeId: string | null | undefined, limit?: number) => row<TopUpItem>("top_up_suggestions", storeId, { p_limit: limit ?? 6 }),

    recentlyViewed: (storeId: string | null | undefined, limit?: number) => row<Product>("recently_viewed", storeId, { p_limit: limit ?? null }),
    /** A product page was opened (false: not kept, e.g. the row is off). */
    recordView: (slug: string) => rpc<boolean>("record_product_view", { p_slug: slug }),
    clearViews: () => rpc<number>("clear_product_views"),

    /** "Request a product": the customer's words; the same words still open are not asked twice. */
    requestProduct: (words: string, storeId?: string | null) => rpc<string>("request_product", { p_words: words, p_store_id: storeOf(storeId) }),
    myRequests: async (): Promise<MyProductRequest[]> => (await rpc<MyProductRequest[] | null>("my_product_requests")) ?? [],

    savings: (period: "month" | "year" = "month") => rpc<CustomerSavings>("customer_savings", { p_period: period }),
    summary: () => rpc<AccountSummary>("customer_summary"),

    notifications: {
      get: () => rpc<NotificationPrefs>("notification_prefs_get"),
      /** Leave a field out to keep it. */
      set: (p: { order_updates?: boolean; offers?: OffersFrequency }) =>
        rpc<NotificationPrefs>("notification_prefs_set", { p_order_updates: p.order_updates ?? null, p_offers: p.offers ?? null }),
      /** leftovers build (0185): Business messages on or off. */
      setBusiness: (on: boolean) => rpc<NotificationPrefs>("notification_business_set", { p_on: on }),
    },

    lastOrderToRate: async (): Promise<LastOrderToRate | null> => (await rpc<LastOrderToRate | null>("last_order_to_rate")) ?? null,
    /** Good: 5 stars; Not great: 2 (the same rating as the order page's stars). */
    rateLastOrder: (good: boolean, note?: string | null) => rpc<LastOrderToRate>("rate_last_order", { p_good: good, p_note: note ?? null }),

    admin: {
      settings: () => rpc<HomeRowSettings>("admin_home_row_settings"),
      setSettings: (patch: HomeRowSettingsPatch) => rpc<HomeRowSettings>("admin_set_home_row_settings", { p_patch: patch }),
      /** Rebuild bought-together, combos and trending now (they also refresh nightly). */
      refresh: () => rpc<{ pairs: number; combos: number; trending: number }>("admin_refresh_discover"),
      saveComboName: (c: { id: number | null; name: string; category_slugs: string[]; sort_order: number; active: boolean }) =>
        rpc<HomeRowSettings>("admin_save_combo_name", { p_id: c.id, p_name: c.name, p_category_slugs: c.category_slugs, p_sort_order: c.sort_order, p_active: c.active }),
      removeComboName: (id: number) => rpc<HomeRowSettings>("admin_remove_combo_name", { p_id: id }),
      requests: (status: ProductRequestStatus = "open") => rpc<ProductRequestsView>("admin_product_requests", { p_status: status }),
      /** Marks a group added (with the product: each customer is told "It's in"), declined, or open again. */
      markRequests: (key: string, status: ProductRequestStatus, productId?: string | null) =>
        rpc<number>("admin_mark_product_requests", { p_key: key, p_status: status, p_product_id: productId ?? null }),
      orderFeedback: (orderId: string) => rpc<OrderFeedback>("admin_order_feedback", { p_order_id: orderId }),
    },
  };
};

export type DiscoverApi = ReturnType<typeof createDiscoverApi>;
