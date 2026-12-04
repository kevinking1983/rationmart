// Morning deliveries (0144, morning build; review point 10, decided 2 Dec 2026): milk, curd, bread,
// eggs and paneer at the door 5:30 to 7:00 am from the dark store, left in a bag with the rider's
// photo. Booked and paid upfront (Cashfree, through morning-pay), changed by 9 pm the night before.
// Fixed rules the team sets in Settings and Pricing and margins; nothing here is AI.
import type { Client } from "./client";
import { errorMessage } from "./errors";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** ISO days of the week: 1 Monday ... 7 Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const WEEKDAY_SHORT: Record<Weekday, string> = { 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun" };
export const ALL_WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 7];

/** The week patterns to choose (any days may also be picked one by one). */
export const MORNING_PATTERNS: { key: string; label: string; days: Weekday[] }[] = [
  { key: "every", label: "Every day", days: [1, 2, 3, 4, 5, 6, 7] },
  { key: "weekdays", label: "Weekdays", days: [1, 2, 3, 4, 5] },
  { key: "mwf", label: "Mon Wed Fri", days: [1, 3, 5] },
  { key: "weekends", label: "Weekends", days: [6, 7] },
];

/** "Weekdays", "Mon Wed Fri" or the days themselves ("Tue, Thu"). */
export const patternLabel = (days: readonly number[]): string => {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  const named = MORNING_PATTERNS.find((p) => p.days.length === sorted.length && p.days.every((d, i) => d === sorted[i]));
  return named ? named.label : sorted.map((d) => WEEKDAY_SHORT[d as Weekday]).join(", ");
};

/**
 * The months a booking's calendar shows ("2026-12", "2027-01", ...): from the first day that can be
 * booked to the booking's last morning. console build (b2): the apps stopped after 4 months, so a long
 * booking's later mornings (and the days moved to the end) were not on the calendar. At most
 * MORNING_MONTHS_MAX months, a guard against a wrong date only.
 */
