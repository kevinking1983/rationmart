import { createUspApi, type LocalLang } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";
import { useNameLang } from "@/stores/language";

/** Telugu/Hindi names, list matching, basket suggestions, the monthly plan and freshness (fixed rules, not AI). */
export const uspApi = createUspApi(supabase);

/** Telugu or Hindi names for a list of products, when the customer chose to see them. */
export function useLocalNames(ids: string[]): Record<string, string> {
  const lang = useNameLang((s) => s.lang);
  const key = [...ids].sort().join(",");
  const names = useQuery({
    queryKey: ["local-names", lang, key],
    queryFn: () => uspApi.localNames(lang as LocalLang, ids),
    enabled: lang !== "en" && ids.length > 0,
    staleTime: 10 * 60_000,
  });
  return lang === "en" ? {} : (names.data ?? {});
}
