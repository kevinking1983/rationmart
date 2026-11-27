import "server-only";

import { DEFAULT_CATALOG_SETTINGS, type CatalogSettings, type SeoProduct } from "@ration/api";
import { createClient } from "@supabase/supabase-js";

import { env } from "./env";

/**
 * Server-side reads for search engines and link previews: the public catalogue only (the app key,
 * no login, no cookies). Any failure means "no extra details", never a broken page.
 */
const db = () => createClient(env.supabaseUrl, env.supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });

type Row = {
  id: string; slug: string; name: string; description: string | null; unit_label: string; price: number; mrp: number; images: string[] | null;
  rating_avg: number | string | null; rating_count: number | null; brands: { name: string } | null; inventory: { listed: boolean; available: number | null }[];
};

export const seoProduct = async (slug: string): Promise<SeoProduct | null> => {
  try {
    const { data } = await db()
      .from("products")
      .select("id, slug, name, description, unit_label, price, mrp, images, rating_avg, rating_count, brands(name), inventory(listed, available)")
      .eq("slug", slug)
      .eq("is_active", true)
      .maybeSingle();
    const r = data as unknown as Row | null;
    // No photo, never seen (0108): no link preview or search-engine details for it either.
    if (!r || !(r.images ?? []).some((x) => x.trim())) return null;
    return {
      id: r.id, slug: r.slug, name: r.name, description: r.description, unit_label: r.unit_label, price: r.price, mrp: r.mrp, images: r.images ?? [],
      brand_name: r.brands?.name ?? null, rating_avg: r.rating_avg == null ? null : Number(r.rating_avg), rating_count: r.rating_count ?? 0,
      in_stock: (r.inventory ?? []).some((i) => i.listed && (i.available ?? 0) > 0),
    };
  } catch {
    return null;
  }
};

export const seoSettings = async (): Promise<CatalogSettings> => {
  try {
    const { data } = await db().from("catalog_settings").select("rating_min_low, rating_min_mid, rating_min_high, rating_band_low, rating_band_high, rating_edit_days, area_waitlist_months").maybeSingle();
    return { ...DEFAULT_CATALOG_SETTINGS, ...((data as Partial<CatalogSettings> | null) ?? {}) };
  } catch {
    return DEFAULT_CATALOG_SETTINGS;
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
