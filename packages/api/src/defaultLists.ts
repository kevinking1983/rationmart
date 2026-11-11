import type { Client } from "./client";

/**
 * Default lists: an active and a backup list for 10-minute dark stores, 2-day godowns and B2B shops.
 * Every dark store and godown follows its section's active list: changes to the list reach it at
 * once, until an admin's change at the store departs from the list (the store is then customised:
 * it reviews list changes one by one, or follows the list again). A new location starts from its
 * section's active list (a new shop gets the whole catalogue while its list is empty); shops never
 * follow, their owners keep their own list.
 */
export type DefaultListSection = "dark_store" | "godown" | "retailer";
export type DefaultListSlot = "active" | "backup";

export const DEFAULT_LIST_SECTION_LABEL: Record<DefaultListSection, string> = {
  dark_store: "10-minute (dark stores)",
  godown: "2-day (godowns)",
  retailer: "B2B (shops)",
};
export const DEFAULT_LIST_SLOT_LABEL: Record<DefaultListSlot, string> = { active: "Active", backup: "Backup" };

export interface DefaultListSummary {
  section: DefaultListSection;
  slot: DefaultListSlot;
  /** What last filled it ("Copied from the section's current listings", "Edited", ...). */
  note: string | null;
  updated_at: string;
  updated_by: string | null;
  products: number;
  offered: number;
  /** Active dark-store and godown lists: stores that follow it, and stores customised (null otherwise). */
  following: number | null;
  customised: number | null;
}

/** A dark store or godown against its section's active list (follows is null for a shop). */
export interface LocationFollowing {
  section: DefaultListSection;
  follows: boolean | null;
  list_products?: number;
  customised_at?: string | null;
  customised_by?: string | null;
  /** What made it customised, e.g. "Set its own price for Toor Dal 1 kg". */
  reason?: string | null;
  /** Changes on the default list since it was customised that it has not taken or kept. */
  new_changes?: number;
  /** Products where it differs from the list now. */
  differences?: number;
}

/** One change on the default list a customised store has not answered, with both sides. */
export interface ListChange {
  product_id: string;
  name: string;
  unit_label: string;
  mrp: number;
  ration_price: number;
  change: "add" | "remove" | "offer" | "stop" | "price" | "change";
  changed_at: string;
  changed_by: string | null;
  on_list: boolean;
  list_listed: boolean | null;
  /** Paise; null = RATION's price. */
  list_price: number | null;
  at_store: boolean;
  store_listed: boolean | null;
  store_waiting: boolean | null;
  store_price: number | null;
  quantity: number | null;
}

export interface DefaultListItem {
  product_id: string;
  /** Paise; null = RATION's price. */
  price_override: number | null;
  listed: boolean;
}

/** Where a list is copied from: the section's current listings, one location, another list, the whole catalogue, or nothing. */
export type DefaultListSource =
  | { source: "locations" }
  | { source: "location"; storeId: string }
  | { source: "list"; section: DefaultListSection; slot: DefaultListSlot }
  | { source: "catalogue" }
  | { source: "empty" };

export type DefaultListAction = "add" | "remove" | "offer" | "stop" | "price";

/** A location next to its section's active list: what fitting it would change. */
export interface LocationDefaultList {
  section: DefaultListSection;
  /** Products on the active list (active in the catalogue). */
  products: number;
  /** On the list, not at the location. */
  missing: number;
  /** At the location with another price or offered setting than the list's. */
  to_update: number;
  /** RATION products at the location that are not on the list. */
  not_on_list: number;
  not_on_list_offered: number;
  /** Of those, held by open orders (a replace keeps them, not offered). */
  not_on_list_held: number;
  /** Of those, with stock a replace writes off. */
  not_on_list_stock: number;
  /** A shop's own items: never changed by the list. */
  own_items: number;
}

/**
 * fit: add what is missing, take the list's price and offered setting, stop offering RATION
 * products not on the list. replace: the same, but RATION products not on the list are removed
 * (stock written off) except what open orders hold. Stock of list products stays either way.
 */
