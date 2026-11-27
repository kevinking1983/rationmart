import type { Metadata } from "next";

import { LegalArticle } from "@/components/legal/LegalArticle";
import { getCompany } from "@/lib/company";

export const metadata: Metadata = { title: "Refunds and cancellation policy" };

// The draft for the lawyer (packages/shared/src/legal.ts), with the company details from Console > Company.
export default async function Page() {
  return <LegalArticle page="refunds" company={await getCompany()} />;
}
