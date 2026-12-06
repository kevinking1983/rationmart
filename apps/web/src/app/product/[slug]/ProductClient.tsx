"use client";

import { buildCategoryTree, categoryPath, openingSoonLine, productStructuredData, productUrl, promiseLabel, shareText, storeIdOf, unitPriceText, type CategoryNode, type Product } from "@ration/api";
import { brandMark, formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { discountPercent, isOutOfStock, ProductCard, useLocalNames } from "@/components/catalog/ProductCard";
import { NotifyMe } from "@/components/catalog/NotifyMe";
import { Stars } from "@/components/catalog/Stars";
import { StoreGate } from "@/components/catalog/StoreGate";
import { BackToTop, RequestIt } from "@/components/home/ending";
import { Eyebrow, NOT_EASY, Thumb, TileButton } from "@/components/home/parts";
import { AllDetails, glanceOf } from "@/components/product/AllDetails";
import { Gallery } from "@/components/product/Gallery";
import { Empty, Grid, Rail, SectionHead, Spinner } from "@/components/ui";
import { analytics } from "@/lib/analytics";
import { useCatalogSettings } from "@/lib/browse";
import type { DescribedProduct } from "@/lib/described";
import { catalogApi, discoverApi, dishesApi, queryKeys, uspApi } from "@/lib/api";
import { useCategories } from "@/lib/categories";
import { addLines, useCompany, useUserId } from "@/lib/discover";
import { env } from "@/lib/env";
import { selectQuantity, useCart } from "@/stores/cart";
import { useCatalogSource, useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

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
    <button type="button" onClick={() => void share()} aria-label={copied ? word("product.linkCopied") : word("product.share", { name })} title={copied ? word("product.linkCopied") : word("common.share")}
      className="grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-card/95 text-ink shadow-sm hover:bg-card">
      {copied ? <span className="text-small font-bold" aria-live="polite">✓</span> : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 3v13M7 8l5-5 5 5M5 14v6h14v-6" /></svg>
      )}
    </button>
  );
}

/** "10 mins" (the store's promise) or "2 days": how fast, true to the section. */
function useDeliveryWhen(): string | null {
  const section = useLocation((s) => s.section);
  const store = useLocation((s) => s.store);
  // Honest while Opening soon (waitlist build).
  const soon = useLocation((s) => s.openingSoon);
  if (soon?.on && section !== "b2b") return openingSoonLine(soon);
  return section === "two_day" ? "2 days" : section === "ten_min" && store ? promiseLabel(store, "mins") : null;
}

/** The sticky bar's Add to cart (a stepper once in the cart), for the size chosen. */
function BigAdd({ product }: { product: Product }) {
  const quantity = useCart(selectQuantity(product.id));
  const { add, increment, decrement } = useCart();
  const source = useCatalogSource();
  const cls = "inline-flex h-12 min-w-40 items-center justify-center rounded-box px-5 text-card-title font-extrabold";
  if (product.orderable === false) return <span className={`${cls} border border-gold bg-cream text-gold-ink`}>{word("common.comingSoon")}</span>;
  if (product.available <= 0) return <span className={`${cls} bg-sunken text-muted`}>{word("common.outOfStock2")}</span>;
  if (!quantity) {
    return <button type="button" disabled={!source} onClick={() => source && add(product, source)} className={`${cls} cursor-pointer bg-primary text-on-primary hover:bg-primary-dark disabled:opacity-50`} aria-label={word("common.addToCart2", { name: product.name })}>{word("common.addToCart")}</button>;
  }
  return (
    <span className={`${cls} justify-between gap-3 bg-primary !px-1 text-on-primary`}>
      <button type="button" onClick={() => decrement(product.id)} className="h-10 w-10 cursor-pointer text-section" aria-label={word("common.removeOne", { name: product.name })}>−</button>
      <span aria-live="polite">{quantity}{word("product.inCart")}</span>
      <button type="button" onClick={() => increment(product.id)} disabled={quantity >= product.available} className="h-10 w-10 cursor-pointer text-section disabled:opacity-40" aria-label={word("common.addOneMore", { name: product.name })}>+</button>
    </span>
  );
}

