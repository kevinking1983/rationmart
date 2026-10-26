import { useQuery } from "@tanstack/react-query";

import { catalogApi } from "@/lib/api/catalog";
import { queryKeys } from "@/lib/query";
import { useLocation } from "@/stores/location";

/** The category tree of the location being shopped: a B2B shop's own arrangement, else RATION's. */
export const useCategories = () => {
  const storeId = useLocation((s) => s.store?.id ?? null);
  return useQuery({ queryKey: queryKeys.categories(storeId), queryFn: () => catalogApi.categories(storeId) });
};
