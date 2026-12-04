import type { Json, OrderStatus } from "@ration/shared";

import type { Client } from "./client";
import { invokeAdmin } from "./admin";
import { PHOTO_BUCKET, type PhotoRequest } from "./b2b";
import type { PhotoCallState } from "./photoCall";
import { ORDER_COLUMNS, type Order } from "./orders";
import { errorMessage } from "./errors";

export interface PartnerStore {
  id: string;
  name: string;
  code: string;
  kind: "dark_store" | "godown" | "retailer";
  delivery_mode: "self" | "ration";
  order_mode: "auto" | "review";
  confirm_minutes: number;
  is_open: boolean;
  /** Closed now by a RATION admin ("admin": only an admin opens it again) or by the shop itself (0066). */
  closed_by?: "admin" | "shop" | null;
  opens_at?: string;
  closes_at?: string;
  min_order_amount: number;
  contact_phone: string | null;
  gstin: string | null;
}

export interface OrderContact {
  name: string | null;
  phone: string | null;
  business: { business_name: string; gstin: string | null } | null;
}

export interface ListingRow {
  product_id: string;
  quantity: number;
  reserved: number;
  price_override: number | null;
  /** Offered at the location (a shop can take a product off without losing its stock record). */
  listed: boolean;
  /** Dark stores and godowns: not offered until its first stock comes in (an intake, opening stock or transfer). */
  waiting_for_stock?: boolean;
  /** What can be ordered (database public.available): free stock, or any offered product at a shop that confirms every order. */
  available: number;
  products: { name: string; unit_label: string; mrp: number; price: number; images: string[]; owner_store_id: string | null; is_active: boolean; admin_hidden: boolean; tax_rate: number; description: string | null; category_id: string } | null;
}

/** A category in a location's tree as its console sees it (store_categories with p_all). */
export interface ShopCategory {
  id: string;
  parent_id: string | null;
  /** The name customers of this location see. */
  name: string;
  slug: string;
  sort_order: number;
  /** The shop's own category (not RATION's). */
  own: boolean;
  hidden: boolean;
  /** RATION's name, for RATION categories (shown when the shop renamed one). */
  ration_name: string | null;
}

/** Bulk edits on a shop's listing (database partner_bulk_update). */
export type BulkAction = "offer" | "stop" | "remove" | "price_ration" | "price_off_mrp" | "price_vs_ration" | "stock";

export interface ListingImportRow {
  /** The CSV line, echoed back with errors. */
  line: number;
  /** Found by product_id, else by name (and unit when given). */
  product_id?: string;
  name?: string;
  unit?: string;
  /** A shop's new own item: the category and sub category it goes on, and its MRP (paise). */
  category?: string;
  sub_category?: string;
  mrp?: number | null;
  /** Paise; null = RATION's price (own items: keep the item's price). */
  price: number | null;
  /** null = unchanged. */
  stock: number | null;
  offered: boolean | null;
}

export interface ShopMember {
  user_id: string;
  role: "owner" | "staff";
  created_at: string;
  profiles: { full_name: string | null; phone: string | null } | null;
}

export interface ShopDashboard {
  orders_today: number;
  /** Paise. */
  sales_today: number;
  sales_7_days: number;
  delivered_7_days: number;
  to_confirm: number;
  waiting_on_customer: number;
  in_progress: number;
  photo_orders: number;
  products: number;
  offered: number;
  out_of_stock: number;
  low_stock: number;
  own_items: number;
  own_price: number;
}

/** What a shop changes itself; order_mode, confirm_minutes and delivery_mode are for admins. */
export interface ShopSettings {
  is_open?: boolean;
  /** Paise. */
  min_order_amount?: number;
  contact_phone?: string | null;
  gstin?: string | null;
  order_mode?: "auto" | "review";
  confirm_minutes?: number;
  delivery_mode?: "self" | "ration";
}

export interface DeliveryPartner {
  user_id: string;
  created_at: string;
  profiles: { full_name: string | null; phone: string | null } | null;
}

