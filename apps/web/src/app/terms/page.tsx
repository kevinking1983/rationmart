import type { Metadata } from "next";

import { LegalArticle } from "@/components/legal/LegalArticle";
import { getCompany } from "@/lib/company";

export const metadata: Metadata = { title: "Terms of service" };

// The draft for the lawyer (packages/shared/src/legal.ts), with the company details from Console > Company.
export default async function Page() {
  return <LegalArticle page="terms" company={await getCompany()} />;
}
