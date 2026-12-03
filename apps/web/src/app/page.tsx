"use client";

import { useIsFetching, useQuery } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useEffect } from "react";

import { StoreGate } from "@/components/catalog/StoreGate";
import { BackToTop, BrandSlip, Promises, RequestIt, ViewCartPill } from "@/components/home/ending";
import { OrderYourWay } from "@/components/home/OrderYourWay";
import { NOT_EASY } from "@/components/home/parts";
import { BecauseRow, BrandsRow, BuyAgainRow, CombosRow, DealsRow, DishesCloseRow, FreshRow, RecentRow, SavingsCard, TrendingRow } from "@/components/home/rows";
import { MorningCard } from "@/components/home/morning";
// home build (0148): the household Home from the two prepared packages.
import { HomeNext } from "@/components/home/next/HomeNext";
import { FeaturedShelves } from "@/components/home/ShelfRail";
import { EntryCards, SeasonCard, SignInCard, TodayForYou } from "@/components/home/tiles";
import { catalogApi, queryKeys } from "@/lib/api";
import { usePersonalPackage, useStorePackage } from "@/lib/homePackage";
import { homeReady } from "@/lib/speed";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

/** The store's banners, only when there are any (after Order your way). */
function Banners({ storeId }: { storeId: string }) {
  const banners = useQuery({ queryKey: [...queryKeys.banners, storeId], queryFn: () => catalogApi.banners(storeId) });
  if (!banners.data?.length) return null;
  return (
    <div className="no-scrollbar -mx-4 mt-4 flex snap-x gap-3 overflow-x-auto px-4 sm:mx-0 sm:mt-[var(--section-gap)] sm:gap-4 sm:px-0">
      {banners.data.map((b) => (
        <Link key={b.id} href={b.target_type === "category" && b.target_id ? `/category/${b.target_id}` : b.target_type === "product" && b.target_id ? `/product/${b.target_id}` : "/"}
          className="relative aspect-[2.6] w-[85%] shrink-0 snap-start overflow-hidden rounded-tile bg-mint sm:w-[calc((100%-1rem)/2)] lg:w-[calc((100%-2rem)/3)]">
          <Image src={b.image_url} alt={b.title ?? "Offer"} fill className="object-cover" unoptimized />
        </Link>
      ))}
    </div>
  );
}

/**
 * 10 minutes and 2-day (home build, 0148): the places of the WebHome boards from two calls, the
 * store's package (/home-package, Cloudflare may keep it briefly) and the customer's.
 */
function HouseholdHome({ storeId }: { storeId: string }) {
  const signedIn = useAuth((s) => s.status === "signed_in");
  const store = useStorePackage(storeId);
  const personal = usePersonalPackage(storeId);
  // speed build (0152): Home ready (opened on Home, every row answered once), for Reports > Speed;
  // on the household Home, once both packages and the rest of the page have answered.
  const fetching = useIsFetching();
  const settled = !!store.data && !personal.isLoading && fetching === 0;
  useEffect(() => {
    if (settled) homeReady();
  }, [settled]);
  return (
    <div className="pb-4">
      <HomeNext
        storeId={storeId}
        store={store.data}
        personal={personal.data}
        signedIn={signedIn}
        loading={store.isLoading}
        failed={store.isError}
        onRetry={() => void store.refetch()}
        everyday={(limit) => <FeaturedShelves storeId={storeId} limit={limit} />}
      />
      <div className="mt-5 sm:mt-[var(--section-gap)]">
        <RequestIt className="" />
      </div>
      <Promises />
      <BrandSlip />
      <ViewCartPill fees={store.data?.fees} />
    </div>
  );
}

/**
 * Business keeps today's Home (the home build changes the household Home only).
 * The home, top to bottom as the approved mockup (HomeFinal): value first. Every row hides under its
 * minimum or when it fails to load; a visitor sees the rows that need no login and a gentle Log in
 * card instead of the personal ones. Easy mode keeps Order your way, Today for you, Buy again and
 * Deals, then the end. A few everyday shelves before the end keep a new customer's home full.
 */
function Storefront({ storeId }: { storeId: string }) {
  const signedIn = useAuth((s) => s.status === "signed_in");
  // speed build (0152): Home ready (opened on Home, every row answered once), for Reports > Speed.
  const fetching = useIsFetching();
  useEffect(() => {
    if (fetching === 0) homeReady();
  }, [fetching]);
  return (
    <div className="pb-4">
      <OrderYourWay />
      <Banners storeId={storeId} />
      {signedIn ? null : <SignInCard />}
      <TodayForYou storeId={storeId} />
      <BuyAgainRow storeId={storeId} />
      <div className={NOT_EASY}>
        <DishesCloseRow storeId={storeId} />
        <CombosRow storeId={storeId} />
        <BecauseRow storeId={storeId} />
      </div>
      <DealsRow storeId={storeId} />
      {/* morning build (0144): morning deliveries, where the store brings them. */}
      <MorningCard />
      <div className={NOT_EASY}>
        <FreshRow storeId={storeId} />
        <TrendingRow storeId={storeId} />
        <SeasonCard storeId={storeId} />
        <BrandsRow storeId={storeId} />
        <EntryCards />
        <RecentRow storeId={storeId} />
      </div>
      {/* Kept in Easy mode for a visitor too, whose personal rows are not there. */}
      <section aria-label="More to explore" className={signedIn ? NOT_EASY : ""}>
        <FeaturedShelves storeId={storeId} limit={signedIn ? 4 : 10} />
      </section>
      <BackToTop />
      {/* Your savings and Request it as two halves on a tablet or laptop (Request it alone when
          there is nothing saved yet); stacked on a phone. Easy mode keeps only Request it. */}
      <div className="mt-5 flex flex-col gap-5 sm:mt-[var(--section-gap)] sm:flex-row sm:gap-4 sm:*:min-w-0 sm:*:flex-1 sm:*:basis-0">
        <div className={`empty:hidden ${NOT_EASY}`}><SavingsCard /></div>
        <RequestIt className="" />
      </div>
      <Promises />
      <BrandSlip />
      <ViewCartPill />
    </div>
  );
}

export default function HomePage() {
  const section = useLocation((s) => s.section);
  // "Hi" and the categories are the green band under the header (HomeBand, in the layout).
  return <StoreGate explore>{(storeId) => (section === "b2b" ? <Storefront storeId={storeId} /> : <HouseholdHome storeId={storeId} />)}</StoreGate>;
}
