"use client";

import type { CategoryRow, ProductRow } from "@ration/api";
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "./supabase";

// The database functions and columns here (0086, and products.weight_g from 0085) are newer than the
// generated types: an untyped client, with the shapes written out below.
const db = supabase as unknown as SupabaseClient;

const rpc = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** Every row of a table read in pages of 1000 (PostgREST's limit). */
const fetchAll = async <T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T[]> => {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
};

// ---------------------------------------------------------------------------------------------
// Orders: search, filters and export
// ---------------------------------------------------------------------------------------------
export interface OrderFilters {
  /** Order number, customer name or phone (any part of it). */
  q?: string;
  statuses?: string[];
  channel?: string;
  store_id?: string;
  payment_method?: string;
  /** Days, India time, both included (YYYY-MM-DD). */
  from?: string;
  to?: string;
  customer_id?: string;
  failed?: boolean;
}

export interface OrderSearchRow {
  id: string;
  order_number: string;
  created_at: string;
  status: string;
  channel: "ten_min" | "two_day" | "b2b";
  payment_method: string;
  store_id: string;
  store_name: string;
  store_code: string;
  customer_id: string;
  customer_name: string | null;
  customer_phone: string | null;
  items: number;
  units: number;
  subtotal: number;
  discount: number;
  delivery_fee: number;
  handling_fee: number;
  tip: number;
  total: number;
  coupon_code: string | null;
  rider_name: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  failed: boolean;
  total_count: number;
}

/** Empty values are left out, so they do not filter. */
const clean = (f: OrderFilters) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)));

export const searchOrders = (filters: OrderFilters, limit = 50, offset = 0) =>
  rpc<OrderSearchRow[]>("console_order_search", { p_filters: clean(filters), p_limit: limit, p_offset: offset });

