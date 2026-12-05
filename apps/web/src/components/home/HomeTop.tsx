"use client";

import { buildCategoryTree, businessReceivingLine, categoryIcon } from "@ration/api";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";

import { FRAME } from "@/components/layout/frame";
import { useCategories } from "@/lib/categories";
import { useB2bAccess } from "@/lib/b2b";
import { useBusinessPackage } from "@/lib/b2bHome";
import { useAuth } from "@/stores/auth";
import { useCatalogSource, useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/**
 * Whether the home's green band shows under the header: on the home, except B2B before login and a
 * GSTIN (0099), where the gate explains and there is no category strip. The header uses it too, to
 * drop its rounded bottom where the green goes on.
 */
export function useHomeBand(): boolean {
  const pathname = usePathname();
  const section = useLocation((s) => s.section);
  const b2bAccess = useB2bAccess();
  return pathname === "/" && (section !== "b2b" || b2bAccess === "ok");
}

/**
 * The green band under the header on the home (the mockup's header continues): "Hi Lakshmi" and the
 * categories ("All" first, then each department with its photo or icon). Edge to edge, with its
 * content on the 1200 frame (web build), so the header, the switch, "Hi" and the categories share
 * one set of edges. A phone keeps its strip of small icons; a tablet or laptop shows one row of
 * larger tiles with full names (it scrolls sideways only when the departments do not fit).
 */
export function HomeBand() {
  const show = useHomeBand();
  const profile = useAuth((s) => s.profile);
  const signedIn = useAuth((s) => s.status === "signed_in");
  const categories = useCategories();
  const tree = useMemo(() => buildCategoryTree(categories.data ?? []), [categories.data]);
  // b2bhome build (0154): on the Business Home, the business's name, where and its receiving hours.
  const section = useLocation((s) => s.section);
  const where = useLocation((s) => s.location?.label ?? null);
  const source = useCatalogSource();
  const biz = useBusinessPackage(show && section === "b2b" ? source : null).data?.business ?? null;
  if (!show) return null;
  const first = profile?.full_name?.trim().split(/\s+/)[0];
  const bizLine = biz ? businessReceivingLine(where, biz.receiving_times) : null;
  const tile = "flex w-16 shrink-0 flex-col items-center gap-1 pb-2 pt-1 text-center text-small font-bold sm:w-auto sm:min-w-[96px] sm:gap-2 sm:pb-1 sm:text-label";
  const icon = "relative grid h-8 w-8 place-items-center overflow-hidden rounded-[10px] bg-white/15 sm:h-16 sm:w-16 sm:rounded-tile";
  return (
    <div className="rounded-b-sheet bg-primary pb-1 pt-2 text-on-primary sm:rounded-b-[28px] sm:pb-5 sm:pt-1">
      <div className={FRAME}>
        <p className="text-title font-extrabold sm:text-[1.5rem] sm:font-black">{biz ? biz.name : signedIn && first ? word("home.hi", { first }) : word("home.hiThere")}</p>
        {bizLine ? <p className="truncate text-caption text-on-primary-muted sm:text-label">{bizLine}</p> : null}
        <nav aria-label={word("home.shopByCategory")} className="no-scrollbar mt-2 flex gap-1 overflow-x-auto sm:mt-3.5 sm:grid sm:auto-cols-[minmax(96px,1fr)] sm:grid-flow-col sm:gap-3">
          <Link href="/categories" className={`${tile} border-b-[3px] border-gold sm:border-transparent`}>
            <span className={icon} aria-hidden>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="sm:h-6 sm:w-6"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
            </span>
            {word("common.all")}
          </Link>
          {tree.map((d) => (
            <Link key={d.id} href={`/category/${d.slug}`} className={`${tile} border-b-[3px] border-transparent opacity-85 hover:opacity-100 sm:opacity-100`}>
              <span className={icon} aria-hidden>
                {d.image_url ? <Image src={d.image_url} alt="" fill sizes="(min-width: 640px) 64px, 32px" className="object-cover" unoptimized /> : <span className="text-base sm:text-2xl">{categoryIcon(tree, d.slug)}</span>}
              </span>
              <span className="line-clamp-2 leading-tight sm:line-clamp-none">{d.name}</span>
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
