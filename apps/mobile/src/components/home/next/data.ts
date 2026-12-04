import { settleAnswer, storedPackageUsable, type HomePersonalPackage, type HomeStorePackage } from "@ration/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { homeApi } from "@/lib/api/home";
import { useHomePackages } from "@/stores/homePackage";

import { HOME_KEY, useHomeContext } from "../data";

/**
 * Home's two calls (home build, 0148) instead of one per row. The store's package opens Home from
 * the phone's copy (up to 24 hours old) and refreshes at once, then every minute while Home is on
 * screen ("nothing changed" costs a version check), so prices are never more than a minute old.
 * The customer's package is asked once a session and on pull-to-refresh; it stays in memory only.
 * Both keys start with "home", so pulling Home down refreshes them with the rest.
 */
export const storeKey = (source: string | null) => [HOME_KEY, "store-package", source ?? ""] as const;
export const personalKey = (userId: string, source: string | null) => [HOME_KEY, "personal-package", userId, source ?? ""] as const;

export function useStorePackage(source: string | null) {
  const qc = useQueryClient();
  const saved = useHomePackages((s) => (source ? s.saved[source] : undefined));
  const keep = useHomePackages((s) => s.keep);
  const kept = saved && storedPackageUsable(saved.savedAt) ? saved.pkg : undefined;
  return useQuery({
    queryKey: storeKey(source),
    enabled: !!source,
    queryFn: async (): Promise<HomeStorePackage> => {
      const have = qc.getQueryData<HomeStorePackage>(storeKey(source)) ?? kept;
      const answer = await homeApi.store(source!, have?.version ?? null);
      const pkg = settleAnswer(answer, have) ?? (settleAnswer(await homeApi.store(source!, null), null) as HomeStorePackage);
      keep(pkg);
      return pkg;
    },
    // Opens on the phone's copy while the fresh one comes.
    placeholderData: kept,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function usePersonalPackage(source: string | null) {
  const qc = useQueryClient();
  const { userId, signedIn } = useHomeContext();
  const key = personalKey(userId, source);
  return useQuery({
    queryKey: key,
    enabled: signedIn && !!source,
    queryFn: async (): Promise<HomePersonalPackage> => {
      const have = qc.getQueryData<HomePersonalPackage>(key);
      const answer = await homeApi.personal(source!, have?.version ?? null);
      return settleAnswer(answer, have) ?? (settleAnswer(await homeApi.personal(source!, null), null) as HomePersonalPackage);
    },
    staleTime: 5 * 60_000,
  });
}

/** Both packages for the catalogue being shopped (Home and its See-all screens share them). */
export function useHomeBoth(enabled = true) {
  const { storeId } = useHomeContext();
  // b2bhome build (0154): off on Business (its shop's package is never kept on the phone; see b2b/data.ts).
  const store = useStorePackage(enabled && storeId ? storeId : null);
  const personal = usePersonalPackage(enabled && storeId ? storeId : null);
  return { store, personal };
}
