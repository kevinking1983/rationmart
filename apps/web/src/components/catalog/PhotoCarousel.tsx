"use client";

import { useRef, useState } from "react";

import { ProductImage } from "./ProductCard";
import { word } from "@ration/shared/src/words";

/**
 * A product's photos (front, back with the label, size in hand): swipe on a phone, arrows or the
 * dots with a mouse or keyboard. One photo (or none) shows as before.
 */
export function PhotoCarousel({ images, name, size, outOfStock }: { images: string[]; name: string; size: number; outOfStock?: boolean }) {
  const strip = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  if (images.length <= 1) return <ProductImage uri={images[0]} alt={name} size={size} className="max-w-full" outOfStock={outOfStock} eager />;
  const go = (i: number) => {
    const n = Math.max(0, Math.min(images.length - 1, i));
    strip.current?.scrollTo({ left: n * (strip.current.clientWidth || size), behavior: "smooth" });
    setIndex(n);
  };
  return (
    <div className="relative max-w-full" style={{ width: size }} role="region" aria-roledescription={word("common.carousel")} aria-label={word("common.photosOf", { name })}>
      <div ref={strip} className="flex snap-x snap-mandatory overflow-x-auto rounded-xl [scrollbar-width:none]" tabIndex={0}
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / (e.currentTarget.clientWidth || size)))}
        onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(index + 1); } if (e.key === "ArrowLeft") { e.preventDefault(); go(index - 1); } }}
        aria-label={word("common.swipeOrUseThe")}>
        {images.map((uri, i) => (
          <div key={uri} className="w-full shrink-0 snap-center" role="group" aria-roledescription={word("catalog.slide")} aria-label={word("common.photoOf", { value: i + 1, images: images.length })}>
            <ProductImage uri={uri} alt={i === 0 ? name : word("common.photo", { name, value: i + 1 })} size={size} className="max-w-full" outOfStock={outOfStock} eager={i === 0} />
          </div>
        ))}
      </div>
      <button type="button" onClick={() => go(index - 1)} disabled={index === 0} aria-label={word("common.previousPhoto")}
        className="absolute left-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-card/90 text-lg shadow disabled:opacity-0">‹</button>
      <button type="button" onClick={() => go(index + 1)} disabled={index === images.length - 1} aria-label={word("common.nextPhoto")}
        className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-card/90 text-lg shadow disabled:opacity-0">›</button>
      <div className="mt-2 flex justify-center gap-1.5">
        {images.map((uri, i) => (
          <button key={uri} type="button" onClick={() => go(i)} aria-label={word("common.showPhoto", { value: i + 1 })} aria-current={i === index ? "true" : undefined}
            className={`h-2 rounded-full ${i === index ? "w-5 bg-primary" : "w-2 bg-line"}`} />
        ))}
      </div>
    </div>
  );
}
