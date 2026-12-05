import type { Metadata } from "next";

import { brandMark, COMPANY } from "@ration/shared";

import { CompanyFacts } from "@/components/legal/CompanyFacts";
import { InfoShell } from "@/components/legal/InfoShell";
import { LaunchingSoon } from "@/components/legal/LaunchingSoon";
import { getCompany } from "@/lib/company";
import { getOpeningSoon } from "@/lib/openingSoon";
import { word } from "@ration/shared/src/words";

export const metadata: Metadata = { title: word("common.about2", { brand: COMPANY.brand }) };

export default async function Page() {
  const [company, soon] = await Promise.all([getCompany(), getOpeningSoon()]);
  return (
    <InfoShell current="/about">
    <article className="space-y-4 leading-7">
      <h1 className="text-display font-black">{word("common.about")}{brandMark(company)}</h1>
      {/* opensoon build: "launching soon" while opening soon is on. */}
      <LaunchingSoon />
      {/* Honest while Opening soon (waitlist build): what we will do, not that we deliver now. */}
      <p>{soon.on
        ? word("about.willDeliverFreshProduce", { brand: company.brand })
        : word("about.deliversFreshProduceDairy", { brand: company.brand })}</p>
      <p>{word("about.weKeepStockClose")}</p>
      <section className="rounded-card border border-line bg-card p-4 text-body">
        <h2 className="mb-2 text-card-title font-extrabold">{word("common.companyDetails")}</h2>
        <CompanyFacts company={company} missing="say" />
      </section>
    </article>
    </InfoShell>
  );
}
