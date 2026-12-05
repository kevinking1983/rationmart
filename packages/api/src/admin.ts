import { addDays, indiaDay, type Json, type OrderStatus } from "@ration/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Client } from "./client";
import { ORDER_COLUMNS, type Order } from "./orders";


/** For database functions newer than the generated types. */
type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

/** Where a new product goes from a dark store's or godown's inventory (database admin_add_product). */
export type ProductPlacement =
  | { placement: "store" }
  | { placement: "stores"; storeIds: string[] }
  | { placement: "everywhere"; lists: ("dark_store" | "godown")[] };
export interface StoreRow {
  id: string;
  name: string;
  code: string;
  address: string;
  lat: number;
  lng: number;
  service_radius_m: number;
  auto_assign_riders: boolean;
  assign_radius_m: number;
  is_open: boolean;
  /** Closed now (0066): by a RATION admin or by the shop itself; reason and note from Close now. Set only by the database. */
  closed_by?: "admin" | "shop" | null;
  closed_reason?: string | null;
  closed_note?: string | null;
  closed_at?: string | null;
  opens_at: string;
  closes_at: string;
  min_order_amount: number;
  delivery_fee: number;
  free_delivery_above: number;
  /** Dark stores: the promise is a range, promise_from_minutes to promised_minutes ("10–15 minutes"); lateness counts from the end. */
  promised_minutes: number;
  promise_from_minutes?: number;
  /** dark_store (10-minute), godown (2-day) or retailer (B2B). */
  kind: "dark_store" | "godown" | "retailer";
  /** Godowns: first bookable day after today, and how many days of slots to offer. */
  slot_lead_days: number;
  slot_days: number;
  /** Retailers: who delivers, how long they have to confirm, contact and GSTIN. */
  delivery_mode: "self" | "ration";
  /** auto: stock kept in RATION, in-stock orders accepted at once; review: every order waits for the shop. */
  order_mode: "auto" | "review";
  confirm_minutes: number;
  contact_phone: string | null;
  gstin: string | null;
  /** The store's own FSSAI licence number (14 digits), shown on loose items; empty: the company's. */
  fssai_number?: string | null;
  /** Demo for reviewers (0116): only the reviewer logins reach it; online payments in Cashfree's test mode. */
  is_demo?: boolean;
}

export interface SectionRow {
  channel: "ten_min" | "two_day" | "b2b";
  name: string;
  tagline: string | null;
  is_enabled: boolean;
  invite_only: boolean;
  closed_message: string | null;
  sort_order: number;
}

export interface InviteRow {
  phone: string;
  channels: string[] | null;
  note: string | null;
  created_at: string;
}

export interface WaitlistRow {
  id: string;
  user_id: string;
  channel: string;
  pincode: string | null;
  lat: number | null;
  lng: number | null;
  created_at: string;
  notified_at: string | null;
  profiles: { phone: string | null; full_name: string | null } | null;
}

export interface SlotWindowRow {
  id: string;
  store_id: string;
  start_time: string;
  end_time: string;
  capacity: number;
  is_active: boolean;
}

export type StockKind = "intake" | "outtake" | "return" | "damage";

/** An order in the Console's lists, with its failed-delivery mark (failed_deliveries) when it has one. */
export type ConsoleOrder = Order & { failed_deliveries?: { reason: string; goods: string } | null };

/** Every kind of stock line, in plain words (stock_movements.kind). */
export const STOCK_KIND_LABEL: Record<string, string> = {
  opening: "Opening stock",
  intake: "Goods received",
  outtake: "Sent out",
  sale: "Sale",
  return: "Customer return",
  damage: "Damage / write-off",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
  count: "Count",
  adjustment: "Adjustment",
  failed_return: "Returned from failed delivery",
  delivery_lost: "Lost in delivery",
  missing_return: "Missing from order",
  stock_lost: "Stock lost",
  stock_found: "Stock found",
};

export interface StockMovementRow {
  id: string;
  store_id: string;
  product_id: string;
  kind: string;
  quantity: number;
  quantity_after: number;
  unit_cost: number | null;
  reference: string | null;
  note: string | null;
  /** IN<store><YYMM><n> (INRC0126110012, letters and digits only): goods received and opening stock only. */
  influx_id: string | null;
  /** The support ticket the line came from. */
  ticket_id: string | null;
  created_at: string;
  products: { name: string; unit_label: string } | null;
  /** Which batches the line moved; each batch's delivery (its Influx ID). */
  batch_allocations?: { quantity: number; stock_batches: { batch_code: string | null; source: { influx_id: string | null } | null } | null }[];
}

