import type { Json, OrderStatus } from "@ration/shared";

import type { Client } from "./client";
import { invokeAdmin } from "./admin";
import { PHOTO_BUCKET, type PhotoRequest } from "./b2b";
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
  /** What can be ordered (database public.available): free stock, or any offered product at a shop that confirms every order. */
  available: number;
  products: { name: string; unit_label: string; mrp: number; price: number; images: string[]; owner_store_id: string | null; is_active: boolean; admin_hidden: boolean; tax_rate: number; description: string | null } | null;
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

export interface PhotoQueueItem extends PhotoRequest {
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
    const { data, error } = await client.from("store_members").select("stores(id, name, code, kind, delivery_mode, order_mode, confirm_minutes, is_open)").eq("user_id", userId);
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
      const { data, error } = await client.from("inventory").select("product_id, quantity, reserved, price_override, listed, available, products(name, unit_label, mrp, price, images, owner_store_id, is_active, admin_hidden, tax_rate, description)").eq("store_id", storeId).order("product_id").range(from, from + 999);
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

  /** The shop's own delivery partners (riders who take only this shop's orders). */
  deliveryPartners: async (storeId: string): Promise<DeliveryPartner[]> => {
    const { data, error } = await client.from("store_members").select("user_id, created_at, profiles(full_name, phone)").eq("store_id", storeId).eq("role", "delivery").order("created_at");
    if (error) throw error;
    return (data ?? []) as unknown as DeliveryPartner[];
  },

  /** Adds a delivery partner to the shop (supabase/functions/add-person); in the test environment their login code goes into testers.csv. */
  addDeliveryPartner: (storeId: string, phone: string, name: string) =>
    invokeAdmin<{ id: string; existing: boolean; fixed_code: boolean }>(client, "add-person", { phone, name, role: "rider", store_id: storeId }),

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
    const { data, error } = await client.from("photo_requests").select("id, user_id, store_id, channel, address_id, image_paths, note, payment_method, slot_start, status, order_id, created_at").eq("store_id", storeId).eq("status", "pending").order("created_at");
    if (error) throw error;
    return (data ?? []) as PhotoQueueItem[];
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
    INVALID_TRANSITION: "This order has already moved on. Refresh to see its current state.",
    INVALID_CHANGE: "You can only reduce or remove items, or suggest substitutes for items in the order.",
    OUT_OF_STOCK: `Not enough stock of ${m.slice(code.length + 1)} in your listing.`,
    COLLECTION_REQUIRED: "Choose whether the customer paid by cash or UPI.",
    RATION_DELIVERS: "A RATION rider picks this order up once it is ready.",
    PRICE_ABOVE_MRP: "The price cannot be above the MRP.",
    SLOT_FULL: "There are no delivery slots left for this order.",
    BAD_REQUEST: "Something is missing. Check the form and try again.",
    BAD_TAX_RATE: "GST must be 0, 5, 12, 18 or 28 %.",
    HIDDEN_BY_RATION: "RATION has hidden this item. Contact RATION support to show it again.",
    INVALID_QUANTITY: "Enter a whole number, 0 or more.",
    STOCK_BELOW_RESERVED: `Open orders hold ${m.split(":")[1] ?? "some"} of this product. Finish or change those orders first.`,
  };
  return map[code] ?? m;
};
