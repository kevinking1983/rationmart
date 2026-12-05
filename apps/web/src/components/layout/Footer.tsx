import Image from "next/image";
import Link from "next/link";

import { brandMark } from "@ration/shared";

import { FRAME } from "@/components/layout/frame";
import { CompanyFacts } from "@/components/legal/CompanyFacts";
import { getCompany } from "@/lib/company";
import { getOpeningSoon } from "@/lib/openingSoon";
import { word } from "@ration/shared/src/words";

export async function Footer() {
  const [company, soon] = await Promise.all([getCompany(), getOpeningSoon()]);
  return (
    <footer className="mt-12 border-t border-line bg-card sm:mt-[var(--section-gap)]">
      <div className={`${FRAME} grid gap-8 py-10 sm:grid-cols-3`}>
        <div>
          <Image src="/logo.png" alt={company.brand} width={88} height={88} className="h-22 w-22" />
          {/* Honest while Opening soon (waitlist build): no "delivered in minutes" before a store opens. */}
          <p className="mt-2 text-sm text-muted">{soon.on ? word("app.freshGroceriesAndDailyEssentials", { city: soon.city }) : word("app.freshGroceriesAndDailyEssentialsDelivered")}</p>
        </div>
        <div className="text-sm">
          <p className="font-semibold">{word("common.company")}</p>
          <ul className="mt-2 space-y-1 text-muted">
            <li><Link href="/about" className="hover:text-primary-ink">{word("common.about")}{company.brand}</Link></li>
            <li><Link href="/download" className="hover:text-primary-ink">{word("common.getTheApp")}</Link></li>
            <li><Link href="/contact" className="hover:text-primary-ink">{word("common.contactAndSupport")}</Link></li>
            <li><Link href="/account/orders" className="hover:text-primary-ink">{word("app.trackAnOrder")}</Link></li>
          </ul>
        </div>
        <div className="text-sm">
          <p className="font-semibold">{word("app.legal")}</p>
          <ul className="mt-2 space-y-1 text-muted">
            <li><Link href="/terms" className="hover:text-primary-ink">{word("common.termsOfService")}</Link></li>
            <li><Link href="/privacy" className="hover:text-primary-ink">{word("common.privacyPolicy2")}</Link></li>
            <li><Link href="/refunds" className="hover:text-primary-ink">{word("common.refundsAndCancellationPolicy")}</Link></li>
            <li><Link href="/shipping" className="hover:text-primary-ink">{word("common.shippingAndDeliveryPolicy")}</Link></li>
          </ul>
        </div>
      </div>
      {/* The company details on every page (brandlegal build): what Console > Company has filled in. */}
      <div className={`${FRAME} pb-6`}>
        <CompanyFacts company={company} className="text-xs" />
      </div>
      <p className="border-t border-line-soft py-4 text-center text-xs text-muted">© {new Date().getFullYear()} {company.legalName}. {brandMark(company)}{word("app.allRightsReserved")}</p>
    </footer>
  );
}
