import type { Client } from "./client";
import { errorMessage } from "./errors";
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
  /** closed_now by the shop's own pause or holiday (0095): when it takes orders again (ISO time). */
  reopens_at?: string | null;
  /**
   * Dark stores, the busy rule (store_busy_states, 0081): normal, stretched (the promise is the
   * stretched range), or new 10-minute orders paused because riders are busy or none is online.
   */
  busy_state?: BusyState;
  /** The promise now, in minutes: "10–15" (the store's range, or the stretched one). */
  promise_from?: number | null;
  promise_to?: number | null;
  /** Paused: the minutes to try again in. */
  retry_minutes?: number | null;
}

export type OpenState = "open" | "closed_now" | "closed_hours";

/** The busy rule's state of a dark store (0081): a fixed rule the team sets, not AI. */
export type BusyState = "normal" | "stretched" | "paused_busy" | "paused_no_riders";

/** "10–15 minutes" (or "15 minutes" when the range is one number). */
export const promiseRange = (from: number | null | undefined, to: number, unit = "minutes"): string =>
  from && from < to ? `${from}–${to} ${unit}` : `${to} ${unit}`;

/** A dark store's promise now: its range, or the stretched range while riders are busy. */
export const promiseLabel = (s: Pick<ServingStore, "promised_minutes" | "promise_from" | "promise_to"> & { promise_from_minutes?: number | null }, unit = "minutes"): string =>
  promiseRange(s.promise_from ?? s.promise_from_minutes ?? null, s.promise_to ?? s.promised_minutes, unit);

/** What customers are told while new 10-minute orders are paused, or null when they are taken. */
export const busyNotice = (s: Pick<ServingStore, "busy_state" | "retry_minutes"> | null | undefined): string | null => {
  const wait = s?.retry_minutes ? ` Try again in about ${s.retry_minutes} minutes.` : " Try again in a few minutes.";
  return s?.busy_state === "paused_busy" ? `All our riders are busy right now.${wait}`
    : s?.busy_state === "paused_no_riders" ? `No riders are available right now.${wait}`
      : null;
};

const IST = "Asia/Kolkata";
const istParts = (d: Date) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((x) => [x.type, x.value]),
  );
  return { day: Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)) / 86_400_000, hour: Number(p.hour), minute: Number(p.minute) };
};

/** "3:30 pm", "9:00 am" (India time). */
const clock = (hour: number, minute: number) => `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;

/**
 * When a paused shop takes orders again (store_open_states' reopens_at, 0095), as customers read it
 * (India time): "Paused · back at 3:30 pm" today, "Closed for today · opens tomorrow 9:00 am", or
 * "Closed · opens Thu 26 Nov, 9:00 am" further away.
 */
export const reopenLabel = (reopensAt: string, now: Date = new Date()): string => {
  const at = new Date(reopensAt);
  const a = istParts(at);
  const days = a.day - istParts(now).day;
  const time = clock(a.hour, a.minute);
  if (days <= 0) return `Paused · back at ${time}`;
  if (days === 1) return `Closed for today · opens tomorrow ${time}`;
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: IST, weekday: "short", day: "numeric", month: "short" }).format(at).replace(",", "");
  return `Closed · opens ${date}, ${time}`;
};

/**
 * What customers see for a location that is not taking orders now, or null when it is open:
 * closed (0066; a shop's own pause or holiday says when it is back, 0095), or open with new
 * 10-minute orders paused because riders are busy (0081).
 */
export const closedNotice = (s: Pick<ServingStore, "open_state" | "opens_next" | "busy_state" | "retry_minutes" | "reopens_at"> | null | undefined, now: Date = new Date()): string | null =>
  !s?.open_state || s.open_state === "open" ? busyNotice(s)
    : s.open_state === "closed_hours" && s.opens_next ? `Closed, opens at ${timeLabel(s.opens_next)}`
      : s.open_state === "closed_now" && s.reopens_at ? reopenLabel(s.reopens_at, now)
        : "Closed for now";

/**
 * An order refused because new 10-minute orders are paused (0081): "RIDERS_BUSY:10" from the
 * database, or the code with the minutes as the message from place-order. Null for anything else.
 */
export const ridersPaused = (e: unknown): { code: "RIDERS_BUSY" | "NO_RIDERS"; minutes: number } | null => {
  const code = e && typeof e === "object" && typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : null;
  const text = code === "RIDERS_BUSY" || code === "NO_RIDERS" ? `${code}:${errorMessage(e)}` : errorMessage(e);
  const m = /^(RIDERS_BUSY|NO_RIDERS):\s*(\d+)/.exec(text);
  return m ? { code: m[1] as "RIDERS_BUSY" | "NO_RIDERS", minutes: Number(m[2]) } : null;
};

/** What the customer is told for that refusal. */
export const ridersPausedText = (p: { code: "RIDERS_BUSY" | "NO_RIDERS"; minutes: number }): string =>
  `${p.code === "NO_RIDERS" ? "No riders are available right now." : "All our riders are busy right now."} Try again in about ${p.minutes} minutes. Your cart is saved.`;

/** The line under that notice: when ordering opens again. */
export const closedHint = (s: Pick<ServingStore, "open_state" | "busy_state" | "reopens_at"> | null | undefined): string =>
  s?.open_state === "closed_hours" || (s?.open_state === "closed_now" && s.reopens_at) ? "You can look around and fill your cart; ordering opens then."
    : (!s?.open_state || s.open_state === "open") && busyNotice(s) ? "You can look around and fill your cart; ordering opens again by itself."
      : "You can look around and fill your cart; ordering opens when the store opens again.";

type BusyRow = { id: string; state: BusyState; promise_from: number | null; promise_to: number | null; retry_minutes: number | null };
type StateExtras = { open_state?: OpenState; opens_next?: string | null; reopens_at?: string | null; busy_state?: BusyState; promise_from?: number | null; promise_to?: number | null; retry_minutes?: number | null };

/** Adds the busy rule's answer (store_busy_states) to locations: one row per location asked about. */
export const withBusy = <T extends { id: string }>(rows: T[], busy: BusyRow[]): (T & StateExtras)[] => {
  const by = new Map(busy.map((b) => [b.id, b]));
  return rows.map((r) => {
    const b = by.get(r.id);
    return b ? { ...r, busy_state: b.state, promise_from: b.promise_from, promise_to: b.promise_to, retry_minutes: b.retry_minutes } : r;
  });
};

/** Adds open_state (0066) and the busy rule's state and promise (0081) to locations (one call each for all of them). */
export const withOpenStates = async <T extends { id: string }>(client: Client, rows: T[]): Promise<(T & StateExtras)[]> => {
  if (!rows.length) return rows;
  const call = (client as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }).rpc.bind(client);
  const ids = rows.map((r) => r.id);
  const [open, busy] = await Promise.all([call("store_open_states", { p_ids: ids }), call("store_busy_states", { p_ids: ids })]);
  // Without an answer the location stays as it was (the order is still checked when placed).
  const states = new Map(open.error || !Array.isArray(open.data) ? [] : (open.data as { id: string; state: OpenState; opens_at: string; reopens_at?: string | null }[]).map((r) => [r.id, r]));
  const withOpen = rows.map((r) => {
    const st = states.get(r.id);
    return st ? { ...r, open_state: st.state, opens_next: st.state === "closed_hours" ? st.opens_at : null, reopens_at: st.state === "closed_now" ? st.reopens_at ?? null : null } : r;
  });
  return busy.error || !Array.isArray(busy.data) ? withOpen : withBusy(withOpen, busy.data as BusyRow[]);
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
