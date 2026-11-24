"use client";

import { ratingText, type Product } from "@ration/api";

import { useShownRating } from "@/lib/browse";

/** "★ 4.3 (12)": customers' stars, only once the product has enough ratings for its price. */
export function Stars({ product, large }: { product: Pick<Product, "price" | "rating_avg" | "rating_count">; large?: boolean }) {
  const r = useShownRating(product);
  if (!r) return null;
  return (
    <span className={`inline-flex items-center gap-1 ${large ? "text-sm" : "text-xs"}`} aria-label={`Rated ${ratingText(r.avg)} out of 5 by ${r.count} customers`}>
      <span className="text-gold-text" aria-hidden>★</span>
      <span className="font-semibold" aria-hidden>{ratingText(r.avg)}</span>
      <span className="text-muted" aria-hidden>({r.count})</span>
    </span>
  );
}
