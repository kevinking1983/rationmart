/**
 * Business orders (b2border build, 0151): the business form (legal name, billing address, state,
 * type of business, receiving hours), the delivery times inside the receiving hours, standing orders
 * (days, every week / every 2 weeks / monthly, a list per day, the evening-before amount and the
 * cut-off), "Order these again" into the right cart, and "No business delivery here yet".
 *
 * Fixed rules the team controls (Console > Settings > Business orders), not AI. Nothing here is kept
 * on the phone: the business details, standing orders and order lines are read from the server each
 * time and held in memory only.
 */
import type { Client } from "./client";
import { gstinValid, tidyGstin, businessProfileProblem } from "./b2b";

const raw = (client: Client) => client as unknown as {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  from: (t: string) => {
    select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => PromiseLike<{ data: unknown; error: { message: string } | null }> } };
  };
};

/** ₹1,500 (or ₹1,500.50) from paise, in Indian grouping. */
export const rupees = (paise: number): string =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

// ------------------------------------------------------------------------------------------------
// The business form
// ------------------------------------------------------------------------------------------------

/** The types of business (must fill). One choice each; "Tiffin centre, mess or canteen" is one. */
export const BUSINESS_TYPES = [
  { value: "kirana", label: "Kirana / general store" },
  { value: "restaurant", label: "Restaurant or hotel" },
  { value: "tiffin", label: "Tiffin centre, mess or canteen" },
  { value: "bakery", label: "Bakery or sweet shop" },
  { value: "tea_cafe", label: "Tea stall or cafe" },
  { value: "caterer", label: "Caterer" },
  { value: "hostel_pg", label: "Hostel or PG" },
  { value: "office_pantry", label: "Office pantry" },
  { value: "other", label: "Other" },
] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number]["value"];

export const businessTypeLabel = (v: string | null | undefined): string => BUSINESS_TYPES.find((t) => t.value === v)?.label ?? "";

/** The states and union territories with their GST state codes (the GSTIN's first two digits). */
export const GST_STATES: readonly { code: string; name: string }[] = [
  { code: "35", name: "Andaman and Nicobar Islands" },
  { code: "37", name: "Andhra Pradesh" },
  { code: "12", name: "Arunachal Pradesh" },
  { code: "18", name: "Assam" },
  { code: "10", name: "Bihar" },
  { code: "04", name: "Chandigarh" },
  { code: "22", name: "Chhattisgarh" },
  { code: "26", name: "Dadra and Nagar Haveli and Daman and Diu" },
  { code: "07", name: "Delhi" },
  { code: "30", name: "Goa" },
  { code: "24", name: "Gujarat" },
  { code: "06", name: "Haryana" },
  { code: "02", name: "Himachal Pradesh" },
  { code: "01", name: "Jammu and Kashmir" },
  { code: "20", name: "Jharkhand" },
  { code: "29", name: "Karnataka" },
  { code: "32", name: "Kerala" },
  { code: "38", name: "Ladakh" },
  { code: "31", name: "Lakshadweep" },
  { code: "23", name: "Madhya Pradesh" },
  { code: "27", name: "Maharashtra" },
  { code: "14", name: "Manipur" },
  { code: "17", name: "Meghalaya" },
  { code: "15", name: "Mizoram" },
  { code: "13", name: "Nagaland" },
  { code: "21", name: "Odisha" },
  { code: "34", name: "Puducherry" },
  { code: "03", name: "Punjab" },
  { code: "08", name: "Rajasthan" },
  { code: "11", name: "Sikkim" },
  { code: "33", name: "Tamil Nadu" },
  { code: "36", name: "Telangana" },
  { code: "16", name: "Tripura" },
  { code: "09", name: "Uttar Pradesh" },
  { code: "05", name: "Uttarakhand" },
  { code: "19", name: "West Bengal" },
  { code: "97", name: "Other territory" },
];

export const stateName = (code: string | null | undefined): string => GST_STATES.find((s) => s.code === code)?.name ?? "";

