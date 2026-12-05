/**
 * The waitlist without a login (waitlist build, 0139; owner's decision of 30 Nov 2026, option B).
 *
 * "Join the list" on the website and in the app: name, an Indian mobile number and an area; no login
 * and no SMS. The waitlist-join function takes it (the website passes the "are you human?" check
 * there); the database keeps each number once per area and applies the daily limits (Console >
 * Main > Area waitlist). Logged-in customers keep the existing "Tell me when you deliver here" (browse.ts,
 * areaWaitlist).
 *
 * waitlist build (0175, review point 132): the app asks for the spot on the map (required) and, when the
 * person allows notifications, sends the phone's notification token. When a store opens, every app sign-up
 * inside its area is told once, automatically: an app notification and an SMS (the SMS once its DLT template
 * ID is in Settings; skipped and logged without it). The website's list stays minimal (its spot is optional)
 * and sends nothing: no SMS cost. The business list is still queued by hand per area.
 *
 * Fixed rules the team controls, not AI.
 */
import type { Client } from "./client";
import { HUMAN_CHECK_FAILED, isHumanCheckError } from "./humanCheck";

/** The 10 digits of an Indian mobile (6 to 9 first), from what was typed (+91, 0 and spaces allowed), or null. */
export const waitlistPhone = (raw: string): string | null => {
  const d = raw.replace(/\D/g, "");
  const ten = d.length === 12 && d.startsWith("91") ? d.slice(2) : d.length === 11 && d.startsWith("0") ? d.slice(1) : d;
  return /^[6-9]\d{9}$/.test(ten) ? ten : null;
};

export interface OpenWaitlistForm {
  name: string;
  phone: string;
  area: string;
  /** The place the visitor chose, when they did (for the map of where to open next). */
  lat?: number | null;
  lng?: number | null;
  pincode?: string | null;
  /** The tick: one "We're now open" message. */
  consent: boolean;
  /** b2border (0151): the Business section's "No business delivery here yet": the area's business list. */
  business?: boolean;
  /** Optional on the business list. */
  business_name?: string | null;
  business_type?: string | null;
  /** waitlist build (0175): the app's notification token (only when notifications are allowed). */
  push_token?: string | null;
}

export type OpenWaitlistResult = "joined" | "already";

/** A refusal: code is the database's or the function's (INVALID_PHONE, DAILY_LIMIT, captcha_failed...); OFFLINE when no answer came. */
export class OpenWaitlistError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

/**
 * Joins. from: "web" (with the human-check token while the check is on) or "app"; device: the
 * browser's or the install's own id (waitlistDeviceId on each side). Throws OpenWaitlistError.
 */
export const joinOpenWaitlist = async (
  client: Client,
  form: OpenWaitlistForm,
  opts: { from: "web" | "app"; device: string; token?: string | null },
): Promise<OpenWaitlistResult> => {
  const { data, error } = await client.functions.invoke<{ status?: string }>("waitlist-join", {
    body: {
      name: form.name.trim(),
      phone: form.phone,
      area: form.area.trim(),
      lat: form.lat ?? null,
      lng: form.lng ?? null,
      pincode: form.pincode ?? null,
      consent: form.consent,
      from: opts.from,
      device: opts.device,
      ...(form.business ? { business: true, business_name: form.business_name?.trim() || null, business_type: form.business_type || null } : {}),
      ...(opts.token ? { token: opts.token } : {}),
      // waitlist build (0175): the app's notification token for the one "We're now open".
      ...(opts.from === "app" && form.push_token ? { push_token: form.push_token } : {}),
    },
  });
  if (!error) {
    if (data?.status === "joined" || data?.status === "already") return data.status;
    throw new OpenWaitlistError("INTERNAL");
  }
  // An answer from the function carries the refusal in its body; no answer is a lost connection.
  const response = (error as { context?: unknown }).context;
  if (response instanceof Response) {
    const body = (await response.json().catch(() => null)) as { error?: string; code?: string | null } | null;
    throw new OpenWaitlistError(body?.code || body?.error || "INTERNAL");
  }
  throw new OpenWaitlistError("OFFLINE");
};

const MESSAGES: Record<string, string> = {
  CONSENT_REQUIRED: "Tick the box to say we may message you once.",
  NAME_REQUIRED: "Enter your name.",
  INVALID_PHONE: "Enter a 10-digit Indian mobile number.",
  AREA_REQUIRED: "Choose or type your area.",
  // waitlist build (0175): the app's sign-ups need their spot on the map.
  SPOT_REQUIRED: "Choose your spot on the map first, so we can tell you when a store opens near it.",
  ALREADY_SERVED: "Good news: we deliver here now.",
  DAILY_LIMIT: "This phone or computer has added enough numbers for today. Please try again tomorrow.",
  OFFLINE: "Could not reach us. Check your internet connection and try again.",
};

