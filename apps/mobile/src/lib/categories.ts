import { useQuery } from "@tanstack/react-query";

import { catalogApi } from "@/lib/api/catalog";
import { queryKeys } from "@/lib/query";
import { useCatalogSource } from "@/stores/location";

/**
 * The category tree of the location being shopped: a B2B shop's own arrangement, else RATION's;
 * before a location is set, the categories of the section's default list (0098).
 */
export const useCategories = () => {
  const source = useCatalogSource();
  return useQuery({ queryKey: queryKeys.categories(source), queryFn: () => catalogApi.categories(source) });
};
