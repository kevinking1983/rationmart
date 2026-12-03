"use client";

import { createHomeApi, settleAnswer, type HomePersonalPackage, type HomeStorePackage } from "@ration/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useUserId } from "./discover";
import { supabase } from "./supabase";

/**
 * The website's Home in two calls (home build, 0148). The store's package comes from
 * /home-package/<source> (Cloudflare may keep it up to 30 seconds; the browser re-asks with its
 * version and gets a 304 when nothing changed), every minute while Home is open. The customer's
 * comes straight from the database with their login and stays in memory only.
 */
export const homeApi = createHomeApi(supabase);

export const storePackageKey = (source: string | null) => ["home", "store-package", source ?? ""] as const;

export function useStorePackage(source: string | null) {
  return useQuery({
    queryKey: storePackageKey(source),
    enabled: !!source,
    queryFn: async (): Promise<HomeStorePackage> => {
      const res = await fetch(`/home-package/${encodeURIComponent(source!)}`);
      if (!res.ok) throw new Error(`Home package: ${res.status}`);
      return (await res.json()) as HomeStorePackage;
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
  });
}

/** The store's package already held (the header's hints), without asking for it. */
export function useHeldStorePackage(source: string | null) {
  return useQuery({ queryKey: storePackageKey(source), queryFn: () => Promise.reject(new Error("held only")), enabled: false }).data as HomeStorePackage | undefined;
}

export function usePersonalPackage(source: string | null) {
  const qc = useQueryClient();
  const userId = useUserId();
  const key = ["home", "personal-package", userId, source ?? ""] as const;
  return useQuery({
    queryKey: key,
    enabled: !!userId && !!source,
    queryFn: async (): Promise<HomePersonalPackage> => {
      const have = qc.getQueryData<HomePersonalPackage>(key);
      const answer = await homeApi.personal(source!, have?.version ?? null);
      return settleAnswer(answer, have) ?? (settleAnswer(await homeApi.personal(source!, null), null) as HomePersonalPackage);
    },
    staleTime: 5 * 60_000,
    retry: 0,
  });
}
