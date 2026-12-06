"use client";

import { cardStockLine, hasSizes, LOCAL_ITEM_NAMES_SHOWN, openingSoonLine, promiseLabel, type AddSource, type LocalLang, type Product } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { AddSourceProvider, useAddSource } from "@/lib/addSource";
import { catalogApi, uspApi } from "@/lib/api";
import { useDialog } from "@/lib/dialog";
import { env } from "@/lib/env";
import { canOptimize } from "@/lib/images";
import { useNameLang } from "@/stores/language";

import { selectQuantity, useCart } from "@/stores/cart";
import { useCatalogSource, useLocation } from "@/stores/location";

import { Tag, type TagTone } from "@/components/ui";
import { formatInr } from "@ration/shared";

import { Stars } from "./Stars";
import { word } from "@ration/shared/src/words";

/** In the store's inventory but nothing to sell right now (coming-soon products are shown as such instead). */
export const isOutOfStock = (p: Pick<Product, "available" | "orderable">) => p.orderable !== false && p.available <= 0;

export const discountPercent = (p: Pick<Product, "mrp" | "price">) => (p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0);

/**
 * Product photo with the mint placeholder (the mockup's) when the catalog has no image yet. `fill`:
 * cover the whole of its (relative) parent, a card's photo box.
 */
export function ProductImage({ uri, alt, size = 160, className = "", outOfStock, eager, fill }: { uri?: string | null; alt: string; size?: number; className?: string; outOfStock?: boolean; eager?: boolean; fill?: boolean }) {
  // A photo link that stops loading shows the placeholder, not a broken image.
  const [failed, setFailed] = useState<string | null>(null);
  const box = fill ? { position: "absolute" as const, inset: 0 } : { width: size, height: size };
  if (outOfStock) {
    return (
      <span className={fill ? "absolute inset-0" : "relative inline-block"} style={fill ? undefined : box}>
        <ProductImage uri={uri} alt={alt} size={size} fill={fill} className={`opacity-60 grayscale ${className}`} eager={eager} />
        <span className="absolute inset-x-0 bottom-2 mx-auto w-fit rounded bg-black/75 px-2 py-0.5 text-small font-bold uppercase tracking-wide text-white">{word("common.outOfStock2")}</span>
      </span>
    );
  }
  if (!uri || failed === uri) {
    return (
      <div className={`grid place-items-center bg-mint text-mint-ink ${fill ? "" : "rounded-xl"} ${className}`} style={box} aria-hidden>
        <svg width={fill ? 40 : size * 0.4} height={fill ? 40 : size * 0.4} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 9h18l-1.5 11h-15L3 9Zm4 0 3-6m7 6-3-6" /></svg>
      </div>
    );
  }
  // Resized for the screen (AVIF or WebP) where the photo's host allows it (lib/images.ts).
  if (fill) {
    return <Image src={uri} alt={alt} fill sizes="(min-width: 1024px) 200px, 33vw" className={`object-cover ${className}`}
      unoptimized={!canOptimize(uri, env.supabaseUrl)} preload={eager} loading={eager ? "eager" : "lazy"} onError={() => setFailed(uri)} />;
  }
  return (
    <Image src={uri} alt={alt} width={size} height={size} sizes={`${size}px`} className={`rounded-xl object-cover ${className}`} style={{ width: size, height: size, maxWidth: "100%" }}
      unoptimized={!canOptimize(uri, env.supabaseUrl)} preload={eager} loading={eager ? "eager" : "lazy"} onError={() => setFailed(uri)} />
  );
}

// The look ADD, the stepper and the sizes' ADD share (the mockup's card: small, green outline, under the thumb).
const addBase = "inline-flex min-w-16 items-center justify-center rounded-[9px] px-2.5";
const addOutline = "border-[1.5px] border-primary-ink bg-card font-extrabold text-primary-ink hover:bg-mint";

