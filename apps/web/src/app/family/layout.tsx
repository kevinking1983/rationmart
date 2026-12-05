import type { Metadata } from "next";
import type { ReactNode } from "react";
import { word } from "@ration/shared/src/words";

// w-account build (0122): the family cart and its invite links are private.
export const metadata: Metadata = { title: word("common.familyCart"), description: word("common.everyoneAtHomeAdds"), robots: { index: false, follow: false } };

export default function FamilyLayout({ children }: { children: ReactNode }) {
  return children;
}