export interface ShopItemInput {
  name: string;
  unit_label: string;
  /** Shelf (subcategory) it appears on. */
  category_id: string;
  /** Paise. */
  mrp: number;
  price: number;
  tax_rate: number;
  quantity?: number;
  description?: string;
  hsn_code?: string;
  is_veg?: boolean | null;
}

export interface PhotoQueueItem extends PhotoRequest, PhotoCallState {
  user_id: string;
  address_id: string | null;
}

/**
 * Work on a location's orders: retailers in the Partner area (their own shop only) and RATION
 * staff in the Ops area (dark stores and godowns). The database checks who may do what.
 */
export const createPartnerApi = (client: Client) => ({
  /** Shops the signed-in partner belongs to. */
  myStores: async (userId: string): Promise<PartnerStore[]> => {
    const { data, error } = await client.from("store_members").select("stores(id, name, code, kind, delivery_mode, order_mode, confirm_minutes, is_open, closed_by, opens_at, closes_at, min_order_amount, contact_phone, gstin)").eq("user_id", userId);
    if (error) throw error;
    return ((data ?? []) as unknown as { stores: PartnerStore | null }[]).map((r) => r.stores).filter((s): s is PartnerStore => !!s);
  },

  orders: async (storeId: string, statuses: OrderStatus[], limit = 100): Promise<Order[]> => {
    const { data, error } = await client.from("orders").select(ORDER_COLUMNS).eq("store_id", storeId).in("status", statuses).order("created_at", { ascending: false }).limit(limit);
    if (error) throw error;
    return (data ?? []) as unknown as Order[];
  },

  contact: async (orderId: string): Promise<OrderContact | null> => {
    const { data, error } = await client.rpc("partner_order_contact", { p_order_id: orderId });
    if (error) throw error;
    return data as unknown as OrderContact | null;
  },

  /**
   * Confirm as ordered (no changes), or propose changes: reduce or remove lines (quantity 0) and
   * suggest substitutes from the listing. Prices never change.
   */
  review: async (
    orderId: string,
    reductions: { item_id: string; quantity: number }[] = [],
    substitutes: { substitute_for: string; product_id: string; quantity: number }[] = [],
    note?: string,
  ): Promise<OrderStatus> => {
    const { data, error } = await client.rpc("partner_review_order", { p_order_id: orderId, p_reductions: reductions as unknown as Json, p_substitutes: substitutes as unknown as Json, p_note: note || undefined });
    if (error) throw error;
    return data as OrderStatus;
  },

  reject: async (orderId: string, reason: string): Promise<void> => {
    const { error } = await client.rpc("partner_reject_order", { p_order_id: orderId, p_reason: reason });
    if (error) throw error;
  },

  /** Next step for a retailer's order; delivering a pay-on-delivery order needs cash or UPI. */
  advance: async (orderId: string, status: OrderStatus, collectedVia?: "cash" | "upi"): Promise<void> => {
    const { error } = await client.rpc("partner_advance_order", { p_order_id: orderId, p_status: status, p_collected_via: collectedVia });
    if (error) throw error;
  },

  /** Everything listed at the location, paged past the API's 1,000-row limit. */
  listing: async (storeId: string): Promise<ListingRow[]> => {
    const out: ListingRow[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await client.from("inventory").select("product_id, quantity, reserved, price_override, listed, waiting_for_stock, available, products(name, unit_label, mrp, price, images, owner_store_id, is_active, admin_hidden, tax_rate, description, category_id)").eq("store_id", storeId).order("product_id").range(from, from + 999);
      if (error) throw error;
      out.push(...((data ?? []) as unknown as ListingRow[]));
      if (!data || data.length < 1000) return out;
    }
  },

  /** Stock, selling price (paise; null = suggested price) and whether it is offered. The database refuses prices above MRP. */
  setListing: async (storeId: string, productId: string, quantity: number, price: number | null, listed = true): Promise<void> => {
    const { error } = await client.rpc("partner_set_listing", { p_store_id: storeId, p_product_id: productId, p_quantity: quantity, p_price: price ?? undefined, p_listed: listed });
    if (error) throw error;
  },

  /** Adds every active RATION catalogue product the location does not have (offered, at RATION's price, no stock). */
  fillCatalogue: async (storeId: string): Promise<number> => {
    const { data, error } = await client.rpc("partner_fill_catalogue", { p_store_id: storeId });
    if (error) throw error;
    return data as number;
  },

  /**
   * One change for many products at a location (a shop, or for admins any location): offer, stop offering, remove, RATION price, value % off MRP,
   * value % above (or, negative, below) RATION price, or set stock to value. Sent in chunks.
   */
  bulkUpdate: async (storeId: string, productIds: string[], action: BulkAction, value?: number): Promise<{ changed: number; skipped: number }> => {
    const out = { changed: 0, skipped: 0 };
    for (let i = 0; i < productIds.length; i += 2000) {
      const { data, error } = await client.rpc("partner_bulk_update", { p_store_id: storeId, p_product_ids: productIds.slice(i, i + 2000), p_action: action, p_value: value });
      if (error) throw error;
      const r = data as { changed: number; skipped: number };
      out.changed += r.changed;
      out.skipped += r.skipped;
    }
    return out;
  },

  /** Rows from the listing CSV; bad rows come back as errors and the rest apply. */
  importListing: async (storeId: string, rows: ListingImportRow[]): Promise<{ added: number; updated: number; created: number; errors: { line: number; error: string }[] }> => {
    const out = { added: 0, updated: 0, created: 0, errors: [] as { line: number; error: string }[] };
    for (let i = 0; i < rows.length; i += 1000) {
      const { data, error } = await client.rpc("partner_import_listing", { p_store_id: storeId, p_rows: rows.slice(i, i + 1000) as unknown as Json });
      if (error) throw error;
      const r = data as unknown as typeof out;
      out.added += r.added;
      out.updated += r.updated;
      out.created += r.created ?? 0;
      out.errors.push(...r.errors);
    }
    return out;
  },

  /** The location's category tree for its console, hidden categories included. */
  categories: async (storeId: string): Promise<ShopCategory[]> => {
    const { data, error } = await client.rpc("store_categories", { p_store_id: storeId, p_all: true });
    if (error) throw error;
    return (data ?? []).map(({ id, parent_id, name, slug, sort_order, own, hidden, ration_name }) => ({ id, parent_id, name, slug, sort_order, own, hidden, ration_name }));
  },

  /** Rename (empty = RATION's name), hide or show, and reorder a category for this shop only. */
  setCategory: async (storeId: string, categoryId: string, name: string | null, hidden: boolean, sortOrder?: number | null): Promise<void> => {
    const { error } = await client.rpc("partner_set_category", { p_store_id: storeId, p_category_id: categoryId, p_name: name ?? undefined, p_hidden: hidden, p_sort_order: sortOrder ?? undefined });
    if (error) throw error;
  },

  /** The shop's own category: a department (no parent) or under a category, three levels at most. */
  addCategory: async (storeId: string, parentId: string | null, name: string): Promise<string> => {
    const { data, error } = await client.rpc("partner_add_category", { p_store_id: storeId, p_parent_id: parentId as string, /* customer build: null = a department (the argument has no default, so it must be sent) */ p_name: name });
    if (error) throw error;
    return data as string;
  },

  deleteCategory: async (storeId: string, categoryId: string): Promise<void> => {
    const { error } = await client.rpc("partner_delete_category", { p_store_id: storeId, p_category_id: categoryId });
    if (error) throw error;
  },

  /** Moves the shop's own item to another category of its tree. */
  moveItem: async (productId: string, categoryId: string): Promise<void> => {
    const { error } = await client.rpc("partner_move_item", { p_product_id: productId, p_category_id: categoryId });
    if (error) throw error;
  },

  /** Takes everything off the location's listing except products open orders hold. */
  clearListing: async (storeId: string): Promise<{ changed: number; skipped: number }> => {
    const { data, error } = await client.rpc("partner_clear_listing", { p_store_id: storeId });
    if (error) throw error;
    return data as unknown as { changed: number; skipped: number };
  },

  dashboard: async (storeId: string): Promise<ShopDashboard> => {
    const { data, error } = await client.rpc("partner_dashboard", { p_store_id: storeId });
    if (error) throw error;
    return data as unknown as ShopDashboard;
  },

  updateShop: async (storeId: string, settings: ShopSettings): Promise<void> => {
    const { error } = await client.rpc("partner_update_shop", { p_store_id: storeId, p_settings: settings as unknown as Json });
    if (error) throw error;
  },

  /** The shop's owners and staff. */
  team: async (storeId: string): Promise<ShopMember[]> => {
    const { data, error } = await client.from("store_members").select("user_id, role, created_at, profiles(full_name, phone)").eq("store_id", storeId).in("role", ["owner", "staff"]).order("created_at");
    if (error) throw error;
    return (data ?? []) as unknown as ShopMember[];
  },

  /** The owner adds staff (admins may add an owner too); while SMS sending is off a fixed login code is queued for them. */
  addTeamMember: (storeId: string, phone: string, name: string, role: "owner" | "staff" = "staff") =>
    invokeAdmin<{ id: string; existing: boolean; fixed_code: boolean; sms_off?: boolean }>(client, "add-person", { phone, name, role: "partner", store_id: storeId, member_role: role }),

  removeTeamMember: async (storeId: string, userId: string): Promise<void> => {
    const { error } = await client.rpc("partner_remove_member", { p_store_id: storeId, p_user_id: userId });
    if (error) throw error;
  },

  /** The shop's own delivery partners (riders who take only this shop's orders). */
  deliveryPartners: async (storeId: string): Promise<DeliveryPartner[]> => {
    const { data, error } = await client.from("store_members").select("user_id, created_at, profiles(full_name, phone)").eq("store_id", storeId).eq("role", "delivery").order("created_at");
    if (error) throw error;
    return (data ?? []) as unknown as DeliveryPartner[];
  },

  /** Adds a delivery partner to the shop (supabase/functions/add-person); while SMS sending is off a fixed login code is queued for them. */
  addDeliveryPartner: (storeId: string, phone: string, name: string) =>
    invokeAdmin<{ id: string; existing: boolean; fixed_code: boolean; sms_off?: boolean }>(client, "add-person", { phone, name, role: "rider", store_id: storeId }),

  removeDeliveryPartner: async (storeId: string, userId: string): Promise<void> => {
    const { error } = await client.rpc("partner_remove_delivery_partner", { p_store_id: storeId, p_user_id: userId });
    if (error) throw error;
  },

  /** The shop's own item, offered only in its shop; live at once. */
  addItem: async (storeId: string, item: ShopItemInput): Promise<string> => {
    const { data, error } = await client.rpc("partner_add_item", {
      p_store_id: storeId,
      p_name: item.name,
      p_unit_label: item.unit_label,
      p_category_id: item.category_id,
      p_mrp: item.mrp,
      p_price: item.price,
      p_tax_rate: item.tax_rate,
      p_quantity: item.quantity ?? 0,
      p_description: item.description || undefined,
      p_hsn_code: item.hsn_code || undefined,
      p_is_veg: item.is_veg ?? undefined,
    });
    if (error) throw error;
    return data as string;
  },

  /** Edit the shop's own item; active = false takes it off the shop. */
  updateItem: async (productId: string, item: Omit<ShopItemInput, "category_id" | "quantity" | "hsn_code" | "is_veg">, active: boolean): Promise<void> => {
    const { error } = await client.rpc("partner_update_item", {
      p_product_id: productId,
      p_name: item.name,
      p_unit_label: item.unit_label,
      p_mrp: item.mrp,
      p_price: item.price,
      p_tax_rate: item.tax_rate,
      p_description: item.description || undefined,
      p_active: active,
    });
    if (error) throw error;
  },

  photoQueue: async (storeId: string): Promise<PhotoQueueItem[]> => {
    // The call on each list (0121, photocall build): the queue groups them as call now, call back, confirmed.
    const { data, error } = await client.from("photo_requests")
      .select("id, user_id, store_id, channel, address_id, image_paths, note, payment_method, slot_start, status, order_id, created_at, call_status, call_attempts, next_call_at, agreed_note, called_at, sent_at")
      .eq("store_id", storeId).eq("status", "pending").order("created_at");
    if (error) throw error;
    return (data ?? []) as unknown as PhotoQueueItem[];
  },

  /** Build the bill from items picked off the listing. */
  billPhoto: async (requestId: string, items: { product_id: string; quantity: number }[], note?: string): Promise<string> => {
    const { data, error } = await client.rpc("bill_photo_request", { p_request_id: requestId, p_items: items as unknown as Json, p_note: note || undefined });
    if (error) throw error;
    return data as string;
  },

  /** Retailers only: bill by total, with a photo of the shop's own bill. total in paise. */
  billPhotoByTotal: async (requestId: string, storeId: string, total: number, bill: { body: Blob | ArrayBuffer; contentType: string }, note?: string): Promise<string> => {
    const path = `bills/${storeId}/${requestId}.${bill.contentType.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg"}`;
    const { error: upErr } = await client.storage.from(PHOTO_BUCKET).upload(path, bill.body, { contentType: bill.contentType, upsert: true });
    if (upErr) throw upErr;
    const { data, error } = await client.rpc("bill_photo_request", { p_request_id: requestId, p_total: total, p_bill_path: path, p_note: note || undefined });
    if (error) throw error;
    return data as string;
  },

  photoUrl: async (path: string): Promise<string> => {
    const { data, error } = await client.storage.from(PHOTO_BUCKET).createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  },
});