/** The visitor's words for a refusal. */
export const describeOpenWaitlistError = (e: unknown): string => {
  const code = e instanceof OpenWaitlistError ? e.code : "";
  if (code === "captcha_failed" || isHumanCheckError(e)) return HUMAN_CHECK_FAILED;
  return MESSAGES[code] ?? "Something went wrong. Please try again in a moment.";
};

/** What the form says once it is done (messages the visitor waits for: say exactly what happened). */
export const openWaitlistDone = (result: OpenWaitlistResult, area: string): string =>
  result === "already" ? `You're already on the list for ${area.trim()}.` : `You're on the list for ${area.trim()}. We'll send you one message when we open there.`;

/**
 * waitlist build (0175, point 132): the website's list sends nothing (the owner: the website stays minimal, no
 * SMS cost); it helps choose where to open next. Its words say so; the app's list is the one that tells.
 */
export const openWaitlistDoneWeb = (result: OpenWaitlistResult, area: string): string =>
  result === "already"
    ? `You're already on the list for ${area.trim()}.`
    : `You're on the list for ${area.trim()}. To be told when we open near you, join the list in the RationMart app.`;
export const OPEN_WAITLIST_CONSENT_WEB = "Count me in when RationMart chooses where to open next.";
export const OPEN_WAITLIST_PRIVACY_WEB =
  "We use your name and number only to plan where to open next; the website list sends no messages. We delete them if you ask, or after 12 months.";
/** The line above the website's form, where "we'll tell you" would not be true. */
export const OPEN_WAITLIST_WEB_NOTE = "To be told when we open near you, join the list in the RationMart app.";
/** The app's line before a spot is chosen. */
export const OPEN_WAITLIST_SPOT_FIRST = "Choose your spot on the map first. When a store opens near it, we'll tell you once.";

/** The tick, and the short privacy line under the form (the privacy notice says the same). */
export const OPEN_WAITLIST_CONSENT = "Send me one message when RationMart opens in my area.";
export const OPEN_WAITLIST_PRIVACY =
  "We use your name and number only for that one message. We delete them if you ask, or once we have told you we're open.";

/** "Another area" in the area choice. */
export const OPEN_WAITLIST_OTHER_AREA = "Another area";

/** The planned area that the chosen place's name mentions ("Kondapur, Hyderabad" → "Kondapur"), or null. */
export const matchPlannedArea = (planned: string[], place: string | null | undefined): string | null => {
  const p = (place ?? "").toLowerCase();
  return p ? (planned.find((a) => a.trim() && p.includes(a.trim().toLowerCase())) ?? null) : null;
};

// ---------------------------------------------------------------------------------------------
// The Console (admins): Main > Area waitlist (the list per area and the daily limits)
// ---------------------------------------------------------------------------------------------
export interface OpenWaitlistArea {
  area: string;
  total: number;
  /** Not yet queued. */
  waiting: number;
  /** "We're now open" queued, waiting for SMS (Stage 2). */
  queued: number;
  sent: number;
  /** One of Opening soon's planned areas. */
  planned: boolean;
  /** b2border (0151): the area's business list (each area once per list). */
  business?: boolean;
  last_at: string | null;
  /** waitlist build (0175): sign-ups without a spot on the map (never told), and those from the website (never told). */
  no_spot?: number;
  website?: number;
}

export interface OpenWaitlistSignup {
  id: string;
  name: string;
  /** 91 and the 10 digits. */
  phone: string;
  area: string;
  pincode: string | null;
  lat: number | null;
  lng: number | null;
  source: "web" | "app";
  created_at: string;
  open_message: "queued" | "sent" | null;
  open_queued_at: string | null;
  open_sent_at: string | null;
  /** b2border (0151): on the business list, with the business name and type when given. */
  business?: boolean;
  business_name?: string | null;
  business_type?: string | null;
  /** waitlist build (0175): whether the app gave a notification token (the token itself never leaves the database). */
  app_token?: boolean;
  /** The app notification: sending, sent, not_reached, no_app (no token); null while waiting. */
  push_state?: "sending" | "sent" | "not_reached" | "no_app" | null;
  /** The SMS part was skipped: no DLT template ID or sender ID when the store opened. */
  sms_skipped?: boolean;
  /** The store whose opening told this sign-up. */
  store_name?: string | null;
}

/** waitlist build (0175): one "We're now open" send or skip (numbers as their last 4 digits). */
export interface OpenWaitlistSend {
  at: string;
  list: "household" | "business";
  channel: "app" | "sms";
  result: string;
  phone_end: string | null;
  signups: number;
  store_name: string | null;
}

