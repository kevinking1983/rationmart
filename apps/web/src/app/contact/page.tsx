import type { Metadata } from "next";
import Link from "next/link";

import { formatSupportPhone, grievanceTextOf } from "@ration/shared";

import { CompanyFacts } from "@/components/legal/CompanyFacts";
import { InfoShell } from "@/components/legal/InfoShell";
import { LaunchingSoon } from "@/components/legal/LaunchingSoon";
import { getCompany } from "@/lib/company";

export const metadata: Metadata = { title: "Contact and support" };

export default async function Page() {
  const company = await getCompany();
  return (
    <InfoShell current="/contact">
    <article className="space-y-4 leading-7">
      <h1 className="text-display font-black">Contact and support</h1>
      {/* opensoon build: "launching soon" while opening soon is on. */}
      <LaunchingSoon />
      <p>
        Need help with an order? Open the order from your account and choose &ldquo;Get help with this order&rdquo;; our support team replies in{" "}
        <Link href="/help" className="text-primary-ink underline">Your help requests</Link>, where you can also start a new request. &ldquo;Chat with us&rdquo; opens a new one (you log in first if you have not).
      </p>
      {/* Chat stays inside RATION (our own help chat, no WhatsApp); the number shows once it is filled in on the Company page. */}
      <div className="flex flex-wrap gap-2">
        <Link href="/help/new" className="rounded-xl bg-primary px-4 py-2 font-extrabold text-on-primary hover:bg-primary-dark">Chat with us</Link>
        {company.supportPhone ? (
          <a href={`tel:+${company.supportPhone}`} className="rounded-xl border-[1.5px] border-primary-ink px-4 py-2 font-extrabold text-primary-ink hover:bg-mint">Call {formatSupportPhone(company.supportPhone)}</a>
        ) : null}
      </div>
      <p>Email: <a href={`mailto:${company.supportEmail}`} className="text-primary-ink underline">{company.supportEmail}</a></p>
      <p id="grievance" className="scroll-mt-28">
        Grievance officer (as required by the Consumer Protection (E-Commerce) Rules, 2020):{" "}
        {grievanceTextOf(company) ?? "name and contact to be added before launch."} We acknowledge a complaint within 48 hours and resolve it within one month.
      </p>
      <section className="rounded-card border border-line bg-card p-4 text-body">
        <h2 className="mb-2 text-card-title font-extrabold">Company details</h2>
        <CompanyFacts company={company} missing="say" />
      </section>
    </article>
    </InfoShell>
  );
}
