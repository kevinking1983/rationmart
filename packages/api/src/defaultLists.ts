import type { SupabaseClient } from "@supabase/supabase-js";

import type { Client } from "./client";

/**
 * Default lists: an active and a backup list for 10-minute dark stores, 2-day godowns and B2B shops.
 * Every dark store and godown follows its section's active list: changes to the list reach it at
 * once, until an admin's change at the store departs from the list (the store is then customised:
 * it reviews list changes one by one, or follows the list again). A new location starts from its
 * section's active list (a new shop gets the whole catalogue while its list is empty); shops never
 * follow, their owners keep their own list.
 *
 * Batches (0103): every product on a backup list belongs to one numbered batch ("Batch 2 · no photo ·
 * 25 Nov 2026"). Products are parked off the active list into a new batch and moved back by product
 * or by batch; "Restore from the backup list" makes the active list a copy of one batch. No photo, no
 * active list: a product without a photo is put on the backup list instead, and cannot move back.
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
  /** Products on the list without a photo (none on an active list once parked). */
  no_photo: number;
  /** Products on the list with a photo but a required detail missing (0109: "Park products with details missing"). */
  details_missing?: number;
  /** Backup lists: how many batches hold products (null for an active list). */
  batches: number | null;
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
  /** Backup lists: the batch the product is in (null on an active list). */
  batch: number | null;
}

/** A batch on a section's backup list. */
export interface DefaultListBatch {
  number: number;
  /** "Batch 2 · no photo · 25 Nov 2026". */
  label: string;
  created_at: string;
  created_by: string | null;
  products: number;
  /** Of those, without a photo (they cannot move back to the active list). */
  no_photo: number;
  /** Of those, with a photo but a required detail missing (0109): from a "details missing" batch they stay until complete. */
  details_missing?: number;
}

/** A "details missing" batch (0109): only its products with complete details move back to active. */
export const isDetailsMissingBatch = (label: string): boolean => / · details missing · /.test(label);

/** Adding to a list; no_photo: products without a photo put on the backup list (in no_photo_batch) instead of the active list. */
export interface DefaultListUpdateResult {
  changed: number;
  skipped: number;
  no_photo: number;
  no_photo_batch: number | null;
}

/** A product has a photo (at least one non-empty image), as the database's rule counts it. */
export const hasPhoto = (images: readonly string[] | null | undefined): boolean => (images ?? []).some((x) => x.trim() !== "");

/** Messages for the batch actions' errors (null: not one of theirs). */
export const describeDefaultListError = (message: string): string | null =>
  ({
    NO_PHOTOS: "No product in that batch has a photo yet, so there is nothing to restore. Add photos first.",
    TOO_MANY: "Too many products at once. Narrow the selection and try again.",
  })[message] ?? null;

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

// backuplines build (0129): the Backup lines tab -------------------------------------------------

/** The five backup lines, by what a product still needs (0129; their names and plain words: the Console's lib/backup-lines.ts). */
export type BackupLine = 1 | 2 | 3 | 4 | 5;

/** What a backup product still lacks, as the database names it (0129). */
export type BackupMissing =
  | "description" | "manufacturer" | "address" | "customer_care" | "country_of_origin" | "best_before"
  | "net_quantity" | "mrp" | "price" | "licence_check" | "banned_word" | "medicine_otc" | "inactive";

export type PhotoVerdict = "fit" | "not_fit" | "not_judged";
/** Where a verdict came from: the photo sort (an AI's reading), a "not fit" batch label, or a person. */
export type PhotoVerdictSource = "photo_sort" | "batch_label" | "person";

/** One product on a section's backup list, in its line and batch (admin_backup_lines, 0129). */
export interface BackupLineProduct {
  product_id: string;
  line: BackupLine;
  batch: number;
  batch_label: string;
  batch_at: string;
  name: string;
  size: string;
  brand: string | null;
  category: string | null;
  item_code: string | null;
  /** The first photo (null: none). */
  photo: string | null;
  /** On the photo it has now; null without a photo. */
  photo_verdict: PhotoVerdict | null;
  photo_reason: string | null;
  photo_source: PhotoVerdictSource | null;
  /** Has a description. */
  description: boolean;
  kind: "loose" | "packed" | null;
  manufacturer: string | null;
  address: string | null;
  country_of_origin: string | null;
  customer_care: string | null;
  best_before: string | null;
  missing: BackupMissing[];
  /** The banned or medicine word that keeps it off sale (0110). */
  held_word: string | null;
  /** The research sources of its researched details (0109). */
  sources: string[];
  /** Also on the section's active list. */
  on_active: boolean;
  /** Nothing missing and the photo fit: "Ready to go back to active" (a person presses it). */
  ready: boolean;
}

export interface BackupLinesBatch {
  number: number;
  label: string;
  created_at: string;
  products: number;
}