/** Every matching order for the export, 1000 at a time, up to `max`. */
export const allOrders = async (filters: OrderFilters, max = 50_000): Promise<OrderSearchRow[]> => {
  const out: OrderSearchRow[] = [];
  for (let offset = 0; offset < max; offset += 1000) {
    const page = await searchOrders(filters, 1000, offset);
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
};

// ---------------------------------------------------------------------------------------------
// Products: the form's extra fields and the export
// ---------------------------------------------------------------------------------------------
export type ConsoleProduct = ProductRow & {
  hsn_code: string | null;
  orderable: boolean;
  image_credit: string | null;
  /** Weight in grams (0085, the riders' bag weight). */
  weight_g: number | null;
  /** Cold chain (0088): chilled (2 to 8 °C) or frozen (−18 °C); null for a shelf item. */
  cold_chain: "chilled" | "frozen" | null;
  /** Average shelf life in days (0109): the best before when the pack's text is empty. */
  shelf_life_days?: number | null;
};

const PRODUCT_COLUMNS =
  "id, item_code, barcode, category_id, brand_id, name, slug, description, unit_label, mrp, price, tax_rate, images, tags, is_veg, is_active, owner_store_id, admin_hidden, group_id, is_basin, packed_by, manufacturer, manufacturer_address, country_of_origin, best_before, customer_care, hsn_code, orderable, image_credit, weight_g, cold_chain, shelf_life_days";

export const listProducts = (): Promise<ConsoleProduct[]> =>
  fetchAll<ConsoleProduct>((from, to) => db.from("products").select(PRODUCT_COLUMNS).order("name").order("id").range(from, to));

/** Saves the form (admins; the database checks prices, HSN and the rest). Sizes' own fields are not sent. */
export const saveProduct = async (row: Partial<ConsoleProduct>): Promise<ConsoleProduct> => {
  const fields: Partial<ConsoleProduct> = { ...row };
  for (const k of ["group_id", "is_basin", "item_code", "owner_store_id", "admin_hidden"] as const) delete fields[k];
  const { data, error } = await db.from("products").upsert(fields).select(PRODUCT_COLUMNS).single();
  if (error) throw error;
  return data as ConsoleProduct;
};

export interface BrandRow {
  id: string;
  name: string;
  slug: string;
  /** The brand's own details (0109), inherited by its products. */
  manufacturer?: string | null;
  manufacturer_address?: string | null;
  country_of_origin?: string | null;
  customer_care?: string | null;
}

export const listBrands = async (): Promise<BrandRow[]> => {
  const { data, error } = await db.from("brands").select("id, name, slug, manufacturer, manufacturer_address, country_of_origin, customer_care").order("name");
  if (error) throw error;
  return (data ?? []) as BrandRow[];
};

/** A brand by name: the existing one (any case), or a new one. */
export const brandByName = async (name: string, brands: BrandRow[]): Promise<string> => {
  const n = name.trim();
  const found = brands.find((b) => b.name.toLowerCase() === n.toLowerCase());
  if (found) return found.id;
  const slug = n.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "brand";
  const { data, error } = await db.from("brands").insert({ name: n, slug: brands.some((b) => b.slug === slug) ? `${slug}-${Date.now().toString(36)}` : slug }).select("id").single();
  if (error) throw error;
  return (data as { id: string }).id;
};

/** Each product's shelves (its sub categories), for the export's subcategories column. */
export const productShelves = async (): Promise<Map<string, string[]>> => {
  const rows = await fetchAll<{ product_id: string; category_id: string; sort_order: number }>((from, to) =>
    db.from("product_categories").select("product_id, category_id, sort_order").order("product_id").order("sort_order").order("category_id").range(from, to),
  );
  const m = new Map<string, string[]>();
  for (const r of rows) m.set(r.product_id, [...(m.get(r.product_id) ?? []), r.category_id]);
  return m;
};

// ---------------------------------------------------------------------------------------------
// Categories with their icon and description
// ---------------------------------------------------------------------------------------------
export type ConsoleCategory = CategoryRow & { icon: string | null; description: string | null };

export const listCategories = async (): Promise<ConsoleCategory[]> => {
  // RATION's tree only: shops' own categories are theirs.
  const { data, error } = await db.from("categories").select("id, parent_id, name, slug, image_url, sort_order, is_active, icon, description").is("owner_store_id", null).order("sort_order").order("name");
  if (error) throw error;
  return (data ?? []) as ConsoleCategory[];
};

export const saveCategory = async (row: Partial<ConsoleCategory> & Pick<ConsoleCategory, "name" | "slug">): Promise<void> => {
  const { error } = await db.from("categories").upsert(row);
  if (error) throw error;
};

// ---------------------------------------------------------------------------------------------
// People and the customer page
// ---------------------------------------------------------------------------------------------
export interface PersonRow {
  id: string;
  phone: string | null;
  full_name: string | null;
  email: string | null;
  role: string;
  wallet_balance: number;
  created_at: string;
  orders: number;
  last_order_at: string | null;
  total_count: number;
}

export const searchPeople = (q: string, role: string | null, limit = 50, offset = 0) =>
  rpc<PersonRow[]>("admin_people_search", { p_query: q || null, p_role: role || null, p_limit: limit, p_offset: offset });

export interface CustomerPage {
  profile: { id: string; phone: string | null; full_name: string | null; email: string | null; role: string; wallet_balance: number; referral_code: string | null; created_at: string; referred_by: string | null };
  stats: { orders: number; delivered: number; cancelled: number; spent: number; first_at: string | null; last_at: string | null };
  addresses: { id: string; label: string; recipient_name: string | null; recipient_phone: string | null; line1: string; line2: string | null; landmark: string | null; city: string; pincode: string; is_default: boolean }[];
  wallet: { amount: number; kind: string; note: string | null; created_at: string; order_id: string | null; order_number: string | null }[];
  tickets: { id: string; ticket_number: string; category: string; status: string; priority: string; created_at: string; resolved_at: string | null; order_id: string | null; order_number: string | null }[];
}

export const customerPage = (userId: string) => rpc<CustomerPage>("admin_customer", { p_user_id: userId });

// ---------------------------------------------------------------------------------------------
// Private notes on an order
// ---------------------------------------------------------------------------------------------
export interface OrderNote {
  id: string;
  body: string;
  show_to_rider: boolean;
  created_at: string;
  author_id: string | null;
  author_name: string | null;
  author_role: string | null;
}

export const orderNotes = (orderId: string) => rpc<OrderNote[]>("order_notes_list", { p_order_id: orderId });
export const addOrderNote = (orderId: string, body: string, showToRider: boolean) =>
  rpc<string>("order_note_add", { p_order_id: orderId, p_body: body, p_show_to_rider: showToRider });

// ---------------------------------------------------------------------------------------------
// Orders nobody accepts (fixed rules in Settings)
// ---------------------------------------------------------------------------------------------
export interface WaitingOrder {
  id: string;
  order_number: string;
  channel: string;
  status: string;
  store_name: string;
  store_code: string;
  waiting_since: string;
  minutes: number;
  stage: "store" | "admins" | "cancel";
  store_alerted_at: string | null;
  store_people: number;
  admins_alerted_at: string | null;
}

export const waitingOrders = () => rpc<WaitingOrder[]>("admin_waiting_orders");

export interface OrderWaitRules {
  ten_min_store_min: number;
  b2b_store_min: number;
  admins_after_min: number;
  ten_min_cancel_min: number;
  b2b_cancel_min: number;
  updated_at?: string;
}

export const orderWaitRules = () => rpc<OrderWaitRules>("admin_order_wait_rules");
export const setOrderWaitRules = (rules: Partial<OrderWaitRules>) => rpc<OrderWaitRules>("admin_set_order_wait_rules", { p_rules: rules });
