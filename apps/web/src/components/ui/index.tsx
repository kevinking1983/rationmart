"use client";

import type { AiReportFeature } from "@ration/api";
import Link from "next/link";
import type { InputHTMLAttributes, ReactNode } from "react";

import { ReportAi } from "@/components/ai/ReportAi";

// The design system's pieces on the website (docs/design-system.md): the same names and looks as the
// app's components/ui. Colours are the theme's classes (bg-card, text-ink, text-primary-ink, ...),
// so every piece follows Light / Dark by itself.

export { Button } from "./button";

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> {
  label?: string;
  error?: string | null;
  hint?: string;
  prefix?: ReactNode;
}

export function TextField({ label, error, hint, prefix, className = "", id, ...rest }: FieldProps) {
  const inputId = id ?? rest.name ?? label?.toLowerCase().replace(/\s+/g, "-");
  return (
    <label htmlFor={inputId} className="block space-y-1">
      {label ? <span className="text-label font-semibold text-ink">{label}</span> : null}
      <span className={`flex items-center gap-2 rounded-xl border bg-card px-3 focus-within:border-primary-ink focus-within:ring-1 focus-within:ring-primary-ink ${error ? "border-danger-ink" : "border-line"}`}>
        {prefix ? <span className="font-semibold text-ink">{prefix}</span> : null}
        <input id={inputId} {...rest} className={`h-12 w-full bg-transparent text-title text-ink outline-none placeholder:text-muted ${className}`} />
      </span>
      {error ? <span className="text-caption text-danger-ink">{error}</span> : hint ? <span className="text-caption text-muted">{hint}</span> : null}
    </label>
  );
}

/** card: the card colour with a line · mint · cream · deep: deep green, white text · outline: green border. */
export type CardTone = "card" | "mint" | "cream" | "deep" | "outline";
const cardTone: Record<CardTone, string> = {
  card: "border border-line bg-card",
  mint: "bg-mint",
  cream: "bg-cream",
  deep: "bg-primary-dark text-on-primary",
  outline: "border-[1.5px] border-primary-ink bg-card",
};

export function Card({ children, className = "", tone = "card" }: { children: ReactNode; className?: string; tone?: CardTone }) {
  return <div className={`rounded-box p-4 ${cardTone[tone]} ${className}`}>{children}</div>;
}

export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`inline-block h-6 w-6 animate-spin rounded-full border-2 border-primary-ink border-t-transparent ${className}`} role="status" aria-label="Loading" />;
}

export function Empty({ title, body, action, href }: { title: string; body?: string; action?: string; href?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      <h2 className="text-section font-extrabold">{title}</h2>
      {body ? <p className="max-w-sm text-muted">{body}</p> : null}
      {action && href ? (
        <Link href={href} className="rounded-xl bg-primary px-4 py-2 font-extrabold text-on-primary">
          {action}
        </Link>
      ) : null}
    </div>
  );
}

/**
 * A short label: "Your regular", "Top rated", "12% OFF", "Combo". corner: in a photo's top-left
 * corner (the photo box needs `relative`).
 */
export type TagTone = "mint" | "gold" | "primary" | "cream" | "danger" | "muted";
const tagTone: Record<TagTone, string> = {
  mint: "bg-mint text-primary-ink",
  gold: "bg-gold text-on-gold",
  primary: "bg-primary text-on-primary",
  cream: "bg-cream text-gold-ink",
  danger: "bg-danger-tint text-danger-ink",
  muted: "bg-sunken text-muted",
};
export function Tag({ label, tone = "mint", corner, className = "" }: { label: string; tone?: TagTone; corner?: boolean; className?: string }) {
  return (
    <span className={`inline-block text-micro leading-tight font-extrabold ${corner ? "absolute left-0 top-0 z-[1] rounded-br-lg px-[7px] py-[3px]" : "rounded-tag px-1.5 py-0.5"} ${tagTone[tone]} ${className}`}>
      {label}
    </span>
  );
}

