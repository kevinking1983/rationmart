"use client";

import { areaTitle, findPlace, kitchenGroups, orderItems, perUnitPrice, type Combo, type HomeBrand, type HomeProduct } from "@ration/api";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { ProductCard, useLocalNames } from "@/components/catalog/ProductCard";
import { StoreGate } from "@/components/catalog/StoreGate";
import { RowSkeleton } from "@/components/home/parts";
import { BrandTile, ComboCard } from "@/components/home/rows";
import { usePersonalPackage, useStorePackage } from "@/lib/homePackage";
import { useLocation } from "@/stores/location";

/**
 * See all of a Home row (home build, 0148): the same place as on Home from the same two packages,
 * every item instead of the first few. Kitchen basics can open one group (?group=Fresh).
 */
function RowPage({ storeId }: { storeId: string }) {
  const { kind } = useParams<{ kind: string }>();
  const group = useSearchParams().get("group");
  const store = useStorePackage(storeId);
  const personal = usePersonalPackage(storeId);
  const area = useLocation((s) => s.location?.label?.split(",")[0] ?? null);
  const mine = findPlace(kind, personal.data);
  const theirs = findPlace(kind, store.data);
  const place = mine ?? (theirs ? { ...theirs, items: orderItems(theirs.items, personal.data?.order?.[kind]) } : null);
  const groups = kind === "kitchen" && place && store.data ? kitchenGroups(place.items as HomeProduct[], store.data.categories) : [];
  const items = group ? (groups.find((g) => g.label === group)?.items ?? []) : (place?.items ?? []);
  const names = useLocalNames((items as HomeProduct[]).map((p) => p.id));
  const title = (group ?? (kind === "popular" ? areaTitle(place?.title, area) : (place?.title ?? "Home"))).replace(/\.$/, "");
  if (store.isLoading) return <RowSkeleton tall />;
  return (
    <div className="pb-10">
      <h1 className="mt-6 text-display font-black">{title}</h1>
      {place?.subtitle ? <p className="text-muted">{place.subtitle}</p> : null}
      {!items.length ? (
        <div className="mt-10 flex flex-col items-center gap-3 text-center">
          <p className="text-muted">Nothing here right now. The shelves change through the day.</p>
          <Link href="/" className="font-bold text-primary-ink hover:underline">Back to Home</Link>
        </div>
      ) : kind === "combos" ? (
        <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{(items as unknown as Combo[]).map((c) => <li key={c.id}><ComboCard c={c} storeId={storeId} /></li>)}</ul>
      ) : kind === "brands" ? (
        <ul className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">{(items as unknown as HomeBrand[]).map((b) => <li key={b.id}><BrandTile b={b} /></li>)}</ul>
      ) : (
        <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {(items as HomeProduct[]).map((p) => (
            <li key={p.id} className="flex flex-col gap-1">
              <ProductCard product={p} localName={names[p.id]} />
              {kind === "big_packs" && perUnitPrice(p.price, p.unit_label, p.pack_g) ? <p className="px-1 text-micro font-bold text-mint-ink">{perUnitPrice(p.price, p.unit_label, p.pack_g)}</p> : null}
              {kind === "popular" && p.reason ? <p className="px-1 text-micro font-bold text-mint-ink">{p.reason}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function HomeRowPage() {
  return (
    <Suspense fallback={<RowSkeleton tall />}>
      <StoreGate explore>{(storeId) => <RowPage storeId={storeId} />}</StoreGate>
    </Suspense>
  );
}
