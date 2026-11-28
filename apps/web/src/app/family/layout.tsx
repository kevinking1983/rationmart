import type { Metadata } from "next";
import type { ReactNode } from "react";

// w-account build (0122): the family cart and its invite links are private.
export const metadata: Metadata = { title: "Family cart", description: "Everyone at home adds. One person checks and pays.", robots: { index: false, follow: false } };

export default function FamilyLayout({ children }: { children: ReactNode }) {
  return children;
}