/** A fully rounded label or link ("See all ›", "Back to top", "Jaggery" on a banner). */
export type PillTone = "card" | "primary" | "gold" | "onGreen";
const pillTone: Record<PillTone, string> = {
  card: "border border-line bg-card text-ink hover:bg-sunken",
  primary: "bg-primary text-on-primary",
  gold: "bg-gold text-on-gold",
  onGreen: "bg-white/15 text-on-primary hover:bg-white/25",
};
export function Pill({ children, tone = "card", selected, href, onClick, className = "", ...aria }: {
  children: ReactNode;
  tone?: PillTone;
  selected?: boolean;
  href?: string;
  onClick?: () => void;
  className?: string;
  "aria-label"?: string;
}) {
  const cls = `inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-label font-bold ${tone === "onGreen" && selected ? "bg-white text-primary-dark" : pillTone[tone]} ${className}`;
  if (href) return <Link href={href} className={cls} {...aria}>{children}</Link>;
  if (onClick) return <button type="button" onClick={onClick} aria-pressed={selected} className={`cursor-pointer ${cls}`} {...aria}>{children}</button>;
  return <span className={cls}>{children}</span>;
}

/** A filter or choice chip ("Veg", "Brand ▾", "₹20" tip): on shows mint with a green border. */
export function Chip({ children, selected, onClick, menu, removable, className = "", ...aria }: {
  children: ReactNode;
  selected?: boolean;
  onClick: () => void;
  menu?: boolean;
  removable?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} {...aria}
      className={`inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border px-3 text-caption font-bold ${selected ? "border-primary-ink bg-mint text-primary-ink" : "border-line bg-card text-ink hover:bg-sunken"} ${className}`}>
      {children}
      {menu ? <span aria-hidden>▾</span> : null}
      {removable ? <span aria-hidden>✕</span> : null}
    </button>
  );
}

/**
 * A section's title, a short line under it, and "See all ›" on the right (the mockup's rows). The gap
 * above it is the page's one section gap (--section-gap in globals.css: the same everywhere, wider on
 * a tablet and a laptop), and the type grows a step on a laptop like the mockups.
 */
export function SectionHead({ title, subtitle, action = "See all", href, onAction, id, className = "" }: {
  title: string;
  subtitle?: string;
  action?: string;
  href?: string;
  onAction?: () => void;
  /** For aria-labelledby on the section. */
  id?: string;
  className?: string;
}) {
  const link = `shrink-0 text-label font-bold text-primary-ink hover:underline lg:text-body`;
  return (
    <div className={`mb-2.5 mt-[var(--section-gap)] flex items-end justify-between gap-3 lg:mb-3.5 ${className}`}>
      <div className="min-w-0">
        <h2 id={id} className="text-section font-extrabold leading-tight sm:text-title lg:text-[1.375rem]">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-caption text-muted lg:text-label">{subtitle}</p> : null}
      </div>
      {href ? <Link href={href} className={link}>{action} ›</Link> : onAction ? <button type="button" onClick={onAction} className={`cursor-pointer ${link}`}>{action} ›</button> : null}
    </div>
  );
}

/** "Never empty" (the owner's rule 2): enough items for a row? Rail and Grid hide themselves below `min`. */
export const enough = (items: readonly unknown[] | null | undefined, min = 1): boolean => (items?.length ?? 0) >= min;

export function EmptyHidden({ items, min = 1, children }: { items: readonly unknown[] | null | undefined; min?: number; children: ReactNode }) {
  return enough(items, min) ? <>{children}</> : null;
}

interface Head {
  title: string;
  subtitle?: string;
  action?: string;
  href?: string;
}

// ---------------------------------------------------------------------------------------------
// Full lines (web build, the owner's rule for every row): a row shows a whole number of lines at
// every width, trimmed to fit, and a row with less than one line hides itself (title included).
// Done with classes per breakpoint, so the server's page and the first render are the same.

export type Breakpoint = "base" | "sm" | "md" | "lg";
const HIDE: Record<Breakpoint, string> = { base: "hidden", sm: "sm:hidden", md: "md:hidden", lg: "lg:hidden" };
const SHOW: Record<Breakpoint, string> = { base: "block", sm: "sm:block", md: "md:block", lg: "lg:block" };