export interface OpenWaitlistView {
  per_device_day: number;
  per_network_day: number;
  months: number;
  areas: OpenWaitlistArea[];
  signups: OpenWaitlistSignup[];
  today: { joined: number; already: number; limited: number };
  log: { at: string; action: "queued" | "removed" | "deleted" | "told"; area: string | null; phone_end: string | null; count: number; admin_name: string | null }[];
  /** waitlist build (0175): the "We're now open" SMS text has its DLT template ID and the sender ID. */
  sms_ready?: boolean;
  /** The last 100 sends and skips, newest first. */
  sends?: OpenWaitlistSend[];
}

export interface WaitlistLimits {
  per_device_day: number;
  per_network_day: number;
  updated_at: string;
  updated_by_name: string | null;
}

const ADMIN_ERRORS: Record<string, string> = {
  FORBIDDEN: "Only admins can do this.",
  BY_LOCATION: "The household list is told by location when a store opens near each spot; it is not queued by area.",
  BAD_REQUEST: "Check the numbers: 1 to 50 a day per phone or computer, 1 to 1,000 per internet address.",
  INVALID_PHONE: "Enter a 10-digit Indian mobile number.",
};

export const describeOpenWaitlistAdminError = (e: unknown): string => {
  const m = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  return ADMIN_ERRORS[m.split(":")[0]] ?? (m || "Something went wrong. Try again.");
};

type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const createOpenWaitlistApi = (client: Client) => ({
  view: () => call<OpenWaitlistView>(client, "admin_open_waitlist"),
  setLimits: (perDevice: number, perNetwork: number) =>
    call<WaitlistLimits>(client, "admin_set_waitlist_limits", { p_per_device_day: perDevice, p_per_network_day: perNetwork }),
  /**
   * b2border (0151): the area's business list ("Business delivery is open"), one per waiting number. Answers
   * how many. waitlist build (0175): the household list is told by location when a store opens (BY_LOCATION).
   */
  queue: (area: string, business = false) => call<number>(client, "admin_open_waitlist_queue", { p_area: area, p_business: business }),
  /** The person asked: their number goes from every area. Answers how many sign-ups went. */
  remove: (phone: string) => call<number>(client, "admin_open_waitlist_remove", { p_phone: phone }),
  /** One sign-up that is not real (Joined today > Delete). Answers 1, or 0 when it was gone already. */
  deleteOne: (id: string) => call<number>(client, "admin_open_waitlist_delete", { p_id: id }),
});

/** The CSV rows for the download (the Console's downloadCsv writes them). */
export const openWaitlistCsv = (rows: OpenWaitlistSignup[]): (string | number | null)[][] => [
  // b2border (0151): the Business tag and the type of business at the end.
  // waitlist build (0175): the spot, the store whose opening told them, and the app notification and SMS.
  ["name", "phone", "area", "pincode", "joined_from", "joined_at", "we_are_open_message", "queued_at", "sent_at", "spot", "told_by_store", "app_notification", "sms",
    "business", "business_type"],
  ...rows.map((w) => [w.name, `+${w.phone.slice(0, 2)} ${w.phone.slice(2)}`, w.area, w.pincode, w.source === "app" ? "app" : "website", w.created_at, w.open_message ?? "not yet", w.open_queued_at, w.open_sent_at,
    w.lat != null && w.lng != null ? "yes" : "no", w.store_name ?? "", w.push_state ? PUSH_STATE_WORDS[w.push_state] : "", w.sms_skipped ? "skipped" : "",
    w.business ? "yes" : "no", w.business ? (WAITLIST_BUSINESS_TYPES[w.business_type ?? ""] ?? "") : ""]),
];

/** waitlist build (0175): the app notification's state in plain words. */
export const PUSH_STATE_WORDS: Record<"sending" | "sent" | "not_reached" | "no_app", string> = {
  sending: "sending",
  sent: "sent",
  not_reached: "not reached",
  no_app: "no notifications allowed",
};

/** b2border (0151): the type labels for the download and the Console (as BUSINESS_TYPES in b2bOrders.ts). */
const WAITLIST_BUSINESS_TYPES: Record<string, string> = {
  kirana: "Kirana / general store",
  restaurant: "Restaurant or hotel",
  tiffin: "Tiffin centre, mess or canteen",
  bakery: "Bakery or sweet shop",
  tea_cafe: "Tea stall or cafe",
  caterer: "Caterer",
  hostel_pg: "Hostel or PG",
  office_pantry: "Office pantry",
  other: "Other",
};

/** b2border (0151): the business list's words: already served there, and the done line. */
export const describeBusinessWaitlistError = (e: unknown): string =>
  e instanceof OpenWaitlistError && e.code === "ALREADY_SERVED" ? "Good news: a wholesale shop delivers here now." : describeOpenWaitlistError(e);
export const BUSINESS_WAITLIST_CONSENT = "Send me one message when business delivery opens in my area.";
/** The message an admin queues for the business list (sent once SMS works, as the household one). */
export const BUSINESS_OPEN_MESSAGE = (area: string): string => `Business delivery is open in ${area.trim()}. Wholesale shops now deliver there on RationMart.`;
