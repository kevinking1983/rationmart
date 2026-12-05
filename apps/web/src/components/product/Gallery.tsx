"use client";

import { useRef, useState } from "react";

import Image from "next/image";

import { ProductImage } from "@/components/catalog/ProductCard";
import { Tag, type TagTone } from "@/components/ui";
import { useDialog } from "@/lib/dialog";
import { env } from "@/lib/env";
import { canOptimize } from "@/lib/images";
import { word } from "@ration/shared/src/words";

/** A big photo, sized for the page (the card's ProductImage is sized for a small card). */
function BigPhoto({ uri, alt, eager, outOfStock, sizes }: { uri: string | null; alt: string; eager?: boolean; outOfStock?: boolean; sizes: string }) {
  const [failed, setFailed] = useState(false);
  if (!uri || failed) return <ProductImage uri={null} alt={alt} fill />;
  return (
    <>
      <Image src={uri} alt={alt} fill sizes={sizes} className={`object-contain ${outOfStock ? "opacity-60 grayscale" : ""}`}
        unoptimized={!canOptimize(uri, env.supabaseUrl)} preload={eager} loading={eager ? "eager" : "lazy"} onError={() => setFailed(true)} />
      {outOfStock ? <span className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded bg-black/75 px-2 py-0.5 text-small font-bold uppercase tracking-wide text-white">{word("common.outOfStock2")}</span> : null}
    </>
  );
}

/**
 * The product page's photos (the mockup's full-width gallery): swipe or arrows, the dots, the tag
 * top-left, the veg mark bottom-right; a click opens the photo large (zoom). One photo or none shows
 * as one.
 */
export function Gallery({ images, name, isVeg, outOfStock, tag, actions }: {
  images: string[];
  name: string;
  isVeg: boolean | null;
  outOfStock?: boolean;
  /** Only from data that backs it ("12% OFF"). */
  tag?: { label: string; tone: TagTone } | null;
  /** Buttons top-right (Share). */
  actions?: React.ReactNode;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);
  const box = useDialog(zoom !== null, () => setZoom(null));
  const list = images.length ? images : [null];
  const go = (i: number) => {
    const n = Math.max(0, Math.min(list.length - 1, i));
    strip.current?.scrollTo({ left: n * (strip.current.clientWidth || 1), behavior: "smooth" });
    setIndex(n);
  };
  return (
    // web build: on a laptop the photos' thumbnails stand in a column on the left (the mockup), in
    // place of the dots under the photo; the same "Show photo N" buttons.
    <div className="lg:flex lg:gap-3">
      {list.length > 1 ? (
        <div className="hidden w-[84px] shrink-0 flex-col gap-2.5 lg:flex">
          {list.map((uri, i) => (
            <button key={uri ?? i} type="button" onClick={() => go(i)} aria-label={word("common.showPhoto", { value: i + 1 })} aria-current={i === index ? "true" : undefined}
              className={`relative aspect-square w-full cursor-pointer overflow-hidden rounded-card border-2 bg-card ${i === index ? "border-primary-ink" : "border-transparent hover:border-line"}`}>
              <BigPhoto uri={uri} alt="" sizes="84px" />
            </button>
          ))}
        </div>
      ) : null}
    <div className="relative min-w-0 flex-1" role="region" aria-roledescription={word("common.carousel")} aria-label={word("common.photosOf", { name })}>
      <div ref={strip} tabIndex={0} aria-label={list.length > 1 ? word("common.swipeOrUseThe") : undefined}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-tile bg-card md:rounded-sheet"
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / (e.currentTarget.clientWidth || 1)))}
        onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(index + 1); } if (e.key === "ArrowLeft") { e.preventDefault(); go(index - 1); } }}>
        {list.map((uri, i) => (
          <button key={uri ?? "none"} type="button" onClick={() => uri && setZoom(i)} disabled={!uri} aria-label={uri ? word("product.zoomPhotoOf", { value: i + 1, length: list.length }) : undefined}
            className="relative aspect-square w-full shrink-0 snap-center cursor-zoom-in disabled:cursor-default">
            <BigPhoto uri={uri} alt={i === 0 ? name : word("common.photo", { name, value: i + 1 })} outOfStock={outOfStock} eager={i === 0} sizes="(min-width: 768px) 45vw, 100vw" />
          </button>
        ))}
      </div>
      {tag && !outOfStock ? <span className="pointer-events-none absolute left-0 top-0 overflow-hidden rounded-tl-tile"><Tag label={tag.label} tone={tag.tone} corner className="!text-small" /></span> : null}
      {actions ? <div className="absolute right-2.5 top-2.5 flex gap-2">{actions}</div> : null}
      {isVeg != null ? (
        <span className={`absolute bottom-9 right-3 grid h-5 w-5 place-items-center rounded-[3px] border-2 bg-card ${isVeg ? "border-veg" : "border-non-veg"}`} title={isVeg ? word("common.vegetarian") : word("common.nonVegetarian")}>
          <span className={`h-2 w-2 rounded-full ${isVeg ? "bg-veg" : "bg-non-veg"}`} />
          <span className="sr-only">{isVeg ? word("common.vegetarian") : word("common.nonVegetarian")}</span>
        </span>
      ) : null}
      {list.length > 1 ? (
        <>
          <button type="button" onClick={() => go(index - 1)} disabled={index === 0} aria-label={word("common.previousPhoto")}
            className="absolute left-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-card/90 text-lg text-ink shadow disabled:opacity-0 md:grid">‹</button>
          <button type="button" onClick={() => go(index + 1)} disabled={index === list.length - 1} aria-label={word("common.nextPhoto")}
            className="absolute right-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-card/90 text-lg text-ink shadow disabled:opacity-0 md:grid">›</button>
        </>
      ) : null}
      <div className={`flex h-7 items-center justify-center gap-1.5 ${list.length > 1 ? "lg:hidden" : ""}`}>
        {list.length > 1 ? list.map((uri, i) => (
          <button key={uri ?? i} type="button" onClick={() => go(i)} aria-label={word("common.showPhoto", { value: i + 1 })} aria-current={i === index ? "true" : undefined}
            className={`h-1.5 cursor-pointer rounded-full ${i === index ? "w-5 bg-primary-ink" : "w-1.5 bg-line"}`} />
        )) : null}
      </div>
      {zoom !== null && list[zoom] ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-overlay p-4" onClick={() => setZoom(null)}>
          <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={word("common.photo", { name, value: zoom + 1 })} className="relative aspect-square w-full max-w-2xl overflow-hidden rounded-sheet bg-card outline-none">
            <BigPhoto uri={list[zoom]} alt={name} sizes="(min-width: 768px) 672px, 100vw" />
            <button type="button" onClick={() => setZoom(null)} aria-label={word("common.close")} className="absolute right-3 top-3 grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-card text-ink shadow">✕</button>
          </div>
        </div>
      ) : null}
    </div>
    </div>
  );
}
