"use client";

import { CompanyPanel } from "@/components/company";
import { PageHead } from "@/components/page-head";

/** Admin > Company: the company's details, registrations, each location's FSSAI and the payment accounts. */
export default function CompanyPage() {
  return (
    <div className="space-y-4">
      {/* console3 build (p30): its breadcrumb, like every other Admin page. */}
      <PageHead crumbs={["Admin"]} title="Company" sub="The legal details, registrations and payment accounts. The website and apps show the contacts and numbers in force; the Books (Console 2) read them too." />
      <CompanyPanel />
    </div>
  );
}
