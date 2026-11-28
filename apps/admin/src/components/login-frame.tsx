"use client";

import { formatSupportPhone } from "@ration/shared";
import Image from "next/image";
import type { InputHTMLAttributes, ReactNode } from "react";

/**
 * The Console's login screens (login build, mockups Login-Console-Phone, -Code, -AuthSetup,
 * -AuthCode, -Gates): one frame for the number, the SMS code and the authenticator, and one card for
 * the gates. Console 1 and Console 2 show the same screens.
 */

/** A number as stored (91 and 10 digits) for reading: +91 98480 12345. Anything else as it is. */
export const shownPhone = (p: string | null | undefined): string => (p && /^91\d{10}$/.test(p) ? formatSupportPhone(p) : p ?? "");

/** Line icons in the text colour (decorative: the words beside them say it). */
const ICONS = {
  store: "M4 10h16M5 10l1-5h12l1 5M6 10v10h12V10M10 20v-5h4v5",
  headset: "M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H4v-5Zm13 0h3v5h-3v-5Z",
  people: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5 8a5 5 0 0 1 10 0M16 11a3 3 0 1 0-1-5.8M20 19a5 5 0 0 0-3.5-4.8",
  key: "M14 10a4 4 0 1 0-3.5 4L4 20.5V22h3v-2h2v-2h2l1.5-1.5A4 4 0 0 0 14 10Zm1-2h.01",
  book: "M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4Zm0 13a3 3 0 0 1 3-3h10",
  sms: "M4 5h16v11H8l-4 4V5Zm4 5h.01M12 10h.01M16 10h.01",
  phone: "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm4 15h.01",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0",
} as const;
export type LoginIconName = keyof typeof ICONS;

export function LoginIcon({ name, className = "h-5 w-5" }: { name: LoginIconName; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={ICONS[name]} />
    </svg>
  );
}

const WHO: { icon: LoginIconName; text: string }[] = [
  { icon: "store", text: "Store staff and managers" },
  { icon: "headset", text: "Support agents" },
  { icon: "people", text: "Shop partners (retailers)" },
  { icon: "key", text: "Admins and the owner · plus an authenticator" },
  { icon: "book", text: "The accountant · plus an authenticator" },
];
const STEPS = ["Mobile number", "SMS code", "Authenticator (admins)"];

/** The deep green page: who the Console is for and the three steps on the left, the card on the right. */
export function LoginFrame({ step, children }: { step: 1 | 2 | 3; children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-primary-dark px-4 py-8 text-on-primary md:place-items-center md:px-8">
      <div className="mx-auto grid w-full max-w-5xl items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] md:gap-16">
        {/* The card first on a phone: what the person came to do comes first. */}
        <div className="order-1 md:order-2">{children}</div>
        <div className="order-2 md:order-1">
          <div className="flex items-center gap-2">
            {/* The trademark coin as it is; the padding is its clear space (a quarter of its width). */}
            <span className="-ml-4 p-4"><Image src="/logo.png" alt="" width={72} height={72} className="h-[72px] w-[72px]" /></span>
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-gold-on-green">RationMart</p>
              <p className="text-3xl font-black leading-tight md:text-4xl">Business Console</p>
            </div>
          </div>
          <p className="mt-4 max-w-md text-on-primary-muted">For the people who run RationMart. Customers and riders use the RationMart apps.</p>
          <ul className="mt-5 space-y-2.5 text-sm text-on-primary-muted">
            {WHO.map((w) => (
              <li key={w.text} className="flex items-center gap-3"><span className="text-gold-on-green"><LoginIcon name={w.icon} className="h-[18px] w-[18px]" /></span>{w.text}</li>
            ))}
          </ul>
          <ol className="mt-6 flex flex-wrap gap-x-5 gap-y-2 border-t border-on-primary/15 pt-5 text-sm" aria-label="Login steps">
            {STEPS.map((s, i) => (
              <li key={s} className={`flex items-center gap-2 ${i + 1 === step ? "font-bold text-on-primary" : "text-on-primary-muted"}`} aria-current={i + 1 === step ? "step" : undefined}>
                <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-extrabold ${i + 1 === step ? "bg-gold text-on-gold" : "bg-on-primary/15 text-on-primary"}`}>{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

/** The white card the form sits in. */
export function LoginCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`w-full rounded-sheet bg-page p-6 text-ink shadow-[0_24px_60px_-24px_rgba(0,0,0,0.5)] md:p-8 ${className}`}>{children}</div>;
}

/** The number field with +91 in front (the label stays "Mobile number" for screen readers and tests). */
export function PhoneField({ label, error, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> & { label: string; error?: string | null }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-semibold">{label}</span>
      <span className={`flex h-12 items-center gap-3 rounded-xl border bg-card px-3 focus-within:border-primary-ink focus-within:ring-1 focus-within:ring-primary-ink ${error ? "border-danger-ink" : "border-line"}`}>
        <span className="border-r border-line pr-3 font-bold">+91</span>
        <input {...rest} aria-label={label} className="h-full w-full bg-transparent text-base text-ink outline-none placeholder:text-muted" />
      </span>
      {error ? <span className="block text-xs font-semibold text-danger-ink">{error}</span> : null}
    </label>
  );
}

/** A short mint note with an icon ("Your work number: we send a 6-digit code by SMS."). */
export function LoginNote({ icon, children, tone = "mint" }: { icon?: LoginIconName; children: ReactNode; tone?: "mint" | "cream" }) {
  return (
    <p className={`flex items-start gap-2 rounded-card px-3 py-2.5 text-sm text-ink ${tone === "mint" ? "bg-mint" : "bg-cream"}`}>
      {icon ? <span className="mt-0.5 text-mint-ink"><LoginIcon name={icon} className="h-4 w-4" /></span> : null}
      <span>{children}</span>
    </p>
  );
}

/** A gate (shown instead of a page): an icon, why, and one button. */
export function GateCard({ icon = "person", title, children }: { icon?: LoginIconName; title: string; children: ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center bg-sunken p-6">
      <div className="w-full max-w-md rounded-box border border-line bg-card p-8 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-mint text-primary-ink"><LoginIcon name={icon} className="h-6 w-6" /></span>
        <h1 className="mt-4 text-xl font-black">{title}</h1>
        {children}
      </div>
    </div>
  );
}