export const describePartnerError = (e: unknown): string => {
  const m = errorMessage(e);
  const code = m.split(":")[0];
  const map: Record<string, string> = {
    FORBIDDEN: "You do not have access to this shop.",
    CLOSED_BY_RATION: "Closed by RationMart. Contact RationMart to reopen.",
    INVALID_TRANSITION: "This order has already moved on. Refresh to see its current state.",
    INVALID_CHANGE: "You can only reduce or remove items, or suggest substitutes for items in the order.",
    OUT_OF_STOCK: `Not enough stock of ${m.slice(code.length + 1)} in your listing.`,
    COLLECTION_REQUIRED: "Choose whether the customer paid by cash or UPI.",
    RATION_DELIVERS: "A RationMart rider picks this order up once it is ready.",
    PRICE_ABOVE_MRP: "The price cannot be above the MRP.",
    SLOT_FULL: "There are no delivery slots left for this order.",
    BAD_REQUEST: "Something is missing. Check the form and try again.",
    BAD_TAX_RATE: "GST must be 0, 5, 18 or 40 %.",
    HIDDEN_BY_RATION: "RationMart has hidden this item. Contact RationMart support to show it again.",
    INVALID_QUANTITY: "Enter a whole number, 0 or more.",
    STOCK_BELOW_RESERVED: `Open orders hold ${m.split(":")[1] ?? "some"} of this product. Finish or change those orders first.`,
    ADMIN_ONLY: "Only RationMart can change how this shop takes orders or delivers.",
    INVALID_PHONE: "Enter a valid 10-digit mobile number.",
    ALREADY_HAS_ROLE: "That number is already used by another RationMart account (rider, staff or support), so it cannot be added to your shop.",
    OWNER_PROTECTED: "That is the company owner's account: only the owner can change it.",
    TOO_MANY: "Too many products at once. Narrow the selection and try again.",
    NOT_FOUND: "Not found. Refresh and try again.",
    SHOP_ITEM: "That item belongs to another shop.",
    NOT_EMPTY: "Move or remove what is in this category first (its sub categories and your items on it).",
    TOO_DEEP: "Categories go three levels deep at most (department, category, sub category).",
  };
  return map[code] ?? m;
};
