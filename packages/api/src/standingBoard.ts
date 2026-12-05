/**
 * standing build (0173, point 130): standing orders seen ahead by staff and the shop. The Console's Ops >
 * Standing orders (every shop, admins) and the partner's Standing orders (one shop) read the same board:
 * every standing order with its shop, days and state, and the coming days 8 weeks ahead with their amounts.
 * An amount is an estimate at today's prices until the bill is made, just before the order leaves the shop,
 * at the prices then. Also the Settings switch (standing orders on or off). Fixed rules the team sets in
 * Settings; nothing here is AI. Plain functions, so the node tests can check them.
 */
import type { Client } from "./client";
import { DAY_LONG, rupees } from "./b2bOrders";

const raw = (client: Client) => client as unknown as {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await raw(client).rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
};

/** A standing order's state: running, paused by the business, paused because standing orders are off, stopped. */
export type StandingBoardState = "running" | "paused" | "off" | "stopped";

/** A coming day: billed (as it left), sent to the shop (made at the cut-off), not made, skipped, off, changed, comes. */
export type StandingDayState = "billed" | "sent" | "problem" | "skipped" | "off" | "changed" | "comes";

export interface StandingBoardOrder {
  id: string;
  store_id: string;
  store_name: string;
  /** The business's name only (no phone or address on the board). */
  business_name: string | null;
  business_type: string | null;
  frequency: "weekly" | "fortnightly" | "monthly";
  days: number[];
  month_day: number | null;
  window_from: string;
  window_to: string;
  payment: "cod" | "prepaid";
  starts_on: string;
  paused_until: string | null;
  status: "active" | "stopped";
  stopped_at: string | null;
  created_at: string;
  state: StandingBoardState;
  next_date: string | null;
  /** The next date's list at today's prices: an estimate. */
  next_amount: number | null;
  items: number;
}

export interface StandingBoardDay {
  date: string;
  standing_order_id: string;
  store_id: string;
  store_name: string;
  business_name: string | null;
  window_from: string;
  window_to: string;
  payment: "cod" | "prepaid";
  state: StandingDayState;
  items: number;
  /** The bill once billed; else an estimate (the order's total at the cut-off, or the list at today's prices). Null when skipped. */
  amount: number | null;
  estimate: boolean;
  /** What the evening message said (the estimate then). */
  quoted_amount: number | null;
  order_id: string | null;
  order_number: string | null;
  order_status: string | null;
  problem: string | null;
}

export interface StandingBoard {
  standing_on: boolean;
  today: string;
  until: string;
  cutoff: string;
  message_at: string;
  standing: StandingBoardOrder[];
  days: StandingBoardDay[];
}

/** Console > Settings > Orders and delivery > Standing orders. */
export interface StandingSettings {
  is_on: boolean;
  changed_at: string | null;
  updated_at: string | null;
  updated_by_name: string | null;
  /** Standing orders running now, and the businesses they belong to (each gets the message). */
  active: number;
  businesses: number;
}

export const STANDING_BOARD_STATE_LABEL: Record<StandingBoardState, string> = {
  running: "Running",
  paused: "Paused by the business",
  off: "Paused: standing orders are off",
  stopped: "Stopped",
};

export const STANDING_DAY_LABEL: Record<StandingDayState, string> = {
  billed: "Billed",
  sent: "Sent to the shop",
  problem: "Not made",
  skipped: "Skipped",
  off: "Not coming: standing orders are off",
  changed: "Changed for this day",
  comes: "Comes",
};

/** The board's note under every amount. */
export const STANDING_BOARD_ESTIMATE_NOTE =
  "Amounts are estimates at today's prices. Each bill is made just before the order leaves the shop, at the prices then, and can differ.";

/** "About ₹1,842 (estimate)", "₹1,860 (bill)", or "" for a skipped day. */
export const boardAmountWords = (amount: number | null | undefined, estimate: boolean): string =>
  amount == null ? "" : estimate ? `About ${rupees(amount)} (estimate)` : `${rupees(amount)} (bill)`;

/** The board's filters: a shop ("" for all), a day of the week (1 Monday to 7 Sunday, 0 for any), a state ("" for any). */
export interface StandingBoardFilter {
  store?: string;
  weekday?: number;
  state?: StandingBoardState | "";
}

