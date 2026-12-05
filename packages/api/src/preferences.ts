import type { Client } from "./client";
import { sessionUserId } from "./client";

export type SubstitutionMode = "call_me" | "replace_similar" | "remove";

export interface CustomerPreferences {
  substitution_mode: SubstitutionMode;
  /** How much more a replacement may cost, in percent. */
  max_price_increase_pct: number;
  same_brand_only: boolean;
  /** Suggestions from the customer's own orders (usual items, monthly plan). Off: only general ones. */
  personal_suggestions?: boolean;
  /** Money back for items not delivered (short picks, cheaper replacements) on prepaid orders. */
  refund_to?: "original" | "wallet";
  /** When the customer last chose where refunds go (0114; set by the database, never saved from here). */
  refund_to_set_at?: string | null;
  /** veg build (0180): "My home is vegetarian": non-veg moved to the bottom, or hidden completely. */
  veg_home?: VegHome;
}

/** veg build (0180, point 136): the Vegetarian home choice (off: not chosen). */
export type VegHome = "off" | "bottom" | "hide";

/** The same words in the app and on the website (What RationMart remembers). */
export const VEG_HOME_TITLE = "My home is vegetarian";
export const VEG_HOME_TEXT = "For Home, categories, search, suggestions, reminders and your smart monthly list.";
/** The question once it is on, and its two answers (short: they sit side by side in the app). */
export const VEG_HOME_CHOICE = "Non-veg items";
export const VEG_HOME_LABEL: Record<Exclude<VegHome, "off">, string> = {
  bottom: "At the bottom",
  hide: "Hide completely",
};
export const VEG_HOME_NOTE = "Items without a veg mark count as non-veg, except things that aren't food (soap, cleaners, kitchenware).";
/** A category or search with items hidden by the choice. */
export const vegHiddenLine = (n: number): string =>
  `${n} non-veg ${n === 1 ? "item" : "items"} hidden. Your home is set to vegetarian in What RationMart remembers.`;

export const DEFAULT_PREFERENCES: CustomerPreferences = { substitution_mode: "call_me", max_price_increase_pct: 10, same_brand_only: false, personal_suggestions: true, refund_to: "original", veg_home: "off" };

export const REFUND_TO_LABEL: Record<"original" | "wallet", string> = {
  original: "Back to how I paid",
  wallet: "Use my wallet by default (instant)",
};

/**
 * checkout build (0176, next-level review point 135): the "If something runs out while packing" choice
 * is gone; the store always calls. The same words in the app and on the website (What RationMart
 * remembers). SUBSTITUTION_LABEL stays for older orders' copies.
 */
export const RUNS_OUT_TITLE = "If an item runs out while packing";
export const RUNS_OUT_TEXT =
  "The store calls you first: a replacement or your money back, as you choose on the call. If you don't answer, the item is left out and you don't pay for it.";

export const SUBSTITUTION_LABEL: Record<SubstitutionMode, string> = {
  call_me: "Call me first",
  replace_similar: "Replace it with a similar item",
  remove: "Remove it from my order",
};

/** What RATION keeps about a customer's shopping, as they see it. */
export interface CustomerMemory {
  preferences: (CustomerPreferences & { updated_at: string }) | null;
  never_substitute: { product_id: string; name: string; unit_label: string }[];
  /** "Suggest onions every time I add tomatoes": saved by the customer in the assistant. */
  pairings?: Pairing[];
  /** "Tell me when it is back": items the customer asked to be told about. */
  stock_alerts?: StockAlert[];
  history: {
    searches: number;
    views: number;
    cart_changes: number;
    recent_searches: string[];
    since: string | null;
    /** Products "Recently viewed" on Home remembers (the latest 50; discover build, 0118). */
    recently_viewed?: number;
  };
}

export interface Pairing {
  product_id: string;
  name: string;
  unit_label: string;
  suggest_id: string;
  suggest_name: string;
  suggest_unit_label: string;
}

/** An item the customer asked to be told about when it is back at a location. */
export interface StockAlert {
  store_id: string;
  store_name: string;
  product_id: string;
  name: string;
  unit_label: string;
  created_at: string;
  /** When it came back (the customer was told once). */
  back_at: string | null;
  /** It can be ordered there now. */
  back: boolean;
}

