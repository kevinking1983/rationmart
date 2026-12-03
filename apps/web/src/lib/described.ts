/**
 * The cached part of a catalogue page (speed build, 0152; next-level review point 22).
 *
 * Product and category pages are saved at Cloudflare for up to 5 minutes (next.config.ts), so what the
 * server puts in them is only the description: the photo, the name and brand, the description, the
 * photo's credit and the category. Price, MRP, offers, coupons, stock, the most one customer may buy,
 * the pack size or weight, the veg mark and the delivery time are never in a saved page: the page
 * reads them live from the customer's store after it opens (catalogApi.product), and the cart,
 * checkout and order always read the server's own record.
 *
 * Pure (no server-only import) so scripts/speed.test.mjs can check the split: that test fails if a
 * money or stock field reaches the cached part.
 */

/** The only fields a saved product page carries. */
export const DESCRIBED_PRODUCT_FIELDS = ["id", "slug", "name", "brand_name", "description", "images", "image_credit", "category_id"] as const;

/** Never in a saved page (always live): money, stock, limits, pack size, veg mark, delivery time. */
export const LIVE_ONLY_FIELDS = [
  "price", "mrp", "price_override", "offer", "offers", "coupon", "coupons", "discount", "available", "in_stock", "few_left", "stock",
  "store_stock", "inventory", "max_per_customer", "max_qty", "max_per_order", "unit_label", "pack_size", "weight", "net_quantity",
  "is_veg", "promise", "promise_minutes", "delivery", "eta", "orderable", "sizes",
] as const;

/** The columns the server reads for a saved product page (products, with the brand's name). */
export const DESCRIBED_PRODUCT_SELECT = "id, slug, name, description, images, image_credit, category_id, brands(name)";

export interface DescribedProduct {
  id: string;
  slug: string;
  name: string;
  brand_name: string | null;
  description: string | null;
  images: string[];
  image_credit: string | null;
  category_id: string | null;
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/**
 * The description-only copy of a product row (a products row with brands(name), or a full product):
 * only DESCRIBED_PRODUCT_FIELDS, whatever else the row has. Null without an id, a slug and a name, and
 * for a product with no photo (never shown, 0108).
 */
export const describedProduct = (row: unknown): DescribedProduct | null => {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const id = text(r.id);
  const slug = text(r.slug);
  const name = text(r.name);
  const images = Array.isArray(r.images) ? r.images.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  if (!id || !slug || !name || !images.length) return null;
  const brands = r.brands as { name?: unknown } | null | undefined;
  return {
    id,
    slug,
    name,
    brand_name: text(r.brand_name) ?? text(brands?.name),
    description: text(r.description),
    images,
    image_credit: text(r.image_credit),
    category_id: text(r.category_id),
  };
};

/** The preview line under a shared link: brand and description only (the price is live, never saved). */
export const describedPreview = (p: DescribedProduct): string => [p.brand_name, p.description?.slice(0, 160)].filter(Boolean).join(" · ") || p.name;

/** The Cache-Control of a saved catalogue page: Cloudflare keeps it 5 minutes, browsers ask each time. */
export const CATALOG_PAGE_CACHE = "public, max-age=0, s-maxage=300, stale-while-revalidate=60";