export const MORNING_MONTHS_MAX = 24;
export const morningMonths = (days: readonly { on_date: string }[], openFrom: string): string[] => {
  const all = [openFrom, ...days.map((d) => d.on_date)].filter(Boolean).sort();
  if (!all.length) return [];
  const out: string[] = [];
  const d = new Date(`${all[0].slice(0, 7)}-01T00:00:00Z`);
  const last = all[all.length - 1].slice(0, 7);
  while (d.toISOString().slice(0, 7) <= last && out.length < MORNING_MONTHS_MAX) {
    out.push(d.toISOString().slice(0, 7));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
};

export interface MorningItem {
  product_id: string;
  name: string;
  unit_label: string;
  image_url: string | null;
  price: number;
  mrp: number;
}

export interface MorningOffer {
  address: { id: string; label: string; line1: string; line2: string | null; pincode: string } | null;
  /** Null: no store brings morning deliveries to this address. */
  store: { id: string; name: string } | null;
  window_from: string;
  window_to: string;
  cutoff: string;
  first_booking: boolean;
  /** First booking: 1, 3 and 7; then only "10 or more". */
  choices: number[];
  min_custom: number;
  max: number;
  /** The first morning that can still be booked or changed (YYYY-MM-DD, India). */
  open_from: string;
  /** Free delivery when each morning is at least this (paise). */
  break_even: number | null;
  free_from_deliveries: number | null;
  items: MorningItem[];
}

export interface MorningLine {
  product_id: string;
  quantity: number;
}

export interface MorningQuote {
  first_booking: boolean;
  deliveries: number;
  pattern: Weekday[];
  dates: string[];
  each_morning: number;
  fee_per_morning: number;
  free_reason: "value" | "loyalty" | null;
  items_total: number;
  fees_total: number;
  total: number;
  break_even: number;
  free_from_deliveries: number;
}

export type MorningDayStatus = "planned" | "skipped" | "made" | "delivered" | "not_reached";
export interface MorningDay {
  id: string;
  on_date: string;
  kind: "pattern" | "extra";
  status: MorningDayStatus;
  moved_from: string | null;
  fee: number;
  order_id: string | null;
  order_number: string | null;
  delivered_at: string | null;
  photo_path: string | null;
  photo_at: string | null;
  rider: string | null;
  changeable: boolean;
  closes_at: string;
  value: number;
  items: { product_id: string; name: string; quantity: number }[];
  refunds: { amount: number; destination: string; at: string; items: string | null }[];
}

export interface MorningBooking {
  id: string;
  booking_number: string;
  status: "pending_payment" | "active" | "ended" | "expired";
  store_id: string;
  store: string;
  address: { line1: string; line2: string | null; recipient_name: string | null };
  pattern: Weekday[];
  deliveries: number;
  first_booking: boolean;
  each_morning: number;
  fee_per_morning: number;
  free_reason: "value" | "loyalty" | null;
  total: number;
  paid_at: string | null;
  created_at: string;
  open_from: string;
  items: { product_id: string; name: string; unit_label: string; image_url: string | null; unit_price: number; quantity: number }[];
  days: MorningDay[];
  payments: { id: string; kind: MorningPaymentKind; amount: number; status: string; paid_at: string | null; method: string | null; note: string | null }[];
  done: number;
  to_come: number;
  last_date: string | null;
}

export interface MyMornings {
  open_from: string;
  cutoff: string;
  window_from: string;
  window_to: string;
  first_booking: boolean;
  bookings: MorningBooking[];
}

export type MorningPaymentKind = "booking" | "increase" | "extra_day" | "extra_items";

/** A payment to make (a booking, or a paid change). */
export interface MorningToPay {
  payment_id: string;
  amount: number;
  kind?: MorningPaymentKind;
  fee?: number;
  days?: number;
  booking_id?: string;
  booking_number?: string;
  dates?: string[];
}

/** The checkout (morning-pay), in the same shape as an order's Cashfree checkout. */
export interface MorningCheckout {
  payment_id: string;
  amount: number;
  status: "created" | "captured" | "expired";
  checkout: {
    provider: "cashfree";
    cf_order_id: string;
    payment_session_id: string;
    mode: "sandbox" | "production";
    hosted_url: string | null;
    amount: number;
    order_number: string;
  } | null;
}

const invoke = async <T>(client: Client, body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await client.functions.invoke<T>("morning-pay", { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const payload = (await ctx.json().catch(() => null)) as { error?: string } | null;
      if (payload?.error) throw new Error(payload.error);
    }
    throw new Error(error.message);
  }
  return data as T;
};

// ---- The Console --------------------------------------------------------------------------------

export interface MorningBookingRow {
  id: string;
  booking_number: string;
  status: MorningBooking["status"];
  store_id: string;
  store: string;
  customer: string | null;
  /** Admins only. */
  user_id: string | null;
  phone: string | null;
  area: string | null;
  pattern: Weekday[];
  deliveries: number;
  done: number;
  all: number;
  next: string | null;
  next_skipped: boolean;
  last: string | null;
  each_morning: number;
  fee_per_morning: number;
  free_reason: "value" | "loyalty" | null;
  paid: number;
  created_at: string;
}

export interface MorningView {
  today: string;
  tomorrow: string;
  admin: boolean;
  settings: { window_from: string; window_to: string; cutoff: string; make_at: string };
  stores: { id: string; name: string; code: string; on: boolean }[];
  stats: { active: number; doors_tomorrow: number; skipped_tomorrow: number; to_deliver: number; ending_soon: number; refunds_7d: number; refunds_7d_amount: number };
  bookings: MorningBookingRow[];
  per_store: { store_id: string; store: string; active: number; doors_tomorrow: number; rounds_tomorrow: number; riders_tomorrow: number; break_even: number; break_even_source: "costs" | "override" | "estimate" }[];
  items: { product_id: string; name: string; unit_label: string; price: number; active: boolean; bookings: number }[];
}

export interface MorningSettings {
  window_from: string;
  window_to: string;
  cutoff: string;
  make_at: string;
  store_ids: string[];
  end_message_on: boolean;
  doors_per_round: number;
  unknown_cost_margin_pct: number;
  updated_at: string;
  updated_by_name: string | null;
  stores: { id: string; name: string; code: string; on: boolean }[];
  items: number;
}

export interface MorningPickDoor {
  seq: number;
  bag: string;
  order_id: string;
  order_number: string;
  status: string;
  day_status: MorningDayStatus;
  for: string;
  door: string;
  booking_number: string;
  photo: boolean;
  items: { order_item_id: string; name: string; quantity: number; refunded: number }[];
}

export interface MorningPickList {
  day: string;
  store_id: string;
  store: string;
  made: boolean;
  make_at: string;
  cutoff: string;
  window_from: string;
  stores: { id: string; name: string }[];
  totals: { product_id: string; name: string; unit_label: string; to_pack: number; in_stock: number; short: number }[];
  doors: number;
  rounds: { round: number; riders: string[]; doors: MorningPickDoor[] }[];
}

// ---- The delivery app ---------------------------------------------------------------------------

export interface MorningRound {
  store_id: string;
  store: string;
  store_lat: number;
  store_lng: number;
  day: string;
  round: number;
  doors: number;
  done: number;
  mine: number;
  free: number;
  taken_by: string | null;
  started: boolean;
}

export interface MorningDoor {
  order_id: string;
  order_number: string;
  status: string;
  day: string;
  store_id: string;
  round: number;
  seq: number;
  bag: string;
  day_status: MorningDayStatus;
  photo_at: string | null;
  for: string;
  address: { line1: string; line2: string | null; landmark: string | null; pincode: string | null; lat: number | null; lng: number | null };
  items: string;
}

export interface RiderMornings {
  today: string;
  window_from: string;
  window_to: string;
  rounds: MorningRound[];
  doors: MorningDoor[];
}

/** The private bucket of door photos (paths "<order id>/<name>.jpg"). */
export const DOOR_PHOTO_BUCKET = "door-photos";

export const createMorningApi = (client: Client) => ({
  customer: {
    offer: (addressId?: string | null): Promise<MorningOffer> => call(client, "morning_offer", { p_address_id: addressId ?? null }),
    quote: (addressId: string, items: MorningLine[], deliveries: number, pattern: number[], starts?: string | null): Promise<MorningQuote> =>
      call(client, "morning_quote", { p_address_id: addressId, p_items: items, p_deliveries: deliveries, p_pattern: pattern, p_starts: starts ?? null }),
    book: (addressId: string, items: MorningLine[], deliveries: number, pattern: number[], starts: string | null, expectedTotal: number): Promise<MorningToPay> =>
      call(client, "morning_book", { p_address_id: addressId, p_items: items, p_deliveries: deliveries, p_pattern: pattern, p_starts: starts, p_expected_total: expectedTotal }),
    mine: (): Promise<MyMornings> => call(client, "morning_my_bookings"),
    skip: (dayId: string): Promise<{ moved_to: string }> => call(client, "morning_skip", { p_day_id: dayId }),
    switchPattern: (bookingId: string, pattern: number[]): Promise<{ dates: string[] }> => call(client, "morning_switch_pattern", { p_booking_id: bookingId, p_pattern: pattern }),
    /** More of an item on every open morning (paid now); never less (skip a day instead). */
    increase: (bookingId: string, productId: string, quantity: number): Promise<MorningToPay> =>
      call(client, "morning_change", { p_booking_id: bookingId, p_kind: "increase", p_details: { product_id: productId, quantity } }),
    extraDay: (bookingId: string, onDate: string): Promise<MorningToPay> =>
      call(client, "morning_change", { p_booking_id: bookingId, p_kind: "extra_day", p_details: { on_date: onDate } }),
    extraItems: (bookingId: string, dayId: string, items: MorningLine[]): Promise<MorningToPay> =>
      call(client, "morning_change", { p_booking_id: bookingId, p_kind: "extra_items", p_details: { day_id: dayId, items } }),
    /** Opens (or reopens) the Cashfree checkout for a payment. */
    pay: (paymentId: string, method?: "upi" | "card" | "netbanking" | null): Promise<MorningCheckout> => invoke(client, { payment_id: paymentId, action: "start", ...(method ? { method } : {}) }),
    /** After the checkout closes: whether the money came. */
    check: (paymentId: string): Promise<{ payment_id: string; status: MorningCheckout["status"]; payment: "paid" | "pending" | "failed" | "none" }> =>
      invoke(client, { payment_id: paymentId, action: "check" }),
    /** A short-lived link to the rider's photo at the door (the customer's own orders). */
    photoUrl: async (path: string): Promise<string | null> => {
      const { data, error } = await client.storage.from(DOOR_PHOTO_BUCKET).createSignedUrl(path, 600);
      return error ? null : data.signedUrl;
    },
  },
  admin: {
    view: (storeId?: string | null): Promise<MorningView> => call(client, "admin_morning_view", { p_store_id: storeId ?? null }),
    settings: (): Promise<MorningSettings> => call(client, "admin_morning_settings"),
    setSettings: (patch: Partial<Pick<MorningSettings, "window_from" | "window_to" | "cutoff" | "make_at" | "store_ids" | "end_message_on" | "doors_per_round" | "unknown_cost_margin_pct">>): Promise<MorningSettings> =>
      call(client, "admin_set_morning_settings", { p_settings: patch }),
    setItem: (productId: string, on: boolean): Promise<void> => call(client, "admin_morning_set_item", { p_product_id: productId, p_on: on }),
  },
  staff: {
    pickList: (day: string, storeId: string): Promise<MorningPickList> => call(client, "staff_morning_pick_list", { p_day: day, p_store_id: storeId }),
    /** A missing item when the bags are packed (rv-money 0145): the line comes down and the difference goes back to how the customer paid. */
    missing: (orderItemId: string, quantity: number): Promise<{ order_item_id: string; quantity: number; amount: number; total: number }> =>
      call(client, "staff_morning_missing", { p_order_item_id: orderItemId, p_quantity: quantity }),
  },
  rider: {
    rounds: (): Promise<RiderMornings> => call(client, "rider_morning_rounds"),
    take: (storeId: string, day: string, round: number): Promise<number> => call(client, "rider_take_morning_round", { p_store_id: storeId, p_day: day, p_round: round }),
    start: (storeId: string, day: string, round: number): Promise<number> => call(client, "rider_start_morning_round", { p_store_id: storeId, p_day: day, p_round: round }),
    /** A signed upload link for the door's photo (the website's photo page uploads to it). */
    photoUpload: async (orderId: string): Promise<{ path: string; token: string }> => {
      const path = `${orderId}/${Date.now().toString(36)}.jpg`;
      const { data, error } = await client.storage.from(DOOR_PHOTO_BUCKET).createSignedUploadUrl(path);
      if (error || !data) throw new Error("PHOTO_UPLOAD_UNAVAILABLE");
      return { path: data.path ?? path, token: data.token };
    },
    door: (orderId: string, photoPath: string): Promise<{ delivered: boolean; distance_m: number | null }> =>
      call(client, "rider_morning_door", { p_order_id: orderId, p_photo_path: photoPath }),
    cantReach: (orderId: string, note?: string): Promise<{ ticket_id: string; ticket_number: string }> =>
      call(client, "rider_morning_cant_reach", { p_order_id: orderId, p_note: note || undefined }),
  },
});

// ---- Plain helpers (the screens and the tests) --------------------------------------------------

/** "Free delivery if each morning is ₹120 or more, or if you book 30 or more deliveries." */
export const freeDeliveryLine = (breakEven: number | null, freeFrom: number | null): string | null =>
  breakEven == null ? null : `Free delivery if each morning is ₹${Math.ceil(breakEven / 100)} or more${freeFrom ? `, or if you book ${freeFrom} or more deliveries` : ""}.`;

/** The line under the items as they add: free, or how much more each morning for free delivery. */
export const feeNudge = (eachMorning: number, breakEven: number | null, deliveries: number, freeFrom: number | null): { free: boolean; text: string } | null => {
  if (breakEven == null) return null;
  if (freeFrom != null && deliveries >= freeFrom) return { free: true, text: `Free delivery: ${deliveries} deliveries` };
  if (eachMorning >= breakEven) return { free: true, text: `Free delivery: each morning is ₹${formatRupees(eachMorning)}` };
  return { free: false, text: `Add ₹${formatRupees(breakEven - eachMorning)} more each morning for free delivery` };
};

const formatRupees = (paise: number): string => {
  const r = paise / 100;
  return Number.isInteger(r) ? r.toLocaleString("en-IN") : r.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/** The deliveries a customer may book: the first time 1, 3, 7 or 10+; then 10+; at most 60. */
export const deliveriesAllowed = (n: number, firstBooking: boolean): boolean =>
  Number.isInteger(n) && n >= 1 && n <= 60 && (firstBooking ? n === 1 || n === 3 || n === 7 || n >= 10 : n >= 10);

/** The next `count` dates (YYYY-MM-DD) from `from` on the pattern's days (as the database works them out). */
export const patternDates = (pattern: readonly number[], from: string, count: number, skip: readonly string[] = []): string[] => {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  for (let i = 0; out.length < count && i < 500; i++) {
    const iso = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
    if (pattern.includes(dow) && !skip.includes(iso)) out.push(iso);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
};

/** "Fri 4 Dec" for a YYYY-MM-DD date. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const morningDate = (iso: string): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${WEEKDAY_SHORT[(d.getUTCDay() === 0 ? 7 : d.getUTCDay()) as Weekday]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

/** "5:30 am" for "05:30". */
export const morningClockText = (hhmm: string): string => {
  const [h, m] = hhmm.split(":").map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};

/** "Toned milk × 2, curd, eggs" */
export const itemsLine = (items: readonly { name: string; quantity: number }[]): string =>
  items.map((i) => (i.quantity > 1 ? `${i.name} × ${i.quantity}` : i.name)).join(", ");

export const MORNING_DAY_LABEL: Record<MorningDayStatus, string> = {
  planned: "Coming",
  skipped: "Skipped",
  made: "Being packed",
  delivered: "Delivered",
  not_reached: "Could not reach the door",
};

export const MORNING_BOOKING_LABEL: Record<MorningBooking["status"], string> = {
  pending_payment: "Waiting for payment",
  active: "Active",
  ended: "Finished",
  expired: "Not paid",
};

/** Messages for the morning-deliveries refusals (null: not one of them). */
export const describeMorningError = (e: unknown): string | null => {
  const m = errorMessage(e);
  if (m.startsWith("PRICE_CHANGED:")) return `The total changed to ₹${formatRupees(Number(m.split(":")[1]) || 0)}. Check it and pay again.`;
  const map: Record<string, string> = {
    MORNING_NOT_HERE: "Morning deliveries do not come to this address yet.",
    BAD_DELIVERIES: "Choose 1, 3 or 7 days, or 10 or more (up to 60). From your second booking: 10 or more.",
    BAD_PATTERN: "Choose at least one day of the week.",
    MORNING_CLOSED: "Changes for that morning closed at 9 pm the night before.",
    NOT_CHANGEABLE: "That morning can no longer be changed.",
    NOT_A_MORNING_ITEM: "That item is not on the morning list any more.",
    INVALID_QUANTITY: "Choose between 1 and 20 of an item.",
    NOTHING_LEFT: "There are no mornings left to change.",
    BAD_DAY: "That day already has a delivery. Pick another day.",
    EMPTY_CART: "Add at least one item.",
    PAYMENT_EXPIRED: "This payment is no longer open. Start again.",
    PAYMENT_IN_PROGRESS: "Your last payment is still going through. Please wait a minute and try again.",
    PAYMENT_UNAVAILABLE: "Online payment is not available right now. Please try again later.",
    ADDRESS_NOT_FOUND: "Choose one of your saved addresses.",
    ORDERING_PAUSED: "Ordering is paused right now. Please try again later.",
    BAD_SETTINGS: "Check the times: the window must end before the cut-off, and the orders are made at or after the cut-off.",
    ITEM_ALREADY_REFUNDED: "That item has already been refunded for this morning.",
    PHOTO_REQUIRED: "Take the photo of the bag at the door first.",
    PHOTO_UPLOAD_UNAVAILABLE: "The photo cannot be saved right now. Check the connection and try again.",
    NOT_TODAY: "A round starts on its own morning.",
    ORDER_ALREADY_TAKEN: "Another rider has taken this round.",
    INVALID_TRANSITION: "This door has moved on. Refresh and try again.",
    NOT_FOUND: "Not found. It may have changed: refresh and try again.",
    FORBIDDEN: "You do not have permission to do that.",
    UNAUTHENTICATED: "Log in first.",
  };
  return map[m] ?? null;
};
