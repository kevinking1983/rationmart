import type { SupabaseClient } from "@supabase/supabase-js";

import type { Client } from "./client";

/**
 * Product details the law requires (0109), for the Business Console (admins): what a product shows
 * and still lacks, the "Researched, to review" marks (source, how sure, Reviewed or an edit clears
 * them, with who and when), Console > Products > To review, and the shelf life by kind (Settings).
 * The research was loaded under the owner's permission of 26 Nov 2026; the prime review before
 * launch works through the marks. Customers never see them.
 */

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};
const raw = (client: Client) => client as unknown as SupabaseClient;

export type MarkField = "manufacturer" | "manufacturer_address" | "customer_care" | "country_of_origin" | "maker_kind" | "tax_rate" | "price" | "shelf_life_days";
export type MakerKind = "manufacturer" | "packer" | "importer" | "marketer";

export const MARK_FIELD_LABEL: Record<MarkField, string> = {
  manufacturer: "Manufacturer or packer",
  manufacturer_address: "Address",
  customer_care: "Consumer care",
  country_of_origin: "Country of origin",
  maker_kind: "Manufacturer, packer, importer or marketer",
  tax_rate: "GST rate",
  price: "Price (from the price per kg, litre or piece)",
  shelf_life_days: "Shelf life",
};

export const MAKER_KIND_LABEL: Record<MakerKind, string> = { manufacturer: "Manufacturer", packer: "Packer", importer: "Importer", marketer: "Marketer" };

/** A marked value as a person reads it: "₹60", "5%", "180 days", "Packer". */
export const markValueText = (field: MarkField, value: string): string => {
  if (field === "price") return `₹${(Number(value) / 100).toFixed(Number(value) % 100 ? 2 : 0)}`;
  if (field === "tax_rate") return `${Number(value)}%`;
  if (field === "shelf_life_days") return `${value} day${value === "1" ? "" : "s"}`;
  if (field === "maker_kind") return MAKER_KIND_LABEL[value as MakerKind] ?? value;
  return value;
};

/** The first web address in a source ("GST: notification 2/2017 ...: https://... (checked 26 Nov 2026)"), opened as a link; null for plain words. */
export const sourceUrl = (source: string): string | null => /https?:\/\/[^\s()<>]+[^\s()<>.,;:]/i.exec(source)?.[0] ?? null;

export interface ValueMark {
  id: number;
  /** On the brand (every product of the brand shows it) or on this product. */
  target: "brand" | "product";
  product_id: string | null;
  brand_id: string | null;
  field: MarkField;
  value: string;
  source: string;
  confidence: "high" | "medium" | "low" | null;
  /** Where it came from ("images-v1 batch 3"). */
  batch: string | null;
  /** The research's own words on its sources and doubts. */
  notes?: string | null;
  status: "to_review" | "reviewed" | "edited" | "replaced";
  created_at: string;
  decided_by: string | null;
  decided_at: string | null;
}

export interface LegalDetails {
  product_id: string;
  kind: "packed" | "loose";
  maker: string | null;
  maker_label: string;
  address: string | null;
  country_of_origin: string | null;
  customer_care: string | null;
  net_quantity: string | null;
  best_before: string | null;
  shelf_life_days: number | null;
  /** Fields the product takes from its brand. */
  inherited: string[];
  /** Required details still missing, in plain words ("address", "best before"). */
  missing: string[];
}

export interface BrandDetails {
  id: string;
  name: string;
  manufacturer: string | null;
  manufacturer_address: string | null;
  customer_care: string | null;
  country_of_origin: string | null;
  maker_kind: MakerKind | null;
  /** How many products the brand has (they all show its details). */
  products: number;
}

export interface ProductLegal {
  details: LegalDetails | null;
  brand: BrandDetails | null;
  /** Per field: the open mark, else the last decision (on the product and on its brand). */
  marks: ValueMark[];
  /** Backup batches the product is parked in. */
  parked: { section: "dark_store" | "godown" | "retailer"; batch: number; label: string }[];
}

export interface ToReviewItem extends ValueMark {
  brand: string | null;
  product: string | null;
  unit_label: string | null;
  slug: string | null;
  /** A brand's mark: how many products show it. */
  brand_products: number | null;
}

export interface ToReview {
  total: number;
  items: ToReviewItem[];
  batches: { batch: string | null; n: number }[];
  brands: { id: string; name: string; n: number }[];
  fields: { field: MarkField; n: number }[];
}

export interface ShelfLifeRule {
  category_slug: string;
  category: string | null;
  days: number;
  /** "6 months from packing". */
  best_before: string;
  /** Research behind it (null: set by the team). */
  source: string | null;
  confidence: "high" | "medium" | "low" | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  updated_by: string | null;
  updated_at: string;
}

export const describeDetailsError = (message: string): string | null =>
  ({
    BAD_DAYS: "The shelf life is a whole number of days, from 1 to 3650.",
    BAD_CATEGORY: "Pick a category of RATION's catalogue.",
    TOO_MANY: "Too many at once. Narrow the list and try again.",
    NOT_FOUND: "That product is not there any more.",
  })[message] ?? null;

export const createProductDetailsApi = (client: Client) => ({
  /** A product's details as its page shows them, what is missing, its brand's details and the marks. */
  productLegal: (productId: string): Promise<ProductLegal> => call<ProductLegal>(client, "admin_product_legal", { p_product_id: productId }),

  /** Console > Products > To review: the open marks, by batch, brand or field (100 a page). */
  toReview: (filter: { batch?: string | null; brandId?: string | null; field?: MarkField | null } = {}, offset = 0, limit = 100): Promise<ToReview> =>
    call<ToReview>(client, "admin_details_to_review", { p_batch: filter.batch ?? null, p_brand_id: filter.brandId ?? null, p_field: filter.field ?? null, p_limit: limit, p_offset: offset }),

  /** "Reviewed": the values are right. Returns how many marks were cleared. */
  markReviewed: (markIds: number[]): Promise<number> => call<number>(client, "admin_details_mark_reviewed", { p_mark_ids: markIds }),

  /** A brand's own details (an edit of a marked value clears its mark, under the admin's name). Empty text clears a value. */
  saveBrand: async (brandId: string, fields: Partial<Pick<BrandDetails, "manufacturer" | "manufacturer_address" | "customer_care" | "country_of_origin" | "maker_kind">>): Promise<void> => {
    const clean = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === "string" ? v.trim() || null : v]));
    const { error } = await raw(client).from("brands").update(clean).eq("id", brandId);
    if (error) throw error;
  },

  shelfLife: {
    list: (): Promise<ShelfLifeRule[]> => call<ShelfLifeRule[]>(client, "admin_shelf_life_rules"),
    /** Sets a kind's shelf life in days (null removes it). Counts as reviewed. */
    set: (categorySlug: string, days: number | null): Promise<void> => call<void>(client, "admin_shelf_life_set", { p_category_slug: categorySlug, p_days: days }),
    reviewed: (categorySlug: string): Promise<void> => call<void>(client, "admin_shelf_life_reviewed", { p_category_slug: categorySlug }),
  },
});
