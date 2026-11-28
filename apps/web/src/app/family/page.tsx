"use client";

import { PageHead } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { FamilyCart } from "@/components/family/FamilyCart";

/** Account > Family cart on the website: the same list as the app's (0122, docs/family-cart.md). */
export default function FamilyPage() {
  useRequireLogin("/family");
  return (
    <div className="mx-auto max-w-2xl py-6">
      <PageHead title="Family cart" sub="Everyone at home adds. One person checks and pays." back="/account" />
      <FamilyCart />
    </div>
  );
}
