import type { Metadata } from "next";

import { brandMark, COMPANY } from "@ration/shared";

import { CompanyFacts } from "@/components/legal/CompanyFacts";
import { InfoShell } from "@/components/legal/InfoShell";
import { LaunchingSoon } from "@/components/legal/LaunchingSoon";
import { getCompany } from "@/lib/company";
import { getOpeningSoon } from "@/lib/openingSoon";

export const metadata: Metadata = { title: `About ${COMPANY.brand}` };

export default async function Page() {
  const [company, soon] = await Promise.all([getCompany(), getOpeningSoon()]);
  return (
    <InfoShell current="/about">
    <article className="space-y-4 leading-7">
      <h1 className="text-display font-black">About {brandMark(company)}</h1>
      {/* opensoon build: "launching soon" while opening soon is on. */}
      <LaunchingSoon />
      {/* Honest while Opening soon (waitlist build): what we will do, not that we deliver now. */}
      <p>{soon.on
        ? `${company.brand} will deliver fresh produce, dairy, snacks and household essentials from neighbourhood stores: in about 10 minutes, or in 2 days for a larger range on the day you choose.`
        : `${company.brand} delivers fresh produce, dairy, snacks and household essentials from neighbourhood stores: in about 10 minutes, or in 2 days for a larger range on the day you choose.`}</p>
      <p>We keep stock close to our customers so your order reaches you fast and fresh, and we show the MRP and our price on every item.</p>
      <section className="rounded-card border border-line bg-card p-4 text-body">
        <h2 className="mb-2 text-card-title font-extrabold">Company details</h2>
        <CompanyFacts company={company} missing="say" />
      </section>
    </article>
    </InfoShell>
  );
}
