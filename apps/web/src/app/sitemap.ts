import type { MetadataRoute } from "next";

import { env } from "@/lib/env";
import { sitemapEntries } from "@/lib/seo";

// Read when asked (once an hour at most), never while building: the catalogue changes daily.
export const dynamic = "force-dynamic";
export const revalidate = 3600;

/** Every product and category page customers can see, and the public pages. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { categories, products } = await sitemapEntries();
  const page = (path: string, changeFrequency: "daily" | "weekly" | "monthly", priority: number, lastModified?: string | null) => ({
    url: `${env.siteUrl}${path}`,
    changeFrequency,
    priority,
    ...(lastModified ? { lastModified: new Date(lastModified) } : {}),
  });
  return [
    page("/", "daily", 1),
    page("/categories", "weekly", 0.8),
    ...categories.map((c) => page(`/category/${encodeURIComponent(c.slug)}`, "daily", 0.7)),
    ...products.map((p) => page(`/product/${encodeURIComponent(p.slug)}`, "weekly", 0.6, p.updated_at)),
    ...["/about", "/contact", "/download", "/terms", "/privacy", "/refunds", "/shipping"].map((p) => page(p, "monthly", 0.3)),
  ];
}
