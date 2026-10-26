"use client";

import type { PartnerStore } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { isAdmin, isPartner, isStaff, useAuth } from "@/stores/auth";

import { admin, partner, qk } from "./api";

/**
 * The signed-in partner's shops (or a store staff member's locations; for an admin, every B2B
 * shop), and the one picked in the header (the first by default).
 */
export function useMyShops() {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const profile = useAuth((s) => s.profile);
  const storeId = useAuth((s) => s.storeId);
  const adminUser = isAdmin(profile);
  const shops = useQuery({
    queryKey: adminUser ? ["admin-all-shops"] : qk.myShops(userId),
    queryFn: async (): Promise<PartnerStore[]> =>
      adminUser ? (await admin.stores.list()).filter((s) => s.kind === "retailer") : partner.myStores(userId),
    enabled: !!userId && (adminUser || isPartner(profile) || isStaff(profile)),
  });
  const shop = shops.data?.find((s) => s.id === storeId) ?? shops.data?.[0] ?? null;
  return { shops, shop };
}

/** RATION locations (dark stores and godowns) this person works at: every one for admins. */
export function useWorkLocations() {
  const profile = useAuth((s) => s.profile);
  const adminUser = isAdmin(profile);
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const { shops } = useMyShops();
  const all: { id: string; name: string; kind: "dark_store" | "godown" | "retailer" }[] = adminUser ? (stores.data ?? []) : (shops.data ?? []);
  return { locations: all.filter((s) => s.kind !== "retailer"), isLoading: adminUser ? stores.isLoading : shops.isLoading };
}
