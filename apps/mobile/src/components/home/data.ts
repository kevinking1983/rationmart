import { buyAgainInStock } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { buyAgainApi } from "@/lib/api/buyAgain";
import { discoverApi } from "@/lib/api/discover";
import { dishesApi } from "@/lib/api/dishes";
import { uspApi } from "@/lib/api/usp";
import { useAuth } from "@/stores/auth";
import { useCatalogSource, useLocation } from "@/stores/location";

/**
 * The data behind Home and For you (0118 discover, 0119 dishes, 0083 buy again). Every key starts
 * with "home", so pulling Home down refreshes them all. Rows that need a login wait for one; rows
 * that need a store get an empty answer from the API without one (default list), so they hide.
 * A row whose data fails to load simply hides (never an error box on Home).
 */
export const HOME_KEY = "home";

/** Minutes the rows stay fresh: they are built nightly and change slowly. */
const FRESH = 5 * 60_000;

export function useHomeContext() {
  const userId = useAuth((s) => (s.status === "signed_in" ? (s.session?.user.id ?? "") : ""));
  const storeId = useCatalogSource() ?? "";
  const realStore = useLocation((s) => s.store?.id ?? null);
  return { userId, signedIn: !!userId, storeId, realStore };
}

const personal = (name: string, userId: string, storeId: string) => [HOME_KEY, name, userId, storeId] as const;

export function useTopUp() {
  const { userId, signedIn, storeId } = useHomeContext();
  return useQuery({ queryKey: personal("top-up", userId, storeId), queryFn: () => discoverApi.topUp(storeId, 6), enabled: signedIn && !!storeId, staleTime: FRESH });
}

export function useSummary() {
  const { userId, signedIn } = useHomeContext();
  return useQuery({ queryKey: [HOME_KEY, "summary", userId], queryFn: () => discoverApi.summary(), enabled: signedIn, staleTime: FRESH });
}

export function useUpcomingFestival() {
  const { realStore } = useHomeContext();
  return useQuery({ queryKey: [HOME_KEY, "festival", realStore ?? "none"], queryFn: () => dishesApi.upcomingFestival(realStore), staleTime: 30 * 60_000 });
}

/** Buy again on Home: in stock here now, newest first (the full list is the Buy again screen). */
export function useBuyAgainRow() {
  const { userId, signedIn, storeId } = useHomeContext();
  return useQuery({
    queryKey: personal("buy-again", userId, storeId),
    queryFn: async () => (await buyAgainApi.list(storeId)).filter(buyAgainInStock).map((i) => i.product!).slice(0, 9),
    enabled: signedIn && !!storeId,
    staleTime: FRESH,
  });
}

export function useDishesClose() {
  const { userId, signedIn, realStore } = useHomeContext();
  return useQuery({ queryKey: personal("dishes-close", userId, realStore ?? ""), queryFn: () => dishesApi.closeTo(realStore!, 6), enabled: signedIn && !!realStore, staleTime: FRESH });
}

export function useCombos() {
  const { userId, signedIn, storeId } = useHomeContext();
  return useQuery({ queryKey: personal("combos", userId, storeId), queryFn: () => discoverApi.combos(storeId), enabled: signedIn && !!storeId, staleTime: FRESH });
}

export function useBecause() {
  const { userId, signedIn, storeId } = useHomeContext();
  return useQuery({ queryKey: personal("because", userId, storeId), queryFn: () => discoverApi.becauseYouBought(storeId), enabled: signedIn && !!storeId, staleTime: FRESH });
}

export function useDeals() {
  const { userId, signedIn, storeId } = useHomeContext();
  return useQuery({ queryKey: personal("deals", userId, storeId), queryFn: () => discoverApi.deals(storeId), enabled: signedIn && !!storeId, staleTime: FRESH });
}

export function useFresh() {
  const { userId, signedIn, storeId } = useHomeContext();
  return useQuery({ queryKey: personal("fresh", userId, storeId), queryFn: () => discoverApi.fresh(storeId), enabled: signedIn && !!storeId, staleTime: FRESH });
}

export function useTrending() {
  const { userId, signedIn, storeId } = useHomeContext();
  return useQuery({ queryKey: personal("trending", userId, storeId), queryFn: () => discoverApi.trending(storeId), enabled: signedIn && !!storeId, staleTime: FRESH });
}

export function useBrands() {
  const { userId, signedIn, storeId } = useHomeContext();
  return useQuery({ queryKey: personal("brands", userId, storeId), queryFn: () => discoverApi.brands(storeId), enabled: signedIn && !!storeId, staleTime: FRESH });
}

export function useRecent() {
  const { userId, signedIn, storeId } = useHomeContext();
  return useQuery({ queryKey: personal("recent", userId, storeId), queryFn: () => discoverApi.recentlyViewed(storeId), enabled: signedIn && !!storeId, staleTime: 60_000 });
}

export function useSavings(period: "month" | "year" = "month") {
  const { userId, signedIn } = useHomeContext();
  return useQuery({ queryKey: [HOME_KEY, "savings", period, userId], queryFn: () => discoverApi.savings(period), enabled: signedIn, staleTime: FRESH });
}

/** The saved monthly ration plan of a section (null when none is saved). */
export function useSavedPlan(section: string) {
  const { userId, signedIn } = useHomeContext();
  return useQuery({
    queryKey: [HOME_KEY, "plan", section, userId],
    queryFn: () => uspApi.plan.get(section as Parameters<typeof uspApi.plan.get>[0]),
    enabled: signedIn,
    staleTime: FRESH,
  });
}
