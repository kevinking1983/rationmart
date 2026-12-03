// 2-day delivery (0068, 0071): rider types and vehicles, delivery rules, the godowns' roster,
// slot capacity, the nightly plan (made by the plan-two-day edge function) and the rider's
// schedule. All fixed rules the team sets in the Console; no AI.
import type { Client } from "./client";
import { errorMessage } from "./errors";

export type VehicleType = "bike" | "auto" | "van";
export const VEHICLE_TYPE_LABEL: Record<VehicleType, string> = { bike: "Bike", auto: "Auto", van: "Van" };

export interface DeliveryRules {
  bike_max_kg: number;
  auto_max_kg: number;
  van_max_kg: number;
  bike_drops: number;
  auto_drops: number;
  van_drops: number;
  bulky_two_kg: number;
  bulky_three_kg: number;
  item_fallback_kg: number;
  pack_orders_per_hour: number;
  fill_pct: number;
  few_left_pct: number;
  /** "20:00:00" */
  cutoff_time: string;
  release_time: string;
  pickup_lead_min: number;
  stop_min: number;
  area_radius_m: number;
  avg_speed_kmh: number;
  road_factor: number;
  conflict_min: number;
  group_on: boolean;
  group_max: number;
  group_extra_min: number;
  group_radius_m: number;
  group_angle_deg: number;
  group_wait_min: number;
  /** heavy build (0150): above this weight an order is heavy (the rider's line in gold; an auto or a van first). */
  heavy_order_kg: number;
  updated_at?: string;
  updated_by_name?: string | null;
}

export interface RiderWork {
  rider_id: string;
  name: string | null;
  phone: string | null;
  vehicle: "own" | "company";
  vehicle_type: VehicleType;
  ten_min: boolean;
  two_day: boolean;
  max_kg: number;
  drops_per_slot: number;
}

export interface RosterWindow {
  id: string;
  start_time: string;
  end_time: string;
  capacity: number;
  is_active: boolean;
}

export interface RosterShift {
  id: string;
  window_id: string;
  day: string;
  rider_id: string;
  name: string | null;
  vehicle_type: VehicleType;
  two_day: boolean;
}

export type SlotReason = "started" | "no_riders" | "closed" | "no_packers" | "full" | null;

/** One slot's capacity and how it is made up (drops; orders for a godown on the old rule). */
export interface SlotCapacity {
  window_id: string;
  day: string;
  slot_start: string;
  slot_end: string;
  cutoff_at: string;
  from_roster: boolean;
  riders: number;
  rider_drops: number;
  packers: number;
  pack_capacity: number;
  window_capacity: number;
  capacity: number;
  used: number;
  booked: number;
  offered: boolean;
  reason: SlotReason;
}

export interface Roster {
  store_id: string;
  slots_from_roster: boolean;
  from: string;
  days: number;
  windows: RosterWindow[];
  shifts: RosterShift[];
  riders: { id: string; name: string | null; phone: string | null; vehicle_type: VehicleType; ten_min: boolean }[];
  slots: SlotCapacity[];
}

export const SLOT_REASON_LABEL: Record<Exclude<SlotReason, null>, string> = {
  started: "Started",
  no_riders: "Not offered: nobody rostered",
  closed: "Bookings closed",
  no_packers: "Not offered: no packers",
  full: "Full",
};

export interface PlanStop {
  order_id: string;
  order_number: string;
  seq: number;
  eta: string;
  kg: number;
  drops: number;
  status: string;
  lat: number;
  lng: number;
  area: string;
}

export interface PlanRoute {
  rider_id: string;
  name: string | null;
  vehicle_type: VehicleType;
  drops: number;
  kg: number;
  max_drops: number;
  max_kg: number;
  distance_m: number;
  finish_at: string;
  stops: PlanStop[];
}

export interface TwoDayPlanView {
  store: { id: string; name: string; lat: number; lng: number };
  slot_start: string;
  slot_end: string;
  plan: {
    id: string;
    status: "draft" | "released";
    travel: "osrm" | "straight_line";
    depart_at: string;
    release_at: string;
    made_at: string;
    made_by_name: string | null;
    released_at: string | null;
    released_by_name: string | null;
    note: string | null;
  } | null;
  routes: PlanRoute[];
  riders: { rider_id: string; name: string | null; vehicle_type: VehicleType; max_kg: number; max_drops: number }[];
  unplanned: { order_id: string; order_number: string; status: string; kg: number; drops: number; rider_id: string | null; lat: number; lng: number; area: string }[];
}

export interface MyShift {
  day: string;
  store_id: string;
  store_name: string;
  store_lat: number;
  store_lng: number;
  slot_start: string;
  slot_end: string;
  pickup_at: string;
  plan_status: "draft" | "released" | null;
  stops: { order_id: string; order_number: string; seq: number; eta: string; kg: number; status: string }[] | null;
}

export interface MySchedule {
  work: { vehicle_type: VehicleType; ten_min: boolean; two_day: boolean };
  shifts: MyShift[];
}

// Not in the generated database types yet: called through a narrow untyped rpc.
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

type Invoke = { functions: { invoke: (name: string, opts: { body: unknown }) => Promise<{ data: unknown; error: unknown }> } };
const planFunction = async <T>(client: Client, body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as Invoke).functions.invoke("plan-two-day", { body });
  if (error) {
    // The function's own error code ({ error: "PLAN_RELEASED" }) is in the response body.
    const ctx = (error as { context?: { json?: () => Promise<{ error?: string }> } }).context;
    const code = ctx?.json ? await ctx.json().then((b) => b?.error).catch(() => undefined) : undefined;
    throw new Error(code ?? errorMessage(error));
  }
  return data as T;
};

