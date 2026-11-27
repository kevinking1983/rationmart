"use client";

import { buildCategoryTree, categoryIcon, findCategory, type CategoryNode } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useMemo } from "react";

import { useAiFeature } from "@/components/ai";
import { CategoryTile } from "@/components/catalog/CategoryTile";
import { ProductCard, useLocalNames } from "@/components/catalog/ProductCard";
import { StoreGate } from "@/components/catalog/StoreGate";
import { Spinner } from "@/components/ui";
import { catalogApi, queryKeys } from "@/lib/api";
import { useCategories } from "@/lib/categories";

const RAIL_SIZE = 12;
/** Everyday shelves featured on the home page, in this order. Missing or empty shelves are skipped. */
const FEATURED_SHELVES = [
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

function ShelfRail({ storeId, shelf, parent }: { storeId: string; shelf: CategoryNode; parent?: CategoryNode }) {
  const products = useQuery({ queryKey: queryKeys.products(storeId, `shelf:${shelf.id}`), queryFn: () => catalogApi.products(storeId, [shelf.id], RAIL_SIZE) });
  const names = useLocalNames((products.data ?? []).map((p) => p.id));
  if (!products.data?.length) return null;
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-bold">{shelf.name}</h2>
        <Link href={parent ? `/category/${parent.slug}?sub=${shelf.slug}` : `/category/${shelf.slug}`} className="text-sm font-semibold text-primary">See all</Link>
      </div>
      <div className="no-scrollbar flex gap-3 overflow-x-auto">
        {products.data.map((p) => (
          <div key={p.id} className="w-[160px] shrink-0">
            <ProductCard product={p} localName={names[p.id]} />
          </div>
        ))}
      </div>
    </section>
  );
}

function Storefront({ storeId }: { storeId: string }) {
  const categories = useCategories();
  const banners = useQuery({ queryKey: [...queryKeys.banners, storeId], queryFn: () => catalogApi.banners(storeId) });
  const tree = useMemo(() => buildCategoryTree(categories.data ?? []), [categories.data]);
  const featured = useMemo(
    () =>
      FEATURED_SHELVES.map((slug) => findCategory(tree, slug))
        .filter((n): n is CategoryNode => !!n)
        .map((shelf) => ({ shelf, parent: (categories.data ?? []).find((c) => c.id === shelf.parent_id) as CategoryNode | undefined })),
    [tree, categories.data],
  );

  if (categories.isPending) return <div className="py-20 text-center"><Spinner /></div>;

  return (
    <div className="space-y-10 py-6">
      {banners.data?.length ? (
        <div className="no-scrollbar flex snap-x gap-3 overflow-x-auto">
          {banners.data.map((b) => (
            <Link key={b.id} href={b.target_type === "category" && b.target_id ? `/category/${b.target_id}` : b.target_type === "product" && b.target_id ? `/product/${b.target_id}` : "/"} className="relative aspect-[2.6] w-[85%] shrink-0 snap-start overflow-hidden rounded-card bg-primary-tint sm:w-[60%] lg:w-[40%]">
              <Image src={b.image_url} alt={b.title ?? "Offer"} fill className="object-cover" unoptimized />
            </Link>
          ))}
        </div>
      ) : (
        <section className="rounded-card bg-primary-dark p-6 text-ivory sm:p-10">
          <p className="text-xs font-semibold uppercase tracking-widest text-accent">Delivery in minutes</p>
          <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">Fresh groceries, right to your door.</h1>
          <p className="mt-2 max-w-xl text-ivory/80">Fruits, vegetables, dairy, snacks, beauty and household essentials from your nearest RationMart store.</p>
        </section>
      )}

      <Link href="/photo-order" className="flex items-center gap-3 rounded-card border border-dashed border-primary bg-primary-tint p-4 hover:bg-primary/10">
        <span aria-hidden className="text-2xl">📝</span>
        <span>
          <span className="block font-semibold text-primary">Have a handwritten list? Order with a photo</span>
          <span className="block text-sm text-muted">Snap your list; we build the bill and you approve it before anything is final.</span>
        </span>
      </Link>
      <ListToCartLink />

      <section className="space-y-8">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Shop by category</h2>
          <Link href="/categories" className="text-sm font-semibold text-primary">See all</Link>
        </div>
        {tree.map((dept) => (
          <div key={dept.id}>
            <h3 className="mb-3 text-base font-bold text-ink">{dept.name}</h3>
            <div className="grid grid-cols-4 gap-3 sm:grid-cols-6 lg:grid-cols-8">
              {dept.children.map((c) => (
                <CategoryTile key={c.id} node={c} icon={categoryIcon(tree, c.slug)} />
              ))}
            </div>
          </div>
        ))}
        {tree.length === 0 ? <p className="py-10 text-center text-muted">No categories yet.</p> : null}
      </section>

      {featured.map(({ shelf, parent }) => (
        <ShelfRail key={shelf.id} storeId={storeId} shelf={shelf} parent={parent} />
      ))}
    </div>
  );
}

export default function HomePage() {
  return <StoreGate explore>{(storeId) => <Storefront storeId={storeId} />}</StoreGate>;
}

/** Shopping list to cart: matched by fixed rules, or read by AI (also photos) when that feature is on. */
function ListToCartLink() {
  const ai = useAiFeature("list_to_cart");
  // "Snap" (a photo) only while "Reading list photos" is on (photo reading off for now, 25 Nov 2026).
  const photos = useAiFeature("photo_reading");
  return (
    <Link href="/list" className="flex items-center gap-3 rounded-card border border-dashed border-accent bg-accent-tint p-4 hover:brightness-95">
      <span aria-hidden className="text-2xl">🧾</span>
      <span>
        <span className="block font-semibold text-ink">
          {ai ? (photos ? "Type or snap your list, we fill the cart" : "Type your list, we fill the cart") : "Paste your shopping list, we fill the cart"}
          {ai ? <span className="ml-1 rounded bg-accent px-1.5 py-0.5 text-xs font-bold">AI</span> : null}
        </span>
        <span className="block text-sm text-muted">You check every item before it goes in your cart.</span>
      </span>
    </Link>
  );
}
