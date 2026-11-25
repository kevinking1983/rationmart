"use client";

import { hasSizes, LOCAL_ITEM_NAMES_SHOWN, type LocalLang, type Product } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { uspApi } from "@/lib/api";
import { useDialog } from "@/lib/dialog";
import { env } from "@/lib/env";
import { canOptimize } from "@/lib/images";
import { useNameLang } from "@/stores/language";

import { selectQuantity, useCart } from "@/stores/cart";
import { useCatalogSource } from "@/stores/location";
import { formatInr } from "@ration/shared";

import { Stars } from "./Stars";

/** In the store's inventory but nothing to sell right now (coming-soon products are shown as such instead). */
export const isOutOfStock = (p: Pick<Product, "available" | "orderable">) => p.orderable !== false && p.available <= 0;

export const discountPercent = (p: Pick<Product, "mrp" | "price">) => (p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0);

export function ProductImage({ uri, alt, size = 160, className = "", outOfStock, eager }: { uri?: string | null; alt: string; size?: number; className?: string; outOfStock?: boolean; eager?: boolean }) {
  // A photo link that stops loading shows the placeholder, not a broken image.
  const [failed, setFailed] = useState<string | null>(null);
  if (outOfStock) {
    return (
      <span className="relative inline-block" style={{ width: size, height: size }}>
        <ProductImage uri={uri} alt={alt} size={size} className={`opacity-60 grayscale ${className}`} eager={eager} />
        <span className="absolute inset-x-0 bottom-2 mx-auto w-fit rounded bg-ink/80 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">Out of stock</span>
      </span>
    );
  }
  if (!uri || failed === uri) {
    return (
      <div className={`grid place-items-center rounded-xl bg-primary-tint text-primary-light ${className}`} style={{ width: size, height: size }} aria-hidden>
        <svg width={size * 0.4} height={size * 0.4} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 9h18l-1.5 11h-15L3 9Zm4 0 3-6m7 6-3-6" /></svg>
      </div>
    );
  }
  // Resized for the screen (AVIF or WebP) where the photo's host allows it (lib/images.ts).
  return (
    <Image src={uri} alt={alt} width={size} height={size} sizes={`${size}px`} className={`rounded-xl object-cover ${className}`} style={{ width: size, height: size, maxWidth: "100%" }}
      unoptimized={!canOptimize(uri, env.supabaseUrl)} preload={eager} loading={eager ? "eager" : "lazy"} onError={() => setFailed(uri)} />
  );
}

