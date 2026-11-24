"use client";

import { DEFAULT_CATALOG_SETTINGS, createBrowseApi, ratingShown, type Product } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "./supabase";

/** Ratings, sort and filter, own ratings and the "deliver here" waitlist (0084). */
export const browseApi = createBrowseApi(supabase);

/** The owner's display settings (how many ratings before stars show, the rating window). */
export const useCatalogSettings = () => {
  const q = useQuery({ queryKey: ["catalog-settings"], queryFn: browseApi.settings, staleTime: 30 * 60_000 });
  return q.data ?? DEFAULT_CATALOG_SETTINGS;
};

/** The stars to show for a product, or null while it has too few ratings for its price. */
export const useShownRating = (p: Pick<Product, "price" | "rating_avg" | "rating_count">): { avg: number; count: number } | null => {
  const s = useCatalogSettings();
  return ratingShown(p, s) ? { avg: p.rating_avg!, count: p.rating_count ?? 0 } : null;
};
