// The delivery app for RATION's riders (0085). Fixed rules the team sets in Console 1 (Delivery
// rules > Riders); nothing here is AI.
//
// * The pool by where the rider is: ready orders from stores within the pool distance (2 km to
//   start) of the rider's latest position, and how many are farther away. No customer details.
// * The accept timer: an order given automatically waits for the rider to accept it in time.
// * Report a problem after pickup: a plain button that opens the support ticket.
// * Ratings: customers rate a delivered order; riders see their average only, admins each rider's.
// * The full history with totals per day and week (deliveries, distance, pay).
// * Fake GPS at the door: flagged for an admin, whose check decides the penalty.
// * Re-trip for a heavy load: asked by the location's staff, approved by an admin.
import type { Client } from "./client";
import { errorMessage } from "./errors";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export interface RiderRules {
  pool_radius_m: number;
  offer_accept_s: number;
  retrip_margin_pct: number;
  rating_days: number;
  /** checkout build (0156): minutes an order may wait for a rider before the Console is alerted. */
  no_rider_alert_min: number;
  updated_at?: string;
  updated_by_name?: string | null;
}

/**
 * checkout build (0156): an order still without a rider past rider_rules.no_rider_alert_min. The rider
 * is picked just after the order and tried again every minute (a fixed rule, not AI).
 */
export interface RiderlessOrder {
  id: string;
  order_number: string;
  channel: string;
  status: string;
  store_name: string;
  store_code: string;
  waiting_since: string;
  minutes: number;
  tries: number;
  last_try_at: string | null;
  /** The setting's minutes (the card says "no rider after 5 min"). */
  alert_after: number;
}

export interface PoolOrder {
  id: string;
  order_number: string;
  status: string;
  channel: "ten_min" | "two_day" | "b2b";
  payment_method: string;
  total: number;
  tip: number;
  cash_to_collect: number;
  promised_at: string | null;
  slot_start: string | null;
  slot_end: string | null;
  created_at: string;
  store: { id: string; name: string; kind: string; lat: number; lng: number };
  /** From the rider to the store, metres (null without a fresh position). */
  store_m: number | null;
  /** From the store to the drop, metres. */
  drop_m: number | null;
  pincode: string | null;
  items: number;
  /** leftovers build (0185): the order's weight from its items (kg; about: some items without a weight). */
  kg: number;
  about: boolean;
  /** Heavier than the Delivery rules' heavy weight: an auto or a van takes it first. */
  heavy: boolean;
}

export interface RiderPool {
  radius_m: number;
  online: boolean;
  has_position: boolean;
  /** A B2B shop's own rider: their shop's orders, at any distance. */
  shop_rider: boolean;
  /** Ready orders from stores farther away than radius_m. */
  farther: number;
  orders: PoolOrder[];
  /** leftovers build (0185): the rider's vehicle and the Delivery rules' heavy weight (kg). */
  vehicle_type?: string | null;
  heavy_kg?: number;
}

/** An order given to the rider automatically, waiting for them to accept it. */
export interface RiderOffer {
  order_id: string;
  order_number: string;
  status: string;
  channel: string;
  offered_at: string;
  expires_at: string;
  seconds_left: number;
  store: string;
  store_kind: string;
  items: number;
  cash_to_collect: number;
  /** rideroffer build (0197, point 219): worked out on the server, shown from memory only (never stored on the phone).
   *  Store to drop as pay counts it (straight line x road factor, one decimal). Missing on an older server. */
  km?: number | null;
  /** The expected pay for this trip: drop + km, or the minimum if higher (paise). Null: no tab (a shop's own rider). */
  drop_pay?: number | null;
  km_pay?: number | null;
  pay?: number | null;
  /** A tip the customer already gave (paise; 0 when none). */
  tip?: number | null;
  /** The drop's area name only ("Kukatpally"): never the address, name or phone. */
  area?: string | null;
}

// The offer's trip lines (point 219) live in riderOffer.ts (no imports, so the node tests run it as it is).
export * from "./riderOffer";

export type RiderProblem = "vehicle" | "accident" | "damaged" | "wrong_items" | "address" | "cash_refused" | "other";
/** What the rider can report after pickup, in the order the app lists them. */
export const RIDER_PROBLEMS: { kind: RiderProblem; label: string }[] = [
  { kind: "vehicle", label: "My vehicle broke down" },
  { kind: "accident", label: "Accident on the way" },
  { kind: "damaged", label: "Items damaged or spilled" },
  { kind: "wrong_items", label: "Items missing or wrong in the bag" },
  { kind: "address", label: "Cannot find the address" },
  { kind: "cash_refused", label: "Customer will not pay cash" },
  { kind: "other", label: "Something else" },
];

