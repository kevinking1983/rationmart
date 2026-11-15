"use client";

import { CompanyPanel } from "@/components/company";

/** Admin > Company: the company's details, registrations, each location's FSSAI and the payment accounts. */
export default function CompanyPage() {
  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Company</h1>
        <p className="text-sm text-muted">The legal details, registrations and payment accounts. The website and apps show the contacts and numbers in force; the Books (Console 2) read them too.</p>
      </div>
      <CompanyPanel />
    </div>
  );
}
