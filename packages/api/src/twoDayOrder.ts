/**
 * twoday build (0194, points 217 and 218): what a 2-day order's page shows of its delivery, in the app, on the website
 * and on the Console's order page (Console 2 has it too).
 *
 * - The window (218): the released plan's stop time widened to an hour (Settings), shown until the order is picked up;
 *   then the live map (0140). No released plan: only the slot. Never a straight-line guess.
 * - "Change delivery slot" (217, Off until the owner turns it on): once per order, until the cut-off, to a free slot
 *   checked on the server.
 * - "Deliver in another slot" (217): after nobody was home, one offer for the redelivery fee, chosen in time.
 * Fixed rules the owner sets; nothing here is AI.
 */
import type { Client } from "./client";
import { errorMessage } from "./errors";
import { formatSlot } from "./sections";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** A slot the order may move to; level as the checkout's slots ("Few left"). */
export interface TwoDaySlotOption {
  slot_start: string;
  slot_end: string;
  level: "open" | "few_left";
}

export interface TwoDayOrderState {
  order_id: string;
  status: string;
  slot_start: string;
  slot_end: string | null;
  /** Picked up or on the way: the live map shows instead of the window. */
  live: boolean;
  /** From the released plan, while the order waits at the godown; null: only the slot. */
  window: { from: string; to: string; eta: string; released_at: string | null; changed: boolean } | null;
  window_min: number;
  /** Point 217's switch (Settings): Off, neither choice shows. */
  switch_on: boolean;
  slot_change: {
    can: boolean;
    /** Why not: off | changed (once already) | status (with a rider, or out) | closed (past the cut-off). */
    why: "off" | "changed" | "status" | "closed" | null;
    until: string;
    done: { from_start: string; from_end: string | null; to_start: string; to_end: string | null; at: string; by_customer: boolean } | null;
    options: TwoDaySlotOption[];
  };
  redelivery: {
    offered_at: string;
    expires_at: string;
    /** Paise. */
    fee: number;
    open: boolean;
    state: "open" | "chosen" | "lapsed" | "closed";
    from_start: string | null;
    from_end: string | null;
    chosen_at: string | null;
    to_start: string | null;
    to_end: string | null;
    options: TwoDaySlotOption[];
  } | null;
}

export const createTwoDayOrderApi = (client: Client) => ({
  /** A 2-day order's slot, window and choices; null for any other order. */
  state: (orderId: string) => call<TwoDayOrderState | null>(client, "two_day_order", { p_order_id: orderId }),
  /** "Change delivery slot" (once). Returns the new state. */
  changeSlot: (orderId: string, slotStart: string) => call<TwoDayOrderState>(client, "order_change_slot", { p_order_id: orderId, p_slot_start: slotStart }),
  /** "Deliver in another slot" after nobody was home. Returns the new state. */
  redeliver: (orderId: string, slotStart: string) => call<TwoDayOrderState>(client, "order_redeliver", { p_order_id: orderId, p_slot_start: slotStart }),
});

/** Console > Riders > Delivery rules: the 2-day customers' card. */
export interface TwoDayRules {
  slot_change_on: boolean;
  /** Paise. */
  redelivery_fee: number;
  redelivery_hours: number;
  window_min: number;
  updated_at: string;
  updated_by_name: string | null;
}

export const createTwoDayRulesApi = (client: Client) => ({
  get: () => call<TwoDayRules>(client, "admin_two_day_rules"),
  set: (patch: Partial<Pick<TwoDayRules, "slot_change_on" | "redelivery_fee" | "redelivery_hours" | "window_min">>) =>
    call<TwoDayRules>(client, "admin_set_two_day_rules", { p_rules: patch }),
});

/** "Sat, 7 Dec, 8:30 – 9:30 am": the window, as the slots read. */
export const twoDayWindowText = (w: { from: string; to: string }): string => formatSlot({ slot_start: w.from, slot_end: w.to });

/** The slot a choice names, as the slots read. */
export const twoDaySlotText = (s: { slot_start: string; slot_end: string | null }): string =>
  s.slot_end ? formatSlot({ slot_start: s.slot_start, slot_end: s.slot_end }) : formatSlot({ slot_start: s.slot_start, slot_end: s.slot_start });

/** Show the window card (not the map) for this order now. */
export const showTwoDayWindow = (s: TwoDayOrderState | null | undefined): boolean => !!s && !s.live;

/** Customers' words for the server's refusals; null: not one of these. */
export const describeTwoDayOrderError = (e: unknown): string | null => {
  const map: Record<string, string> = {
    TWO_DAY_CHANGES_OFF: "This isn't available right now.",
    SLOT_CHANGED_ONCE: "The slot of this order was already changed once.",
    SLOT_CHANGE_CLOSED: "The slot can't be changed any more: bookings for it have closed.",
    SAME_SLOT: "That is the order's slot already.",
    SLOT_FULL: "That slot just filled up. Please choose another.",
    SLOT_UNAVAILABLE: "That slot isn't available any more. Please choose another.",
    REDELIVERY_USED: "Another slot was already chosen for this order.",
    REDELIVERY_LAPSED: "The time to choose another slot has passed.",
    NO_REDELIVERY: "This order has no redelivery to choose.",
    ORDER_CHANGED: "This order has changed. Please refresh.",
    ORDER_NOT_FOUND: "We couldn't find this order.",
  };
  return map[errorMessage(e)] ?? null;
};

/** Console words for the 2-day customers' rules and support's refusal. */
export const describeTwoDayRulesError = (e: unknown): string | null => {
  const map: Record<string, string> = {
    FORBIDDEN: "Only admins can change this.",
    BAD_RULES: "Check the numbers: a fee from ₹0 to ₹500, 1 to 72 hours to choose, a window of 30 to 180 minutes.",
    REDELIVERY_OFFERED: "The customer can still choose another slot (redelivery). File the failed delivery once that time has passed.",
  };
  return map[errorMessage(e)] ?? null;
};

/** "8 pm, Fri 6 Dec" (India time): a cut-off or the end of the time to choose. */
export const twoDayWhen = (iso: string): string => {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).replace(":00", "").toLowerCase();
  const day = d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  return `${time}, ${day}`;
};