/** From a breakpoint up (until the next one listed): this many columns, at most this many lines. */
export interface LineRule { bp: Breakpoint; cols: number; lines: number }

/** How many of n items fill whole lines of `cols`, at most `lines` of them. */
export const fullLines = (n: number, cols: number, lines: number): number => Math.min(Math.floor(n / cols), lines) * cols;

/** The classes that show a row only where it has a whole line, and each item only inside the whole lines. */
export function lineClasses(n: number, rules: readonly LineRule[]) {
  const shown = rules.map((r) => ({ bp: r.bp, k: fullLines(n, r.cols, r.lines) }));
  return {
    row: shown.map((x) => (x.k ? SHOW[x.bp] : HIDE[x.bp])).join(" "),
    item: (i: number) => shown.map((x) => (i < x.k ? SHOW[x.bp] : HIDE[x.bp])).join(" "),
  };
}

/** Product cards: three across on a phone (two lines), four on a tablet, six on a laptop (one line each). */
export const PRODUCT_LINES: readonly LineRule[] = [
  { bp: "base", cols: 3, lines: 2 },
  { bp: "sm", cols: 4, lines: 1 },
  { bp: "lg", cols: 6, lines: 1 },
];
const PRODUCT_COLS = "grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 lg:grid-cols-6 lg:gap-3.5";

/** Small round or square photos (Recently viewed, Fresh today): six across on a tablet, eight on a laptop. */
const SMALL_LINES: readonly LineRule[] = [
  { bp: "sm", cols: 6, lines: 1 },
  { bp: "lg", cols: 8, lines: 1 },
];

/**
 * Wide cards (dishes, combos, tiles) on a tablet or laptop: three even cards side by side (two on a
 * small tablet); with only one or two, they share the width, so there is never a gap at the end.
 */
const tileCols = (n: number) => `${n >= 2 ? "sm:grid-cols-2" : "sm:grid-cols-1"} ${n >= 3 ? "md:grid-cols-3" : n === 2 ? "md:grid-cols-2" : "md:grid-cols-1"}`;
const tileLines = (n: number, lines: number): LineRule[] => [
  { bp: "sm", cols: Math.min(Math.max(n, 1), 2), lines },
  { bp: "md", cols: Math.min(Math.max(n, 1), 3), lines },
];

/**
 * For things that must all show (links to shelves, not a row of picks, which trims instead): up to
 * `max` columns, but only as many as the lines need, so the lines come out as even as they can (4
 * items in up to 3 columns: two lines either way, so 2 + 2 rather than 3 + 1).
 */
export const balancedCols = (n: number, max: number): number => (n <= 0 ? 1 : Math.ceil(n / Math.ceil(n / max)));
const SM_COLS = ["", "sm:grid-cols-1", "sm:grid-cols-2", "sm:grid-cols-3"];
const LG_COLS = ["", "lg:grid-cols-1", "lg:grid-cols-2", "lg:grid-cols-3"];
/** Two columns on a tablet and three on a laptop, balanced for n items (see balancedCols). */
export const balancedGrid = (n: number): string => `${SM_COLS[balancedCols(n, 2)]} ${LG_COLS[balancedCols(n, 3)]}`;

/** How a Rail sits on a tablet or laptop; a phone always scrolls it sideways (the approved phone look). */
export type RailWide = "products" | "tiles" | "small" | "scroll";

/**
 * A row of cards under its SectionHead; fewer than `min` items (3): nothing at all. On a phone it
 * scrolls sideways; on a tablet or laptop it becomes even columns in whole lines (`wide`): product
 * cards four and six across, `tiles` three wide cards, `small` photos six and eight across, or
 * `scroll` to keep scrolling sideways.
 */