/** The deliveries an outgoing line was taken from (its batches' Influx IDs). */
export const takenFrom = (m: Pick<StockMovementRow, "quantity" | "batch_allocations">): string[] =>
  m.quantity < 0 ? [...new Set((m.batch_allocations ?? []).map((a) => a.stock_batches?.source?.influx_id).filter((x): x is string => !!x))] : [];

export interface CashRow {
  rider_id: string;
  rider_name: string | null;
  rider_phone: string | null;
  orders: number;
  cash_collected: number;
  upi_collected: number;
  cash_handed_over: number;
  /** Includes cash_carried (riders build, 0163). */
  cash_due: number;
  /** Cash still with the rider at the end of the day before (riders build, 0163, R11). */
  cash_carried: number;
}

/** One handover on the cash sheet, with any admin corrections (riders build, 0163, R12). */
export interface CashHandover {
  id: string;
  store_id: string;
  amount: number;
  note: string | null;
  created_at: string;
  received_by: string;
  corrections: { old_amount: number; new_amount: number; reason: string; by: string; at: string }[];
  /** cash build (0171): the rider's answer (null: recorded before riders confirmed handovers). */
  rider_match?: "waiting" | "confirmed" | "mismatch" | null;
  rider_amount?: number | null;
  rider_store_ok?: boolean | null;
  rider_note?: string | null;
  checked_at?: string | null;
  check_note?: string | null;
  checked_by?: string | null;
}

export interface ProductImportRow {
  /** CSV line number, echoed back in errors. */
  row: number;
  slug: string;
  name: string;
  brand: string | null;
  subcategories: string[];
  unit_label: string;
  mrp: number;
  price: number;
  tax_rate: number;
  hsn_code: string | null;
  description: string | null;
  image_url: string | null;
  image_credit: string | null;
  is_veg: boolean | null;
  tags: string[];
  orderable: boolean;
  is_active: boolean;
  stock: number | null;
  /** Product details (point 79); empty cells keep what the product has. */
  packed_by?: PackedBy | null;
  manufacturer?: string | null;
  manufacturer_address?: string | null;
  country_of_origin?: string | null;
  best_before?: string | null;
  customer_care?: string | null;
}

/** Who packs it: the brand, a supplier (packed for us), or RATION (weighed and packed for each order). */
export type PackedBy = "brand" | "supplier" | "we_pack";
export const PACKED_BY_LABEL: Record<PackedBy, string> = { brand: "The brand", supplier: "A supplier (packed for us)", we_pack: "We pack it (loose)" };

export interface ProductImportResult {
  created: number;
  updated: number;
  brands_created: number;
  errors: { row: number; message: string }[];
}

export interface ProductRow {
  id: string;
  /** Readable item ID, set by the database (GK02-0013; a shop's own items start with the shop code). */
  item_code?: string | null;
  /** EAN / UPC, 8 to 14 digits; scanned at goods received and in searches. */
  barcode?: string | null;
  category_id: string;
  brand_id: string | null;
  name: string;
  slug: string;
  description: string | null;
  unit_label: string;
  mrp: number;
  price: number;
  tax_rate: number;
  images: string[];
  tags: string[];
  is_veg: boolean | null;
  is_active: boolean;
  /** A B2B shop's own item (offered only in that shop), else null for RATION's catalogue. */
  owner_store_id: string | null;
  admin_hidden: boolean;
  /** Sizes (0072): the product group, and a loose group's hidden basin product. */
  group_id?: string | null;
  is_basin?: boolean;
  /** Product details on the product page (point 79). Net quantity is unit_label. */
  packed_by?: PackedBy | null;
  manufacturer?: string | null;
  manufacturer_address?: string | null;
  country_of_origin?: string | null;
  best_before?: string | null;
  customer_care?: string | null;
}

/** A brand's own details (0109): each of its products shows them unless the product has its own. */
export type BrandLegal = { manufacturer?: string | null; manufacturer_address?: string | null; country_of_origin?: string | null; customer_care?: string | null };

/**
 * A packed item (branded or supplier-packed, not loose) and the legal details it still lacks
 * (manufacturer or packer, address, country of origin, customer care), counting what it takes from
 * its brand (a product's own maker comes with its own address). A warning in the list; the database's
 * check (0109, with best before) is what parks a product.
 */
export const missingLegalDetails = (p: Pick<ProductRow, "brand_id" | "packed_by" | "is_basin" | "manufacturer" | "manufacturer_address" | "country_of_origin" | "customer_care">, brand?: BrandLegal | null): string[] => {
  const packed = !p.is_basin && (p.packed_by ? p.packed_by !== "we_pack" : !!p.brand_id);
  if (!packed) return [];
  const own = !!p.manufacturer?.trim();
  return (
    [
      ["manufacturer or packer", own ? p.manufacturer : brand?.manufacturer],
      ["address", own ? p.manufacturer_address : brand?.manufacturer_address],
      ["country of origin", p.country_of_origin?.trim() ? p.country_of_origin : brand?.country_of_origin],
      ["customer care", p.customer_care?.trim() ? p.customer_care : brand?.customer_care],
    ] as [string, string | null | undefined][]
  )
    .filter(([, v]) => !v?.trim())
    .map(([k]) => k);
};