/** One time to receive deliveries, "06:00" to "09:30" (India time). */
export interface ReceivingTime {
  from: string;
  to: string;
}

/** Everything on the business form (one login per business). */
export interface BusinessDetails {
  business_name: string;
  gstin: string | null;
  legal_name: string | null;
  business_type: BusinessType | null;
  /** Billing address: the delivery address (true), or the lines below. */
  billing_same: boolean;
  billing_line: string | null;
  billing_city: string | null;
  billing_pincode: string | null;
  /** The GST state code ("36"); it matches the GSTIN's first two digits. */
  billing_state: string | null;
  /** ISO days: 1 Monday ... 7 Sunday. */
  receiving_days: number[];
  receiving_times: ReceivingTime[];
}

export const BUSINESS_DETAILS_COLUMNS =
  "business_name, gstin, legal_name, business_type, billing_same, billing_line, billing_city, billing_pincode, billing_state, receiving_days, receiving_times";

export const emptyBusinessDetails = (): BusinessDetails => ({
  business_name: "",
  gstin: "",
  legal_name: "",
  business_type: null,
  billing_same: true,
  billing_line: "",
  billing_city: "",
  billing_pincode: "",
  billing_state: null,
  receiving_days: [1, 2, 3, 4, 5, 6],
  receiving_times: [{ from: "06:00", to: "09:30" }],
});

/** Whether the saved details open the Business section (the GSTIN as today, and the must-fill type). */
export const businessDetailsComplete = (d: { gstin?: string | null; business_type?: string | null } | null | undefined): boolean =>
  !!d && gstinValid(d.gstin) && !!d.business_type;

/** Why the form cannot be saved yet (the same checks as the server), or null. */
export const businessDetailsProblem = (d: BusinessDetails): string | null => {
  const basic = businessProfileProblem(d.business_name, d.gstin ?? "");
  if (basic) return basic;
  if (!d.business_type) return "Choose your type of business.";
  if (!d.billing_state) return "Choose your state.";
  const fromGstin = tidyGstin(d.gstin ?? "").slice(0, 2);
  if (fromGstin && fromGstin !== d.billing_state) return stateMismatchText(fromGstin);
  if (!d.billing_same) {
    if (!d.billing_line || d.billing_line.trim().length < 3 || !d.billing_city?.trim()) return "Enter the billing address: shop, building and street, and the city.";
    if (!/^[1-9]\d{5}$/.test((d.billing_pincode ?? "").replace(/\D/g, ""))) return "Enter the billing address's 6-digit PIN code.";
  }
  if (!d.receiving_days.length || !d.receiving_times.length) return "Add at least one day and time to receive deliveries.";
  if (d.receiving_times.some((t) => !(t.from < t.to))) return "Each time to receive deliveries must end after it starts.";
  return null;
};

const stateMismatchText = (code: string): string => {
  const name = stateName(code);
  return name ? `This GSTIN is from ${name} (${code}). Choose ${name} as the state, or check the GSTIN.` : "The state does not match the GSTIN. Check both.";
};

/** The server's refusal as a sentence. */
export const describeBusinessDetailsError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "";
  const mismatch = m.match(/STATE_GSTIN_MISMATCH:(\d{2})/);
  if (mismatch) return stateMismatchText(mismatch[1]);
  if (/GSTIN_INVALID|business_profiles_gstin_check/.test(m)) return "That GSTIN does not look right: one of its letters or numbers may be mistyped. Check it against your GST certificate.";
  if (/GSTIN_REQUIRED/.test(m)) return "Enter your GSTIN.";
  if (/BUSINESS_NAME_REQUIRED|business_name_check/.test(m)) return "Enter your business name.";
  if (/BUSINESS_TYPE_REQUIRED/.test(m)) return "Choose your type of business.";
  if (/STATE_REQUIRED/.test(m)) return "Choose your state.";
  if (/BILLING_ADDRESS_REQUIRED/.test(m)) return "Enter the billing address: shop, building and street, the city and the PIN code.";
  if (/RECEIVING_HOURS_REQUIRED/.test(m)) return "Add at least one day and time to receive deliveries.";
  if (/BAD_TIMES/.test(m)) return "Each time to receive deliveries must end after it starts.";
  if (/UNAUTHENTICATED/.test(m)) return "Please log in again.";
  return m || "Could not save. Check your internet connection and try again.";
};

