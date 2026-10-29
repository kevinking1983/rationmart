import type { Client } from "./client";

/**
 * Default lists: the starting listing for each section, an active and a backup list for 10-minute
 * dark stores, 2-day godowns and B2B shops. A new location starts from its section's active list
 * (the whole catalogue while it is empty); any location can add what it is missing later.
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

  /** A location's console: its section's active list size and how many of those products it does not have. */
  forLocation: async (storeId: string): Promise<{ section: DefaultListSection; products: number; missing: number }> =>
    (await ok(client.rpc("location_default_list", { p_store_id: storeId }))) as unknown as { section: DefaultListSection; products: number; missing: number },

  /** Adds the active list's products the location does not have (the list's price and offered state, no stock). */
  fillLocation: async (storeId: string): Promise<number> => ok(client.rpc("partner_fill_default_list", { p_store_id: storeId })),
});