export interface InventoryRow {
  store_id: string;
  product_id: string;
  quantity: number;
  reserved: number;
  price_override: number | null;
  /** Rack position, e.g. A3-2. */
  bin?: string | null;
}

export interface StockBatchRow {
  id: string;
  store_id: string;
  product_id: string;
  /** null: the item's "no batch" pool at the location. */
  batch_code: string | null;
  expiry_date: string | null;
  received_at: string;
  reference: string | null;
  /** Admins only (0087); not read by the batches list. */
  unit_cost?: number | null;
  quantity_received: number;
  quantity_left: number;
  status: "active" | "blocked" | "written_off";
  /** Units taken out of sale while blocked. */
  held: number;
  status_reason: string | null;
  status_at: string | null;
  /** The delivery or opening line the batch came from (null: the "no batch" pool). */
  source_movement_id?: string | null;
  source?: { influx_id: string | null } | null;
  products?: { name: string; unit_label: string; item_code: string | null } | null;
}

export interface BatchTrace {
  batch: StockBatchRow & { product: string; unit_label: string; item_code: string | null; store: string; influx_id: string | null };
  orders: { order_id: string; order_number: string; status: string; delivered_at: string | null; customer: string | null; phone: string | null; quantity: number }[];
  lines: { at: string; kind: string; quantity: number; reference: string | null; note: string | null; influx_id: string | null }[];
}

export interface StockCheckRow {
  product_id: string;
  item_code: string | null;
  name: string;
  unit_label: string;
  bin: string | null;
  quantity: number;
  score: number;
  cant_find: number;
  corrections: number;
  moves_7d: number;
  days_since_count: number | null;
  expiring: number;
}

export interface PickFailureRow {
  id: string;
  store_id: string;
  product_id: string;
  order_id: string | null;
  /** checkout build (0176): cant_find, or out_of_stock (found out of stock while packing; the customer was called). */
  kind: "cant_find" | "out_of_stock";
  note: string | null;
  created_at: string;
  products: { name: string; unit_label: string; item_code: string | null } | null;
}

export interface CouponRow {
  id: string;
  code: string;
  title: string;
  description: string | null;
  discount_type: "flat" | "percent" | "free_delivery";
  discount_value: number;
  max_discount: number | null;
  min_order_amount: number;
  per_user_limit: number;
  total_limit: number | null;
  used_count: number;
  first_order_only: boolean;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  /** A refund coupon's customer (0070); null: for everyone. */
  user_id?: string | null;
  /** Targeting (0087); empty lists and null: everyone. */
  listed: boolean;
  store_ids: string[];
  pincodes: string[];
  sections: PromoSection[];
  inactive_days: number | null;
}

/** The sections a coupon or banner can be limited to. */
export type PromoSection = "ten_min" | "two_day" | "b2b";

export interface BannerRow {
  id: string;
  title: string | null;
  image_url: string;
  target_type: string | null;
  target_id: string | null;
  sort_order: number;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  /** Targeting (0087); empty lists, false and null: everyone. */
  store_ids: string[];
  pincodes: string[];
  sections: PromoSection[];
  new_customers: boolean;
  inactive_days: number | null;
}

export interface CategoryRow {
  id: string;
  parent_id: string | null;
  name: string;
  slug: string;
  image_url: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface RiderRow {
  id: string;
  full_name: string | null;
  phone: string | null;
}

export type PersonRole = "customer" | "rider" | "store_staff" | "support" | "partner" | "admin" | "accountant";

export interface AddPersonInput {
  phone: string;
  name?: string;
  role: PersonRole;
  /** Retailer staff only: their shop, and whether they own it. */
  store_id?: string;
  member_role?: "owner" | "staff";
}

export interface AddPersonResult {
  id: string;
  /** They already had a login (for example, they had used the app as a customer). */
  existing: boolean;
  /** SMS sending is off: a fixed login code was queued for them (never sent to the browser; test system only). */
  fixed_code: boolean;
  /** SMS sending is off (build pay): on production nothing was queued; an admin sets up their code. */
  sms_off?: boolean;
}

export interface CustomerRow {
  id: string;
  phone: string | null;
  full_name: string | null;
  role: string;
  wallet_balance: number;
  created_at: string;
}

/** The API returns at most 1000 rows per request; this pages through a query until it is exhausted. */
const PAGE = 1000;
const fetchAll = async <T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T[]> => {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) return out;
  }
};

