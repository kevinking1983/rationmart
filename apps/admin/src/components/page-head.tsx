"use client";

import Link from "next/link";
import type { ReactNode } from "react";

// console-a build (wave 2): the page header, tags and empty states every Console page uses, the look of
// the approved mockup's Console screen (screen 10): a small breadcrumb, a heavy title, tags and actions
// on the right. Console 2 shows the same pages, so it gets this too.

export type Crumb = string | { label: string; href: string };

/**
 * The top of a page. `crumbs` is where the page sits ("Orders", or a link back to the list the page
 * came from); the Console's name always comes first, as in the mockup.
 */
export function PageHead({ crumbs = [], title, sub, tags, actions }: { crumbs?: Crumb[]; title: ReactNode; sub?: ReactNode; tags?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <p className="text-caption font-semibold text-muted">
          RationMart Business Console
          {crumbs.map((c) => (
            <span key={typeof c === "string" ? c : c.href}>
              {" › "}
              {typeof c === "string" ? c : <Link href={c.href} className="hover:text-primary-ink hover:underline">{c.label}</Link>}
            </span>
          ))}
        </p>
        <h1 className="text-[22px] font-black leading-tight">{title}</h1>
        {sub ? <div className="mt-1 max-w-3xl text-sm text-muted">{sub}</div> : null}
      </div>
      {tags || actions ? <div className="flex flex-wrap items-center gap-2">{tags}{actions}</div> : null}
    </header>
  );
}

type TagTone = "mint" | "cream" | "danger" | "grey" | "primary";
const tagTone: Record<TagTone, string> = {
  mint: "bg-mint text-primary-ink",
  cream: "bg-cream text-gold-ink",
  danger: "bg-danger-tint text-danger-ink",
  grey: "bg-sunken text-muted",
  primary: "bg-primary text-on-primary",
};

/** A small label in the apps' tag look ("Call to confirm: always", "Received 4 min ago"). For an order or ticket status use `Badge`. */
export function Tag({ tone = "grey", children, title }: { tone?: TagTone; children: ReactNode; title?: string }) {
  return <span title={title} className={`inline-block rounded-tag px-1.5 py-0.5 text-[11px] font-extrabold ${tagTone[tone]}`}>{children}</span>;
}

/** Nothing to show: say so warmly and what to do next, instead of a blank box. */
export function EmptyState({ title, hint, action, compact }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={`rounded-card bg-sunken/70 px-4 text-center ${compact ? "py-3" : "py-6"}`}>
      <p className="text-sm font-bold text-ink">{title}</p>
      {hint ? <p className="mx-auto mt-0.5 max-w-md text-xs text-muted">{hint}</p> : null}
      {action ? <div className="mt-3 flex justify-center">{action}</div> : null}
    </div>
  );
}

/** A green link styled as the mockup's buttons, for actions that go to another page. */
export function LinkButton({ href, children, variant = "primary" }: { href: string; children: ReactNode; variant?: "primary" | "secondary" }) {
  const look = variant === "primary" ? "bg-primary text-on-primary hover:bg-primary-dark" : "border-[1.5px] border-primary-ink bg-card text-primary-ink hover:bg-mint";
  return <Link href={href} className={`inline-flex h-10 items-center justify-center rounded-btn px-4 text-sm font-bold transition ${look}`}>{children}</Link>;
}
