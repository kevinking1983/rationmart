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

/** What the partner collects at the door: the total of a pay-on-delivery order, else 0. */
export const amountToCollect = (o: Pick<Order, "payment_method" | "total">): number => (o.payment_method === "cod" && o.total > 0 ? o.total : 0);