export const createTwoDayApi = (client: Client) => ({
  rules: (): Promise<DeliveryRules> => call<DeliveryRules>(client, "admin_delivery_rules"),
  /** Changes the rules given; the rest stay. */
  setRules: (rules: Partial<DeliveryRules>): Promise<DeliveryRules> => {
    const { updated_at: _u, updated_by_name: _n, ...rest } = rules;
    return call<DeliveryRules>(client, "admin_set_delivery_rules", { p_rules: rest });
  },
  riders: (): Promise<RiderWork[]> => call<RiderWork[] | null>(client, "admin_rider_work").then((r) => r ?? []),
  setRiderWork: (riderId: string, vehicleType: VehicleType, tenMin: boolean, twoDay: boolean): Promise<void> =>
    call<unknown>(client, "admin_set_rider_work", { p_rider_id: riderId, p_vehicle_type: vehicleType, p_ten_min: tenMin, p_two_day: twoDay }).then(() => undefined),
  /** A godown's roster from a day (YYYY-MM-DD) for some days. */
  roster: (storeId: string, from: string, days = 7): Promise<Roster> => call<Roster>(client, "admin_roster", { p_store_id: storeId, p_from: from, p_days: days }),
  setShift: (windowId: string, day: string, riderId: string, on: boolean): Promise<void> =>
    call<unknown>(client, "admin_roster_set", { p_window_id: windowId, p_day: day, p_rider_id: riderId, p_on: on }).then(() => undefined),
  /** Copies the 7 days from weekStart to each of the next weeks; returns the shifts added. */
  copyWeek: (storeId: string, weekStart: string, weeks: number): Promise<number> =>
    call<number>(client, "admin_roster_copy_week", { p_store_id: storeId, p_week_start: weekStart, p_weeks: weeks }),
  setSlotsFromRoster: (storeId: string, on: boolean): Promise<void> =>
    call<unknown>(client, "admin_set_slots_from_roster", { p_store_id: storeId, p_on: on }).then(() => undefined),
  plan: (storeId: string, slotStart: string): Promise<TwoDayPlanView> => call<TwoDayPlanView>(client, "admin_two_day_plan", { p_store_id: storeId, p_slot_start: slotStart }),
  /** Makes (or makes again) the slot's plan now. */
  makePlan: (storeId: string, slotStart: string): Promise<{ plan_id: string; travel: string; unplanned: number }> =>
    planFunction(client, { store_id: storeId, slot_start: slotStart }),
  /** Moves one order to another rostered rider; both routes are put in order again. */
  moveOrder: (storeId: string, slotStart: string, orderId: string, riderId: string): Promise<{ plan_id: string }> =>
    planFunction(client, { action: "move", store_id: storeId, slot_start: slotStart, order_id: orderId, rider_id: riderId }),
  release: (planId: string): Promise<number> => call<number>(client, "admin_two_day_release", { p_plan_id: planId }),
  /** The signed-in rider's shifts and, once released, their stops. */
  mySchedule: (days = 7): Promise<MySchedule> => call<MySchedule>(client, "rider_my_schedule", { p_days: days }),
});

export const describeTwoDayError = (e: unknown): string | null => {
  const m = errorMessage(e);
  const map: Record<string, string> = {
    FORBIDDEN: "Only admins can change this.",
    BAD_RULES: "Check the numbers: limits above 0, the 3-drop weight above the 2-drop weight, and the release time after the cut-off.",
    BAD_REQUEST: "Something in the request was missing. Refresh the page and try again.",
    NO_WORK: "Choose 10-minute work, 2-day work, or both.",
    // Before 0150 (heavy build) only bikes did 10-minute work; an older database may still say so.
    TEN_MIN_BIKE_ONLY: "Autos and vans do 2-day and B2B work only. Choose a bike for 10-minute work.",
    NOT_A_RIDER: "This person is not a RationMart rider.",
    NOT_TWO_DAY_RIDER: "This rider does not do 2-day work. Change their work under Riders first.",
    RIDER_BUSY: "This rider already works at that time.",
    PAST_DAY: "That day has passed.",
    ON_RELEASED_PLAN: "This rider has stops on a released plan for that slot. Move their orders first.",
    NOT_A_GODOWN: "Choose a godown.",
    PLAN_RELEASED: "This plan is already with the riders. Move single orders instead.",
    PLAN_NOT_FOUND: "That plan is no longer current. Refresh the page.",
    PLAN_OVER_DROPS: "That rider has no drops left in this slot.",
    PLAN_OVER_WEIGHT: "That would put too much weight on the rider's vehicle.",
    PLAN_OUTSIDE_WINDOW: "That rider cannot reach every stop before the slot ends.",
    PLAN_RIDER_NOT_ROSTERED: "That rider is not on the roster for this slot.",
    NO_RIDERS: "Nobody is rostered for this slot.",
    SLOT_UNAVAILABLE: "That slot does not exist at this godown.",
  };
  return map[m] ?? null;
};

/** "Few left", "Full" or "Available" for a slot (website and app). */
export const slotLabel = (s: { remaining: number; level?: "open" | "few_left" | "full" }): string =>
  s.remaining < 1 || s.level === "full" ? "Full" : s.level === "few_left" ? "Few left" : "Available";

/** "10:42 am" in India time. */
export const formatTimeIst = (iso: string): string =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toLowerCase();
