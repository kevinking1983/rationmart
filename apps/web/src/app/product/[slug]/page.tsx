import { previewDescription, productStructuredData, productUrl } from "@ration/api";
import { formatInr } from "@ration/shared";
import type { Metadata } from "next";

import { env } from "@/lib/env";
import { seoProduct, seoSettings } from "@/lib/seo";

import { ProductClient } from "./ProductClient";

type Props = { params: Promise<{ slug: string }> };

// The page itself follows the customer's store (price and stock); search engines and shared links
// get the product's name, photo and RATION's price from here.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const p = await seoProduct(slug);
  if (!p) return { title: "Product" };
  const url = productUrl(env.siteUrl, p.slug);
  const description = previewDescription(p, formatInr(p.price));
  return {
    title: `${p.name} (${p.unit_label})`,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", url, siteName: "RationMart", title: `${p.name} · ${formatInr(p.price)}`, description, images: p.images.slice(0, 1).map((src) => ({ url: src, alt: p.name })) },
    twitter: { card: p.images.length ? "summary_large_image" : "summary", title: `${p.name} · ${formatInr(p.price)}`, description },
    other: { "product:price:amount": (p.price / 100).toFixed(2), "product:price:currency": "INR", "product:availability": p.in_stock ? "in stock" : "out of stock" },
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const [p, settings] = await Promise.all([seoProduct(slug), seoSettings()]);
  const data = p ? productStructuredData(p, productUrl(env.siteUrl, p.slug), settings) : null;
  return (
    <>
      {/* Escaped: a product name can never close the script tag. */}
      {data ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} /> : null}
      <ProductClient />
    </>
  );
}