// ------------------------------------------------------------------------------------------------
// Days and times in the business's words (India time, whatever the phone's zone)
// ------------------------------------------------------------------------------------------------

export const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const DAY_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Mon to Sat", "Mon, Thu", "Every day" from ISO days. */
export const daysWords = (days: readonly number[]): string => {
  const d = [...new Set(days)].filter((x) => x >= 1 && x <= 7).sort((a, b) => a - b);
  if (d.length === 7) return "Every day";
  if (!d.length) return "";
  const run = d.length >= 3 && d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  return run ? `${DAY_SHORT[d[0] - 1]} to ${DAY_SHORT[d[d.length - 1] - 1]}` : d.map((x) => DAY_SHORT[x - 1]).join(", ");
};

/** "6:30 am", "8 am", "12 pm" from "HH:MM". */
export const clockWords = (hhmm: string): string => {
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};

/** "6:30 to 8 am"; "11 am to 1 pm" across noon. */
export const windowWords = (from: string, to: string): string => {
  const a = clockWords(from);
  const b = clockWords(to);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`;
};

/** "6 to 9:30 am, Mon to Sat" (several times joined with "and"). */
export const receivingWords = (days: readonly number[] | null | undefined, times: readonly ReceivingTime[] | null | undefined): string => {
  const t = (times ?? []).filter((x) => x.from < x.to);
  if (!t.length || !days?.length) return "";
  return `${t.map((x) => windowWords(x.from, x.to)).join(" and ")}, ${daysWords(days)}`;
};

/** Half-hour times for the receiving-hours pickers: "00:00" ... "23:30", and "23:59" to end the day. */
export const HALF_HOURS: readonly string[] = [
  ...Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`),
  "23:59",
];

