import type { Metadata } from "next";
import Link from "next/link";

import { formatSupportPhone, grievanceTextOf } from "@ration/shared";

import { CompanyFacts } from "@/components/legal/CompanyFacts";
import { LaunchingSoon } from "@/components/legal/LaunchingSoon";
import { getCompany } from "@/lib/company";

export const metadata: Metadata = { title: "Contact and support" };

export default async function Page() {
  const company = await getCompany();
  return (
    <article className="max-w-3xl space-y-4 py-10 leading-7">
      <h1 className="text-3xl font-bold">Contact and support</h1>
      {/* opensoon build: "launching soon" while opening soon is on. */}
      <LaunchingSoon />
      <p>
        Need help with an order? Open the order from your account and choose &ldquo;Get help with this order&rdquo;; our support team replies in{" "}
        <Link href="/help" className="text-primary underline">Your help requests</Link>, where you can also start a new request. &ldquo;Chat with us&rdquo; opens a new one (you log in first if you have not).
      </p>
      {/* Chat stays inside RATION (our own help chat, no WhatsApp); the number shows once it is filled in on the Company page. */}
      <div className="flex flex-wrap gap-2">
        <Link href="/help/new" className="rounded-xl bg-primary px-4 py-2 font-semibold text-white">Chat with us</Link>
        {company.supportPhone ? (
          <a href={`tel:+${company.supportPhone}`} className="rounded-xl border border-primary px-4 py-2 font-semibold text-primary">Call {formatSupportPhone(company.supportPhone)}</a>
        ) : null}
      </div>
      <p>Email: <a href={`mailto:${company.supportEmail}`} className="text-primary underline">{company.supportEmail}</a></p>
      <p>
        Grievance officer (as required by the Consumer Protection (E-Commerce) Rules, 2020):{" "}
        {grievanceTextOf(company) ?? "name and contact to be added before launch."} We acknowledge a complaint within 48 hours and resolve it within one month.
      </p>
      <section className="rounded-card border border-border bg-surface p-4 text-sm">
        <h2 className="mb-2 font-semibold">Company details</h2>
        <CompanyFacts company={company} missing="say" />
      </section>
    </article>
  );
}