/** Size, price, MRP, "Inclusive of all taxes" and Add to cart, kept at the bottom of the screen. */
function StickyBar({ product }: { product: Product }) {
  const off = discountPercent(product);
  return (
    // Sticky inside the page: it rides along the bottom of the screen and settles above the footer.
    // A laptop has the same price and Add to cart in the buy panel on the right instead (BuyBox).
    <div className="sticky bottom-0 z-20 -mx-4 border-t border-line bg-card/95 backdrop-blur sm:-mx-6 lg:hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="min-w-0 leading-tight">
          <p className="text-caption text-muted">{product.unit_label}</p>
          <p><b className="text-title font-black">{formatInr(product.price)}</b>{off > 0 ? <span className="ml-1.5 text-caption text-muted">{word("common.mrp")}<s>{formatInr(product.mrp)}</s></span> : null}</p>
          <p className="text-small text-muted">{word("product.inclusiveOfAllTaxes2")}</p>
        </div>
        <BigAdd product={product} />
      </div>
    </div>
  );
}

/** The laptop's buy box under the sizes (the mockup): the price, MRP, the saving and Add to cart. */
function BuyBox({ product }: { product: Product }) {
  const off = discountPercent(product);
  return (
    <div className="mt-3.5 hidden items-center justify-between gap-3 rounded-tile border border-line bg-card px-[18px] py-3.5 lg:flex">
      <div className="min-w-0 leading-tight">
        <p><b className="text-[1.5rem] font-black">{formatInr(product.price)}</b>{off > 0 ? <span className="ml-2 text-card-title text-muted">{word("common.mrp")}<s>{formatInr(product.mrp)}</s></span> : null}</p>
        <p className="mt-0.5 text-caption text-muted">{word("product.inclusiveOfAllTaxes2")}{off > 0 ? word("product.youSave", { value: formatInr(product.mrp - product.price) }) : ""}</p>
      </div>
      <BigAdd product={product} />
    </div>
  );
}