export function Rail<T>({ items, min = 3, head, render, keyOf, itemClass = "w-36", wide = "products", lines }: {
  items: readonly T[] | null | undefined;
  min?: number;
  head?: Head;
  render: (item: T, index: number) => ReactNode;
  keyOf: (item: T, index: number) => string;
  /** Each item's width on a phone (Tailwind), e.g. "w-36" for product cards, "w-64" for tiles. */
  itemClass?: string;
  wide?: RailWide;
  /** Lines at most on a tablet or laptop (1 for product cards and small photos, 1 for tiles by default). */
  lines?: number;
}) {
  if (!enough(items, min)) return null;
  const list = items as readonly T[];
  if (wide === "scroll") {
    return (
      <section>
        {head ? <SectionHead {...head} /> : null}
        <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6">
          {list.map((item, i) => <div key={keyOf(item, i)} className={`shrink-0 ${itemClass}`}>{render(item, i)}</div>)}
        </div>
      </section>
    );
  }
  const n = list.length;
  const rules: LineRule[] = wide === "products" ? PRODUCT_LINES.filter((r) => r.bp !== "base").map((r) => ({ ...r, lines: lines ?? r.lines }))
    : wide === "small" ? SMALL_LINES.map((r) => ({ ...r, lines: lines ?? r.lines }))
    : tileLines(n, lines ?? 1);
  const vis = lineClasses(n, rules);
  const cols = wide === "products" ? "sm:grid-cols-4 sm:gap-3 lg:grid-cols-6 lg:gap-3.5" : wide === "small" ? "sm:grid-cols-6 sm:gap-3 lg:grid-cols-8" : `${tileCols(n)} sm:gap-4`;
  return (
    <section className={vis.row}>
      {head ? <SectionHead {...head} /> : null}
      <div className={`no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:overflow-visible sm:px-0 sm:pb-0 ${cols}`}>
        {list.map((item, i) => <div key={keyOf(item, i)} className={`shrink-0 ${itemClass} sm:w-auto! sm:min-w-0 ${vis.item(i)}`}>{render(item, i)}</div>)}
      </div>
    </section>
  );
}

/**
 * A grid of product cards: three across on a phone, four on a tablet, six on a laptop, in whole
 * lines only (`rules`, default PRODUCT_LINES); a width where not even one line fills hides the row.
 */
export function Grid<T>({ items, min = 3, max, head, render, keyOf, rules = PRODUCT_LINES }: {
  items: readonly T[] | null | undefined;
  min?: number;
  max?: number;
  head?: Head;
  render: (item: T, index: number) => ReactNode;
  keyOf: (item: T, index: number) => string;
  rules?: readonly LineRule[];
}) {
  if (!enough(items, min)) return null;
  const list = (items as readonly T[]).slice(0, max ?? items!.length);
  const vis = lineClasses(list.length, rules);
  return (
    <section className={vis.row}>
      {head ? <SectionHead {...head} /> : null}
      <div className={`grid ${PRODUCT_COLS}`}>
        {list.map((item, i) => <div key={keyOf(item, i)} className={`min-w-0 ${vis.item(i)}`}>{render(item, i)}</div>)}
      </div>
    </section>
  );
}

/** One choice of a few, side by side (Appearance: Light / Dark / Auto). */
export function Segmented<T extends string>({ options, value, onChange, label, className = "" }: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={`grid rounded-btn border border-line-soft bg-sunken p-[3px] text-caption font-bold ${className}`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={`min-h-8 cursor-pointer rounded-lg px-2 ${o.value === value ? "bg-card text-primary-ink shadow-sm" : "text-muted hover:text-ink"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The "AI" mark every AI suggestion carries (company rule; the owner's rule 4), with Report beside it
 * when `report` is given. Put Accept / Edit / Reject (or Add / Skip) next to the suggestion itself.
 */
export function AiBadge({ report, className = "" }: {
  report?: { feature: AiReportFeature; answer: string | (() => string); asked?: string | null; recommendationId?: string | null };
  className?: string;
}) {
  const badge = <span className="inline-block rounded-[5px] bg-primary px-[5px] py-px align-middle text-[0.5625rem] font-black tracking-[0.08em] text-on-primary" title="Suggested by AI">AI<span className="sr-only">: suggested by AI</span></span>;
  if (!report) return <span className={className}>{badge}</span>;
  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className}`}>
      {badge}
      <ReportAi feature={report.feature} answer={report.answer} asked={report.asked} recommendationId={report.recommendationId} />
    </span>
  );
}

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
export const formatTime = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