const isoDow = (day: string): number => {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
};

/** Whether a standing order comes on a day of the week (a monthly one: any day). */
const comesOnWeekday = (s: Pick<StandingBoardOrder, "frequency" | "days">, weekday: number): boolean =>
  !weekday || s.frequency === "monthly" || s.days.includes(weekday);

/** The standing orders and the coming days the filters keep (the days of the standing orders kept). */
export const filterStandingBoard = (b: Pick<StandingBoard, "standing" | "days">, f: StandingBoardFilter): { standing: StandingBoardOrder[]; days: StandingBoardDay[] } => {
  const standing = b.standing.filter((s) => (!f.store || s.store_id === f.store) && comesOnWeekday(s, f.weekday ?? 0) && (!f.state || s.state === f.state));
  const ids = new Set(standing.map((s) => s.id));
  const days = b.days.filter((d) => ids.has(d.standing_order_id) && (!f.weekday || isoDow(d.date) === f.weekday));
  return { standing, days };
};

/** The coming days by date, in order, each with what it carries: orders coming, skipped, and the amount (an estimate unless all billed). */
export interface StandingDateGroup {
  date: string;
  days: StandingBoardDay[];
  coming: number;
  skipped: number;
  amount: number;
  estimate: boolean;
}

/** An order made from the standing order and then cancelled (rv-money2): it no longer comes. */
export const standingDayCancelled = (d: Pick<StandingBoardDay, "order_status">): boolean => d.order_status === "cancelled" || d.order_status === "refunded";

/**
 * Days that bring nothing: skipped, not coming while standing orders are off, not made, or made and then
 * cancelled (rv-money2: those two were counted in the day's and the 7 days' amounts).
 */
const notComing = (d: StandingBoardDay): boolean => d.state === "skipped" || d.state === "off" || d.state === "problem" || standingDayCancelled(d);

export const groupStandingDays = (days: readonly StandingBoardDay[]): StandingDateGroup[] => {
  const by = new Map<string, StandingBoardDay[]>();
  for (const d of days) by.set(d.date, [...(by.get(d.date) ?? []), d]);
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, list]) => {
    const coming = list.filter((d) => !notComing(d));
    return {
      date,
      days: list,
      coming: coming.length,
      skipped: list.length - coming.length,
      amount: coming.reduce((sum, d) => sum + (d.amount ?? 0), 0),
      estimate: coming.some((d) => d.estimate),
    };
  });
};

/** The pattern in short: "Mon, Thu", "Every 2 weeks: Mon", "Monthly: 5th". */
export const boardPatternShort = (s: Pick<StandingBoardOrder, "frequency" | "days" | "month_day">): string => {
  if (s.frequency === "monthly") {
    const n = s.month_day ?? 1;
    const suffix = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
    return `Monthly: ${n}${suffix}`;
  }
  const list = [...s.days].sort((a, b) => a - b).map((d) => DAY_LONG[d - 1]?.slice(0, 3) ?? "").join(", ");
  return s.frequency === "fortnightly" ? `Every 2 weeks: ${list}` : list;
};

export const describeStandingBoardError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : "";
  if (/FORBIDDEN/.test(m)) return "Only admins, and a shop's own people for their shop, can see standing orders.";
  if (/BAD_REQUEST/.test(m)) return "Choose On or Off.";
  return m || "Something went wrong. Please try again.";
};

export const createStandingBoardApi = (client: Client) => ({
  /** Every standing order and the coming days (8 weeks): all shops (admins, storeId null) or one shop. */
  board: (storeId: string | null, days = 56): Promise<StandingBoard> => call<StandingBoard>(client, "standing_orders_board", { p_store_id: storeId, p_days: days }),
  /** Settings > Standing orders (admins). */
  settings: (): Promise<StandingSettings> => call<StandingSettings>(client, "admin_standing_settings", {}),
  /** Turn standing orders off (they pause, the businesses get a message) or on again (they resume, with a message). */
  setOn: (on: boolean): Promise<StandingSettings> => call<StandingSettings>(client, "admin_set_standing_on", { p_on: on }),
});
export type StandingBoardApi = ReturnType<typeof createStandingBoardApi>;