export interface BackupLines {
  section: DefaultListSection;
  batches: BackupLinesBatch[];
  products: BackupLineProduct[];
}

// 0069 is not in the generated database types yet: narrow untyped calls.
type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const rpc = (client: Client, fn: string, args?: Record<string, unknown>) => (client as unknown as { rpc: UntypedRpc }).rpc(fn, args);

const raw = (client: Client) => client as unknown as SupabaseClient;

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
      const data = await ok<DefaultListItem[]>(raw(client).from("default_list_items").select("product_id, price_override, listed, batch").eq("section", section).eq("slot", slot).order("product_id").range(from, from + 999));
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
  update: async (section: DefaultListSection, slot: DefaultListSlot, productIds: string[], action: DefaultListAction, price?: number | null): Promise<DefaultListUpdateResult> => {
    const out: DefaultListUpdateResult = { changed: 0, skipped: 0, no_photo: 0, no_photo_batch: null };
    for (let i = 0; i < productIds.length; i += 2000) {
      const r = (await ok(client.rpc("admin_update_default_list", { p_section: section, p_slot: slot, p_product_ids: productIds.slice(i, i + 2000), p_action: action, p_value: price ?? undefined }))) as unknown as Partial<DefaultListUpdateResult>;
      out.changed += r.changed ?? 0;
      out.skipped += r.skipped ?? 0;
      out.no_photo += r.no_photo ?? 0;
      out.no_photo_batch = r.no_photo_batch ?? out.no_photo_batch;
    }
    return out;
  },

  /** Admins: a section's batches on its backup list, newest first. */
  batches: async (section: DefaultListSection): Promise<DefaultListBatch[]> =>
    (await ok(rpc(client, "admin_default_list_batches", { p_section: section }))) as DefaultListBatch[],

  /** Admins (and the service key): moves products off the active list into a new batch on the backup list; returns its number (null: nothing to move). */
  park: async (section: DefaultListSection, productIds: string[], label: string): Promise<number | null> =>
    (await ok(rpc(client, "default_list_park", { p_section: section, p_product_ids: productIds, p_label: label }))) as number | null,

  /** Admins: moves a whole batch (or just these products of it) back onto the active list. Products without a photo stay. Returns how many moved. */
  moveBack: async (section: DefaultListSection, batch: number, productIds?: string[]): Promise<number> =>
    (await ok(rpc(client, "default_list_unpark", { p_section: section, p_batch: batch, p_product_ids: productIds ?? null }))) as number,

  /** Admins: moves these products back onto the active list from whichever batch each is in (e.g. a new product once its photo is saved). */
  moveBackProducts: async (section: DefaultListSection, productIds: string[]): Promise<number> => {
    const rows = await ok<{ product_id: string; batch: number }[]>(
      raw(client).from("default_list_items").select("product_id, batch").eq("section", section).eq("slot", "backup").in("product_id", productIds),
    );
    const byBatch = new Map<number, string[]>();
    for (const r of rows) byBatch.set(r.batch, [...(byBatch.get(r.batch) ?? []), r.product_id]);
    let moved = 0;
    for (const [batch, ids] of byBatch) moved += (await ok(rpc(client, "default_list_unpark", { p_section: section, p_batch: batch, p_product_ids: ids }))) as number;
    return moved;
  },

  /** Admins (and the service key): "Park products without a photo" for one section, or every section. Returns how many moved. */
  parkWithoutPhotos: async (section?: DefaultListSection): Promise<number> =>
    (await ok(rpc(client, "default_list_park_without_photos", { p_section: section ?? null }))) as number,

  /** Admins (and the service key): "Park products with details missing" (0109) for one section, or every section. Returns how many moved. */
  parkDetailsMissing: async (section?: DefaultListSection): Promise<number> =>
    (await ok(rpc(client, "default_list_park_details_missing", { p_section: section ?? null }))) as number,

  /** Admins: "Restore from the backup list": the active list becomes a copy of this batch (its products with a photo). Returns how many. */
  restoreBatch: async (section: DefaultListSection, batch: number): Promise<number> =>
    (await ok(rpc(client, "admin_restore_default_list_batch", { p_section: section, p_batch: batch }))) as number,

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

  // backuplines build (0129).
  /** Admins: one section's backup list in its five lines, every product once, with its batch and reasons. */
  backupLines: async (section: DefaultListSection): Promise<BackupLines> =>
    (await ok(rpc(client, "admin_backup_lines", { p_section: section }))) as BackupLines,

  /** Admins: a person's verdict on products' photos (the photo they have now). Returns how many were recorded. */
  judgePhotos: async (productIds: string[], verdict: PhotoVerdict, reason?: string): Promise<number> =>
    (await ok(rpc(client, "admin_set_photo_verdicts", { p_rows: productIds.map((id) => ({ product_id: id, verdict, reason: reason ?? null })), p_source: "person" }))) as number,
});