/** Staff operations. Catalogue and settings writes need an admin (RLS); order and stock changes go through staff_* RPCs. */
// Edge function errors in the same shape as database errors ("ALREADY_HAS_ROLE:rider"), so the
// console describes both the same way.
export const invokeAdmin = async <T>(client: Client, name: string, body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await client.functions.invoke<T>(name, { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const reply = ctx && typeof ctx.json === "function" ? ((await ctx.json().catch(() => null)) as { error?: string; message?: string } | null) : null;
    if (reply?.error) throw new Error(reply.message && reply.message !== reply.error ? `${reply.error}:${reply.message}` : reply.error);
    throw new Error(error.message);
  }
  return data as T;
};

export const createAdminApi = (client: Client) => ({
  orders: {
    list: async (opts: { storeId?: string; active?: boolean; limit?: number } = {}): Promise<ConsoleOrder[]> => {
      let q = client.from("orders").select(`${ORDER_COLUMNS}, failed_deliveries(reason, goods)`).order("created_at", { ascending: false }).limit(opts.limit ?? 100);
      if (opts.storeId) q = q.eq("store_id", opts.storeId);
      if (opts.active) q = q.in("status", ["placed", "accepted", "packing", "ready", "picked_up", "out_for_delivery"]);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as unknown as ConsoleOrder[];
    },
    advance: async (orderId: string, status: OrderStatus, note?: string): Promise<void> => {
      const { error } = await client.rpc("staff_advance_order", { p_order_id: orderId, p_status: status, p_note: note ?? undefined });
      if (error) throw error;
    },
    assignRider: async (orderId: string, riderId: string | null): Promise<void> => {
      const { error } = await client.rpc("staff_assign_rider", { p_order_id: orderId, p_rider_id: riderId ?? undefined });
      if (error) throw error;
    },
    // riders build (0163, R16): "Acknowledge" on the Orders board kept on the server (untyped: not in the generated types yet).
    /** Marks new orders acknowledged under the person (the first one counts). */
    acknowledge: async (orderIds: string[]): Promise<void> => {
      const { error } = await (client as unknown as { rpc: UntypedRpc }).rpc("staff_ack_orders", { p_order_ids: orderIds });
      if (error) throw error;
    },
    /** Which of these orders someone has acknowledged. */
    acknowledged: async (orderIds: string[]): Promise<string[]> => {
      if (!orderIds.length) return [];
      const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc("staff_order_acks", { p_order_ids: orderIds });
      if (error) throw error;
      return (data ?? []) as string[];
    },
    cancel: async (orderId: string, reason: string): Promise<void> => {
      const { error } = await client.rpc("staff_cancel_order", { p_order_id: orderId, p_reason: reason });
      if (error) throw error;
    },
  },

  stores: {
    list: async (): Promise<StoreRow[]> => {
      const { data, error } = await client.from("stores").select("id, name, code, address, lat, lng, service_radius_m, auto_assign_riders, assign_radius_m, is_open, closed_by, closed_reason, closed_note, closed_at, opens_at, closes_at, min_order_amount, delivery_fee, free_delivery_above, promised_minutes, promise_from_minutes, kind, slot_lead_days, slot_days, delivery_mode, order_mode, confirm_minutes, contact_phone, gstin, fssai_number, is_demo").order("kind").order("name");
      if (error) throw error;
      return (data ?? []) as unknown as StoreRow[];
    },
    /** The closed_* fields are the database's (Close now / Open now); they are not sent. */
    upsert: async (row: Partial<StoreRow> & Pick<StoreRow, "name" | "code" | "address" | "lat" | "lng">): Promise<void> => {
      const { closed_by: _by, closed_reason: _reason, closed_note: _note, closed_at: _at, ...fields } = row;
      // fssai_number (0072) is newer than the generated types.
      const { error } = await (client as unknown as SupabaseClient).from("stores").upsert(fields);
      if (error) throw error;
    },
  },

  products: {
    /** Bulk create/update from the CSV import; at most 500 rows per call. Money in paise. */
    import: async (rows: ProductImportRow[], storeId: string | null): Promise<ProductImportResult> => {
      const { data, error } = await client.rpc("staff_import_products", { p_rows: rows as unknown as Json, p_store_id: storeId ?? undefined });
      if (error) throw error;
      return data as unknown as ProductImportResult;
    },
    list: (): Promise<ProductRow[]> =>
      fetchAll<ProductRow>((from, to) =>
        (client as unknown as SupabaseClient).from("products").select("id, item_code, barcode, category_id, brand_id, name, slug, description, unit_label, mrp, price, tax_rate, images, tags, is_veg, is_active, owner_store_id, admin_hidden, group_id, is_basin, packed_by, manufacturer, manufacturer_address, country_of_origin, best_before, customer_care").order("name").order("id").range(from, to),
      ),
    upsert: async (row: Partial<ProductRow> & Pick<ProductRow, "name" | "slug" | "category_id" | "unit_label" | "mrp" | "price">): Promise<ProductRow> => {
      // The product details columns are newer than the generated types; the database checks them.
      const { group_id: _group, is_basin: _basin, ...fields } = row;
      const { data, error } = await (client as unknown as SupabaseClient).from("products").upsert(fields).select("id, item_code, barcode, category_id, brand_id, name, slug, description, unit_label, mrp, price, tax_rate, images, tags, is_veg, is_active, owner_store_id, admin_hidden, group_id, is_basin, packed_by, manufacturer, manufacturer_address, country_of_origin, best_before, customer_care").single();
      if (error) throw error;
      return data as ProductRow;
    },
  },

  inventory: {
    forStore: (storeId: string): Promise<InventoryRow[]> =>
      fetchAll<InventoryRow>((from, to) =>
        client.from("inventory").select("store_id, product_id, quantity, reserved, price_override, bin").eq("store_id", storeId).order("product_id").range(from, to),
      ),
    set: async (storeId: string, productId: string, quantity: number, priceOverride: number | null): Promise<void> => {
      const { error } = await client.rpc("staff_set_stock", { p_store_id: storeId, p_product_id: productId, p_quantity: quantity, p_price_override: priceOverride ?? undefined });
      if (error) throw error;
    },
  },

  categories: {
    list: async (): Promise<CategoryRow[]> => {
      // RATION's tree only: shops' own categories are theirs (partner.categories).
      const { data, error } = await client.from("categories").select("id, parent_id, name, slug, image_url, sort_order, is_active").is("owner_store_id", null).order("sort_order");
      if (error) throw error;
      return (data ?? []) as CategoryRow[];
    },
    upsert: async (row: Partial<CategoryRow> & Pick<CategoryRow, "name" | "slug">): Promise<void> => {
      const { error } = await client.from("categories").upsert(row);
      if (error) throw error;
    },
    /** A new RATION department (no parent), category or sub category; the same name under the same parent is that one. */
    add: async (parentId: string | null, name: string): Promise<string> => {
      // 0064 is not in the generated database types yet: a narrow untyped call.
      const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc("admin_add_category", { p_parent_id: parentId, p_name: name });
      if (error) throw error;
      return data as string;
    },
  },

  /**
   * A brand-new RATION product, on a sub category, from a dark store's or godown's inventory. Where it
   * goes: this store only, this store and the stores ticked (dark stores and godowns), or everywhere
   * (onto the active default list of each section given, default this store's: every store following
   * that list gets it). With no stock it waits, not offered, until its first stock comes in; the
   * opening stock goes in at this store.
   */
  addProductAt: async (
    storeId: string,
    item: { name: string; unit_label: string; category_id: string; mrp: number; price: number; tax_rate: number; quantity: number; description?: string },
    place: ProductPlacement = { placement: "store" },
  ): Promise<string> => {
    const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc("admin_add_product", {
      p_store_id: storeId,
      p_name: item.name,
      p_unit_label: item.unit_label,
      p_category_id: item.category_id,
      p_mrp: item.mrp,
      p_price: item.price,
      p_tax_rate: item.tax_rate,
      p_quantity: item.quantity,
      p_description: item.description || null,
      p_placement: place.placement,
      p_store_ids: place.placement === "stores" ? place.storeIds : null,
      p_lists: place.placement === "everywhere" ? place.lists : null,
    });
    if (error) throw error;
    return data as string;
  },

  coupons: {
    list: async (): Promise<CouponRow[]> => {
      // Archived coupons (used, then deleted) stay in the database for their redemptions only.
      const { data, error } = await (client as unknown as SupabaseClient).from("coupons").select("*").is("deleted_at", null).order("code");
      if (error) throw error;
      return (data ?? []) as unknown as CouponRow[];
    },
    upsert: async (row: Partial<CouponRow> & Pick<CouponRow, "code" | "title" | "discount_type">): Promise<void> => {
      const { error } = await client.from("coupons").upsert(row as never);
      if (error) throw error;
    },
    /** Deletes a coupon nobody used; a used one is archived (switched off and hidden here). */
    remove: async (id: string): Promise<"deleted" | "archived"> => {
      const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc("admin_delete_coupon", { p_id: id });
      if (error) throw error;
      return data as "deleted" | "archived";
    },
  },

  banners: {
    list: async (): Promise<BannerRow[]> => {
      const { data, error } = await client.from("banners").select("*").order("sort_order");
      if (error) throw error;
      return (data ?? []) as unknown as BannerRow[];
    },
    upsert: async (row: Partial<BannerRow> & Pick<BannerRow, "image_url">): Promise<void> => {
      const { error } = await client.from("banners").upsert(row as never);
      if (error) throw error;
    },
    remove: async (id: string): Promise<void> => {
      const { error } = await client.from("banners").delete().eq("id", id);
      if (error) throw error;
    },
  },

  people: {
    riders: async (): Promise<RiderRow[]> => {
      const { data, error } = await client.from("profiles").select("id, full_name, phone").eq("role", "rider").order("full_name");
      if (error) throw error;
      return (data ?? []) as RiderRow[];
    },
    customers: async (limit = 200): Promise<CustomerRow[]> => {
      const { data, error } = await client.from("profiles").select("id, phone, full_name, role, wallet_balance, created_at").order("created_at", { ascending: false }).limit(limit);
      if (error) throw error;
      return (data ?? []) as CustomerRow[];
    },
    setRole: async (userId: string, role: Exclude<PersonRole, "partner">): Promise<void> => {
      const { error } = await client.rpc("staff_set_role", { p_user_id: userId, p_role: role });
      if (error) throw error;
    },
    /** Creates or updates the person (supabase/functions/add-person). */
    add: (input: AddPersonInput) => invokeAdmin<AddPersonResult>(client, "add-person", { ...input }),
    /** Removes their access, and their login when nothing refers to them (supabase/functions/remove-person). */
    remove: (userId: string) => invokeAdmin<{ deleted: boolean }>(client, "remove-person", { user_id: userId }),
  },

  sections: {
    list: async (): Promise<SectionRow[]> => {
      const { data, error } = await client.from("sections").select("channel, name, tagline, is_enabled, invite_only, closed_message, sort_order").order("sort_order");
      if (error) throw error;
      return (data ?? []) as SectionRow[];
    },
    update: async (channel: SectionRow["channel"], patch: Partial<Omit<SectionRow, "channel">>): Promise<void> => {
      const { error } = await client.from("sections").update(patch).eq("channel", channel);
      if (error) throw error;
    },
  },

  invites: {
    list: (): Promise<InviteRow[]> =>
      fetchAll<InviteRow>((from, to) => client.from("invites").select("phone, channels, note, created_at").order("created_at", { ascending: false }).range(from, to)),
    /** phone: 10-digit Indian mobile, with or without +91. channels null = every section. */
    add: async (phone: string, channels: string[] | null, note: string | null): Promise<void> => {
      const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
      const e164 = digits.length === 10 ? `91${digits}` : digits;
      const { error } = await client.from("invites").upsert({ phone: e164, channels, note });
      if (error) throw error;
    },
    remove: async (phone: string): Promise<void> => {
      const { error } = await client.from("invites").delete().eq("phone", phone);
      if (error) throw error;
    },
  },

  waitlist: {
    list: (): Promise<WaitlistRow[]> =>
      fetchAll<WaitlistRow>((from, to) =>
        client.from("waitlist").select("id, user_id, channel, pincode, lat, lng, created_at, notified_at, profiles(phone, full_name)").order("created_at", { ascending: false }).range(from, to),
      ),
    markNotified: async (ids: string[]): Promise<void> => {
      const { error } = await client.from("waitlist").update({ notified_at: new Date().toISOString() }).in("id", ids);
      if (error) throw error;
    },
  },

  slots: {
    windows: async (storeId: string): Promise<SlotWindowRow[]> => {
      const { data, error } = await client.from("delivery_slot_windows").select("id, store_id, start_time, end_time, capacity, is_active").eq("store_id", storeId).order("start_time");
      if (error) throw error;
      return (data ?? []) as SlotWindowRow[];
    },
    upsert: async (row: Partial<SlotWindowRow> & Pick<SlotWindowRow, "store_id" | "start_time" | "end_time" | "capacity">): Promise<void> => {
      const { error } = await client.from("delivery_slot_windows").upsert(row);
      if (error) throw error;
    },
    remove: async (id: string): Promise<void> => {
      const { error } = await client.from("delivery_slot_windows").delete().eq("id", id);
      if (error) throw error;
    },
  },

  stock: {
    /** Latest register entries at a location (optionally for one product). */
    movements: async (storeId: string, productId?: string, limit = 200): Promise<StockMovementRow[]> => {
      // The unit cost is not readable from the table (0087): admins, and a shop's own people for
      // their shop, get it from admin_stock_line_costs; everyone else sees none.
      let q = client.from("stock_movements")
        .select("id, store_id, product_id, kind, quantity, quantity_after, reference, note, influx_id, ticket_id, created_at, products(name, unit_label), batch_allocations(quantity, stock_batches(batch_code, source:stock_movements!stock_batches_source_movement_id_fkey(influx_id)))")
        .eq("store_id", storeId);
      if (productId) q = q.eq("product_id", productId);
      const { data, error } = await q.order("created_at", { ascending: false }).limit(limit);
      if (error) throw error;
      const rows = (data ?? []) as unknown as Omit<StockMovementRow, "unit_cost">[];
      const costs = new Map<string, number>();
      if (rows.length) {
        const c = await (client as unknown as { rpc: UntypedRpc }).rpc("admin_stock_line_costs", { p_ids: rows.map((r) => r.id) });
        if (!c.error) for (const x of (c.data ?? []) as { id: string; unit_cost: number }[]) costs.set(x.id, x.unit_cost);
      }
      return rows.map((r) => ({ ...r, unit_cost: costs.get(r.id) ?? null }));
    },
    /**
     * Goods in (intake, return) or out (outtake, damage). quantity is positive; unitCost in paise for
     * intake. Admins need no reason and may go below what open orders hold (never below 0).
     */
    record: async (storeId: string, productId: string, kind: StockKind, quantity: number, note?: string, reference?: string, unitCost?: number | null, batch?: { code?: string | null; expiry?: string | null }): Promise<number> => {
      const { data, error } = await client.rpc("staff_record_stock", {
        p_store_id: storeId, p_product_id: productId, p_kind: kind, p_quantity: quantity, p_note: note || undefined, p_reference: reference || undefined,
        p_unit_cost: unitCost ?? undefined, p_batch_code: batch?.code || undefined, p_expiry: batch?.expiry || undefined,
      });
      if (error) throw error;
      return data as number;
    },
    transfer: async (fromStore: string, toStore: string, productId: string, quantity: number, note?: string): Promise<string> => {
      const { data, error } = await client.rpc("staff_transfer_stock", { p_from_store: fromStore, p_to_store: toStore, p_product_id: productId, p_quantity: quantity, p_note: note || undefined });
      if (error) throw error;
      return data as string;
    },
    count: async (storeId: string, productId: string, counted: number, note?: string): Promise<number> => {
      const { data, error } = await client.rpc("staff_count_stock", { p_store_id: storeId, p_product_id: productId, p_counted: counted, p_note: note || undefined });
      if (error) throw error;
      return data as number;
    },
  },

  /** Batches and expiry at a location; tracing and blocking (recalls). */
  batches: {
    list: async (storeId: string, opts: { productId?: string; view?: "expiring" | "blocked" | "all"; days?: number } = {}): Promise<StockBatchRow[]> => {
      let q = client.from("stock_batches").select("id, store_id, product_id, batch_code, expiry_date, received_at, reference, quantity_received, quantity_left, status, held, status_reason, status_at, source_movement_id, products(name, unit_label, item_code), source:stock_movements!stock_batches_source_movement_id_fkey(influx_id)").eq("store_id", storeId);
      if (opts.productId) q = q.eq("product_id", opts.productId);
      if (opts.view === "blocked") q = q.eq("status", "blocked");
      else if (opts.view === "expiring") {
        const until = addDays(indiaDay(), opts.days ?? 14); // India days, like the expiry dates
        q = q.eq("status", "active").gt("quantity_left", 0).not("expiry_date", "is", null).lte("expiry_date", until);
      } else q = q.or("quantity_left.gt.0,held.gt.0");
      const { data, error } = await q.order("expiry_date", { ascending: true, nullsFirst: false }).limit(500);
      if (error) throw error;
      return (data ?? []) as unknown as StockBatchRow[];
    },
    trace: async (batchId: string): Promise<BatchTrace> => {
      const { data, error } = await client.rpc("admin_batch_trace", { p_batch_id: batchId });
      if (error) throw error;
      return data as unknown as BatchTrace;
    },
    setStatus: async (batchId: string, action: "block" | "unblock" | "write_off", reason?: string): Promise<void> => {
      const { error } = await client.rpc("admin_set_batch_status", { p_batch_id: batchId, p_action: action, p_reason: reason || undefined });
      if (error) throw error;
    },
  },

  /** "Can't find this item" while packing, and which items to count first. */
  stockChecks: {
    priorities: async (storeId: string, limit = 50): Promise<StockCheckRow[]> => {
      const { data, error } = await client.rpc("stock_check_priorities", { p_store_id: storeId, p_limit: limit });
      if (error) throw error;
      return (data ?? []) as unknown as StockCheckRow[];
    },
    openReports: async (storeId: string): Promise<PickFailureRow[]> => {
      const { data, error } = await client.from("pick_failures").select("id, store_id, product_id, order_id, kind, note, created_at, products(name, unit_label, item_code)").eq("store_id", storeId).is("resolved_at", null).order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return (data ?? []) as unknown as PickFailureRow[];
    },
    reportCantFind: async (orderItemId: string, note?: string): Promise<void> => {
      const { error } = await client.rpc("report_pick_failure", { p_order_item_id: orderItemId, p_note: note || undefined });
      if (error) throw error;
    },
    resolve: async (storeId: string, productId: string, resolution?: string): Promise<number> => {
      const { data, error } = await client.rpc("resolve_pick_failures", { p_store_id: storeId, p_product_id: productId, p_resolution: resolution || undefined });
      if (error) throw error;
      return data as number;
    },
    setBin: async (storeId: string, productId: string, bin: string): Promise<void> => {
      const { error } = await client.rpc("set_item_bin", { p_store_id: storeId, p_product_id: productId, p_bin: bin });
      if (error) throw error;
    },
  },

  /** Admins: whether automatic assignment may give them deliveries (while online in the delivery app). */
  autoWork: {
    deliveries: async (userId: string): Promise<boolean> => {
      const { data, error } = await client.from("admin_auto_work").select("deliveries").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return data?.deliveries ?? false;
    },
    setDeliveries: async (on: boolean): Promise<boolean> => {
      const { data, error } = await client.rpc("admin_set_auto_deliveries", { p_on: on });
      if (error) throw error;
      return !!data;
    },
  },

  retailers: {
    /** A shop's own items, for admins to review (and hide). */
    shopItems: async (storeId: string): Promise<ProductRow[]> => {
      const { data, error } = await client.from("products").select("id, item_code, barcode, category_id, brand_id, name, slug, description, unit_label, mrp, price, tax_rate, images, tags, is_veg, is_active, owner_store_id, admin_hidden").eq("owner_store_id", storeId).order("name");
      if (error) throw error;
      return (data ?? []) as ProductRow[];
    },
    hideShopItem: async (productId: string, hidden: boolean): Promise<void> => {
      const { error } = await client.rpc("admin_hide_shop_item", { p_product_id: productId, p_hidden: hidden });
      if (error) throw error;
    },
    members: async (storeId: string): Promise<{ user_id: string; role: string; profiles: { phone: string | null; full_name: string | null } | null }[]> => {
      const { data, error } = await client.from("store_members").select("user_id, role, profiles(phone, full_name)").eq("store_id", storeId);
      if (error) throw error;
      return (data ?? []) as unknown as { user_id: string; role: string; profiles: { phone: string | null; full_name: string | null } | null }[];
    },
    /** The company owner only (admin_add_store_member). The person must have logged in to the RATION app or website once. */
    addMember: async (storeId: string, phone: string, role: "owner" | "staff"): Promise<void> => {
      const { error } = await client.rpc("admin_add_store_member", { p_store_id: storeId, p_phone: phone, p_role: role });
      if (error) throw error;
    },
    /** Takes an owner or staff member off a shop (retailers only; the shop's own team tool, which admins may use). */
    removeMember: async (storeId: string, userId: string): Promise<void> => {
      const { error } = await client.rpc("partner_remove_member", { p_store_id: storeId, p_user_id: userId });
      if (error) throw error;
    },
  },

  cash: {
    /** One day (YYYY-MM-DD, India time; default today) per rider: cash and UPI collected, handed over, still due. */
    reconciliation: async (storeId: string | null, day?: string): Promise<CashRow[]> => {
      const { data, error } = await client.rpc("cash_reconciliation", { p_day: day, p_store_id: storeId ?? undefined });
      if (error) throw error;
      return (data ?? []) as CashRow[];
    },
    recordHandover: async (storeId: string, riderId: string, amount: number, note?: string): Promise<void> => {
      const { error } = await client.rpc("staff_record_handover", { p_store_id: storeId, p_rider_id: riderId, p_amount: amount, p_note: note || undefined });
      if (error) throw error;
    },
    // riders build (0163, R12): not in the generated database types yet: narrow untyped calls.
    /** One rider's handovers on a day (YYYY-MM-DD, India time) at a location (or all). */
    handovers: async (day: string, riderId: string, storeId: string | null): Promise<CashHandover[]> => {
      const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc("staff_cash_handovers", { p_day: day, p_rider_id: riderId, p_store_id: storeId });
      if (error) throw error;
      return (data ?? []) as CashHandover[];
    },
    /** Admins: a handover corrected (0 when recorded by mistake), with a reason; logged under the admin. */
    correctHandover: async (id: string, amount: number, reason: string): Promise<void> => {
      const { error } = await (client as unknown as { rpc: UntypedRpc }).rpc("admin_correct_handover", { p_id: id, p_amount: amount, p_reason: reason });
      if (error) throw error;
    },
  },

  uploadImage: async (bucket: "product-images" | "banners", file: File | Blob, path: string): Promise<string> => {
    const { error } = await client.storage.from(bucket).upload(path, file, { upsert: true, contentType: file.type || "image/jpeg" });
    if (error) throw error;
    return client.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  },
});

export type AdminApi = ReturnType<typeof createAdminApi>;
