"use client";

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

// The Console's pieces (docs/design-system.md, mockup screen 10): white rounded cards on the warm
// page, green primary, the same tag look as the apps. Console 2 builds on these too.

type Variant = "primary" | "accent" | "secondary" | "ghost" | "danger";
const variantClass: Record<Variant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-dark",
  accent: "bg-gold text-on-gold hover:brightness-95",
  secondary: "bg-card text-primary-ink border-[1.5px] border-primary-ink hover:bg-mint",
  ghost: "bg-transparent text-primary-ink hover:bg-mint",
  danger: "bg-danger text-on-primary hover:brightness-95",
};

export function Button({ variant = "primary", size = "md", loading, className = "", children, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md"; loading?: boolean }) {
  return (
    <button {...rest} disabled={disabled || loading} className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-btn font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${variantClass[variant]} ${size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm"} ${className}`}>
      {loading ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
      {children}
    </button>
  );
}

const inputClass = "h-10 w-full rounded-lg border bg-card px-3 text-sm text-ink outline-none focus:border-primary-ink focus:ring-1 focus:ring-primary-ink";

export function Field({ label, error, className = "", ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> & { label?: string; error?: string | null }) {
  return (
    <label className="block space-y-1 text-sm">
      {label ? <span className="font-semibold">{label}</span> : null}
      <input {...rest} className={`${inputClass} ${error ? "border-danger-ink" : "border-line"} ${className}`} />
      {error ? <span className="text-xs text-danger-ink">{error}</span> : null}
    </label>
  );
}

export function Select({ label, children, className = "", ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  return (
    <label className="block space-y-1 text-sm">
      {label ? <span className="font-semibold">{label}</span> : null}
      <select {...rest} className={`${inputClass} border-line ${className}`}>{children}</select>
    </label>
  );
}

export function Checkbox({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" {...rest} className="h-4 w-4 accent-primary" />{label}</label>
  );
}

export function Card({ children, className = "", title, actions }: { children: ReactNode; className?: string; title?: string; actions?: ReactNode }) {
  return (
    <section className={`rounded-box border border-line bg-card ${className}`}>
      {title ? <header className="flex items-center justify-between gap-3 px-4 pb-1 pt-4"><h2 className="text-sm font-extrabold">{title}</h2>{actions}</header> : null}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-box border border-line bg-card px-2">
      <table className="w-full text-[13px]">
        <thead className="text-left text-[11px] text-muted">
          <tr className="border-b border-line">{head.map((h) => <th key={h} className="px-2 py-2 font-bold">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line-soft [&_td]:align-middle">{children}</tbody>
      </table>
    </div>
  );
}

// The apps' tags: green on mint (moving, good), gold on cream (waiting on the store), red on its tint
// (needs attention), grey (done or idle).
const MINT = "bg-mint text-primary-ink";
const CREAM = "bg-cream text-gold-ink";
const RED = "bg-danger-tint text-danger-ink";
const GREY = "bg-sunken text-muted";
const badgeTone: Record<string, string> = {
  pending_payment: GREY,
  awaiting_confirmation: RED,
  awaiting_customer: GREY,
  placed: CREAM,
  accepted: CREAM,
  packing: CREAM,
  ready: MINT,
  picked_up: MINT,
  out_for_delivery: MINT,
  delivered: MINT,
  cancelled: RED,
  refunded: RED,
  // Support tickets, approvals and priorities.
  new: RED,
  open: CREAM,
  waiting_customer: GREY,
  waiting_approval: MINT,
  resolved: MINT,
  closed: GREY,
  pending: CREAM,
  approved: MINT,
  rejected: RED,
  urgent: "bg-danger text-on-primary",
  high: CREAM,
};

export function Badge({ value, label }: { value: string; label?: string }) {
  return <span className={`inline-block rounded-tag px-1.5 py-0.5 text-[11px] font-extrabold ${badgeTone[value] ?? GREY}`}>{label ?? value}</span>;
}

export function Spinner() {
  return <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-primary-ink border-t-transparent" role="status" aria-label="Loading" />;
}

/**
 * The "AI" mark on everything an AI suggested (company rule: AI recommends, a person decides). Put it
 * beside the suggestion's title, with the note that says so, and Accept / Edit / Reject next to it.
 */
export function AiBadge({ note }: { note?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 align-middle">
      <span className="rounded-[5px] bg-primary px-[5px] py-[2px] text-[9px] font-black tracking-[0.08em] text-on-primary" title="Suggested by AI">AI<span className="sr-only">: suggested by AI</span></span>
      {note ? <span className="text-xs font-medium text-muted">{note}</span> : null}
    </span>
  );
}

/** A number at a glance (dashboards): what it is, the number, and a short line under it. */
export function Stat({ label, value, sub, tone = "card", className = "" }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "card" | "mint" | "cream" | "danger"; className?: string }) {
  const bg = tone === "mint" ? "bg-mint border-mint" : tone === "cream" ? "bg-cream border-cream" : tone === "danger" ? "bg-danger-tint border-danger-tint" : "bg-card border-line";
  return (
    <div className={`rounded-box border p-4 ${bg} ${className}`}>
      <p className="text-xs font-bold text-muted">{label}</p>
      <p className={`mt-1 text-[22px] font-black leading-tight ${tone === "danger" ? "text-danger-ink" : "text-ink"}`}>{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-muted">{sub}</p> : null}
    </div>
  );
}

export const rupees = (paise: number | null | undefined) => ((paise ?? 0) / 100).toFixed(2);
export const toPaise = (rupeeString: string) => Math.round(Number(rupeeString || 0) * 100);
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
export const fmtDate = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