/** India time parts of a moment (no daylight saving in India: +5:30 all year). */
const ist = (iso: string | Date) => {
  const d = new Date(new Date(iso).getTime() + 330 * 60_000);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), dow: (d.getUTCDay() + 6) % 7, hh: d.getUTCHours(), mm: d.getUTCMinutes() };
};
const hhmm = (p: { hh: number; mm: number }) => `${String(p.hh).padStart(2, "0")}:${String(p.mm).padStart(2, "0")}`;
/** The India date of a moment, "2026-12-07". */
export const istDate = (iso: string | Date): string => {
  const p = ist(iso);
  return `${p.y}-${String(p.mo + 1).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
};
/** A calendar date's day of the week, 1 Monday ... 7 Sunday. */
export const isoDow = (date: string): number => {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
};
export const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** "Monday, 7 Dec" from "2026-12-07". */
export const dateWords = (date: string): string => {
  const d = new Date(`${date}T00:00:00Z`);
  return `${DAY_LONG[isoDow(date) - 1]}, ${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}`;
};

/** A delivery time offered at checkout (b2b_delivery_times). */
export interface B2bDeliveryTime {
  start: string;
  end: string;
}

/** "Tomorrow, 6:30 to 8 am" / "Today, ..." / "Thursday, 10 Dec, ..." (India time). */
export const deliveryTimeWords = (t: B2bDeliveryTime, now: Date = new Date()): string => {
  const day = istDate(t.start);
  const today = istDate(now);
  const when = day === today ? "Today" : day === addDays(today, 1) ? "Tomorrow" : dateWords(day);
  return `${when}, ${windowWords(hhmm(ist(t.start)), hhmm(ist(t.end)))}`;
};

/** The delivery time an order was given, "Thursday, 10 Dec, 6:30 to 8 am", or null. */
export const orderWindowWords = (o: { deliver_from?: string | null; deliver_to?: string | null }): string | null =>
  o.deliver_from && o.deliver_to ? `${dateWords(istDate(o.deliver_from))}, ${windowWords(hhmm(ist(o.deliver_from)), hhmm(ist(o.deliver_to)))}` : null;

/**
 * The delivery windows a standing order can use: each receiving time in pieces of an hour, the rest
 * shorter than an hour joining the last piece (as the checkout offers them), plus the whole time.
 */
export const windowChoices = (times: readonly ReceivingTime[]): ReceivingTime[] => {
  const out: ReceivingTime[] = [];
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const back = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  for (const t of times) {
    const a = mins(t.from);
    const b = mins(t.to);
    if (!(a < b)) continue;
    const n = Math.max(1, Math.floor((b - a) / 60));
    for (let k = 0; k < n; k++) out.push({ from: back(a + k * 60), to: k === n - 1 ? t.to : back(a + (k + 1) * 60) });
    if (n > 1) out.push({ from: t.from, to: t.to });
  }
  return out;
};

// ------------------------------------------------------------------------------------------------
// Standing orders
// ------------------------------------------------------------------------------------------------

export type StandingFrequency = "weekly" | "fortnightly" | "monthly";
export type StandingPayment = "cod" | "prepaid";

export interface StandingLine {
  product_id: string;
  quantity: number;
}

/** A line as the standing order page shows it: today's price at the shop. */
export interface StandingListLine extends StandingLine {
  /** 0: the same list each day; 1 to 7: that day's own list. */
  day: number;
  name: string;
  unit_label: string;
  image_url: string | null;
  price: number;
  /** Still offered at the shop. */
  listed: boolean;
}

export type StandingDateState = "comes" | "changed" | "skipped" | "sent" | "problem";

export interface StandingDate {
  date: string;
  /** Changes and skips close here (the evening before, at the cut-off). */
  closes_at: string;
  state: StandingDateState;
  items: number;
  /** An estimate at today's prices (or the order's total at the cut-off, once sent); the bill once billed. */
  amount: number;
  /** standing build (0173): the bill is made (just before the order left, at the prices then). */
  billed?: boolean;
  /** This date's own list, when changed for this date only. */
  own_list: StandingLine[] | null;
  order_id: string | null;
  problem: string | null;
}

export interface StandingOrder {
  id: string;
  store_id: string;
  store_name: string;
  address_id: string;
  address_line: string;
  frequency: StandingFrequency;
  days: number[];
  month_day: number | null;
  same_list: boolean;
  window_from: string;
  window_to: string;
  payment: StandingPayment;
  starts_on: string;
  paused_until: string | null;
  status: "active" | "stopped";
  open_from: string;
  lists: StandingListLine[];
  dates: StandingDate[];
  delivered: { order_id: string; order_number: string; delivered_at: string; total: number; payment_method: string }[];
}

export interface StandingMine {
  /** "21:00": changes and skips close then, the evening before. */
  cutoff: string;
  /** "19:00": the evening message with the day's amount. */
  message_at: string;
  /** The first date a new standing order can start. */
  open_from: string;
  /** standing build (0173): false while RationMart has standing orders turned off (none made, none new). */
  standing_on?: boolean;
  standing: StandingOrder[];
}

/** What the setup form sends. lists: { "0": [...] } for the same list, or one per chosen day. */
export interface StandingInput {
  store_id: string;
  address_id: string;
  frequency: StandingFrequency;
  days: number[];
  month_day: number | null;
  same_list: boolean;
  lists: Record<string, StandingLine[]>;
  window_from: string;
  window_to: string;
  payment: StandingPayment;
  starts_on: string;
}

/** "Every Monday and Thursday" / "Every 2 weeks on Monday" / "Monthly on the 5th". */
export const standingPatternWords = (s: Pick<StandingOrder, "frequency" | "days" | "month_day">): string => {
  if (s.frequency === "monthly") {
    const n = s.month_day ?? 1;
    const suffix = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
    return `Monthly on the ${n}${suffix}`;
  }
  const names = [...s.days].sort((a, b) => a - b).map((d) => DAY_LONG[d - 1]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
  return s.frequency === "fortnightly" ? `Every 2 weeks on ${list}` : names.length === 7 ? "Every day" : `Every ${list}`;
};

/** The days a standing order comes in a pattern (for the per-day lists): the chosen weekdays, or 0 for monthly. */
export const standingListDays = (input: Pick<StandingInput, "frequency" | "days" | "same_list">): number[] =>
  input.same_list || input.frequency === "monthly" ? [0] : [...input.days].sort((a, b) => a - b);

/** The first dates the pattern comes from a date (India calendar), up to n. */
export const standingNextDates = (input: Pick<StandingInput, "frequency" | "days" | "month_day">, from: string, n = 6): string[] => {
  const out: string[] = [];
  for (let i = 0; i < 400 && out.length < n; i++) {
    const day = addDays(from, i);
    if (input.frequency === "monthly" ? Number(day.slice(8, 10)) === (input.month_day ?? 0) : input.days.includes(isoDow(day))) out.push(day);
  }
  return out;
};

/** The amount of a list at the given prices. */
export const listAmount = (lines: readonly StandingLine[], priceOf: (productId: string) => number | undefined): number =>
  lines.reduce((sum, l) => sum + (priceOf(l.product_id) ?? 0) * l.quantity, 0);

/** A date's line: "Change or skip until 9 pm on Sunday" / "Sent to the shop" etc. */
export const standingDateNote = (d: StandingDate, cutoff: string): string => {
  switch (d.state) {
    case "sent":
      // standing build (0173): the bill is made as it leaves the shop, at the prices then.
      return d.billed ? "Billed as it left the shop." : "Sent to the shop. The bill is made when it leaves, at the prices then.";
    case "problem":
      return d.problem ?? "This day could not be sent to the shop.";
    case "skipped":
      return "Skipped. Nothing comes this day.";
    default: {
      const eve = istDate(d.closes_at);
      return `Change or skip by ${clockWords(cutoff)} on ${DAY_LONG[isoDow(eve) - 1]}.`;
    }
  }
};

/** Whether a date can still be changed or skipped. */
export const standingDateOpen = (d: StandingDate, now: Date = new Date()): boolean =>
  (d.state === "comes" || d.state === "changed" || d.state === "skipped") && Date.parse(d.closes_at) > now.getTime();

export const describeStandingError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "";
  const min = m.match(/BELOW_MINIMUM:(\d+)/);
  if (min) return `Each day's order must be at least ${rupees(Number(min[1]))} at this shop. Add more items.`;
  const soon = m.match(/START_TOO_SOON:(\d{4}-\d{2}-\d{2})/);
  if (soon) return `The first order can be on ${dateWords(soon[1])} or later.`;
  if (/CHANGES_CLOSED/.test(m)) return "This day is already with the shop and can no longer be changed here.";
  if (/OUTSIDE_RECEIVING_HOURS/.test(m)) return "Choose a delivery time inside your receiving hours.";
  if (/RECEIVING_HOURS_REQUIRED/.test(m)) return "Add your receiving hours under Account › Business details first.";
  if (/BUSINESS_PROFILE_REQUIRED/.test(m)) return "Add your business details first.";
  if (/BAD_PATTERN/.test(m)) return "Choose the days (or a date in the month) the order comes.";
  if (/BAD_PAYMENT/.test(m)) return "Choose how to pay: at delivery or prepaid online.";
  if (/EMPTY_LIST/.test(m)) return "Add items to each day's list.";
  if (/INVALID_QUANTITY/.test(m)) return "Check the quantities: 1 to 500 of each item.";
  if (/PRODUCT_UNAVAILABLE/.test(m)) return "An item on the list is no longer sold at this shop. Remove it to continue.";
  if (/ADDRESS_NOT_SERVICEABLE/.test(m)) return "This shop does not deliver to that address.";
  if (/STORE_CLOSED/.test(m)) return "This shop is not taking orders right now.";
  if (/BAD_DATE/.test(m)) return "Choose a date after today.";
  if (/NOT_FOUND/.test(m)) return "This standing order was not found.";
  // standing build (0173): Settings > Standing orders is off.
  if (/STANDING_OFF/.test(m)) return "Standing orders are paused for now. You can set one up when they restart.";
  if (/UNAUTHENTICATED/.test(m)) return "Please log in again.";
  return m || "Could not save. Check your internet connection and try again.";
};