/** Choose a size: a card per size with price, MRP, % off and the price per kg or litre. */
function SizeCards({ sizes, selected, onSelect, loose }: { sizes: Product[]; selected: string; onSelect: (id: string) => void; loose: boolean }) {
  return (
    <section aria-labelledby="sizes" className="mt-4">
      <h2 id="sizes" className="text-card-title font-extrabold">{sizes.length > 1 ? word("product.chooseASize") : word("product.size")}</h2>
      {loose ? <p className="text-caption text-muted">{word("product.packedFreshForYour")}</p> : null}
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:gap-2.5" role="radiogroup" aria-label={word("product.sizes")}>
        {sizes.map((s) => {
          const on = s.id === selected;
          const off = discountPercent(s);
          const per = unitPriceText(s.price, s.unit_label);
          return (
            <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => onSelect(s.id)}
              className={`cursor-pointer rounded-card border-[1.5px] px-3 py-2.5 text-left ${on ? "border-primary-ink bg-mint" : "border-line bg-card hover:bg-sunken"} ${isOutOfStock(s) ? "opacity-60" : ""}`}>
              <span className="block text-body font-extrabold">{s.unit_label}</span>
              <span className="block"><b className="text-section font-black">{formatInr(s.price)}</b>{off > 0 && !loose ? <s className="ml-1 text-small text-muted">{formatInr(s.mrp)}</s> : null}</span>
              {off > 0 && !loose ? <span className="block text-small font-extrabold text-mint-ink">{off}{word("product.off")}</span> : null}
              {per ? <span className="block text-small text-muted">{per}</span> : null}
              {isOutOfStock(s) ? <span className="block text-small font-bold text-danger-ink">{word("common.outOfStock2")}</span> : s.few_left ? <span className="block text-small font-bold text-gold-ink">{word("common.fewLeft")}</span> : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/**
 * speed build (0152): the saved page's first paint, before the store's own product arrives: the photo,
 * brand, name and description only (lib/described.ts). The price, sizes, stock and Add to cart are
 * never saved; they show once read live, a moment later.
 */
function DescribedFirstPaint({ d }: { d: DescribedProduct }) {
  return (
    <article className="pt-4" aria-busy="true" data-described="">
      {/* leftovers build (point 22): a visitor last on Business sees this wait, not the household description (globals.css). */}
      <div className="described-b2b-wait hidden py-20 text-center"><Spinner /></div>
      <div className="grid gap-6 md:grid-cols-2 md:gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-8">
        <figure className="md:sticky md:top-56 md:self-start xl:top-40">
          <Gallery images={d.images} name={d.name} isVeg={null} />
          {d.images[0] && d.image_credit ? <figcaption className="text-center text-micro text-muted">{d.image_credit}</figcaption> : null}
        </figure>
        <div className="min-w-0">
          {d.brand_name ? <p className="mt-1 text-caption font-semibold text-muted">{d.brand_name}</p> : null}
          <h1 className="text-display font-black leading-tight lg:text-[2rem]">{d.name}</h1>
          <p className="mt-4 flex items-center gap-2 text-caption text-muted"><Spinner />{word("product.gettingThePriceAnd")}</p>
          {d.description ? (
            <section className="mt-4">
              <h2 className="text-card-title font-extrabold">{word("product.aboutThisProduct")}</h2>
              <p className="mt-1 text-body leading-relaxed text-muted">{d.description}</p>
            </section>
          ) : null}
        </div>
      </div>
    </article>
  );
}

/**
 * speed build (0152): the product's structured data for search engines, with the store's live price and
 * stock (it used to be in the saved page; a price is never saved now).
 */
function LiveStructuredData({ product, size }: { product: Product; size: Product }) {
  const settings = useCatalogSettings();
  const url = productUrl(env.siteUrl, product.slug);
  const data = productStructuredData({
    id: product.id, slug: product.slug, name: product.name, description: product.description ?? null, unit_label: size.unit_label, brand_name: product.brand_name,
    price: size.price, mrp: size.mrp, images: size.images.length ? size.images : product.images, rating_avg: product.rating_avg ?? null, rating_count: product.rating_count ?? 0,
    in_stock: size.available > 0,
  }, url, settings);
  // Escaped: a product name can never close the script tag.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

function ProductDetail({ storeId, slug, described }: { storeId: string; slug: string; described: DescribedProduct | null }) {
  const product = useQuery({ queryKey: queryKeys.product(storeId, slug), queryFn: () => catalogApi.product(storeId, slug) });
  const categories = useCategories();
  const p = product.data;
  const section = useLocation((s) => s.section);
  const userId = useUserId();
  const company = useCompany();
  const when = useDeliveryWhen();
  const localName = useLocalNames(p ? [p.id] : [])[p?.id ?? ""];
  // Before a location is set the page shows the default list's product (0098): no store, so no
  // freshness promise of its stock and no rows built from this store's orders yet.
  const store = storeIdOf(storeId);
  const fresh = useQuery({ queryKey: ["freshness", storeId, p?.id ?? ""], queryFn: () => uspApi.freshness(store!, p!.id), enabled: !!p && !!store, staleTime: 5 * 60_000 });
  const details = useQuery({ queryKey: ["product-details", storeId, p?.id ?? ""], queryFn: () => catalogApi.details(storeId, p!.id), enabled: !!p, staleTime: 10 * 60_000 });
  const also = useQuery({ queryKey: ["also-bought", storeId, p?.id ?? "", userId], queryFn: () => discoverApi.peopleAlsoBought(storeId, p!.id, 9), enabled: !!p && !!userId && !!store, retry: 0 });
  const similar = useQuery({ queryKey: ["similar", storeId, p?.id ?? ""], queryFn: () => catalogApi.similar(storeId, p!.id), enabled: !!p, staleTime: 5 * 60_000 });
  const shelfBrands = useQuery({ queryKey: ["shelf-brands", storeId, p?.category_id ?? ""], queryFn: () => catalogApi.browse(storeId, [p!.category_id], {}, 0, 1), enabled: !!p, staleTime: 10 * 60_000, retry: 0 });
  const close = useQuery({ queryKey: ["dishes-close", 12, store, userId], queryFn: () => dishesApi.closeTo(store!, 12), enabled: !!userId && !!store, retry: 0 });
  const [sizeId, setSizeId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [goesWell, setGoesWell] = useState<"idle" | "busy" | "done">("idle");

  // Views (and whether the item was in stock) go to the demand report; a signed-in customer's view
  // goes to their "Recently viewed" row too.
  useEffect(() => {
    if (!p) return;
    analytics.track({ event: "product_view", product_id: p.id, available: p.available, section, store_id: store });
    if (userId) void discoverApi.recordView(p.slug).catch(() => {});
  }, [p?.id, userId]); // eslint-disable-line react-hooks/exhaustive-deps

  const tree = useMemo(() => buildCategoryTree(categories.data ?? []), [categories.data]);
  const path = useMemo(() => {
    const shelf = categories.data?.find((c) => c.id === p?.category_id);
    return shelf ? categoryPath(tree, shelf.slug) : [];
  }, [categories.data, p?.category_id, tree]);
  const shelf = path[path.length - 1] as CategoryNode | undefined;
  const shelfHref = shelf ? (shelf.depth >= 2 && path[1] ? `/category/${path[1].slug}?sub=${shelf.slug}` : `/category/${shelf.slug}`) : null;
  const alsoItems = (also.data ?? []).filter((x) => x.available > 0 && x.orderable !== false);
  const pair = alsoItems.slice(0, 2);
  const similarItems = similar.data ?? [];
  const names = useLocalNames([...alsoItems, ...similarItems].map((x) => x.id));

  // speed build (0152): the saved description while the live product loads.
  if (product.isLoading) return described ? <DescribedFirstPaint d={described} /> : <div className="py-20 text-center"><Spinner /></div>;
  if (!p) {
    return store
      ? <Empty title={word("product.notAvailableAtYour")} body={word("product.thisProductIsNotStocked")} action={word("common.backToHome")} href="/" />
      : <Empty title={word("product.notAvailableRightNow")} body={word("product.thisProductIsNotIn")} action={word("common.backToHome")} href="/" />;
  }
  const sizes = p.sizes?.length ? p.sizes : [p];
  const sel = sizes.find((s) => s.id === sizeId) ?? sizes.find((s) => s.id === p.id) ?? p;
  const off = discountPercent(sel);
  const loose = p.group?.kind === "loose";
  const glance = glanceOf(sel, details.data).filter((g) => g.k !== "Diet").slice(0, 3);
  const makeInto = (close.data ?? []).filter((d) => d.need.some((n) => sizes.some((s) => s.id === n.product_id)));
  const pairTotal = sel.price + pair.reduce((n, x) => n + x.price, 0);
  const brandsHere = (shelfBrands.data?.brands ?? []).slice(0, 8);
  const brandHref = (name: string) => (shelfHref ? `${shelfHref}${shelfHref.includes("?") ? "&" : "?"}brand=${encodeURIComponent(name)}` : `/search?q=${encodeURIComponent(name)}`);

  // "Goes well with": in the buy panel on a phone and a tablet; beside "Make it into" under the
  // product on a laptop (the mockup). One section either way (the other is hidden).
  const goesWellWith = (className: string) => (
            <section className={`rounded-tile bg-cream p-3.5 lg:p-5 ${className}`} aria-label={word("product.goesWellWith2")}>
              <Eyebrow tone="gold">{word("product.goesWellWith2")}</Eyebrow>
              <div className="mt-2.5 flex items-center gap-2">
                {[sel, ...pair].map((x, i) => (
                  <span key={x.id} className="flex min-w-0 flex-1 items-center gap-2 lg:max-w-[180px]">
                    {i ? <span className="font-extrabold text-gold-ink" aria-hidden>+</span> : null}
                    <Link href={`/product/${x.slug}`} className="flex min-w-0 flex-1 flex-col items-center gap-1 rounded-card bg-card p-1.5 text-center">
                      <Thumb src={x.images[0]} alt="" tone="card" className="h-14 w-14 rounded-btn lg:h-20 lg:w-20" />
                      <span className="line-clamp-2 text-micro font-bold leading-tight">{i ? x.name : word("product.thisOne")}</span>
                    </Link>
                  </span>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-caption text-muted">{word("product.oftenBoughtTogetherHere")}</span>
                <TileButton busy={goesWell === "busy"} onClick={() => void (async () => {
                  setGoesWell("busy");
                  await addLines(storeId, [sel, ...pair].map((x) => ({ product_id: x.id, quantity: 1 })), [sel, ...pair]).catch(() => 0);
                  setGoesWell("done");
                })()}>{goesWell === "done" ? word("common.added") : word("product.addAll", { value: pair.length + 1, pairTotal: formatInr(pairTotal) })}</TileButton>
              </div>
            </section>
  );

  return (
    <article className="pt-4">
      <LiveStructuredData product={p} size={sel} />
      {path.length ? (
        <nav aria-label={word("common.breadcrumb")} className="mb-3 text-caption text-muted">
          <Link href="/" className="hover:text-primary-ink">{word("common.home")}</Link>
          {path.map((n) => (
            <span key={n.id}>{" / "}<Link href={n.depth >= 2 ? `/category/${path[1].slug}?sub=${n.slug}` : `/category/${n.slug}`} className="hover:text-primary-ink">{n.name}</Link></span>
          ))}
        </nav>
      ) : null}
      <div className="grid gap-6 md:grid-cols-2 md:gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-8">
        <figure className="md:sticky md:top-56 md:self-start xl:top-40">
          <Gallery images={sel.images.length ? sel.images : p.images} name={p.name} isVeg={p.is_veg} outOfStock={isOutOfStock(sel)}
            tag={off > 0 && !loose ? { label: word("product.off3", { off }), tone: "primary" } : null}
            actions={<ShareButton name={p.name} unit={sel.unit_label} price={sel.price} slug={p.slug} />} />
          {p.images[0] && p.image_credit ? <figcaption className="text-center text-micro text-muted">{p.image_credit}</figcaption> : null}
          {!p.images[0] ? <figcaption className="text-center text-caption text-muted">{word("product.productPhotoComingSoon")}</figcaption> : null}
        </figure>

        <div className="min-w-0">
          {/* At a glance: only what the data has; All details opens the full sheet. */}
          <div className="grid grid-cols-4 gap-2">
            {glance.map((g) => (
              <div key={g.k} className="min-w-0 rounded-card border border-line bg-card px-2 py-2">
                <span className="block truncate text-micro font-semibold text-muted">{g.k}</span>
                <b className="block truncate text-label">{g.v}</b>
                {g.sub ? <span className="block truncate text-micro text-muted">{g.sub}</span> : null}
              </div>
            ))}
            <button type="button" onClick={() => setDetailsOpen(true)} style={{ gridColumn: `span ${4 - glance.length} / span ${4 - glance.length}` }}
              className="min-h-14 cursor-pointer rounded-card bg-primary px-2 text-label font-extrabold text-on-primary hover:bg-primary-dark">{word("product.allDetails2")}</button>
          </div>

          <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted">
            {when && !isOutOfStock(sel) ? <span>⏱ {when}</span> : null}
            <Stars product={p} large />
          </p>
          {p.brand_name ? <p className="mt-1 text-caption font-semibold text-muted">{p.brand_name}</p> : null}
          <h1 className="text-display font-black leading-tight lg:text-[2rem]">{p.name}</h1>
          {localName ? <p className="text-heading font-semibold text-primary-ink">{localName}</p> : null}
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {p.is_veg != null ? <li className="rounded-tag bg-sunken px-1.5 py-0.5 text-small font-bold">{p.is_veg ? word("common.veg2") : word("common.nonVeg2")}</li> : null}
            {loose ? <li className="rounded-tag bg-sunken px-1.5 py-0.5 text-small font-bold">{word("common.packedForYourOrder")}</li> : null}
            {details.data?.country_of_origin ? <li className="rounded-tag bg-sunken px-1.5 py-0.5 text-small font-bold">{word("product.madeIn2")}{details.data.country_of_origin}</li> : null}
          </ul>

          <SizeCards sizes={sizes} selected={sel.id} onSelect={setSizeId} loose={loose} />
          {/* What the law asks for on the page (0109): MRP inclusive of all taxes, and the unit sale price. */}
          <p className="mt-2 text-caption text-muted">{word("common.mrp")}<span className={off > 0 ? "line-through" : undefined}>{formatInr(sel.mrp)}</span>{word("product.inclusiveOfAllTaxes")}{unitPriceText(sel.price, sel.unit_label) ? ` · ${unitPriceText(sel.price, sel.unit_label)}` : ""}</p>
          <BuyBox product={sel} />
          {isOutOfStock(sel) ? <NotifyMe storeId={storeId} productId={sel.id} /> : null}
          {p.orderable === false ? <p className="mt-3 text-caption text-muted">{word("product.weAreGettingThis")}</p> : null}

          <div className="mt-3.5 divide-y divide-line-soft rounded-tile border border-line bg-card">
            {p.brand_name ? (
              <Link href={`/search?q=${encodeURIComponent(p.brand_name)}`} className="flex items-center gap-3 px-3.5 py-3 hover:bg-sunken">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-card bg-mint text-label font-extrabold text-primary-ink" aria-hidden>{p.brand_name.slice(0, 2).toUpperCase()}</span>
                <span className="min-w-0 flex-1"><b className="block text-body">{p.brand_name}</b><span className="text-caption text-muted">{word("product.seeEverythingFromThis")}</span></span>
                <span aria-hidden className="text-muted">›</span>
              </Link>
            ) : null}
            <Link href="/account/orders" className="flex items-center gap-3 px-3.5 py-3 hover:bg-sunken">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-primary-ink" aria-hidden><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /><path d="m9 12 2 2 4-4" /></svg>
              <span className="min-w-0 flex-1 text-caption leading-relaxed">
                <b className="text-body">{word("product.freshPromise")}</b>{" "}
                {fresh.data ? word("product.atLeastDayBefore", { days: fresh.data.days, value: fresh.data.days === 1 ? "" : word("common.s") }) : ""}
                {word("product.notRightReportWithin")}
              </span>
              <span aria-hidden className="text-muted">›</span>
            </Link>
          </div>

          {pair.length ? goesWellWith("mt-3.5 lg:hidden") : null}

          {p.description ? (
            <section className="mt-4">
              <h2 className="text-card-title font-extrabold">{word("product.aboutThisProduct")}</h2>
              <p className="mt-1 text-body leading-relaxed text-muted">{p.description}</p>
              <button type="button" onClick={() => setDetailsOpen(true)} className="mt-1 cursor-pointer text-label font-bold text-primary-ink underline">{word("product.allDetails2")}</button>
            </section>
          ) : null}
        </div>
      </div>

      {/* A laptop: Goes well with and Make it into as two halves under the product (one fills the
          width when the other has nothing to show). */}
      {pair.length || makeInto.length ? (
        <div className={`mt-[var(--section-gap)] hidden gap-4 lg:grid ${pair.length && makeInto.length ? "lg:grid-cols-2" : ""}`}>
          {pair.length ? goesWellWith("") : null}
          {makeInto.length ? (
            <section aria-label={word("product.makeItInto")} className={`rounded-tile border border-line bg-card p-5 ${NOT_EASY}`}>
              <Eyebrow tone="primary">{word("product.makeItInto")}</Eyebrow>
              <div className={`mt-2.5 grid gap-3 ${["", "grid-cols-1", "grid-cols-2", "grid-cols-3"][Math.min(makeInto.length, 3)]}`}>
                {makeInto.slice(0, 3).map((d) => (
                  <Link key={d.dish_id} href={`/cook?dish=${d.dish_id}`} className="flex flex-col gap-1.5 hover:opacity-90">
                    <Thumb src={d.photo_url} alt="" tone="cream" className="h-28 w-full rounded-card" />
                    <b className="text-body">{d.name}</b>
                    <span className="text-caption text-muted">{d.items_to_add ? word("product.add", { items_to_add: d.items_to_add, value: d.items_to_add === 1 ? word("common.item3") : word("common.items2") }) : d.why}</span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* Easy mode keeps what goes with it and People also bought; the discovery rows go. */}
      <div className={NOT_EASY}>
      <div className="lg:hidden">
      <Rail items={makeInto} min={1} itemClass="w-48" wide="tiles" head={{ title: word("product.makeItInto") }} keyOf={(d) => d.dish_id} render={(d) => (
        <Link href={`/cook?dish=${d.dish_id}`} className="flex h-full flex-col overflow-hidden rounded-card border border-line bg-card hover:bg-sunken">
          <Thumb src={d.photo_url} alt="" tone="cream" className="h-24 w-full sm:h-32" />
          <span className="px-2.5 pb-2.5 pt-2"><b className="block text-body">{d.name}</b><span className="text-small text-muted">{d.items_to_add ? word("product.add", { items_to_add: d.items_to_add, value: d.items_to_add === 1 ? word("common.item3") : word("common.items2") }) : d.why}</span></span>
        </Link>
      )} />
      </div>
      <Rail items={similarItems} min={2} itemClass="w-36 sm:w-40" head={{ title: word("product.similarProducts") }} keyOf={(x) => x.id}
        render={(x) => <ProductCard product={x} localName={names[x.id]} />} />
      </div>
      <Grid items={alsoItems} max={6} head={{ title: word("product.peopleAlsoBought") }} keyOf={(x) => x.id} render={(x) => <ProductCard product={x} localName={names[x.id]} />} />
      {shelf && shelfHref ? (
        <Link href={shelfHref} className="mt-2.5 flex h-11 items-center justify-center rounded-card border border-line bg-card text-label font-bold hover:bg-sunken sm:mt-4">{word("product.seeAll")}{shelf.name.toLowerCase()} ›</Link>
      ) : null}
      {brandsHere.length >= 2 && shelf ? (
        <section className={NOT_EASY}>
          <SectionHead title={word("product.brandsIn2", { name: shelf.name })} />
          {/* A phone scrolls them; a wider screen lets them wrap like chips. */}
          <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:gap-4 sm:overflow-visible sm:px-0">
            {brandsHere.map((b) => (
              <Link key={b.name} href={brandHref(b.name)} className="flex w-[72px] shrink-0 flex-col items-center gap-1 text-center">
                <span className="grid h-[60px] w-[60px] place-items-center rounded-box border border-line bg-card text-label font-extrabold text-primary-ink">{b.name.slice(0, 2).toUpperCase()}</span>
                <span className="line-clamp-2 text-small font-bold leading-tight">{b.name}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      <BackToTop />
      <RequestIt />
      <section className="-mx-4 mt-7 bg-primary-dark px-4 py-6 text-on-primary sm:mx-0 sm:mt-[var(--section-gap)] sm:rounded-tile sm:px-6">
        <p className="text-title font-black leading-tight">{word("product.goodThingsFreshFrom")}</p>
        <p className="mt-1 text-caption text-on-primary-muted">{brandMark(company)}{word("common.aBrandOf")}{company.legalName}</p>
      </section>
      <AllDetails open={detailsOpen} onClose={() => setDetailsOpen(false)} product={sel} details={details.data} fresh={fresh.data} />
      <StickyBar product={sel} />
    </article>
  );
}

export function ProductClient({ described = null }: { described?: DescribedProduct | null }) {
  const { slug } = useParams<{ slug: string }>();
  // speed build (0152): the saved description shows while the page gets ready, instead of a spinner.
  const first = described ? <DescribedFirstPaint d={described} /> : undefined;
  return <StoreGate explore loading={first}>{(storeId) => <ProductDetail storeId={storeId} slug={slug} described={described} />}</StoreGate>;
}
