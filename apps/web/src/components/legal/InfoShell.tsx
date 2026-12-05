import Link from "next/link";
import type { ReactNode } from "react";
import { word } from "@ration/shared/src/words";

// web build: the information pages (About, Contact, Get the apps and the four policies) on the 1200
// frame: a side panel on a laptop with the other pages of the kind (the footer has the same links),
// and the text at a comfortable reading width beside it. A phone and a tablet show the text alone.

const PAGES = [
  { href: "/about", label: word("legal.aboutRationmart") },
  { href: "/contact", label: word("common.contactAndSupport") },
  { href: "/download", label: word("common.getTheApp") },
  { href: "/terms", label: word("common.termsOfService") },
  { href: "/privacy", label: word("common.privacyPolicy2") },
  { href: "/refunds", label: word("legal.refundsAndCancellation") },
  { href: "/shipping", label: word("common.shippingAndDelivery") },
] as const;

export type InfoPath = (typeof PAGES)[number]["href"];

export function InfoShell({ current, children, className = "py-10" }: { current: InfoPath; children: ReactNode; className?: string }) {
  return (
    <div className={`lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start lg:gap-10 ${className}`}>
      <nav aria-label={word("legal.aboutRationmartAndOur")} className="hidden rounded-tile border border-line bg-card p-2 lg:sticky lg:top-56 lg:block xl:top-40">
        <ul>
          {PAGES.map((p) => (
            <li key={p.href}>
              <Link href={p.href} aria-current={p.href === current ? "page" : undefined}
                className={`block rounded-btn px-3 py-2.5 text-body font-semibold ${p.href === current ? "bg-mint text-primary-ink" : "text-ink hover:bg-sunken"}`}>{p.label}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0 max-w-3xl">{children}</div>
    </div>
  );
}