// ------------------------------------------------------------------------------------------------
// "Order these again"
// ------------------------------------------------------------------------------------------------

/** What order_again answers: the section and shop to fill, and the lines (lines the shop removed left out). */
export interface OrderAgain {
  section: "ten_min" | "two_day" | "b2b";
  store_id: string;
  store_kind: string;
  store_name: string;
  lines: StandingLine[];
}

// ------------------------------------------------------------------------------------------------
// The calls
// ------------------------------------------------------------------------------------------------

const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await raw(client).rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
};

export const createB2bOrdersApi = (client: Client) => ({
  /** The caller's business details, or null before the first save. */
  businessDetails: async (userId: string): Promise<BusinessDetails | null> => {
    const { data, error } = await raw(client).from("business_profiles").select(BUSINESS_DETAILS_COLUMNS).eq("user_id", userId).maybeSingle();
    if (error) throw new Error(error.message);
    return (data as BusinessDetails | null) ?? null;
  },

  saveBusinessDetails: (d: BusinessDetails): Promise<BusinessDetails> =>
    call<BusinessDetails>(client, "save_business_details", {
      p: {
        ...d,
        gstin: d.gstin ? tidyGstin(d.gstin) : null,
        billing_pincode: d.billing_pincode ? d.billing_pincode.replace(/\D/g, "") : null,
      },
    }),

  /** Checkout: the delivery times inside the receiving hours (empty without them). */
  deliveryTimes: (storeId: string): Promise<B2bDeliveryTime[]> => call<B2bDeliveryTime[]>(client, "b2b_delivery_times", { p_store_id: storeId }),

  /** Before the login: whether any wholesale shop delivers to the point. */
  deliversHere: (lat: number, lng: number): Promise<boolean> => call<boolean>(client, "b2b_delivers_here", { p_lat: lat, p_lng: lng }),

  /** "Order these again": the section, shop and lines of one of the caller's orders (null when not theirs). */
  orderAgain: (orderId: string): Promise<OrderAgain | null> => call<OrderAgain | null>(client, "order_again", { p_order_id: orderId }),

  standingMine: (): Promise<StandingMine> => call<StandingMine>(client, "b2b_standing_mine"),
  standingSave: (id: string | null, input: StandingInput): Promise<StandingOrder> => call<StandingOrder>(client, "b2b_standing_save", { p_id: id, p: input }),
  /** Change one date's list: this date only, or (forGood) the list for that day of the week from now on. */
  standingChangeDay: (id: string, date: string, items: StandingLine[], forGood: boolean): Promise<StandingOrder> =>
    call<StandingOrder>(client, "b2b_standing_change_day", { p_id: id, p_date: date, p_items: items, p_for_good: forGood }),
  standingSkip: (id: string, date: string, skip: boolean): Promise<StandingOrder> => call<StandingOrder>(client, "b2b_standing_skip", { p_id: id, p_date: date, p_skip: skip }),
  /** Pause until a date (nothing comes before it; it starts again by itself), or null to resume now. */
  standingPause: (id: string, until: string | null): Promise<StandingOrder> => call<StandingOrder>(client, "b2b_standing_pause", { p_id: id, p_until: until }),
  standingStop: (id: string): Promise<StandingOrder> => call<StandingOrder>(client, "b2b_standing_stop", { p_id: id }),
  /** Console › Settings › Business orders (admins): the evening message, the cut-off, the notice and how far ahead. */
  adminSettings: (): Promise<B2bOrderSettings> => call<B2bOrderSettings>(client, "admin_b2b_settings", {}),
  adminSetSettings: (p: Partial<Pick<B2bOrderSettings, "message_at" | "cutoff" | "lead_minutes" | "days_ahead" | "rider_before_min">>): Promise<B2bOrderSettings> =>
    call<B2bOrderSettings>(client, "admin_set_b2b_settings", { p }),
});

