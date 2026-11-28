"use client";

import { createBuyAgainApi, createDiscoverApi, createDishesApi, createPhotoCallApi, type Product } from "@ration/api";
import { COMPANY, type Company } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/stores/auth";
import { MAX_PER_LINE, useCart } from "@/stores/cart";

import { catalogApi, companyApi } from "./api";
import { supabase } from "./supabase";

// The website's shop pages (w-shop build): the home rows, dishes and festivals, handwritten lists.
// Kept in their own file so the shared lib/api.ts stays as it is.

/** The home rows (0118): fixed rules over real orders, prices and stock; empty under a row's minimum. */
export const discoverApi = createDiscoverApi(supabase);
/** Recipes, Cook tonight and the festival planner (0119): fixed rules, the customer taps Add. */
export const dishesApi = createDishesApi(supabase);
/** Handwritten lists (0121): draft, Send to my store, fix it yourself, the store's messages. */
export const photoCallApi = createPhotoCallApi(supabase);
/** What the customer ordered before, at today's price here (0083). */
export const buyAgainApi = createBuyAgainApi(supabase);

/** The signed-in customer's id, or "" for a visitor. */
export const useUserId = () => useAuth((s) => s.session?.user.id ?? "");

/** The brand line ("RationMart™, a brand of ..."): Console > Company, the built-in values until it loads. */
export const useCompany = (): Company => {
  const q = useQuery({ queryKey: ["company"], queryFn: () => companyApi.get(), staleTime: 60 * 60_000 });
  return q.data ?? COMPANY;
};

/**
 * Puts lines in the cart at their quantities through the normal add-to-cart path (the customer's own
 * tap on "Add all", "Add the 2", "Add these to cart"), priced fresh at the catalogue source. Returns
 * how many lines went in (a line out of stock here is left out).
 */
export async function addLines(storeId: string, lines: { product_id: string; quantity: number }[], known: Product[] = []): Promise<number> {
  if (!lines.length) return 0;
  const missing = lines.map((l) => l.product_id).filter((id) => !known.some((p) => p.id === id));
  const fetched = missing.length ? await catalogApi.byIds(storeId, missing) : [];
  const all = [...known, ...fetched];
  let added = 0;
  for (const l of lines) {
    const p = all.find((x) => x.id === l.product_id);
    if (!p || p.orderable === false || p.available <= 0) continue;
    const n = Math.max(1, Math.min(l.quantity, MAX_PER_LINE, p.available));
    for (let i = 0; i < n; i++) useCart.getState().add(p, storeId);
    added += 1;
  }
  return added;
}

/** "₹1,240" from paise, whole rupees (the home's round numbers). */
export const rupees = (paise: number): string => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
