import type { Client } from "./client";
import { orderDeliveryEstimate, type OrderDeliveryEstimate } from "./forecast";

export interface RiderPosition {
  rider_id: string;
  lat: number;
  lng: number;
  heading: number | null;
  updated_at: string;
}

/** The delivery partner on a customer's order (database order_rider). Phone, photo and delivery count only while the order is active. */
export interface OrderRider {
  first_name: string;
  avatar_url: string | null;
  phone: string | null;
  deliveries: number | null;
  /** The rider has the order (picked up, on the way or delivered). */
  picked_up: boolean;
  store: { name: string; lat: number; lng: number } | null;
}

/**
 * Live rider position for an order. RLS only returns a rider's row to the customer whose
 * active order (picked_up / out_for_delivery) that rider carries, to staff, or to the rider.
 */
export const createTrackingApi = (client: Client) => ({
  /** Who is delivering this order, from the moment a rider is assigned; null before. */
  orderRider: async (orderId: string): Promise<OrderRider | null> => {
    const { data, error } = await client.rpc("order_rider", { p_order_id: orderId });
    if (error) throw error;
    return (data as unknown as OrderRider | null) ?? null;
  },

  getRiderPosition: async (riderId: string): Promise<RiderPosition | null> => {
    const { data, error } = await client.from("rider_locations").select("rider_id, lat, lng, heading, updated_at").eq("rider_id", riderId).maybeSingle();
    if (error) throw error;
    return (data as RiderPosition | null) ?? null;
  },

  /** Streams position updates. Returns an unsubscribe function. */
  subscribeRider: (riderId: string, onPosition: (p: RiderPosition) => void): (() => void) => {
    const channel = client
      .channel(`rider-${riderId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "rider_locations", filter: `rider_id=eq.${riderId}` }, (payload) => {
        const row = payload.new as Partial<RiderPosition> | undefined;
        if (row && typeof row.lat === "number" && typeof row.lng === "number") {
          onPosition({ rider_id: riderId, lat: row.lat, lng: row.lng, heading: row.heading ?? null, updated_at: row.updated_at ?? new Date().toISOString() });
        }
      })
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  },

  /**
   * Rider side: publish own position (requires the rider role). mocked: Android's "mock location"
   * flag (a fake-GPS app); door steps taken on such a position are flagged for an admin (0085).
   */
  publishPosition: async (lat: number, lng: number, heading?: number | null, mocked?: boolean | null): Promise<void> => {
    const rpc = client.rpc.bind(client) as unknown as (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: unknown }>;
    const { error } = await rpc("rider_update_location", { p_lat: lat, p_lng: lng, p_heading: heading ?? undefined, p_mocked: mocked ?? undefined });
    if (error) throw error;
  },

  /** The served delivery-time estimate for the customer's active 10-minute order (AI feature delivery_time_estimate; null when it is not On). */
  deliveryEstimate: (orderId: string): Promise<OrderDeliveryEstimate | null> => orderDeliveryEstimate(client, orderId),
});

/** Haversine distance in metres. */
export const distanceMetres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** Rough ETA for a two-wheeler in city traffic (~18 km/h) plus a minute to hand over. */
export const estimateMinutes = (metres: number): number => Math.max(1, Math.round(metres / 300) + 1);
