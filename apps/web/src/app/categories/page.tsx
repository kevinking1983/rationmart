"use client";

import { buildCategoryTree, categoryIcon } from "@ration/api";
import Link from "next/link";
import { useMemo } from "react";

import { CategoryTile } from "@/components/catalog/CategoryTile";
import { B2bGate } from "@/components/sections/B2bGate";
import { BackToTop, RequestIt } from "@/components/home/ending";
import { balancedGrid, Spinner } from "@/components/ui";
import { useB2bAccess } from "@/lib/b2b";
import { useCategories } from "@/lib/categories";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

export default function CategoriesPage() {
  const categories = useCategories();
  const tree = useMemo(() => buildCategoryTree(categories.data ?? []), [categories.data]);
  const section = useLocation((s) => s.section);
  const b2bAccess = useB2bAccess();
  // B2B shows nothing before login and a GSTIN (0099), not even RATION's shelves to explore.
  if (section === "b2b" && b2bAccess !== "ok") return <B2bGate />;
  if (categories.isPending) return <div className="py-20 text-center"><Spinner /></div>;
  return (
    <div className="space-y-[var(--section-gap)] py-6">
      <h1 className="text-display font-black">{word("categories.allCategories")}</h1>
      {tree.map((dept) => (
        <section key={dept.id}>
          <h2 className="mb-4 text-section font-extrabold">{dept.name}</h2>
          <div className={`grid gap-x-6 gap-y-8 ${balancedGrid(dept.children.length)}`}>
            {dept.children.map((c) => (
              <div key={c.id} className="flex gap-4">
                <div className="w-24 shrink-0"><CategoryTile node={c} icon={categoryIcon(tree, c.slug)} label="" /></div>
                <div className="min-w-0">
                  <Link href={`/category/${c.slug}`} className="text-body font-bold hover:text-primary-ink">{c.name}</Link>
                  <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-caption text-muted">
                    {c.children.map((s) => (
                      <li key={s.id}><Link href={`/category/${c.slug}?sub=${s.slug}`} className="hover:text-primary-ink">{s.name}</Link></li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      <div>
        <BackToTop />
        <RequestIt />
      </div>
    </div>
  );
}
