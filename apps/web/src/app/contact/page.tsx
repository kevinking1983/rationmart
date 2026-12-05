import type { Metadata } from "next";
import Link from "next/link";

import { formatSupportPhone, grievanceTextOf } from "@ration/shared";

import { CompanyFacts } from "@/components/legal/CompanyFacts";
import { InfoShell } from "@/components/legal/InfoShell";
import { LaunchingSoon } from "@/components/legal/LaunchingSoon";
import { getCompany } from "@/lib/company";
import { word } from "@ration/shared/src/words";

export const metadata: Metadata = { title: word("common.contactAndSupport") };

export default async function Page() {
  const company = await getCompany();
  return (
    <InfoShell current="/contact">
    <article className="space-y-4 leading-7">
      <h1 className="text-display font-black">{word("common.contactAndSupport")}</h1>
      {/* opensoon build: "launching soon" while opening soon is on. */}
      <LaunchingSoon />
      <p>
        {word("contact.needHelpWithAn")}{" "}
        <Link href="/help" className="text-primary-ink underline">{word("common.yourHelpRequests")}</Link>{word("contact.whereYouCanAlso")}
      </p>
      {/* Chat stays inside RATION (our own help chat, no WhatsApp); the number shows once it is filled in on the Company page. */}
      <div className="flex flex-wrap gap-2">
        <Link href="/help/new" className="rounded-xl bg-primary px-4 py-2 font-extrabold text-on-primary hover:bg-primary-dark">{word("common.chatWithUs")}</Link>
        {company.supportPhone ? (
          <a href={`tel:+${company.supportPhone}`} className="rounded-xl border-[1.5px] border-primary-ink px-4 py-2 font-extrabold text-primary-ink hover:bg-mint">{word("contact.call")}{formatSupportPhone(company.supportPhone)}</a>
        ) : null}
      </div>
      <p>{word("contact.email")}<a href={`mailto:${company.supportEmail}`} className="text-primary-ink underline">{company.supportEmail}</a></p>
      <p id="grievance" className="scroll-mt-28">
        {word("contact.grievanceOfficerAsRequired")}{" "}
        {grievanceTextOf(company) ?? word("contact.nameAndContactTo")}{word("common.weAcknowledgeAComplaint")}
      </p>
      <section className="rounded-card border border-line bg-card p-4 text-body">
        <h2 className="mb-2 text-card-title font-extrabold">{word("common.companyDetails")}</h2>
        <CompanyFacts company={company} missing="say" />
      </section>
    </article>
    </InfoShell>
  );
}