/** An item to offer after adding (the customer's own pairing, a team link, or often bought together). Fixed rules, not AI. */
export interface RelatedItem {
  product_id: string;
  for_product_id: string | null;
  kind: "mine" | "goes_with" | "together";
  reason: string;
}

export interface ProductLinkCandidate {
  product_id: string;
  item_code: string | null;
  name: string;
  unit_label: string;
  price: number;
  same_brand: boolean;
  similarity: number;
  /** Kinds already linked. */
  linked: ("pack_size" | "equivalent" | "complement")[];
}

export interface SubstitutionOption {
  product_id: string;
  item_code: string | null;
  name: string;
  unit_label: string;
  unit_price: number;
  available: number;
  /** similar: same category and a word of the name in common, not linked (0058). */
  kind: "pack_size" | "equivalent" | "similar";
  /** A linked item (another pack size or brand); since 0176 every one needs the customer's yes on the call. */
  allowed: boolean;
  why: string | null;
}

const ok = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

/** Customers: their substitution choice, items never to replace, and what RATION remembers. */
export const createPreferencesApi = (client: Client) => ({
  get: async (): Promise<CustomerPreferences> => {
    const uid = await sessionUserId(client);
    if (!uid) return DEFAULT_PREFERENCES;
    // refund_to (0070) is not in the generated types yet.
    const data = await ok(client.from("customer_preferences").select("*").eq("user_id", uid).maybeSingle());
    const row = data as unknown as (CustomerPreferences & { user_id?: string; updated_at?: string }) | null;
    if (!row) return DEFAULT_PREFERENCES;
    return {
      substitution_mode: row.substitution_mode,
      max_price_increase_pct: row.max_price_increase_pct,
      same_brand_only: row.same_brand_only,
      personal_suggestions: row.personal_suggestions,
      refund_to: row.refund_to ?? "original",
      refund_to_set_at: row.refund_to_set_at ?? null,
      veg_home: row.veg_home ?? "off",
    };
  },
  save: async (prefs: CustomerPreferences): Promise<void> => {
    const uid = await sessionUserId(client);
    if (!uid) throw new Error("Log in first");
    // The time of the refund choice is the database's (0114 trigger); never sent.
    const { refund_to_set_at: _at, ...rest } = prefs;
    void _at;
    await ok(client.from("customer_preferences").upsert({ user_id: uid, ...rest } as never));
  },
  neverSubstitute: async (productId: string): Promise<boolean> => {
    const uid = await sessionUserId(client);
    if (!uid) return false;
    return !!(await ok(client.from("customer_product_prefs").select("product_id").eq("user_id", uid).eq("product_id", productId).maybeSingle()));
  },
  setNeverSubstitute: async (productId: string, on: boolean): Promise<void> => {
    const uid = await sessionUserId(client);
    if (!uid) throw new Error("Log in first");
    if (on) await ok(client.from("customer_product_prefs").upsert({ user_id: uid, product_id: productId, never_substitute: true }));
    else await ok(client.from("customer_product_prefs").delete().eq("user_id", uid).eq("product_id", productId));
  },
  memory: async (): Promise<CustomerMemory> => (await ok(client.rpc("customer_memory"))) as unknown as CustomerMemory,
  clearHistory: async (): Promise<number> => (await ok(client.rpc("customer_clear_shopping_history"))) as number,
  forget: async (): Promise<void> => {
    await ok(client.rpc("customer_forget_preferences"));
  },
  /** The customer's own "suggest X when I add Y" (only ever saved when they say yes). */
  setPairing: async (productId: string, suggestId: string, on: boolean): Promise<void> => {
    await ok(client.rpc("customer_set_pairing", { p_product_id: productId, p_suggest_id: suggestId, p_on: on }));
  },
  /** Items to offer after adding these, in stock at the location, each with its reason. */
  /** "Tell me when it is back" (only on the customer's yes), or remove it. */
  stockAlert: async (storeId: string, productId: string, on = true): Promise<void> => {
    await ok(client.rpc("customer_stock_alert", { p_store_id: storeId, p_product_id: productId, p_on: on }));
  },
  stockAlerts: async (): Promise<StockAlert[]> => ((await ok(client.rpc("customer_stock_alerts"))) ?? []) as unknown as StockAlert[],
  related: async (storeId: string, productIds: string[], limit = 3): Promise<RelatedItem[]> =>
    ((await ok(client.rpc("assistant_related", { p_store_id: storeId, p_product_ids: productIds.slice(0, 10), p_limit: limit }))) ?? []) as unknown as RelatedItem[],
});

