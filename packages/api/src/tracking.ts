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
  /** livemap (0140): other drops the rider makes first ("1 stop before yours"); null before pickup and after delivery. */
  stops_before?: number | null;
}

/**
 * A shared order's map by its link (database share_track, 0140), with or without a login: the
 * status, the store and the delivery point while it is on its way, the rider only from pickup to
 * delivery. Never names, phones or prices.
 */
export interface SharedTrack {
  status: string;
  promised_at: string | null;
  slot_start: string | null;
  slot_end: string | null;
  delivered_at: string | null;
  rider_assigned: boolean;
  picked_up: boolean;
  store: { name: string; lat: number; lng: number } | null;
  destination: { lat: number; lng: number } | null;
  rider: { lat: number; lng: number; heading: number | null; updated_at: string } | null;
  stops_before: number | null;
  closes_at: string | null;
}

/**
 * How often a shared map asks share_track again: every 10 seconds while the rider carries the order,
 * every 30 before pickup, and never once it ended (no map) or the link stopped working (sharing
 * turned off, expired, unknown): a page left open would otherwise keep asking every 10 seconds for
 * good (rv-share review). A network failure is asked again as before.
 */
export const sharedTrackRefetchMs = (data: Pick<SharedTrack, "destination" | "rider"> | null | undefined, error?: unknown): number | false => {
  if (error instanceof Error && /^SHARE_/.test(error.message)) return false;
  if (!data?.destination) return false;
  return data.rider ? 10_000 : 30_000;
};

/**
 * The time on the live map (the delivery-eta function): "road" from our road map, or only the
 * "distance" when it did not answer (never a guessed time).
 */
export type DeliveryEta =
  | { on_the_way: false }
  | { on_the_way: true; source: "road" | "distance"; minutes: number | null; metres: number; stops_before: number; updated_at: string };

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
    // (Untyped call: binding the fully typed rpc is too deep for the compiler with the regenerated types.)
    const { error } = await (client as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: unknown }> }).rpc("rider_update_location", { p_lat: lat, p_lng: lng, p_heading: heading ?? undefined, p_mocked: mocked ?? undefined });
    if (error) throw error;
  },

  /** A shared order's map by its link (no login needed). Throws SHARE_NOT_FOUND / SHARE_OFF / SHARE_EXPIRED. */
  sharedTrack: async (token: string): Promise<SharedTrack> => {
    const { data, error } = await (client as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc("share_track", { p_token: token });
    if (error) throw new Error(error.message);
    return data as SharedTrack;
  },

  /** The time on the map for an order (logged in) or a share link (anyone holding it). */
  eta: async (by: { orderId: string } | { token: string }): Promise<DeliveryEta> => {
    const body = "token" in by ? { token: by.token } : { order_id: by.orderId };
    const { data, error } = await client.functions.invoke<DeliveryEta>("delivery-eta", { body });
    if (error) {
      const ctx = (error as { context?: Response }).context;
      const payload = ctx && typeof ctx.json === "function" ? ((await ctx.json().catch(() => null)) as { error?: string } | null) : null;
      throw new Error(payload?.error ?? error.message);
    }
    return data as DeliveryEta;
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

/**
 * Rough ETA for a two-wheeler in city traffic (~18 km/h) plus a minute to hand over. The delivery
 * app's own screens only: customers see the road time or the distance alone (etaLine), never this
 * straight-line guess (decided 30 Nov 2026).
 */
export const estimateMinutes = (metres: number): number => Math.max(1, Math.round(metres / 300) + 1);

const km = (metres: number) => `${(Math.max(0, metres) / 1000).toFixed(1)} km`;

/**
 * The time line on the customer's map (app and website alike): "About 6 min · 1.8 km by road" from
 * the road map, else the distance only ("1.2 km away"). `fallbackMetres` (the straight line to the
 * address, worked out on the phone) shows until the server has answered.
 */
export const etaLine = (eta: DeliveryEta | null | undefined, fallbackMetres: number | null): string | null => {
  if (eta?.on_the_way && eta.source === "road" && eta.minutes !== null) return `About ${eta.minutes} min · ${km(eta.metres)} by road`;
  if (eta?.on_the_way) return `${km(eta.metres)} away`;
  return fallbackMetres === null ? null : `${km(fallbackMetres)} away`;
};

/** "1 stop before yours", "2 stops before yours", or null (never where the other stop is). */
export const stopsBeforeLine = (n: number | null | undefined): string | null => (n && n > 0 ? `${n} ${n === 1 ? "stop" : "stops"} before yours` : null);

/** "Last updated location 4:32 pm" (India time), the same in the app and on the website. */
export const lastUpdatedLine = (iso: string): string =>
  `Last updated location ${new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}`;