export function AddButton({ product, compact, onAdd }: { product: Product; compact?: boolean; onAdd?: () => void }) {
  const quantity = useCart(selectQuantity(product.id));
  const { add, increment, decrement } = useCart();
  // search build (0191): where this ADD is (search results, a Home place, ...), sent with the add.
  const source = useAddSource();
  // The store, or before a location is set the default list (0098): adding works without a location.
  const storeId = useCatalogSource();
  const h = compact ? "h-8 lg:h-9 lg:min-w-[4.5rem]" : "h-9 min-w-[76px]";
  if (product.orderable === false) return <span className={`${addBase} ${h} border border-gold bg-cream text-small font-bold text-gold-ink`}>{word("common.comingSoon")}</span>;
  if (product.available <= 0) return <span className={`${addBase} ${h} border border-line bg-sunken text-small text-muted`}>{word("common.outOfStock2")}</span>;
  if (quantity === 0) {
    return (
      <button type="button" onClick={() => { if (!storeId) return; add(product, storeId, source); onAdd?.(); }} disabled={!storeId} className={`${addBase} ${h} ${addOutline} cursor-pointer text-caption disabled:opacity-50 ${compact ? "lg:text-label" : ""}`} aria-label={word("common.addToCart2", { name: product.name })}>
        {word("common.add")}
      </button>
    );
  }
  return (
    <span className={`${addBase} ${h} justify-between bg-primary px-0 text-on-primary`}>
      <button type="button" onClick={() => decrement(product.id)} className="h-full w-7 cursor-pointer font-bold" aria-label={word("common.removeOne", { name: product.name })}>−</button>
      <span className="text-caption font-extrabold">{quantity}</span>
      <button type="button" onClick={() => increment(product.id, source)} disabled={quantity >= product.available} className="h-full w-7 cursor-pointer font-bold disabled:opacity-40" aria-label={word("common.addOneMore", { name: product.name })}>+</button>
    </span>
  );
}

/** How many of a product's sizes are in the cart, together. */
const useSizesInCart = (sizes: Product[]) => useCart((s) => sizes.reduce((n, p) => n + (s.lines[p.id]?.quantity ?? 0), 0));

/**
 * The sizes of one product, each with its price (and MRP for packed items), "few left", and its own
 * ADD; a size that is out of stock is greyed. Used in the size picker and on the product page.
 */
export function SizeRows({ product, onAdd }: { product: Product; onAdd?: () => void }) {
  const loose = product.group?.kind === "loose";
  return (
    <ul className="divide-y divide-line-soft">
      {(product.sizes ?? [product]).map((s) => {
        const out = isOutOfStock(s);
        return (
          <li key={s.id} className={`flex items-center gap-3 py-2.5 ${out ? "text-muted" : ""}`}>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{s.unit_label}</span>
              <span className="text-sm font-extrabold">{formatInr(s.price)}</span>
              {!loose && s.mrp > s.price ? <span className="ml-2 text-xs text-muted">{word("common.mrp")}<span className="line-through">{formatInr(s.mrp)}</span></span> : null}
              {s.few_left ? <Tag label={word("common.fewLeft")} tone="cream" className="ml-2" /> : null}
            </span>
            <AddButton product={s} compact onAdd={onAdd} />
          </li>
        );
      })}
    </ul>
  );
}

