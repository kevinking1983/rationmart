"use client";

import { buildCategoryTree, categoryPath, hasSizes } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo } from "react";

import { AddButton, ProductImage, SizeRows, discountPercent, isOutOfStock, useLocalNames } from "@/components/catalog/ProductCard";
import { ProductDetailsBlock } from "@/components/catalog/ProductDetails";
import { StoreGate } from "@/components/catalog/StoreGate";
import { Empty, Spinner } from "@/components/ui";
import { NeverReplace } from "@/components/preferences/SubstitutionChoice";
import { analytics } from "@/lib/analytics";
import { catalogApi, queryKeys, uspApi } from "@/lib/api";
import { useLocation } from "@/stores/location";
import { formatInr } from "@ration/shared";
import { useCategories } from "@/lib/categories";

function ProductDetail({ storeId, slug }: { storeId: string; slug: string }) {
  const product = useQuery({ queryKey: queryKeys.product(storeId, slug), queryFn: () => catalogApi.product(storeId, slug) });
  const categories = useCategories();
  const p = product.data;
  const section = useLocation((s) => s.section);
  const localName = useLocalNames(p ? [p.id] : [])[p?.id ?? ""];
  const fresh = useQuery({ queryKey: ["freshness", storeId, p?.id ?? ""], queryFn: () => uspApi.freshness(storeId, p!.id), enabled: !!p, staleTime: 5 * 60_000 });
  // Views (and whether the item was in stock) go to the demand report.
  useEffect(() => {
    if (p) analytics.track({ event: "product_view", product_id: p.id, available: p.available, section, store_id: storeId });
  }, [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const path = useMemo(() => {
    const shelf = categories.data?.find((c) => c.id === p?.category_id);
    return shelf ? categoryPath(buildCategoryTree(categories.data ?? []), shelf.slug) : [];
  }, [categories.data, p?.category_id]);
  if (product.isLoading) return <div className="py-20 text-center"><Spinner /></div>;
  if (!p) return <Empty title="Not available at your store" body="This product is not stocked at the store serving your location." action="Back to home" href="/" />;
  const off = discountPercent(p);
  return (
    <article className="grid gap-8 py-8 md:grid-cols-2">
      {path.length ? (
        <nav aria-label="Breadcrumb" className="text-xs text-muted md:col-span-2">
          <Link href="/" className="hover:text-primary">Home</Link>
          {path.map((n) => (
            <span key={n.id}>{" / "}<Link href={n.depth >= 2 ? `/category/${path[1].slug}?sub=${n.slug}` : `/category/${n.slug}`} className="hover:text-primary">{n.name}</Link></span>
          ))}
        </nav>
      ) : null}
      <figure className="flex flex-col items-center gap-2">
        <ProductImage uri={p.images[0]} alt={p.name} size={360} className="max-w-full" outOfStock={isOutOfStock(p)} />
        {p.images[0] && p.image_credit ? <figcaption className="max-w-[360px] text-center text-[11px] text-muted">{p.image_credit}</figcaption> : null}
        {!p.images[0] ? <figcaption className="text-xs text-muted">Product photo coming soon</figcaption> : null}
      </figure>
      <div>
        {p.brand_name ? <p className="text-sm text-muted">{p.brand_name}</p> : null}
        <h1 className="text-2xl font-bold">{p.name}</h1>
        {localName ? <p className="text-lg font-medium text-primary">{localName}</p> : null}
        <p className="text-muted">{p.unit_label}</p>
        <div className="mt-4 flex items-end gap-3">
          <span className="text-3xl font-bold">{formatInr(p.price)}</span>
          {off > 0 ? <><span className="text-muted line-through">MRP {formatInr(p.mrp)}</span><span className="font-bold text-success">{off}% OFF</span></> : null}
        </div>
        <p className="text-xs text-muted">Inclusive of all taxes</p>
        {isOutOfStock(p) ? <p className="mt-3 text-sm font-semibold text-danger">Out of stock at this store right now. Check back soon.</p> : null}
        {hasSizes(p) ? (
          <section className="mt-5 max-w-sm" aria-label="Sizes">
            <h2 className="text-sm font-semibold">Choose a size</h2>
            <SizeRows product={p} />
          </section>
        ) : <div className="mt-5"><AddButton product={p} /></div>}
        {fresh.data ? (
          <p className="mt-4 rounded-lg border border-success bg-success-tint p-3 text-sm">
            <span className="font-semibold text-success">Freshness promise:</span> at least {fresh.data.days} day{fresh.data.days === 1 ? "" : "s"} before its expiry date when it reaches you
            {fresh.data.fresh_until ? <>, today best before {new Date(fresh.data.fresh_until).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} or later</> : null}
            . If not, <Link href="/account/orders" className="text-primary underline">get help on the order</Link> for a full refund.
          </p>
        ) : null}
        {section !== "b2b" ? <NeverReplace productId={p.id} /> : null}
        {p.orderable === false ? <p className="mt-3 text-sm text-muted">We are getting this ready for delivery. It will be available to order soon.</p> : null}
        {p.is_veg !== null ? <p className="mt-4 text-sm text-muted">{p.is_veg ? "🟢 Vegetarian" : "🔴 Non-vegetarian"}</p> : null}
        <ProductDetailsBlock storeId={storeId} productId={p.id} />
        {p.description ? <section className="mt-6"><h2 className="font-semibold">About this product</h2><p className="mt-1 text-muted">{p.description}</p></section> : null}
        <section className="mt-6 rounded-card bg-primary-tint p-4 text-sm"><h2 className="font-semibold">Why RATION</h2><p className="mt-1 text-muted">Fresh stock from your nearest store, delivered in minutes. Easy refunds on damaged or incorrect items.</p></section>
      </div>
    </article>
  );
}

export default function ProductPage() {
  const { slug } = useParams<{ slug: string }>();
  return <StoreGate>{(storeId) => <ProductDetail storeId={storeId} slug={slug} />}</StoreGate>;
}
