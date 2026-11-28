"use client";

import Link from "next/link";
import type { ReactNode } from "react";

// Small pieces the home, For you and Cook tonight share (the mockup's tiles, eyebrows and skeletons).

/** Easy mode (html[data-easy]) hides "discovery" rows by CSS, so the first render never differs from the server's. */
export const NOT_EASY = "[html[data-easy]_&]:hidden";

/** The small capital line over a tile's title ("TIME TO TOP UP?"). */
export function Eyebrow({ children, tone = "mint", className = "" }: { children: ReactNode; tone?: "mint" | "primary" | "gold" | "goldOnGreen"; className?: string }) {
  const color = { mint: "text-mint-ink", primary: "text-primary-ink", gold: "text-gold-ink", goldOnGreen: "text-gold-on-green" }[tone];
  return <p className={`text-small font-extrabold uppercase tracking-[0.06em] ${color} ${className}`}>{children}</p>;
}

/** The filled green call to action inside a tile ("Add to cart", "Take a look"). */
export function TileButton({ children, onClick, href, tone = "primary", busy, disabled, className = "" }: {
  children: ReactNode;
  onClick?: () => void;
  href?: string;
  tone?: "primary" | "gold" | "outline";
  busy?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const look = { primary: "bg-primary text-on-primary hover:bg-primary-dark", gold: "bg-gold text-on-gold hover:brightness-95", outline: "border-[1.5px] border-primary-ink bg-card text-primary-ink hover:bg-mint" }[tone];
  const cls = `inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 self-start rounded-btn px-3 text-caption font-extrabold lg:min-h-11 lg:rounded-xl lg:px-[18px] lg:text-body disabled:cursor-not-allowed disabled:opacity-50 ${look} ${className}`;
  if (href) return <Link href={href} className={cls}>{children}</Link>;
  return (
    <button type="button" onClick={onClick} disabled={disabled || busy} aria-busy={busy} className={cls}>
      {busy ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden /> : null}
      {children}
    </button>
  );
}

/** Loading placeholder the size of a row: a title line and a few cards (never an empty box once loaded). */
export function RowSkeleton({ cards = 3, tall = false }: { cards?: number; tall?: boolean }) {
  return (
    <div className="mt-[var(--section-gap)] animate-pulse" aria-hidden>
      <div className="mb-3 h-4 w-40 rounded bg-skeleton" />
      <div className="flex gap-2.5 overflow-hidden">
        {Array.from({ length: cards }, (_, i) => <div key={i} className={`w-36 shrink-0 rounded-card bg-skeleton sm:w-auto sm:flex-1 ${tall ? "h-56 lg:h-72" : "h-28 lg:h-36"}`} />)}
      </div>
    </div>
  );
}

/** A photo box: the image, or the mint placeholder with a small bag. */
export function Thumb({ src, alt = "", className = "", tone = "mint" }: { src?: string | null; alt?: string; className?: string; tone?: "mint" | "cream" | "card" }) {
  const bg = { mint: "bg-mint text-mint-ink", cream: "bg-cream text-gold-ink", card: "bg-card text-mint-ink" }[tone];
  return (
    <span className={`relative grid shrink-0 place-items-center overflow-hidden ${bg} ${className}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- small thumbnails from the catalogue's own storage; the cards use next/image
        <img src={src} alt={alt} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <svg width="40%" height="40%" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><path d="M3 9h18l-1.5 11h-15L3 9Zm4 0 3-6m7 6-3-6" /></svg>
      )}
    </span>
  );
}

/** "+ 2 more" style count tile in a strip of photos. */
export function MoreCount({ n, className = "" }: { n: number; className?: string }) {
  return <span className={`grid shrink-0 place-items-center rounded-card bg-card text-label font-extrabold text-ink ${className}`}>+{n}</span>;
}

/** Whole rows of three (the phone's grid), so a grid never ends with a gap: 4 items show 3, 7 show 6. */
export const wholeRows = <T,>(items: readonly T[] | null | undefined, max = 6): T[] => {
  const list = (items ?? []).slice(0, max);
  return list.slice(0, Math.floor(list.length / 3) * 3);
};
