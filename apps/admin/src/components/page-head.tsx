"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { homeFor, useAuth } from "@/stores/auth";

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
export function LinkButton({ href, children, variant = "primary", size = "md" }: { href: string; children: ReactNode; variant?: "primary" | "secondary"; size?: "sm" | "md" }) {
  const look = variant === "primary" ? "bg-primary text-on-primary hover:bg-primary-dark" : "border-[1.5px] border-primary-ink bg-card text-primary-ink hover:bg-mint";
  return <Link href={href} className={`inline-flex items-center justify-center rounded-btn font-bold transition ${size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm"} ${look}`}>{children}</Link>;
}

// console1 build (p30): the rest of the mockups' common pieces. docs/console-parts.md lists every part.

/**
 * The mockups' tab strip (a white segmented bar, the chosen tab filled green): switches what one
 * page shows ("New and open · Waiting for customer · Resolved", "Review (AI) · What staff see").
 * `count` adds a number after a tab's label ("Pending (2)").
 */
export function Tabs<T extends string>({ tabs, value, onChange, label, className = "" }: { tabs: readonly { value: T; label: ReactNode; count?: number | null }[]; value: T; onChange: (v: T) => void; label: string; className?: string }) {
  return (
    <div role="tablist" aria-label={label} className={`no-scrollbar inline-flex max-w-full gap-0.5 overflow-x-auto rounded-btn border border-line bg-card p-[3px] ${className}`}>
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={t.value === value}
          onClick={() => onChange(t.value)}
          className={`shrink-0 cursor-pointer rounded-lg px-3 py-1.5 text-[13px] font-bold transition ${t.value === value ? "bg-primary text-on-primary" : "text-muted hover:bg-sunken hover:text-ink"}`}
        >
          {t.label}
          {t.count !== undefined && t.count !== null ? ` (${t.count})` : null}
        </button>
      ))}
    </div>
  );
}

/**
 * The filters bar over a list: fields side by side (they wrap on a narrow window), with `right` (a
 * count, a download, Clear filters) pushed to the right. Put labelled `Select`s and `Field`s in it;
 * `card` puts it in a white box, as the mockups draw a long filter set (All orders).
 */
export function Toolbar({ children, right, card, className = "" }: { children: ReactNode; right?: ReactNode; card?: boolean; className?: string }) {
  return (
    <div className={`flex flex-wrap items-end gap-3 ${card ? "rounded-box border border-line bg-card p-4" : ""} ${className}`}>
      {children}
      {right ? <div className="ml-auto flex flex-wrap items-center gap-2">{right}</div> : null}
    </div>
  );
}

/** A row of number tiles (`Stat`s): 2 across on a phone, up to `cols` (3 to 6) on a wide window. */
export function StatGrid({ children, cols = 4 }: { children: ReactNode; cols?: 2 | 3 | 4 | 5 | 6 }) {
  const wide = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4", 5: "sm:grid-cols-3 lg:grid-cols-5", 6: "sm:grid-cols-3 lg:grid-cols-6" }[cols];
  return <div className={`grid grid-cols-2 gap-3 ${wide}`}>{children}</div>;
}

/**
 * A page this person's role does not use (store staff or a support agent who typed its address):
 * say so kindly, who it is for, and where to go instead, rather than an empty page or an error.
 */
export function NotForRole({ title, who = "admins", crumbs }: { title: string; who?: string; crumbs?: Crumb[] }) {
  const home = homeFor(useAuth((s) => s.profile));
  return (
    <div className="space-y-4">
      <PageHead crumbs={crumbs} title={title} />
      <EmptyState title={`This page is for ${who}`} hint="Your role does not use it, so there is nothing here for you. Everything you need is in your menu." action={<LinkButton href={home} variant="secondary">{home === "/support" ? "Back to the inbox" : "Back to the dashboard"}</LinkButton>} />
    </div>
  );
}