export interface HistoryRow {
  order_id: string;
  order_number: string;
  channel: string;
  store: string;
  outcome: "delivered" | "failed";
  at: string;
  day: string;
  km: number;
  pay: number;
  tip: number;
  items: number;
  /** Admins only. */
  rating?: { stars: number; tags: RatingTag[] };
}
export interface HistoryTotal {
  deliveries: number;
  failed: number;
  km: number;
  pay: number;
  tips: number;
}
export interface RiderHistory {
  from: string;
  to: string;
  rows: HistoryRow[];
  days: (HistoryTotal & { day: string })[];
  weeks: (HistoryTotal & { week: string })[];
  totals: HistoryTotal;
  /** Admins only: the rider's ratings in the period. */
  rating?: { avg: number | null; count: number } | null;
}

export type RatingTag = "polite" | "on_time" | "careful";
export const RATING_TAGS: { tag: RatingTag; label: string }[] = [
  { tag: "polite", label: "Polite" },
  { tag: "on_time", label: "On time" },
  { tag: "careful", label: "Careful with items" },
];
export interface DeliveryRating {
  can_rate: boolean;
  rating: { stars: number; tags: RatingTag[]; at: string } | null;
}
export interface RiderRatingRow {
  rider_id: string;
  name: string | null;
  avg: number;
  count: number;
  polite: number;
  on_time: number;
  careful: number;
  /** Ratings of 1 or 2 stars. */
  low: number;
}

export interface MockFlag {
  order_id: string;
  order_number: string;
  status: string;
  store: string;
  mock_at: string;
  rider_id: string | null;
  rider: string | null;
  steps: string[] | null;
  gave_up_kind: "not_answering" | "refused" | null;
  checked: boolean;
  mock_checked_at: string | null;
  mock_genuine: boolean | null;
  mock_note: string | null;
  checked_by: string | null;
  penalty: number | null;
  failed: boolean;
}

export interface RetripCheck {
  order_id: string;
  order_number: string;
  rider_id: string | null;
  vehicle_type: "bike" | "auto" | "van";
  low_kg: number;
  limit_kg: number;
  margin_pct: number;
  threshold_kg: number;
  heavy: boolean;
  /** leftovers build (0185): some items had no weight; the heavy rule's weight; heavier than it. On a bike the limit is the
   *  lower of the bike's limit and the heavy weight. */
  about?: boolean;
  heavy_kg?: number;
  heavy_order?: boolean;
  retrip: { id: string; status: "pending" | "approved" | "rejected"; requested_at: string; amount: number; decided_at: string | null; decision_note: string | null } | null;
}
export interface Retrip {
  id: string;
  order_id: string;
  order_number: string;
  order_status: string;
  store: string;
  rider_id: string | null;
  rider: string | null;
  vehicle_type: string;
  low_kg: number;
  limit_kg: number;
  margin_pct: number;
  status: "pending" | "approved" | "rejected";
  note: string | null;
  requested_at: string;
  requested_by: string | null;
  decided_at: string | null;
  decided_by: string | null;
  decision_note: string | null;
  amount: number;
  /** The first trip's pay (the order's line on the rider's tab). */
  trip_pay: number;
}

/**
 * The version of the rider's notice (privacy and background location) the app shows. livemap
 * (3 Dec 2026): the notice now says the customer (and whoever they share the link with) sees the
 * location on a map during a delivery, every 10 seconds, so riders read and accept it again.
 */
export const RIDER_NOTICE_VERSION = "2026-12-03";

