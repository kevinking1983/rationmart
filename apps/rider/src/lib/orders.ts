import type { Order } from "@ration/api";

import { supabase } from "@/lib/supabase";

/** Where an order is picked up: a dark store, a godown or a retailer's shop. */
export interface PickupStore {
  id: string;
  name: string;
  address: string;
  kind: string;
  lat: number;
  lng: number;
}

export const STORE_KIND_LABEL: Record<string, string> = { dark_store: "Dark store", godown: "Godown", retailer: "Shop" };

/** Stores are publicly readable, so the partner can look up any pickup point. */
export const fetchStores = async (ids: string[]): Promise<PickupStore[]> => {
  if (!ids.length) return [];
  const { data, error } = await supabase.from("stores").select("id, name, address, kind, lat, lng").in("id", ids);
  if (error) throw error;
  return data ?? [];
};

/**
 * What the partner collects at the door: a pay-on-delivery order's total less what the RATION wallet paid of it (0089);
 * on an order paid ahead, only a redelivery fee (twoday, 0194: the customer chose another slot after nobody was home).
 */
export const amountToCollect = (o: Pick<Order, "payment_method" | "total" | "wallet_paid" | "redelivery_fee">): number =>
  o.payment_method === "cod" ? Math.max(0, o.total - (o.wallet_paid ?? 0)) : Math.max(0, o.redelivery_fee ?? 0);