export function AddButton({ product, compact, onAdd }: { product: Product; compact?: boolean; onAdd?: () => void }) {
  const quantity = useCart(selectQuantity(product.id));
  const { add, increment, decrement } = useCart();
  // The store, or before a location is set the default list (0098): adding works without a location.
  const storeId = useCatalogSource();
  const h = compact ? "h-8" : "h-9";
  if (product.orderable === false) return <span className={`inline-flex ${h} min-w-[76px] items-center justify-center rounded-lg border border-accent bg-accent-tint px-2 text-xs font-semibold text-gold-text`}>Coming soon</span>;
  if (product.available <= 0) return <span className={`inline-flex ${h} min-w-[76px] items-center justify-center rounded-lg border border-border bg-surface-muted px-2 text-xs text-muted`}>Out of stock</span>;
  if (quantity === 0) {
    return (
      <button type="button" onClick={() => { if (!storeId) return; add(product, storeId); onAdd?.(); }} disabled={!storeId} className={`inline-flex ${h} min-w-[76px] items-center justify-center rounded-lg border-[1.5px] border-primary bg-surface px-3 text-sm font-bold text-primary hover:bg-primary-tint disabled:opacity-50`} aria-label={`Add ${product.name} to cart`}>
        ADD
      </button>
    );
  }
  return (
    <span className={`inline-flex ${h} min-w-[76px] items-center justify-between rounded-lg bg-primary text-white`}>
      <button type="button" onClick={() => decrement(product.id)} className="h-full w-7 font-bold" aria-label={`Remove one ${product.name}`}>−</button>
      <span className="text-sm font-bold">{quantity}</span>
      <button type="button" onClick={() => increment(product.id)} disabled={quantity >= product.available} className="h-full w-7 font-bold disabled:opacity-40" aria-label={`Add one more ${product.name}`}>+</button>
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
    <ul className="divide-y divide-divider">
      {(product.sizes ?? [product]).map((s) => {
        const out = isOutOfStock(s);
        return (
          <li key={s.id} className={`flex items-center gap-3 py-2.5 ${out ? "text-muted" : ""}`}>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{s.unit_label}</span>
              <span className="text-sm font-bold">{formatInr(s.price)}</span>
              {!loose && s.mrp > s.price ? <span className="ml-2 text-xs text-muted">MRP <span className="line-through">{formatInr(s.mrp)}</span></span> : null}
              {s.few_left ? <span className="ml-2 rounded bg-accent-tint px-1.5 py-0.5 text-[11px] font-semibold text-gold-text">Few left</span> : null}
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
  const h = compact ? "h-8" : "h-9";
  const allOut = sizes.every((s) => s.orderable === false || s.available <= 0);
  return (
    <>
      {allOut && !inCart ? (
        <span className={`inline-flex ${h} min-w-[76px] items-center justify-center rounded-lg border border-border bg-surface-muted px-2 text-xs text-muted`}>Out of stock</span>
      ) : (
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={`Choose a size of ${product.name}`}
          className={`inline-flex ${h} min-w-[76px] items-center justify-center rounded-lg border-[1.5px] border-primary px-3 text-sm font-bold ${inCart ? "bg-primary text-white" : "bg-surface text-primary hover:bg-primary-tint"}`}>
          {inCart ? `${inCart} in cart` : "ADD"}
        </button>
      )}
      {open ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-primary-dark/60 sm:items-center" onClick={() => setOpen(false)}>
          <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Sizes of ${product.name}`} className="outline-none w-full max-w-md rounded-t-2xl bg-surface p-4 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-bold">{product.name}</p>
                <p className="text-xs text-muted">{product.group?.kind === "loose" ? "Packed fresh for your order from our loose stock. Choose a size." : "Choose a size."}</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-2 py-1 text-muted hover:bg-surface-muted" aria-label="Close">✕</button>
            </div>
            <div className="mt-2"><SizeRows product={product} onAdd={onAdd} /></div>
            <button type="button" onClick={() => setOpen(false)} className="mt-3 w-full rounded-xl bg-accent py-2.5 font-bold text-ink hover:brightness-95">Done</button>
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

export function ProductCard({ product, localName, onAdd }: { product: Product; localName?: string; onAdd?: () => void }) {
  const off = discountPercent(product);
  const out = isOutOfStock(product);
  // One card for a product with sizes: the default size, "from" the lowest price, Add opens the picker.
  const sized = hasSizes(product);
  return (
    <article className={`flex flex-col gap-1 rounded-card border border-border bg-surface p-3 ${out ? "text-muted" : ""}`}>
      <Link href={`/product/${product.slug}`} className="relative self-center">
        <ProductImage uri={product.images[0]} alt={product.name} size={140} outOfStock={out} />
        {off > 0 && !out ? <span className="absolute left-0 top-0 rounded bg-accent px-1.5 py-0.5 text-[10px] font-bold text-ink">{off}% OFF</span> : null}
      </Link>
      <Link href={`/product/${product.slug}`} className="line-clamp-2 min-h-[2.5rem] text-sm font-medium hover:text-primary">{product.name}</Link>
      {localName ? <span className="text-xs font-medium text-primary" lang={/[\u0C00-\u0C7F]/.test(localName) ? "te" : "hi"}>{localName}</span> : null}
      <span className="text-xs text-muted">{product.unit_label}{sized ? ` · ${product.sizes!.length} sizes` : ""}</span>
      <Stars product={product} />
      <div className="mt-1 flex items-end justify-between gap-2">
        <span>
          <span className="block text-sm font-bold">{sized ? <><span className="text-xs font-medium text-muted">from </span>{formatInr(product.from_price ?? product.price)}</> : formatInr(product.price)}</span>
          {off > 0 && !sized ? <span className="block text-xs text-muted line-through">{formatInr(product.mrp)}</span> : null}
        </span>
        {sized ? <SizesAddButton product={product} compact onAdd={onAdd} /> : <AddButton product={product} compact onAdd={onAdd} />}
      </div>
    </article>
  );
}

export function ProductGrid({ products, onAdd }: { products: Product[]; onAdd?: () => void }) {
  const names = useLocalNames(products.map((p) => p.id));
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {products.map((p) => (
        <ProductCard key={p.id} product={p} localName={names[p.id]} onAdd={onAdd} />
      ))}
    </div>
  );
}