/** Console › Settings › Business orders (b2border build, 0151). Times are India time, "HH:MM". */
export interface B2bOrderSettings {
  /** "19:00": the evening message with the day's amount. */
  message_at: string;
  /** "21:00": changes and skips close; the order is made. */
  cutoff: string;
  /** The notice a delivery time needs at checkout, in minutes. */
  lead_minutes: number;
  /** How many days ahead checkout offers delivery times. */
  days_ahead: number;
  /**
   * b2bfix (0162): at a shop whose riders are given automatically, a business order with a delivery time looks
   * for its rider from this many minutes before that time (0 to 720).
   */
  rider_before_min: number;
  updated_at: string | null;
  updated_by_name: string | null;
  /** Standing orders running now. */
  active: number;
}
export type B2bOrdersApi = ReturnType<typeof createB2bOrdersApi>;

/** The checkout's "Cancelling and refunds" note on Business orders. */
export const B2B_CANCEL_NOTE =
  "Your order goes to the shop as soon as you send it, so it can't be cancelled. If the shop doesn't accept it in time, you can cancel it on the order page for a full refund. Something missing or damaged? Use Get help on the order. Money back goes to how you paid, or to your wallet if you chose that.";

/** Buy again on Business: its own line, from Business orders only. */
export const B2B_BUY_AGAIN_TITLE = "Kitchen basics, a tap away.";

