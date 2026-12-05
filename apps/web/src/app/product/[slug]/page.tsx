import { productUrl } from "@ration/api";
import type { Metadata } from "next";

import { describedPreview } from "@/lib/described";
import { env } from "@/lib/env";
import { describedProductBySlug } from "@/lib/seo";

import { ProductClient } from "./ProductClient";
import { word } from "@ration/shared/src/words";

type Props = { params: Promise<{ slug: string }> };

// speed build (0152): the page is saved (here up to a minute, at Cloudflare up to 5 minutes:
// next.config.ts) with the description only: photo, name, brand, description, category. The price,
// MRP, offers, stock, pack size, veg mark and delivery time are read live from the customer's store
// once the page opens (ProductClient), and so is the price search engines read (its structured data).
// A Console change to the description or photo clears the saved copies (cloudflare-purge).
export const revalidate = 60;
export const generateStaticParams = async (): Promise<{ slug: string }[]> => [];

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const p = await describedProductBySlug(slug);
  if (!p) return { title: word("product.product") };
  const url = productUrl(env.siteUrl, p.slug);
  const description = describedPreview(p);
  return {
    title: p.name,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", url, siteName: "RationMart", title: p.name, description, images: p.images.slice(0, 1).map((src) => ({ url: src, alt: p.name })) },
    twitter: { card: p.images.length ? "summary_large_image" : "summary", title: p.name, description },
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const described = await describedProductBySlug(slug);
  return <ProductClient described={described} />;
}
