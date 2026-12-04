"use client";

import { createB2bHomeApi, settleAnswer, type HomeBusinessPackage, type HomeShopPackage } from "@ration/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useUserId } from "./discover";
import { supabase } from "./supabase";

/**
 * The website's Business Home in two calls (b2bhome build, 0154). The shop's package is gated (login and a GSTIN,
 * 0099), so unlike the household's it never goes through /home-package or Cloudflare: both come straight from the
 * database with the login and stay in memory only. The shop's refreshes every minute while Home is open.
 */
export const b2bHomeApi = createB2bHomeApi(supabase);

export const shopPackageKey = (userId: string, source: string | null) => ["home", "b2b-shop", userId, source ?? ""] as const;
export const businessPackageKey = (userId: string, source: string | null) => ["home", "b2b-business", userId, source ?? ""] as const;

export function useShopPackage(source: string | null) {
  const qc = useQueryClient();
  const userId = useUserId();
  const key = shopPackageKey(userId, source);
  return useQuery({
    queryKey: key,
    enabled: !!userId && !!source,
    queryFn: async (): Promise<HomeShopPackage> => {
      const have = qc.getQueryData<HomeShopPackage>(key);
      const answer = await b2bHomeApi.shop(source!, have?.version ?? null);
      return settleAnswer(answer, have) ?? (settleAnswer(await b2bHomeApi.shop(source!, null), null) as HomeShopPackage);
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
  });
}

export function useBusinessPackage(source: string | null) {
  const qc = useQueryClient();
  const userId = useUserId();
  const key = businessPackageKey(userId, source);
  return useQuery({
    queryKey: key,
    enabled: !!userId && !!source,
    queryFn: async (): Promise<HomeBusinessPackage> => {
      const have = qc.getQueryData<HomeBusinessPackage>(key);
      const answer = await b2bHomeApi.business(source!, have?.version ?? null);
      return settleAnswer(answer, have) ?? (settleAnswer(await b2bHomeApi.business(source!, null), null) as HomeBusinessPackage);
    },
    staleTime: 5 * 60_000,
    retry: 0,
  });
}