export const createRiderAppApi = (client: Client) => ({
  rider: {
    pool: (): Promise<RiderPool> => call(client, "rider_pool"),
    offers: (): Promise<RiderOffer[]> => call<RiderOffer[] | null>(client, "rider_my_offers").then((r) => r ?? []),
    accept: (orderId: string): Promise<void> => call(client, "rider_accept_order", { p_order_id: orderId }),
    reportProblem: (orderId: string, kind: RiderProblem, note?: string): Promise<{ ticket_id: string; ticket_number: string; existing: boolean }> =>
      call(client, "rider_report_problem", { p_order_id: orderId, p_kind: kind, p_note: note || undefined }),
    /** India dates (YYYY-MM-DD), at most 93 days; the last 7 days by default. */
    history: (from?: string | null, to?: string | null): Promise<RiderHistory> => call(client, "rider_history", { p_from: from || undefined, p_to: to || undefined }),
    acceptNotice: (version: string = RIDER_NOTICE_VERSION): Promise<void> => call(client, "rider_accept_notice", { p_version: version }),
  },
  customer: {
    rating: (orderId: string): Promise<DeliveryRating> => call(client, "delivery_rating", { p_order_id: orderId }),
    rate: (orderId: string, stars: number, tags: RatingTag[]): Promise<DeliveryRating> => call(client, "rate_delivery", { p_order_id: orderId, p_stars: stars, p_tags: tags }),
  },
  staff: {
    retripCheck: (orderId: string): Promise<RetripCheck> => call(client, "order_retrip_check", { p_order_id: orderId }),
    requestRetrip: (orderId: string, note?: string): Promise<RetripCheck> => call(client, "staff_request_retrip", { p_order_id: orderId, p_note: note || undefined }),
  },
  admin: {
    rules: (): Promise<RiderRules> => call(client, "admin_rider_rules"),
    setRules: (patch: Partial<RiderRules>): Promise<RiderRules> => call(client, "admin_set_rider_rules", { p_rules: patch }),
    history: (riderId: string, from?: string | null, to?: string | null): Promise<RiderHistory> =>
      call(client, "admin_rider_history", { p_rider_id: riderId, p_from: from || undefined, p_to: to || undefined }),
    ratings: (from?: string | null, to?: string | null): Promise<RiderRatingRow[]> =>
      call<RiderRatingRow[] | null>(client, "admin_rider_ratings", { p_from: from || undefined, p_to: to || undefined }).then((r) => r ?? []),
    mockFlags: (openOnly = true): Promise<MockFlag[]> => call<MockFlag[] | null>(client, "admin_door_mock_flags", { p_open_only: openOnly }).then((r) => r ?? []),
    checkMock: (orderId: string, genuine: boolean, note: string): Promise<unknown> => call(client, "admin_check_door_mock", { p_order_id: orderId, p_genuine: genuine, p_note: note }),
    retrips: (status: Retrip["status"] | null = "pending"): Promise<Retrip[]> => call<Retrip[] | null>(client, "admin_retrips", { p_status: status }).then((r) => r ?? []),
    decideRetrip: (id: string, approve: boolean, note?: string): Promise<RetripCheck> => call(client, "admin_decide_retrip", { p_id: id, p_approve: approve, p_note: note || undefined }),
    // checkout build (0156): the control room's "Orders without a rider" (waiting past the setting).
    riderless: (): Promise<RiderlessOrder[]> => call<RiderlessOrder[] | null>(client, "admin_riderless_orders").then((r) => r ?? []),
  },
});

/** "1.2 km" or "350 m". */
export const formatDistance = (metres: number | null | undefined): string =>
  metres == null ? "" : metres >= 1000 ? `${(metres / 1000).toFixed(metres >= 10_000 ? 0 : 1)} km` : `${Math.round(metres / 10) * 10} m`;

/** "+91 98XXX XX210": enough to check the number, not to keep it. */
export const maskPhone = (e164: string | null | undefined): string => {
  const digits = (e164 ?? "").replace(/\D/g, "");
  if (digits.length < 6) return "";
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  const masked = `${local.slice(0, 2)}${"X".repeat(Math.max(0, local.length - 5))}${local.slice(-3)}`;
  return `+91 ${masked.slice(0, 5)} ${masked.slice(5)}`;
};

/** Messages for the delivery app's and the Console's refusals here (null: not one of them). */
export const describeRiderAppError = (e: unknown): string | null => {
  const m = errorMessage(e);
  const map: Record<string, string> = {
    HOLDING_ORDERS: "You have deliveries on hand. Deliver them, or decline the ones not picked up yet, before going offline.",
    NOT_ONLINE: "Go online on the Deliveries tab to take orders.",
    TOO_FAR_FROM_STORE: "You are too far from this store to take its order. Orders appear here when you are near the store.",
    LOCATION_REQUIRED: "Your location is not coming through. Turn on location and wait a few seconds, then try again.",
    RATING_CLOSED: "This delivery can no longer be rated.",
    NOT_DELIVERED: "You can rate the delivery once it has arrived.",
    // leftovers build (0185)
    HEAVY_ORDER_FOR_BIGGER: "This order is heavy: a rider with an auto or a van is free nearby and takes it first.",
    LOAD_NOT_HEAVY: "Even a low estimate of this order's weight is within the vehicle's limit, so a re-trip cannot be asked.",
    NO_RIDER: "The order needs a rider before a re-trip can be asked.",
    REQUEST_PENDING: "A re-trip for this order is already asked or approved.",
    ALREADY_DECIDED: "This re-trip has already been decided.",
    ALREADY_CHECKED: "This has already been checked.",
    REASON_REQUIRED: "Write the reason.",
    BAD_RULES: "Check the values: one of them is outside what is allowed.",
    BAD_PERIOD: "Choose a period of at most 93 days.",
    BAD_REQUEST: "Something in the request is not right. Check and try again.",
    NOT_FOUND: "Not found. It may have changed: refresh and try again.",
    ORDER_NOT_FOUND: "This order is no longer yours.",
    NOT_OUT_FOR_DELIVERY: "Only for an order you have picked up.",
    FORBIDDEN: "You do not have permission to do that.",
  };
  return map[m] ?? null;
};