/** The standing order setup's promise, with the cut-off from the settings. */
export const standingPromise = (cutoff: string): string =>
  `It comes every week unless you skip it. The evening before, we send the day's estimate: change or skip it by ${clockWords(cutoff)}. Pause or stop any time from the standing order page.`;

// standing build (0173): billed just before dispatch, at the prices then; amounts before that are estimates.
export const STANDING_PRICES_NOTE = "Amounts are estimates at today's prices. The bill is made just before the order leaves the shop, at the prices then.";

/**
 * standing build (0173): a prepaid standing order's bill, made as it left the shop, can be paid online while the
 * order is on its way (or at the door). Paid online, the order's payment turns to the online one.
 */
export const standingBillPayable = (o: { standing_prepaid?: boolean | null; standing_billed_at?: string | null; payment_method: string; status: string }): boolean =>
  !!o.standing_prepaid && !!o.standing_billed_at && o.payment_method === "cod" && (o.status === "picked_up" || o.status === "out_for_delivery");

/** standing build (0173): the order page's line over Pay now. */
export const STANDING_BILL_PAY_TEXT = "The bill was made as your standing order left the shop. Pay online now, or at the door (cash or UPI).";

/** standing build (0173): shown while standing orders are turned off (Settings > Standing orders). */
export const STANDING_OFF_NOTE = "Standing orders are paused for now. Nothing new goes to the shop; an order already sent still comes. We'll message you when they restart.";

/** standing build (0173): a date's amount words, "About ₹1,842 (estimate)" until the bill, then "₹1,860 (bill)". */
export const standingAmountWords = (amount: number | null | undefined, billed: boolean | null | undefined): string =>
  amount == null ? "" : billed ? `${rupees(amount)} (bill)` : `About ${rupees(amount)} (estimate)`;

/** The not-here-yet texts (before the login and GSTIN gate). */
export const notHereYetText = (area: string | null | undefined): string =>
  `No wholesale shop delivers to ${area?.trim() || "this place"} yet. Tell us and we'll message you when one does.`;
export const businessJoinedText = (area: string | null | undefined): string =>
  `You're on the list for business delivery in ${area?.trim() || "this area"}. We'll send one message when a wholesale shop delivers there.`;

/**
 * Account › Notifications: the Business messages switch (leftovers build, 0185: the Business reminders, b2b_ topics).
 * The standing order's evening estimate and the Business orders' updates always come (the business's own orders).
 */
export const BUSINESS_MESSAGES_LINE =
  "Reminders for your business: new stock at your shop, season and festival orders. Your standing order's estimate the evening before and your Business orders' updates always come: they are your own orders.";
