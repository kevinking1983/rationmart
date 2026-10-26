import type { Client } from "./client";

/** The app's three sections: 10-minute (dark stores), 2-day (godowns) and B2B (retailers). */
export type Section = "ten_min" | "two_day" | "b2b";
export const SECTIONS: Section[] = ["ten_min", "two_day", "b2b"];

export interface ServingStore {
  id: string;
  name: string;
  code: string;
  /** dark_store | godown | retailer */
  kind?: string;
  is_open: boolean;
  promised_minutes: number;
  min_order_amount: number;
  delivery_fee: number;
  free_delivery_above: number;
  opens_at: string;
  closes_at: string;
  distance_m: number;
  /** B2B shops: minutes to confirm stock, who delivers, and whether orders are accepted at once. */
  confirm_minutes?: number;
  delivery_mode?: "self" | "ration";
  order_mode?: "auto" | "review";
}

export const createStoresApi = (client: Client) => ({
  /** The dark store serving a point, or null when the location is outside every service area. */
  findServing: async (lat: number, lng: number): Promise<ServingStore | null> => {
    const { data, error } = await client.rpc("serving_store", { lat, lng });
    if (error) throw error;
    const rows = (data ?? []) as ServingStore[];
    return rows[0] ?? null;
  },

  /** The location serving each B2C section at a point (nearest dark store and nearest godown). */
  findServingAll: async (lat: number, lng: number): Promise<Partial<Record<Section, ServingStore>>> => {
    const { data, error } = await client.rpc("serving_locations", { p_lat: lat, p_lng: lng });
    if (error) throw error;
    const out: Partial<Record<Section, ServingStore>> = {};
    for (const row of (data ?? []) as (ServingStore & { channel: Section })[]) {
      const { channel, ...store } = row;
      out[channel] = store;
    }
    return out;
  },
});
