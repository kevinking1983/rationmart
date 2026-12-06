"use client";

import { shopMinimumLine } from "@ration/api";
import { useIsFetching } from "@tanstack/react-query";
import { useEffect } from "react";

import { StoreGate } from "@/components/catalog/StoreGate";
import { BrandSlip, Promises, RequestIt, ViewCartPill } from "@/components/home/ending";
// b2bhome build (0154): the Business Home from the shop's package and the business's.
import { BusinessHome } from "@/components/home/b2b/BusinessHome";
// home build (0148): the household Home from the two prepared packages.
import { HomeNext } from "@/components/home/next/HomeNext";
import { FeaturedShelves } from "@/components/home/ShelfRail";
import { AddSourceProvider } from "@/lib/addSource";
import { useBusinessPackage, useShopPackage } from "@/lib/b2bHome";
import { usePersonalPackage, useStorePackage } from "@/lib/homePackage";
import { homeReady } from "@/lib/speed";
import { useAuth } from "@/stores/auth";
import { selectSubtotal, useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";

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
 * Business (b2bhome build, 0154): the WebB2B-Home boards' places from the shop's package and the
 * business's, both straight from the database with the login and in memory only (the shop is gated,
 * so never /home-package or Cloudflare).
 */
function BusinessHomePage({ storeId }: { storeId: string }) {
  const shop = useShopPackage(storeId);
  const mine = useBusinessPackage(storeId);
  const store = useLocation((s) => s.store);
  const subtotal = useCart(selectSubtotal);
  // speed build (0152): Home ready once both packages and the rest of the page have answered.
  const fetching = useIsFetching();
  const settled = !!shop.data && !mine.isLoading && fetching === 0;
  useEffect(() => {
    if (settled) homeReady();
  }, [settled]);
  return (
    <div className="pb-4">
      {/* search build (0191): adds on the Business Home count as its Home place. */}
      <AddSourceProvider source={{ from: "home", place: "business" }}>
        <BusinessHome
          storeId={storeId}
          shop={shop.data}
          mine={mine.data}
          loading={shop.isLoading}
          failed={shop.isError}
          onRetry={() => void shop.refetch()}
          everyday={(limit) => <FeaturedShelves storeId={storeId} limit={limit} />}
        />
      </AddSourceProvider>
      <div className="mt-5 sm:mt-[var(--section-gap)]">
        <RequestIt className="" />
      </div>
      <Promises />
      <BrandSlip />
      <ViewCartPill minimum={store ? shopMinimumLine(store.name, shop.data?.fees?.min_order, subtotal) : null} />
    </div>
  );
}

export default function HomePage() {
  const section = useLocation((s) => s.section);
  // "Hi" and the categories are the green band under the header (HomeBand, in the layout).
  return <StoreGate explore>{(storeId) => (section === "b2b" ? <BusinessHomePage storeId={storeId} /> : <HouseholdHome storeId={storeId} />)}</StoreGate>;
}
