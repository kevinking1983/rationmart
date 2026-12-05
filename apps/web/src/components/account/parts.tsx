"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { useDialog } from "@/lib/dialog";
import { word } from "@ration/shared/src/words";

// w-account build: pieces the Account, checkout and family cart pages share (the mockup's settings
// groups, rows with a chevron, switches and the bottom sheet). Theme classes only, so they follow
// Light / Dark by themselves; rem sizes, so Easy mode enlarges them.

/** "FOR YOUR FAMILY": a group's small capital title. */
export function GroupTitle({ children, id }: { children: ReactNode; id?: string }) {
  return <h2 id={id} className="mb-2 mt-6 px-1 text-small font-extrabold uppercase tracking-[0.08em] text-muted">{children}</h2>;
}

/** A white rounded box of rows with hairlines between them. */
export function Group({ children, label, className = "" }: { children: ReactNode; label?: string; className?: string }) {
  return <ul aria-label={label} className={`divide-y divide-line-soft overflow-hidden rounded-box border border-line bg-card ${className}`}>{children}</ul>;
}

export type IconTone = "mint" | "cream";

/** One row: an optional round icon, the title and a short line, something on the right, a chevron. */
export function Row({ title, sub, icon, tone = "mint", right, href, onClick, danger, chevron = true }: {
  title: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  tone?: IconTone;
  right?: ReactNode;
  href?: string;
  onClick?: () => void;
  danger?: boolean;
  chevron?: boolean;
}) {
  const body = (
    <>
      {icon ? <span aria-hidden className={`grid h-10 w-10 shrink-0 place-items-center rounded-card text-primary-ink ${tone === "cream" ? "bg-cream text-gold-ink" : "bg-mint"}`}>{icon}</span> : null}
      <span className="min-w-0 flex-1">
        <span className={`block text-card-title font-extrabold leading-tight ${danger ? "text-danger-ink" : "text-ink"}`}>{title}</span>
        {sub ? <span className="mt-0.5 block text-caption text-muted">{sub}</span> : null}
      </span>
      {right ? <span className="shrink-0 text-label font-bold text-muted">{right}</span> : null}
      {chevron && (href || onClick) ? <span aria-hidden className="shrink-0 text-heading text-muted">›</span> : null}
    </>
  );
  const cls = "flex w-full items-center gap-3 px-4 py-3 text-left";
  if (href) return <li><Link href={href} className={`${cls} hover:bg-sunken`}>{body}</Link></li>;
  if (onClick) return <li><button type="button" onClick={onClick} className={`${cls} cursor-pointer hover:bg-sunken`}>{body}</button></li>;
  return <li className={cls}>{body}</li>;
}

/** An on/off switch with its label (role="switch", so screen readers say on or off). */
export function Toggle({ checked, onChange, label, sub, disabled }: { checked: boolean; onChange: (on: boolean) => void; label: ReactNode; sub?: ReactNode; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-3 ${disabled ? "opacity-60" : "cursor-pointer"}`}>
      <span className="relative inline-flex shrink-0">
        <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span aria-hidden className="h-6 w-11 rounded-full bg-line transition peer-checked:bg-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-mint-ink" />
        <span aria-hidden className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-card shadow transition peer-checked:translate-x-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-label font-bold text-ink">{label}</span>
        {sub ? <span className="block text-caption text-muted">{sub}</span> : null}
      </span>
    </label>
  );
}

/**
 * The bottom sheet (the app's Sheet): rises from the bottom on a phone, a centred box on a wide
 * screen. Escape and a tap outside close it; focus stays inside while it is open.
 */
export function Sheet({ open, onClose, title, subtitle, children, footer, label }: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  label?: string;
}) {
  const box = useDialog(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-overlay sm:items-center sm:p-4" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label ?? title} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-sheet bg-page shadow-xl outline-none sm:rounded-sheet">
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-line sm:hidden" aria-hidden />
        <div className="flex items-start gap-3 px-5 pb-2 pt-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-title font-extrabold leading-tight">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-caption text-muted">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} className="cursor-pointer rounded-lg px-2 py-1 text-muted hover:bg-sunken" aria-label={word("common.close")}>✕</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer ? <div className="border-t border-line bg-card px-5 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}

/** A page's plain header: title, a short line, and a way back. */
export function PageHead({ title, sub, back, backLabel = word("common.account") }: { title: string; sub?: ReactNode; back?: string; backLabel?: string }) {
  return (
    <div className="mb-4">
      {back ? <Link href={back} className="text-label font-bold text-primary-ink hover:underline">‹ {backLabel}</Link> : null}
      <h1 className="mt-1 text-display font-black leading-tight">{title}</h1>
      {sub ? <p className="mt-1 text-body text-muted">{sub}</p> : null}
    </div>
  );
}

/** A loading placeholder the size of what is coming (never a blank box). */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-box bg-skeleton ${className}`} />;
}