/** veg build (0180): Settings > Vegetarian home (admins). */
export interface VegHomeSettings {
  /** Shelves without food: their unmarked items are not non-veg (soap, cleaners, kitchenware). */
  no_food: { slug: string; name: string | null; found: boolean }[];
  updated_at: string;
  /** Active catalogue products, those without a veg mark, those of them counted as non-veg, and those marked non-veg. */
  products: number;
  no_mark: number;
  no_mark_food: number;
  non_veg: number;
  /** Customers who chose each way (counts only). */
  customers: { bottom: number; hide: number };
}

// The two functions are newer than the generated database types.
type VegRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const vegCall = <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> =>
  ok((client as unknown as { rpc: VegRpc }).rpc(fn, args)) as Promise<T>;

export const createVegHomeAdminApi = (client: Client) => ({
  settings: () => vegCall<VegHomeSettings>(client, "admin_veg_home_settings"),
  save: (noFoodSlugs: string[]) => vegCall<VegHomeSettings>(client, "admin_set_veg_home_settings", { p_no_food_slugs: noFoodSlugs }),
});

/** Staff and admins: product links and substitutions within the customer's choice. */
/** What the customer said on the call (0176). */
export type PackingCallOutcome = "replaced" | "refunded" | "no_answer";

export const createSubstitutionsApi = (client: Client) => ({
  links: async (productId: string): Promise<{ related_id: string; kind: "pack_size" | "equivalent" | "complement"; products: { name: string; unit_label: string; item_code: string | null } | null }[]> =>
    (await ok(client.from("product_links").select("related_id, kind, products!product_links_related_id_fkey(name, unit_label, item_code)").eq("product_id", productId))) as unknown as { related_id: string; kind: "pack_size" | "equivalent" | "complement"; products: { name: string; unit_label: string; item_code: string | null } | null }[],
  candidates: async (productId: string): Promise<ProductLinkCandidate[]> => ((await ok(client.rpc("admin_link_candidates", { p_product_id: productId }))) ?? []) as unknown as ProductLinkCandidate[],
  link: (productId: string, relatedId: string, kind: "pack_size" | "equivalent" | "complement", remove = false) =>
    ok(client.rpc("admin_link_products", { p_product_id: productId, p_related_id: relatedId, p_kind: kind, p_remove: remove })),
  options: async (orderItemId: string): Promise<SubstitutionOption[]> => ((await ok(client.rpc("substitution_options", { p_order_item_id: orderItemId }))) ?? []) as unknown as SubstitutionOption[],
  substitute: (orderItemId: string, productId: string, agreedByCall = false) =>
    ok(client.rpc("staff_substitute_item", { p_order_item_id: orderItemId, p_substitute_product_id: productId, p_agreed_by_call: agreedByCall })),
  /**
   * checkout build (0176, point 135): what the customer said on the call about a line found out of
   * stock while packing: replaced with productId, refunded, or no answer (left out and refunded).
   * Flags the item for a recount; logged under the person recording it.
   */
  outOfStock: async (orderItemId: string, outcome: PackingCallOutcome, productId?: string): Promise<{ refunded: number; total: number }> => {
    const { data, error } = await (client as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> })
      .rpc("staff_packing_out_of_stock", { p_order_item_id: orderItemId, p_outcome: outcome, p_replacement_product_id: productId ?? null });
    if (error) throw error;
    return data as { refunded: number; total: number };
  },
  /** Fewer units found than ordered (0: none). A prepaid order gets the difference back at once. */
  shortPick: async (orderItemId: string, found: number): Promise<{ total: number; refunded: number }> => {
    const { data, error } = await (client as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> })
      .rpc("staff_short_pick", { p_order_item_id: orderItemId, p_found: found });
    if (error) throw error;
    return data as { total: number; refunded: number };
  },
});
