import type { Metadata } from "next";
import Link from "next/link";

import { companyLineOf, formatSupportPhone } from "@ration/shared";

import { getCompany } from "@/lib/company";

export const metadata: Metadata = { title: "Contact and support" };

export default async function Page() {
  const company = await getCompany();
  return (
    <article className="max-w-3xl space-y-4 py-10 leading-7">
      <h1 className="text-3xl font-bold">Contact and support</h1>
      <p className="text-sm text-muted">Last updated 16 October 2026. Draft for review by the RATION legal advisor before launch.</p>
      <p>
        Need help with an order? Open the order from your account and choose &ldquo;Get help with this order&rdquo;; our support team replies in{" "}
        <Link href="/help" className="text-primary underline">Your help requests</Link>, where you can also start a new request. You can also reach us on the channels below.
      </p>
      <p>WhatsApp and phone: {company.supportPhone ? formatSupportPhone(company.supportPhone) : "to be added before launch"}</p>
      <p>Email: <a href={`mailto:${company.supportEmail}`} className="text-primary underline">{company.supportEmail}</a></p>
      <p>
        Grievance officer (as required by the Consumer Protection (E-Commerce) Rules, 2020):{" "}
        {company.grievanceOfficer ? `${company.grievanceOfficer.name}, ${company.grievanceOfficer.email}, ${company.grievanceOfficer.phone}` : "name and contact to be added before launch."}
      </p>
      <p className="text-sm text-muted">{companyLineOf(company)}{company.registeredAddress ? ` Registered office: ${company.registeredAddress}.` : ""}</p>
    </article>
  );
}
