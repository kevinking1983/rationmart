"use client";

import { buildCategoryTree, categoryIcon } from "@ration/api";
import Image from "next/image";
import Link from "next/link";
import { useMemo } from "react";

import { useCategories } from "@/lib/categories";
import { useAuth } from "@/stores/auth";

/**
 * The green band under the header on the home (the mockup's header continues): "Hi Lakshmi" and the
 * category tabs strip ("All" first, then each department with its photo or icon). The header above
 * keeps the location, the three sections and "Search or ask".
 */
export function HomeTop() {
  const profile = useAuth((s) => s.profile);
  const signedIn = useAuth((s) => s.status === "signed_in");
  const categories = useCategories();
  const tree = useMemo(() => buildCategoryTree(categories.data ?? []), [categories.data]);
  const first = profile?.full_name?.trim().split(/\s+/)[0];
  return (
    <div className="-mx-4 rounded-b-sheet bg-primary px-4 pb-1 pt-2 text-on-primary sm:-mx-6 sm:px-6">
      <p className="text-title font-extrabold">{signedIn && first ? `Hi ${first}` : "Hi there"}</p>
      <nav aria-label="Shop by category" className="no-scrollbar mt-2 flex gap-1 overflow-x-auto">
        <Link href="/categories" className="flex w-16 shrink-0 flex-col items-center gap-1 border-b-[3px] border-gold pb-2 pt-1 text-small font-bold">
          <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-white/15" aria-hidden>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
          </span>
          All
        </Link>
        {tree.map((d) => (
          <Link key={d.id} href={`/category/${d.slug}`} className="flex w-16 shrink-0 flex-col items-center gap-1 border-b-[3px] border-transparent pb-2 pt-1 text-center text-small font-bold opacity-85 hover:opacity-100">
            <span className="relative grid h-8 w-8 place-items-center overflow-hidden rounded-[10px] bg-white/15" aria-hidden>
              {d.image_url ? <Image src={d.image_url} alt="" fill sizes="32px" className="object-cover" unoptimized /> : <span className="text-base">{categoryIcon(tree, d.slug)}</span>}
            </span>
            <span className="line-clamp-2 leading-tight">{d.name}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
