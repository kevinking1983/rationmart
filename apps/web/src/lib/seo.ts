import "server-only";

import { createClient } from "@supabase/supabase-js";

import { DESCRIBED_PRODUCT_SELECT, describedProduct, type DescribedProduct } from "./described";
import { env } from "./env";

/**
 * Server-side reads for search engines and link previews: the public catalogue only (the app key,
 * no login, no cookies). Any failure means "no extra details", never a broken page.
 */
const db = () => createClient(env.supabaseUrl, env.supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });

/**
 * speed build (0152): a product page's description only (described.ts), for the saved copy at
 * Cloudflare: never a price, stock, pack size or veg mark. Null when it is not shown.
 */
export const describedProductBySlug = async (slug: string): Promise<DescribedProduct | null> => {
  try {
    const { data } = await db().from("products").select(DESCRIBED_PRODUCT_SELECT).eq("slug", slug).eq("is_active", true).is("owner_store_id", null).maybeSingle();
    return describedProduct(data);
  } catch {
    return null;
  }
};

export const seoCategory = async (slug: string): Promise<{ name: string; description: string | null; image_url: string | null } | null> => {
  try {
    const { data } = await db().from("categories").select("name, description, image_url").eq("slug", slug).eq("is_active", true).is("owner_store_id", null).maybeSingle();
    return (data as { name: string; description: string | null; image_url: string | null } | null) ?? null;
  } catch {
    return null;
  }
};

/** Every page search engines should know: categories and products customers can see. */
export const sitemapEntries = async (): Promise<{ categories: { slug: string }[]; products: { slug: string; updated_at: string | null }[] }> => {
  const client = db();
  const categories: { slug: string }[] = [];
  const products: { slug: string; updated_at: string | null }[] = [];
  try {
    const c = await client.from("categories").select("slug").eq("is_active", true).is("owner_store_id", null).order("slug");
    categories.push(...((c.data as { slug: string }[] | null) ?? []));
    // Products a location offers, 1,000 at a time (the API's page size).
    for (let from = 0; from < 50_000; from += 1000) {
      const p = await client.from("products").select("slug, updated_at, store_stock!inner(listed)").eq("is_active", true).is("owner_store_id", null).eq("store_stock.listed", true).order("slug").range(from, from + 999);
      const rows = (p.data as { slug: string; updated_at: string | null }[] | null) ?? [];
      const seen = new Set(products.map((x) => x.slug));
      products.push(...rows.filter((r) => !seen.has(r.slug)).map((r) => ({ slug: r.slug, updated_at: r.updated_at })));
      if (rows.length < 1000) break;
    }
  } catch {
    // The sitemap carries what it got.
  }
  return { categories, products };
};
