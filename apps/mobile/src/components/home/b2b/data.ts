import { settleAnswer, type HomeBusinessPackage, type HomeShopPackage } from "@ration/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { b2bHomeApi } from "@/lib/api/b2bHome";

import { HOME_KEY, useHomeContext } from "../data";

/**
 * The Business Home's two calls (b2bhome build, 0154). The shop's package is gated (login and a GSTIN, 0099), so
 * unlike the household's it is never kept on the phone: both live in memory only (react-query) and come again when
 * the app starts. The shop's refreshes every minute while Home is on screen ("nothing changed" costs a version
 * check); the business's once a session and on pull-to-refresh. Both keys start with "home".
 */
export const shopKey = (userId: string, source: string | null) => [HOME_KEY, "b2b-shop", userId, source ?? ""] as const;
export const businessKey = (userId: string, source: string | null) => [HOME_KEY, "b2b-business", userId, source ?? ""] as const;

export function useShopPackage(source: string | null) {
  const qc = useQueryClient();
  const { userId, signedIn } = useHomeContext();
  const key = shopKey(userId, source);
  return useQuery({
    queryKey: key,
    enabled: signedIn && !!source,
    queryFn: async (): Promise<HomeShopPackage> => {
      const have = qc.getQueryData<HomeShopPackage>(key);
      const answer = await b2bHomeApi.shop(source!, have?.version ?? null);
      return settleAnswer(answer, have) ?? (settleAnswer(await b2bHomeApi.shop(source!, null), null) as HomeShopPackage);
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useBusinessPackage(source: string | null) {
  const qc = useQueryClient();
  const { userId, signedIn } = useHomeContext();
  const key = businessKey(userId, source);
  return useQuery({
    queryKey: key,
    enabled: signedIn && !!source,
    queryFn: async (): Promise<HomeBusinessPackage> => {
      const have = qc.getQueryData<HomeBusinessPackage>(key);
      const answer = await b2bHomeApi.business(source!, have?.version ?? null);
      return settleAnswer(answer, have) ?? (settleAnswer(await b2bHomeApi.business(source!, null), null) as HomeBusinessPackage);
    },
    staleTime: 5 * 60_000,
  });
}

/** Both packages for the shop being shopped (Home and its See-all screens share them). */
export function useBusinessBoth(enabled = true) {
  const { storeId } = useHomeContext();
  const source = enabled && storeId ? storeId : null;
  return { shop: useShopPackage(source), business: useBusinessPackage(source) };
}