export type ApplyDefaultListMode = "fit" | "replace";
export interface ApplyDefaultListResult {
  added: number;
  updated: number;
  stopped: number;
  removed: number;
  kept_for_orders: number;
}

// 0069 is not in the generated database types yet: narrow untyped calls.
type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const rpc = (client: Client, fn: string, args?: Record<string, unknown>) => (client as unknown as { rpc: UntypedRpc }).rpc(fn, args);

const ok = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

export const createDefaultListsApi = (client: Client) => ({
  /** Admins: the six lists with their sizes. */
  lists: async (): Promise<DefaultListSummary[]> => (await ok(client.rpc("admin_default_lists"))) as unknown as DefaultListSummary[],

  /** Admins: one list's products, paged past the API's 1,000-row limit. */
  items: async (section: DefaultListSection, slot: DefaultListSlot): Promise<DefaultListItem[]> => {
    const out: DefaultListItem[] = [];
    for (let from = 0; ; from += 1000) {
      const data = await ok(client.from("default_list_items").select("product_id, price_override, listed").eq("section", section).eq("slot", slot).order("product_id").range(from, from + 999));
      out.push(...data);
      if (data.length < 1000) return out;
    }
  },

  /** Admins: replaces a list's products with a copy from the source. Returns the number of products. */
  replace: async (section: DefaultListSection, slot: DefaultListSlot, from: DefaultListSource): Promise<number> =>
    ok(client.rpc("admin_replace_default_list", {
      p_section: section,
      p_slot: slot,
      p_source: from.source,
      p_store_id: from.source === "location" ? from.storeId : undefined,
      p_from_section: from.source === "list" ? from.section : undefined,
      p_from_slot: from.source === "list" ? from.slot : undefined,
    })),

  /** Admins: one change for many products (price in paise, null = RATION's price; never above MRP). Sent in chunks. */
  update: async (section: DefaultListSection, slot: DefaultListSlot, productIds: string[], action: DefaultListAction, price?: number | null): Promise<{ changed: number; skipped: number }> => {
    const out = { changed: 0, skipped: 0 };
    for (let i = 0; i < productIds.length; i += 2000) {
      const r = (await ok(client.rpc("admin_update_default_list", { p_section: section, p_slot: slot, p_product_ids: productIds.slice(i, i + 2000), p_action: action, p_value: price ?? undefined }))) as unknown as { changed: number; skipped: number };
      out.changed += r.changed;
      out.skipped += r.skipped;
    }
    return out;
  },

  /** A location's console: its section's active list, and what fitting the location to it would change. */
  forLocation: async (storeId: string): Promise<LocationDefaultList> => (await ok(client.rpc("location_default_list", { p_store_id: storeId }))) as unknown as LocationDefaultList,

  /** Fits the location to its section's active list (see ApplyDefaultListMode). A dark store or godown then follows the list again. */
  applyToLocation: async (storeId: string, mode: ApplyDefaultListMode): Promise<ApplyDefaultListResult> =>
    (await ok(client.rpc("partner_apply_default_list", { p_store_id: storeId, p_mode: mode }))) as unknown as ApplyDefaultListResult,

  /** A dark store or godown: following its list, or customised with the list changes it has not taken. */
  following: async (storeId: string): Promise<LocationFollowing> => (await ok(rpc(client, "location_following", { p_store_id: storeId }))) as LocationFollowing,

  /** A customised store's list changes to review, newest first. */
  changes: async (storeId: string): Promise<ListChange[]> => (await ok(rpc(client, "location_list_changes", { p_store_id: storeId }))) as ListChange[],

  /** Take one list change at a customised store (take = the list's state of that product), or keep the store's own. */
  decide: async (storeId: string, productId: string, take: boolean): Promise<{ taken: boolean; left: number }> =>
    (await ok(rpc(client, "admin_decide_list_change", { p_store_id: storeId, p_product_id: productId, p_take: take }))) as { taken: boolean; left: number },

  /** Adds the active list's products the location does not have (the list's price and offered state, no stock). */
  fillLocation: async (storeId: string): Promise<number> => ok(client.rpc("partner_fill_default_list", { p_store_id: storeId })),
});
