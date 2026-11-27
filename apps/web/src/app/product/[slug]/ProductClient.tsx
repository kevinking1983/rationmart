"use client";

import { buildCategoryTree, categoryPath, hasSizes, productUrl, shareText, storeIdOf, unitPriceText } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { AddButton, SizeRows, discountPercent, isOutOfStock, useLocalNames } from "@/components/catalog/ProductCard";
import { NotifyMe } from "@/components/catalog/NotifyMe";
import { PhotoCarousel } from "@/components/catalog/PhotoCarousel";
import { ProductDetailsBlock } from "@/components/catalog/ProductDetails";
import { SimilarItems } from "@/components/catalog/SimilarItems";
import { Stars } from "@/components/catalog/Stars";
import { StoreGate } from "@/components/catalog/StoreGate";
import { Empty, Spinner } from "@/components/ui";
import { NeverReplace } from "@/components/preferences/SubstitutionChoice";
import { analytics } from "@/lib/analytics";
import { catalogApi, queryKeys, uspApi } from "@/lib/api";
import { useLocation } from "@/stores/location";
import { formatInr } from "@ration/shared";
import { useCategories } from "@/lib/categories";
import { env } from "@/lib/env";

/** Share: the phone's share sheet where there is one, else the link is copied. */
function ShareButton({ name, unit, price, slug }: { name: string; unit: string; price: number; slug: string }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = productUrl(env.siteUrl, slug);
    const text = shareText({ name, unit_label: unit, price }, formatInr(price));
    try {
      if (navigator.share) return await navigator.share({ title: name, text, url });
      await navigator.clipboard.writeText(`${text}: ${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Cancelled by the customer, or no clipboard: nothing to do.
    }
  };
  return (
    <button type="button" onClick={() => void share()} className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-border px-3 text-sm font-semibold text-primary hover:bg-primary-tint" aria-label={`Share ${name}`}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></svg>
      <span aria-live="polite">{copied ? "Link copied" : "Share"}</span>
    </button>
  );
}

function ProductDetail({ storeId, slug }: { storeId: string; slug: string }) {
  const product = useQuery({ queryKey: queryKeys.product(storeId, slug), queryFn: () => catalogApi.product(storeId, slug) });
  const categories = useCategories();
  const p = product.data;
  const section = useLocation((s) => s.section);
  const localName = useLocalNames(p ? [p.id] : [])[p?.id ?? ""];
  // Before a location is set the page shows the default list's product (0098): no store, so no
  // freshness promise of its stock yet.
  const store = storeIdOf(storeId);
  const fresh = useQuery({ queryKey: ["freshness", storeId, p?.id ?? ""], queryFn: () => uspApi.freshness(store!, p!.id), enabled: !!p && !!store, staleTime: 5 * 60_000 });
  // Views (and whether the item was in stock) go to the demand report.
  useEffect(() => {
    if (p) analytics.track({ event: "product_view", product_id: p.id, available: p.available, section, store_id: store });
  }, [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const path = useMemo(() => {
    const shelf = categories.data?.find((c) => c.id === p?.category_id);
    return shelf ? categoryPath(buildCategoryTree(categories.data ?? []), shelf.slug) : [];
  }, [categories.data, p?.category_id]);
  if (product.isLoading) return <div className="py-20 text-center"><Spinner /></div>;
  if (!p) {
    return store
      ? <Empty title="Not available at your store" body="This product is not stocked at the store serving your location." action="Back to home" href="/" />
      : <Empty title="Not available right now" body="This product is not in our shop at the moment." action="Back to home" href="/" />;
  }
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
        <PhotoCarousel images={p.images} name={p.name} size={360} outOfStock={isOutOfStock(p)} />
        {p.images[0] && p.image_credit ? <figcaption className="max-w-[360px] text-center text-[11px] text-muted">{p.image_credit}</figcaption> : null}
        {!p.images[0] ? <figcaption className="text-xs text-muted">Product photo coming soon</figcaption> : null}
      </figure>
      <div>
        {p.brand_name ? <p className="text-sm text-muted">{p.brand_name}</p> : null}
        <h1 className="text-2xl font-bold">{p.name}</h1>
        {localName ? <p className="text-lg font-medium text-primary">{localName}</p> : null}
        <p className="text-muted">{p.unit_label}</p>
        <div className="mt-1 flex flex-wrap items-center gap-3"><Stars product={p} large /><ShareButton name={p.name} unit={p.unit_label} price={p.price} slug={p.slug} /></div>
        <div className="mt-4 flex items-end gap-3">
          <span className="text-3xl font-bold">{formatInr(p.price)}</span>
          {off > 0 ? <span className="font-bold text-success">{off}% OFF</span> : null}
        </div>
        {/* What the law asks for on the page (0109): MRP inclusive of all taxes, and the unit sale price. */}
        <p className="text-sm text-muted">MRP <span className={off > 0 ? "line-through" : undefined}>{formatInr(p.mrp)}</span> (inclusive of all taxes)</p>
        {unitPriceText(p.price, p.unit_label) ? <p className="text-xs text-muted">{unitPriceText(p.price, p.unit_label)}</p> : null}
        {isOutOfStock(p) ? <p className="mt-3 text-sm font-semibold text-danger">Out of stock at this store right now.</p> : null}
        {isOutOfStock(p) ? <NotifyMe storeId={storeId} productId={p.id} /> : null}
        {hasSizes(p) ? (
          <section className="mt-5 max-w-sm" aria-label="Sizes">
            <h2 className="text-sm font-semibold">Choose a size</h2>
            <SizeRows product={p} />
          </section>
        ) : <div className="mt-5"><AddButton product={p} /></div>}
        {fresh.data ? (
          <p className="mt-4 rounded-lg border border-success bg-success-tint p-3 text-sm">
            <span className="font-semibold text-success">Freshness promise:</span> at least {fresh.data.days} day{fresh.data.days === 1 ? "" : "s"} before its expiry date when it reaches you
            {fresh.data.fresh_until ? <>, today best before {new Date(fresh.data.fresh_until).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} or later</> : null}
            . If not, <Link href="/account/orders" className="text-primary underline">get help on the order</Link> for a full refund.
          </p>
        ) : null}
        {section !== "b2b" ? <NeverReplace productId={p.id} /> : null}
        {p.orderable === false ? <p className="mt-3 text-sm text-muted">We are getting this ready for delivery. It will be available to order soon.</p> : null}
        {p.is_veg !== null ? <p className="mt-4 text-sm text-muted">{p.is_veg ? "🟢 Vegetarian" : "🔴 Non-vegetarian"}</p> : null}
        <ProductDetailsBlock storeId={storeId} productId={p.id} />
        {p.description ? <section className="mt-6"><h2 className="font-semibold">About this product</h2><p className="mt-1 text-muted">{p.description}</p></section> : null}
        <section className="mt-6 rounded-card bg-primary-tint p-4 text-sm"><h2 className="font-semibold">Why RationMart</h2><p className="mt-1 text-muted">Fresh stock from your nearest store, delivered in minutes. Easy refunds on damaged or incorrect items.</p></section>
      </div>
      <div className="md:col-span-2"><SimilarItems storeId={storeId} productId={p.id} /></div>
    </article>
  );
}

export function ProductClient() {
  const { slug } = useParams<{ slug: string }>();
  return <StoreGate explore>{(storeId) => <ProductDetail storeId={storeId} slug={slug} />}</StoreGate>;
}
