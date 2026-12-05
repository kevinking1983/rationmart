"use client";

import { PageHead } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { FamilyCart } from "@/components/family/FamilyCart";
import { word } from "@ration/shared/src/words";

/** Account > Family cart on the website: the same list as the app's (0122, docs/family-cart.md). */
export default function FamilyPage() {
  useRequireLogin("/family");
  return (
    <div className="mx-auto max-w-2xl py-6">
      <PageHead title={word("common.familyCart")} sub={word("common.everyoneAtHomeAdds")} back="/account" />
      <FamilyCart />
    </div>
  );
}
