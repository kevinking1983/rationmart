import type { Client } from "./client";
import type { Section } from "./stores";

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
  const time = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "numeric", minute: d.getMinutes() ? "2-digit" : undefined, hour12: true, timeZone: IST }).replace(":00", "").toLowerCase();
  return `${day}, ${time(start)} – ${time(end)}`;
};

export const SECTION_LABEL: Record<Section, string> = { ten_min: "10 min", two_day: "2 day", b2b: "B2B" };

/** Header and cart line for a section: "Delivery in 12 min", "Delivery in 2 days, in your slot". */
export const deliveryPromise = (section: Section, store: { promised_minutes: number; name?: string } | null): string =>
  section === "two_day" ? "Delivery in 2 days, in your slot" : section === "b2b" ? (store?.name ? `Wholesale from ${store.name}` : "Wholesale for businesses") : store ? `Delivery in ${store.promised_minutes} min` : "";
