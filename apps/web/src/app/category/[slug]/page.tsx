import type { Metadata } from "next";

import { env } from "@/lib/env";
import { getOpeningSoon } from "@/lib/openingSoon";
import { seoCategory } from "@/lib/seo";

import { CategoryClient } from "./CategoryClient";
import { word } from "@ration/shared/src/words";

type Props = { params: Promise<{ slug: string }> };

// speed build (0152): saved (here up to a minute, at Cloudflare up to 5 minutes: next.config.ts). Only
// the category's name, description and photo are in it; its products, prices and stock are read live
// from the customer's store once the page opens. A Console change clears the saved copies.
export const revalidate = 60;
export const generateStaticParams = async (): Promise<{ slug: string }[]> => [];

// The products follow the customer's store; search engines and shared links get the category's name.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [c, soon] = await Promise.all([seoCategory(slug), getOpeningSoon()]);
  if (!c) return { title: word("category.category") };
  const url = `${env.siteUrl}/category/${encodeURIComponent(slug)}`;
  // Honest while Opening soon (waitlist build).
  const description = c.description ?? (soon.on ? `${c.name}: fresh stock from your nearest RationMart store. Opening soon in ${soon.city}.` : `${c.name}: fresh stock from your nearest RationMart store, delivered in minutes.`);
  return {
    title: c.name,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", url, siteName: "RationMart", title: c.name, description, images: c.image_url ? [{ url: c.image_url, alt: c.name }] : undefined },
  };
}

export default function CategoryPage() {
  return <CategoryClient />;
}
