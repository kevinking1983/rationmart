"use client";

import { useQuery } from "@tanstack/react-query";

import { isPartner, useAuth } from "@/stores/auth";

import { partner, qk } from "./api";

/** The signed-in partner's shops, and the one picked in the header (the first by default). */
export function useMyShops() {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const profile = useAuth((s) => s.profile);
  const storeId = useAuth((s) => s.storeId);
  const shops = useQuery({ queryKey: qk.myShops(userId), queryFn: () => partner.myStores(userId), enabled: !!userId && isPartner(profile) });
  const shop = shops.data?.find((s) => s.id === storeId) ?? shops.data?.[0] ?? null;
  return { shops, shop };
}
