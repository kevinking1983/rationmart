"use client";

import { createAdminApi, createProfileApi, type StoreRow } from "@ration/api";

import { supabase } from "./supabase";

export const admin = createAdminApi(supabase);
export const profileApi = createProfileApi(supabase);

export const qk = {
  dashboard: (storeId: string | null) => ["dashboard", storeId ?? "all"] as const,
  orders: (storeId: string | null, active: boolean) => ["admin-orders", storeId ?? "all", active] as const,
  order: (id: string) => ["admin-order", id] as const,
  stores: ["admin-stores"] as const,
  products: ["admin-products"] as const,
  inventory: (storeId: string) => ["admin-inventory", storeId] as const,
  categories: ["admin-categories"] as const,
  coupons: ["admin-coupons"] as const,
  banners: ["admin-banners"] as const,
  riders: ["admin-riders"] as const,
  customers: ["admin-customers"] as const,
  sections: ["admin-sections"] as const,
  invites: ["admin-invites"] as const,
  waitlist: ["admin-waitlist"] as const,
  slotWindows: (storeId: string) => ["admin-slot-windows", storeId] as const,
  /** Without a product this is a prefix of every product's key, so invalidating it refreshes the whole location. */
  stockMovements: (storeId: string, productId?: string) => (productId ? ["admin-stock-movements", storeId, productId] : ["admin-stock-movements", storeId]) as readonly string[],
};

export const KIND_LABEL: Record<StoreRow["kind"], string> = {
  dark_store: "Dark store · 10 min",
  godown: "Godown · 2 day",
  retailer: "Retailer · B2B",
};

export const describeError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : String(e);
  const map: Record<string, string> = {
    FORBIDDEN: "You do not have permission to do that.",
    INVALID_TRANSITION: "That status change is not allowed.",
    NOT_A_RIDER: "That user is not a rider.",
    LAST_ADMIN: "There must be at least one admin.",
    ORDER_NOT_CANCELLABLE: "This order can no longer be cancelled.",
    PRICE_ABOVE_MRP: "The store price cannot be above the MRP.",
    NOT_A_RATION_LOCATION: "Stock can only be recorded at RATION dark stores and godowns.",
    BAD_REQUEST: "Check the details: quantities must be more than 0 and a transfer needs two different locations.",
    INVALID_QUANTITY: "Enter a whole number, 0 or more.",
  };
  const reserved = /^STOCK_BELOW_RESERVED:(\d+)$/.exec(m);
  if (reserved) return `Stock cannot go below ${reserved[1]}, the quantity held for open orders.`;
  if (/delivery_slot_windows_store_id_start_time_key/.test(m)) return "This godown already has a slot starting at that time.";
  if (/row-level security|permission denied/i.test(m)) return "Only an admin can change this.";
  return map[m] ?? m;
};
