// opsreports build (0179; next-level review points 142 and 143): the 2-day plan's print sheets (pick list by
// shelf, bag labels, load sheets in reverse stop order, with their checks), the rider scorecard and the
// online log (admins only; plain figures, no AI; riders are never ranked), and their settings (the bag size
// and the "reached the store" distance). Fixed rules the team sets in Settings.
import type { Client } from "./client";
import { errorMessage } from "./errors";
import type { VehicleType } from "./twoDay";

export interface TwoDaySheetPickLine {
  product_id: string;
  name: string;
  unit_label: string;
  quantity: number;
  /** How many of the slot's orders have it. */
  orders: number;
  /** The shelf (rack) at the godown; null when not set. */
  bin: string | null;
  /** Weighed from a basin. */
  loose: boolean;
}

/** One order's bag labels: "bag 1 of 2" … (never a phone number or an address). */
export interface TwoDaySheetLabel {
  order_id: string;
  order_number: string;
  route_no: number;
  /** The rider's first name. */
  rider: string;
  seq: number;
  bags: number;
}

export interface TwoDaySheetRoute {
  route_no: number;
  rider: string;
  vehicle_type: VehicleType;
  /** Last stop first: the order to load the van. */
  stops: { seq: number; order_id: string; order_number: string; bags: number; kg: number; eta: string }[];
}

export interface TwoDaySheets {
  plan: { id: string; status: "draft" | "released"; made_at: string; depart_at: string };
  store: { id: string; name: string };
  slot_start: string;
  slot_end: string;
  bag_kg: number;
  orders: number;
  bags: number;
  pick: TwoDaySheetPickLine[];
  pick_units: number;
  labels: TwoDaySheetLabel[];
  load: TwoDaySheetRoute[];
  checks: {
    /** The slot's orders on no route: no bag label, no place on a van. */
    no_route: { order_id: string; order_number: string }[];
    /** On the plan but cancelled or now in another slot: left off every sheet. */
    off_plan: { order_id: string; order_number: string; route_no: number; rider: string; seq: number; why: "cancelled" | "other_slot" }[];
    /** A stop arriving before the stop before it. */
    out_of_order: { route_no: number; rider: string; seq: number; prev_seq: number }[];
  };
}

export type TwoDaySheet = "pick" | "labels" | "load";
export const TWO_DAY_SHEET_LABEL: Record<TwoDaySheet, string> = { pick: "Pick list", labels: "Bag labels", load: "Load sheets" };

/** Each bag of each order, in route and stop order: one printed label each. */
export const bagLabels = (labels: TwoDaySheetLabel[]): (TwoDaySheetLabel & { bag: number })[] =>
  labels.flatMap((l) => Array.from({ length: Math.max(1, l.bags) }, (_, i) => ({ ...l, bag: i + 1 })));

/** The sheets' warnings in plain words, one line each (empty when everything is in order). */
export const sheetWarnings = (s: TwoDaySheets): string[] => [
  ...s.checks.no_route.map((o) => `#${o.order_number} is on no route, so it has no bag label. Move it to a rider on the plan first.`),
  ...s.checks.off_plan.map((o) =>
    o.why === "cancelled"
      ? `#${o.order_number} (route ${o.route_no}, stop ${o.seq}) is cancelled: left off the sheets.`
      : `#${o.order_number} (route ${o.route_no}, stop ${o.seq}) is now in another slot: left off the sheets.`,
  ),
  ...s.checks.out_of_order.map((x) => `Route ${x.route_no} (${x.rider}): stop ${x.seq} arrives before stop ${x.prev_seq}. Check the route before loading.`),
];

export interface OpsReportRules {
  bag_kg: number;
  store_reach_m: number;
  updated_at?: string;
  updated_by_name?: string | null;
}

export interface RiderScorecardRow {
  rider_id: string;
  name: string;
  offers_sent: number;
  offers_missed: number;
  deliveries: number;
  /** Deliveries with a promised time (or a slot end). */
  timed: number;
  on_time: number;
  /** Deliveries with both "reached the store" and the rider's "Picked up" tap. */
  waits: number;
  wait_total_min: number | null;
  wait_avg_min: number | null;
  rating: number | null;
  ratings: number;
  /** Delivered, but picked up without the rider's tap. */
  no_tap: { order_id: string; order_number: string }[];
}

export interface RiderScorecard {
  week_start: string;
  week_end: string;
  this_week: string;
  lists: boolean;
  reach_m: number;
  riders: RiderScorecardRow[];
  totals: { riders: number; offers_sent: number; offers_missed: number; deliveries: number; timed: number; on_time: number; waits: number; wait_total_min: number; no_tap: number };
}

export interface OnlineLogHour {
  hour: number;
  starts: string;
  future: boolean;
  /** Riders online at any time in the hour (null for an hour still to come). */
  riders: number | null;
  /** Minutes online / 60. */
  avg_online: number | null;
  orders: number;
}

export interface OnlineLog {
  day: string;
  today: string;
  lists: boolean;
  store: { id: string; name: string; code: string } | null;
  stores: { id: string; name: string; code: string }[];
  /** When the log began (the switches are kept from this build on). */
  log_from: string | null;
  hours: OnlineLogHour[];
  totals: { orders: number; riders: number };
}

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const createOpsReportsApi = (client: Client) => ({
  /** The three print sheets of a slot's live plan (store staff of the godown and admins). */
  sheets: (storeId: string, slotStart: string): Promise<TwoDaySheets> => call(client, "staff_two_day_sheets", { p_store_id: storeId, p_slot_start: slotStart }),
  rules: (): Promise<OpsReportRules> => call(client, "admin_ops_report_rules"),
  /** Changes the values given; the rest stay. */
  setRules: (rules: Partial<Pick<OpsReportRules, "bag_kg" | "store_reach_m">>): Promise<OpsReportRules> => call(client, "admin_set_ops_report_rules", { p_rules: rules }),
  /** The rider scorecard of the India week holding `week` (YYYY-MM-DD; this week when null). */
  riderScorecard: (week: string | null): Promise<RiderScorecard> => call(client, "admin_rider_scorecard", { p_week: week }),
  /** A dark store's online log for an India day (today when null; the first dark store when no store). */
  onlineLog: (day: string | null, storeId: string | null): Promise<OnlineLog> => call(client, "admin_online_log", { p_day: day, p_store_id: storeId }),
});

export const describeOpsReportsError = (e: unknown): string | null => {
  const map: Record<string, string> = {
    FORBIDDEN: "Only admins and the godown's staff can see this.",
    BAD_RULES: "Check the numbers: a bag holds 1 to 30 kg, and the store distance is 20 to 1,000 m.",
    PLAN_NOT_FOUND: "This slot has no plan yet. Make the plan on Ops > 2-day plan first.",
    STORE_NOT_FOUND: "That store is not a dark store. Choose another.",
  };
  return map[errorMessage(e)] ?? null;
};

/** The Mondays (YYYY-MM-DD) of this India week and the n - 1 before it, newest first. */
export const lastWeeks = (thisMonday: string, n: number): string[] =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(`${thisMonday}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 7 * i);
    return d.toISOString().slice(0, 10);
  });

/** "9 Nov" from YYYY-MM-DD. */
export const shortDay = (iso: string): string =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** This India week's Monday (YYYY-MM-DD), from the clock. */
export const thisIndiaMonday = (now = Date.now()): string => {
  const d = new Date(now + 5.5 * 3600_000);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
};
