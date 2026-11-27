import type { Metadata } from "next";

import { env } from "@/lib/env";
import { seoCategory } from "@/lib/seo";

import { CategoryClient } from "./CategoryClient";

type Props = { params: Promise<{ slug: string }> };

export const dynamic = "force-dynamic";

// The products follow the customer's store; search engines and shared links get the category's name.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const c = await seoCategory(slug);
  if (!c) return { title: "Category" };
  const url = `${env.siteUrl}/category/${encodeURIComponent(slug)}`;
  const description = c.description ?? `${c.name}: fresh stock from your nearest RationMart store, delivered in minutes.`;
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
