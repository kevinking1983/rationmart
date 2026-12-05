"use client";

import {
  areaTitle,
  businessKitchenGroups,
  businessPopular,
  businessPopularLine,
  businessPopularTitle,
  findPlace,
  homeVeg,
  vegPlace,
  kitchenGroups,
  orderItems,
  perUnitPrice,
  type Combo,
  type HomeBrand,
  type HomePlace,
  type HomeProduct,
} from "@ration/api";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { ProductCard, useLocalNames } from "@/components/catalog/ProductCard";
import { StoreGate } from "@/components/catalog/StoreGate";
import { RowSkeleton } from "@/components/home/parts";
import { BrandTile, ComboCard } from "@/components/home/rows";
import { useBusinessPackage, useShopPackage } from "@/lib/b2bHome";
import { usePersonalPackage, useStorePackage } from "@/lib/homePackage";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/**
 * See all of a Home row (home build, 0148): the same place as on Home from the same two packages,
 * every item instead of the first few. Kitchen basics can open one group (?group=Fresh).
 * b2bhome build (0154): on Business, from the shop's package and the business's (memory only, never
 * /home-package), in the business's words.
 */
function RowPage({ storeId }: { storeId: string }) {
  const { kind } = useParams<{ kind: string }>();
  const group = useSearchParams().get("group");
  const business = useLocation((s) => s.section === "b2b");
  const household = { store: useStorePackage(business ? null : storeId), personal: usePersonalPackage(business ? null : storeId) };
  const b2b = { store: useShopPackage(business ? storeId : null), personal: useBusinessPackage(business ? storeId : null) };
  const store = business ? b2b.store : household.store;
  const personal = business ? b2b.personal : household.personal;
  const profile = business ? b2b.personal.data?.profile : null;
  const area = useLocation((s) => s.location?.label?.split(",")[0] ?? null);
  const mine = findPlace(kind, personal.data);
  const theirs: HomePlace | null = business && kind === "popular" ? businessPopular(b2b.store.data, profile?.type) : findPlace(kind, store.data);
  // veg build (0180): a store row follows the Vegetarian home choice (as on Home).
  const place = mine ?? (theirs ? vegPlace({ ...theirs, items: orderItems(theirs.items, personal.data?.order?.[kind]) }, store.data?.categories ?? [], homeVeg(personal.data)) : null);
  const cats = store.data?.categories ?? [];
  const groups = kind === "kitchen" && place && store.data ? (business ? businessKitchenGroups(place.items as HomeProduct[], cats) : kitchenGroups(place.items as HomeProduct[], cats)) : [];
  const items = group ? (groups.find((g) => g.label === group)?.items ?? []) : (place?.items ?? []);
  const names = useLocalNames((items as HomeProduct[]).map((p) => p.id));
  const title = (
    group ??
    (business && kind === "popular"
      ? businessPopularTitle(place?.title, area, profile?.noun)
      : business && kind === "bulk" && profile?.bulk_title
        ? profile.bulk_title
        : kind === "popular"
          ? areaTitle(place?.title, area)
          : (place?.title ?? "Home"))
  ).replace(/\.$/, "");
  const subtitle = business && kind === "popular" ? businessPopularLine(place?.subtitle, profile?.noun) : place?.subtitle;
  if (store.isLoading) return <RowSkeleton tall />;
  return (
    <div className="pb-10">
      <h1 className="mt-6 text-display font-black">{title}</h1>
      {subtitle ? <p className="text-muted">{subtitle}</p> : null}
      {!items.length ? (
        <div className="mt-10 flex flex-col items-center gap-3 text-center">
          <p className="text-muted">{word("row.nothingHereRightNow")}</p>
          <Link href="/" className="font-bold text-primary-ink hover:underline">{word("row.backToHome")}</Link>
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
              {(kind === "big_packs" || kind === "bulk") && perUnitPrice(p.price, p.unit_label, p.pack_g) ? <p className="px-1 text-micro font-bold text-mint-ink">{perUnitPrice(p.price, p.unit_label, p.pack_g)}</p> : null}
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
