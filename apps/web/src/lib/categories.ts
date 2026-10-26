"use client";

import { useQuery } from "@tanstack/react-query";

import { useLocation } from "@/stores/location";

import { catalogApi, queryKeys } from "./api";

/** The category tree of the location being shopped: a B2B shop's own arrangement, else RATION's. */
export const useCategories = () => {
  const storeId = useLocation((s) => s.store?.id ?? null);
  return useQuery({ queryKey: queryKeys.categories(storeId), queryFn: () => catalogApi.categories(storeId) });
};
