import type { Client } from "./client";
import { promiseLabel, type Section } from "./stores";

export interface SectionStatus {
  channel: Section;
  name: string;
  tagline: string | null;
  is_enabled: boolean;
  invite_only: boolean;
  /** The signed-in user (or a visitor) may order in this section. */
  has_access: boolean;
  on_waitlist: boolean;
  closed_message: string | null;
}

export interface DeliverySlot {
  slot_start: string;
  slot_end: string;
  remaining: number;
  /** Drops the slot takes (0068); remaining counts down from it. */
  capacity?: number;
  /** open, few_left (under 20% left) or full. */
  level?: "open" | "few_left" | "full";
}

export const createSectionsApi = (client: Client) => ({
  status: async (): Promise<SectionStatus[]> => {
    const { data, error } = await client.rpc("section_status");
    if (error) throw error;
    return (data ?? []) as SectionStatus[];
  },

  joinWaitlist: async (channel: Section, at?: { lat: number; lng: number; pincode?: string | null }): Promise<void> => {
    const { error } = await client.rpc("join_waitlist", { p_channel: channel, p_lat: at?.lat, p_lng: at?.lng, p_pincode: at?.pincode ?? undefined });
    if (error) throw error;
  },

  /** Bookable 2-day delivery slots at a godown, soonest first. */
  slots: async (storeId: string): Promise<DeliverySlot[]> => {
    const { data, error } = await client.rpc("available_slots", { p_store_id: storeId });
    if (error) throw error;
    return (data ?? []) as DeliverySlot[];
  },
});

const IST = "Asia/Kolkata";
/** "Tue 28 Oct, 9 am – 1 pm" in India time. */
export const formatSlot = (s: Pick<DeliverySlot, "slot_start" | "slot_end">): string => {
  const start = new Date(s.slot_start);
  const end = new Date(s.slot_end);
  const day = start.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: IST });
  // Minutes always asked for in India time, then ":00" dropped: the device's own minutes (getMinutes)
  // said a 9:30 am slot had none on a phone or laptop outside India's half-hour zone ("9 am").
  const time = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: IST }).replace(":00", "").toLowerCase();
  return `${day}, ${time(start)} – ${time(end)}`;
};

export const SECTION_LABEL: Record<Section, string> = { ten_min: "10 min", two_day: "2 day", b2b: "Business" };

/** Header and cart line for a section: "Delivery in 10–15 min", "Delivery in 2 days, in your slot". */
export const deliveryPromise = (section: Section, store: { promised_minutes: number; promise_from?: number | null; promise_to?: number | null; name?: string } | null): string =>
  section === "two_day" ? "Delivery in 2 days, in your slot" : section === "b2b" ? (store?.name ? `Wholesale from ${store.name}` : "Wholesale for businesses") : store ? `Delivery in ${promiseLabel(store, "min")}` : "";

/** "3 hours", "90 minutes": how long a B2B shop has to confirm an order. */
export const confirmWithin = (minutes: number) =>
  minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? "" : "s"}` : `${minutes} minutes`;

/** What the customer is told at checkout about a B2B shop's way of taking orders. */
export const shopOrderPromise = (store: { name: string; order_mode?: "auto" | "review"; confirm_minutes?: number } | null | undefined) =>
  store?.order_mode === "auto"
    ? `${store.name} keeps its stock on RationMart: your order is accepted at once.`
    : `${store?.name ?? "The shop"} confirms stock${store?.confirm_minutes ? ` within ${confirmWithin(store.confirm_minutes)}` : ""}. If anything changes, you review it before the order is final, and you pay only after it is confirmed.`;