/** "Add" on a product with sizes: opens the size picker. */
export function SizesAddButton({ product, compact, onAdd }: { product: Product; compact?: boolean; onAdd?: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useDialog(open, () => setOpen(false));
  const sizes = product.sizes ?? [product];
  const inCart = useSizesInCart(sizes);
  const h = compact ? "h-8 lg:h-9 lg:min-w-[4.5rem]" : "h-9 min-w-[76px]";
  const allOut = sizes.every((s) => s.orderable === false || s.available <= 0);
  return (
    <>
      {allOut && !inCart ? (
        <span className={`${addBase} ${h} border border-line bg-sunken text-small text-muted`}>{word("common.outOfStock2")}</span>
      ) : (
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={word("catalog.chooseASizeOf", { name: product.name })}
          className={`${addBase} ${h} cursor-pointer flex-col leading-none ${inCart ? "border-[1.5px] border-primary-ink bg-primary text-caption font-extrabold text-on-primary" : `${addOutline} text-caption`}`}>
          {inCart ? word("catalog.inCart2", { inCart }) : <>{word("common.add")}<span className="text-[0.5rem] font-semibold">{sizes.length}{word("catalog.options")}</span></>}
        </button>
      )}
      {open ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-overlay sm:items-center" onClick={() => setOpen(false)}>
          <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={word("catalog.sizesOf", { name: product.name })} className="w-full max-w-md rounded-t-sheet bg-card p-4 shadow-xl outline-none sm:rounded-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-heading font-extrabold">{product.name}</p>
                <p className="text-xs text-muted">{product.group?.kind === "loose" ? word("catalog.packedFreshForYour") : word("catalog.chooseASize")}</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-2 py-1 text-muted hover:bg-sunken" aria-label={word("common.close")}>✕</button>
            </div>
            <div className="mt-2"><SizeRows product={product} onAdd={onAdd} /></div>
            <button type="button" onClick={() => setOpen(false)} className="mt-3 w-full cursor-pointer rounded-xl bg-primary py-2.5 font-extrabold text-on-primary hover:bg-primary-dark">{word("common.done")}</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Telugu or Hindi names for a list of products, when the customer chose to see them. */
export function useLocalNames(ids: string[]): Record<string, string> {
  const chosen = useNameLang((s) => s.lang);
  // English only until the language upgrade (LOCAL_ITEM_NAMES_SHOWN), whatever was chosen before.
  const lang = LOCAL_ITEM_NAMES_SHOWN ? chosen : "en";
  const key = [...ids].sort().join(",");
  const names = useQuery({
    queryKey: ["local-names", lang, key],
    queryFn: () => uspApi.localNames(lang as LocalLang, ids),
    enabled: lang !== "en" && ids.length > 0,
    staleTime: 10 * 60_000,
  });
  return lang === "en" ? {} : (names.data ?? {});
}


/**
 * The card's last line, "10 mins · 4 left": how fast (the store's promise; 2 days for 2-day) and stock
 * only once a store is chosen (before a location the default list's numbers are not real stock).
 */
export function useCardDelivery(p: Pick<Product, "available" | "orderable">): string | null {
  const section = useLocation((s) => s.section);
  const store = useLocation((s) => s.store);
  // Honest while Opening soon (waitlist build): no delivery time while no store has opened.
  const soon = useLocation((s) => s.openingSoon);
  // customer build (r1): "N left" from Console > Sizes' "Few left" number, as the size cards (5 while it loads).
  const fewLeftAt = useQuery({ queryKey: ["few-left-at"], queryFn: catalogApi.fewLeftAt, staleTime: 60 * 60_000 }).data;
  if (p.orderable === false || p.available <= 0) return null;
  const when = soon?.on && section !== "b2b" ? openingSoonLine(soon) : section === "two_day" ? "2 days" : section === "ten_min" && store ? promiseLabel(store, "mins") : null;
  const stock = store ? cardStockLine(p.available, fewLeftAt) : null;
  return [when, stock].filter(Boolean).join(" · ") || null;
}

/**
 * The mockup's product card (the same as the app's): the photo with its tag top-left, the heart
 * top-right and the veg mark; the size on the left and ADD on the right; the price with the MRP
 * struck; the saving; the name; then delivery time and stock.
 */
export function ProductCard({ product, localName, onAdd, tag, saved, onToggleSaved }: {
  product: Product;
  localName?: string;
  onAdd?: () => void;
  /** Only from data that backs it: "Your regular" (mint), "Top rated" (gold), "12% OFF" (primary). */
  tag?: { label: string; tone?: TagTone } | null;
  /** The heart, shown when the page can save the product. */
  saved?: boolean;
  onToggleSaved?: () => void;
}) {
  const off = discountPercent(product);
  const out = isOutOfStock(product);
  // One card for a product with sizes: the default size, "from" the lowest price, Add opens the picker.
  const sized = hasSizes(product);
  const delivery = useCardDelivery(product);
  const price = sized ? (product.from_price ?? product.price) : product.price;
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-card border border-line bg-card sm:rounded-box">
      {/* web build: square photo boxes on a tablet and a laptop (the owner's decision); the phone keeps its card. */}
      <div className="relative aspect-[6/5] bg-card sm:aspect-square">
        <Link href={`/product/${product.slug}`} className="absolute inset-0" tabIndex={-1} aria-hidden>
          <ProductImage uri={product.images[0]} alt={product.name} fill outOfStock={out} />
        </Link>
        {tag && !out ? <Tag label={tag.label} tone={tag.tone ?? "mint"} corner /> : null}
        {onToggleSaved ? (
          <button type="button" onClick={onToggleSaved} aria-pressed={!!saved} aria-label={saved ? word("catalog.removeFromSaved", { name: product.name }) : word("catalog.saveForLater", { name: product.name })}
            className={`absolute right-1 top-1 grid h-8 w-8 cursor-pointer place-items-center ${saved ? "text-danger-ink" : "text-muted"}`}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.5-9.5 9-9.5 9Z" /></svg>
          </button>
        ) : null}
        {product.is_veg != null ? (
          <span className={`absolute bottom-1.5 right-1.5 grid h-3 w-3 place-items-center rounded-[2px] border-[1.5px] bg-card ${product.is_veg ? "border-veg" : "border-non-veg"}`} title={product.is_veg ? word("common.vegetarian") : word("common.nonVegetarian")}>
            <span className={`h-[5px] w-[5px] rounded-full ${product.is_veg ? "bg-veg" : "bg-non-veg"}`} />
            <span className="sr-only">{product.is_veg ? word("common.vegetarian") : word("common.nonVegetarian")}</span>
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-[3px] px-[7px] pb-2 pt-1.5 sm:px-3 sm:pb-3 sm:pt-2.5">
        <div className="flex min-h-8 items-center justify-between gap-1">
          <span className="truncate text-small font-semibold text-muted lg:text-caption">{product.unit_label}</span>
          {sized ? <SizesAddButton product={product} compact onAdd={onAdd} /> : <AddButton product={product} compact onAdd={onAdd} />}
        </div>
        <div className="flex flex-wrap items-baseline gap-1">
          {sized ? <span className="text-micro font-semibold text-muted">{word("catalog.from")}</span> : null}
          <span className="text-body font-extrabold lg:text-[1rem]">{formatInr(price)}</span>
          {off > 0 && !sized ? <s className="text-micro text-muted lg:text-caption">{formatInr(product.mrp)}</s> : null}
        </div>
        {/* Kept as an empty line when there is no saving, so the names line up across a row. */}
        <span className="min-h-[13px] text-micro font-bold leading-tight text-mint-ink">{off > 0 && !sized && !out ? word("catalog.offOnMrp2", { off }) : ""}</span>
        <Link href={`/product/${product.slug}`} className={`line-clamp-2 min-h-[2.2em] text-small font-semibold leading-snug hover:underline sm:text-label lg:text-body ${out ? "text-muted" : ""}`}>{product.name}</Link>
        {localName ? <span className="text-micro font-bold text-primary-ink" lang={/[\u0C00-\u0C7F]/.test(localName) ? "te" : "hi"}>{localName}</span> : null}
        <Stars product={product} />
        {delivery ? <span className="text-micro text-muted lg:text-caption">{delivery}</span> : null}
      </div>
    </article>
  );
}

/**
 * A list of product cards (a category, search results): three across on a phone, then four and six
 * across, or with a side panel beside it (`side`: the category's sections, the search filters) three
 * and four. A list keeps every product (its last line may be shorter); rows on the home trim instead.
 */
// search build (0191): `source`, where an add here came from by the product's position (1 = first); none: the page's own.
export function ProductGrid({ products, onAdd, side = false, source }: { products: Product[]; onAdd?: () => void; side?: boolean; source?: (position: number) => AddSource | null }) {
  const names = useLocalNames(products.map((p) => p.id));
  return (
    <div className={`grid grid-cols-3 gap-2 sm:gap-3 lg:gap-3.5 ${side ? "lg:grid-cols-4" : "sm:grid-cols-4 lg:grid-cols-6"}`}>
      {products.map((p, i) =>
        source ? (
          <AddSourceProvider key={p.id} source={source(i + 1)}><ProductCard product={p} localName={names[p.id]} onAdd={onAdd} /></AddSourceProvider>
        ) : (
          <ProductCard key={p.id} product={p} localName={names[p.id]} onAdd={onAdd} />
        ),
      )}
    </div>
  );
}
