"use client";

import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";

import { StoreGate } from "@/components/catalog/StoreGate";
import { BackToTop, BrandSlip, Promises, RequestIt, ViewCartPill } from "@/components/home/ending";
import { HomeTop } from "@/components/home/HomeTop";
import { OrderYourWay } from "@/components/home/OrderYourWay";
import { NOT_EASY } from "@/components/home/parts";
import { BecauseRow, BrandsRow, BuyAgainRow, CombosRow, DealsRow, DishesCloseRow, FreshRow, RecentRow, SavingsCard, TrendingRow } from "@/components/home/rows";
import { FeaturedShelves } from "@/components/home/ShelfRail";
import { BusinessCard, CookFamilyTiles, SeasonCard, SignInCard, TodayForYou } from "@/components/home/tiles";
import { catalogApi, queryKeys } from "@/lib/api";
import { useB2bAccess } from "@/lib/b2b";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

/** The store's banners, only when there are any (after Order your way). */
function Banners({ storeId }: { storeId: string }) {
  const banners = useQuery({ queryKey: [...queryKeys.banners, storeId], queryFn: () => catalogApi.banners(storeId) });
  if (!banners.data?.length) return null;
  return (
    <div className="no-scrollbar -mx-4 mt-4 flex snap-x gap-3 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
      {banners.data.map((b) => (
        <Link key={b.id} href={b.target_type === "category" && b.target_id ? `/category/${b.target_id}` : b.target_type === "product" && b.target_id ? `/product/${b.target_id}` : "/"}
          className="relative aspect-[2.6] w-[85%] shrink-0 snap-start overflow-hidden rounded-tile bg-mint sm:w-[60%] lg:w-[40%]">
          <Image src={b.image_url} alt={b.title ?? "Offer"} fill className="object-cover" unoptimized />
        </Link>
      ))}
    </div>
  );
}

/**
 * The home, top to bottom as the approved mockup (HomeFinal): value first. Every row hides under its
 * minimum or when it fails to load; a visitor sees the rows that need no login and a gentle Log in
 * card instead of the personal ones. Easy mode keeps Order your way, Today for you, Buy again and
 * Deals, then the end. A few everyday shelves before the end keep a new customer's home full.
 */
function Storefront({ storeId }: { storeId: string }) {
  const signedIn = useAuth((s) => s.status === "signed_in");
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
      <div className={NOT_EASY}>
        <FreshRow storeId={storeId} />
        <TrendingRow storeId={storeId} />
        <SeasonCard storeId={storeId} />
        <BrandsRow storeId={storeId} />
        <BusinessCard />
        <CookFamilyTiles />
        <RecentRow storeId={storeId} />
        <SavingsCard />
      </div>
      {/* Kept in Easy mode for a visitor too, whose personal rows are not there. */}
      <section aria-label="More to explore" className={signedIn ? NOT_EASY : ""}>
        <FeaturedShelves storeId={storeId} limit={signedIn ? 4 : 10} />
      </section>
      <BackToTop />
      <RequestIt />
      <Promises />
      <BrandSlip />
      <ViewCartPill />
    </div>
  );
}

export default function HomePage() {
  const section = useLocation((s) => s.section);
  const b2bAccess = useB2bAccess();
  // B2B shows nothing before login and a GSTIN (0099): the gate below explains; no category strip.
  const showTop = section !== "b2b" || b2bAccess === "ok";
  return (
    <>
      {showTop ? <HomeTop /> : null}
      <StoreGate explore>{(storeId) => <Storefront storeId={storeId} />}</StoreGate>
    </>
  );
}
