import type { Client } from "./client";
import { timeLabel } from "./storeControl";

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
  /**
   * Whether it takes orders now (store_open_states, 0066): open, closed now (by RATION or the shop,
   * until it is opened) or closed by its opening hours (it opens at opens_at).
   */
  open_state?: OpenState;
  /** closed_hours: the time it opens ("07:00:00"). */
  opens_next?: string | null;
}

export type OpenState = "open" | "closed_now" | "closed_hours";

/** What customers see for a location that is not taking orders now, or null when it is open. */
export const closedNotice = (s: Pick<ServingStore, "open_state" | "opens_next"> | null | undefined): string | null =>
  !s?.open_state || s.open_state === "open" ? null
    : s.open_state === "closed_hours" && s.opens_next ? `Closed, opens at ${timeLabel(s.opens_next)}`
      : "Closed for now";

/** Adds open_state to locations (one call for all of them). */
export const withOpenStates = async <T extends { id: string }>(client: Client, rows: T[]): Promise<(T & { open_state?: OpenState; opens_next?: string | null })[]> => {
  if (!rows.length) return rows;
  const call = (client as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }).rpc.bind(client);
  const { data, error } = await call("store_open_states", { p_ids: rows.map((r) => r.id) });
  // Without the answer the location stays as it was (the order is still checked when placed).
  if (error || !Array.isArray(data)) return rows;
  const states = new Map((data as { id: string; state: OpenState; opens_at: string }[]).map((r) => [r.id, r]));
  return rows.map((r) => {
    const st = states.get(r.id);
    return st ? { ...r, open_state: st.state, opens_next: st.state === "closed_hours" ? st.opens_at : null } : r;
  });
};

export const createStoresApi = (client: Client) => ({
  /** The dark store serving a point, or null when the location is outside every service area. */
  findServing: async (lat: number, lng: number): Promise<ServingStore | null> => {
    const { data, error } = await client.rpc("serving_store", { lat, lng });
    if (error) throw error;
    const rows = await withOpenStates(client, (data ?? []) as ServingStore[]);
    return rows[0] ?? null;
  },

  /** The location serving each B2C section at a point (nearest dark store and nearest godown). */
  findServingAll: async (lat: number, lng: number): Promise<Partial<Record<Section, ServingStore>>> => {
    const { data, error } = await client.rpc("serving_locations", { p_lat: lat, p_lng: lng });
    if (error) throw error;
    const out: Partial<Record<Section, ServingStore>> = {};
    for (const row of await withOpenStates(client, (data ?? []) as (ServingStore & { channel: Section })[])) {
      const { channel, ...store } = row;
      out[channel] = store;
    }
    return out;
  },
});
