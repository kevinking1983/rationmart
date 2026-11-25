"use client";

import { useQuery } from "@tanstack/react-query";

import { useCatalogSource, useLocation } from "@/stores/location";

import { catalogApi, queryKeys } from "./api";

/**
 * The category tree of the location being shopped: a B2B shop's own arrangement, else RATION's;
 * before a location is set, the categories of the section's default list (0098).
 */
export const useCategories = () => {
  const source = useCatalogSource();
  // (null until the saved location has been read: wait for it rather than show the wrong tree)
  const hydrated = useLocation((s) => s.hydrated);
  return useQuery({ queryKey: queryKeys.categories(source), queryFn: () => catalogApi.categories(source), enabled: hydrated });
};
