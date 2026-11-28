"use client";

import { buildCategoryTree, findCategory, type CategoryNode } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { ProductCard, useLocalNames } from "@/components/catalog/ProductCard";
import { Rail } from "@/components/ui";
import { catalogApi, queryKeys } from "@/lib/api";
import { useCategories } from "@/lib/categories";

const RAIL_SIZE = 12;

/**
 * Everyday shelves at the end of the home, in this order, so a new customer's home (no orders yet,
 * so no personal rows) is never empty. Missing or empty shelves are skipped.
 */
export const FEATURED_SHELVES = [
  "dairy-bread-eggs-milk",
  "atta-rice-dal-dal",
  "dairy-bread-eggs-bread-pav",
  "vegetables-fruits-fresh-vegetables",
  "vegetables-fruits-fresh-fruits",
  "chips-namkeen-chips-wafers",
  "drinks-juices-soft-drinks",
  "sweets-chocolates-chocolates",
  "bath-body-bathing-soaps",
  "cleaners-repellents-liquid-detergents",
];

/** One shelf as a row of product cards with "See all ›" (hidden under three products). */
export function ShelfRail({ storeId, shelf, parent }: { storeId: string; shelf: CategoryNode; parent?: CategoryNode }) {
  const products = useQuery({ queryKey: queryKeys.products(storeId, `shelf:${shelf.id}`), queryFn: () => catalogApi.products(storeId, [shelf.id], RAIL_SIZE) });
  const names = useLocalNames((products.data ?? []).map((p) => p.id));
  return (
    <Rail items={products.data} itemClass="w-36 sm:w-40"
      head={{ title: shelf.name, href: parent ? `/category/${parent.slug}?sub=${shelf.slug}` : `/category/${shelf.slug}` }}
      keyOf={(p) => p.id} render={(p) => <ProductCard product={p} localName={names[p.id]} />} />
  );
}

/** The featured shelves, each its own row. `limit`: how many shelves (the home shows a few). */
export function FeaturedShelves({ storeId, limit = FEATURED_SHELVES.length }: { storeId: string; limit?: number }) {
  const categories = useCategories();
  const tree = useMemo(() => buildCategoryTree(categories.data ?? []), [categories.data]);
  const featured = useMemo(
    () =>
      FEATURED_SHELVES.map((slug) => findCategory(tree, slug))
        .filter((n): n is CategoryNode => !!n)
        .slice(0, limit)
        .map((shelf) => ({ shelf, parent: (categories.data ?? []).find((c) => c.id === shelf.parent_id) as CategoryNode | undefined })),
    [tree, categories.data, limit],
  );
  return <>{featured.map(({ shelf, parent }) => <ShelfRail key={shelf.id} storeId={storeId} shelf={shelf} parent={parent} />)}</>;
}
