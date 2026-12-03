/**
 * Applying before any store opens (0116, opensoon build):
 *
 * - "Opening soon" (Console > Settings): while it is on no store serves customers; the website and
 *   the apps keep the whole catalogue from the default list, and setting a location or checking out
 *   says "We're opening soon in Hyderabad. Join the list and we'll tell you" (the area waitlist).
 *   The policy pages say "launching soon in Hyderabad" with the planned areas.
 * - The demo store ("Demo for reviewers", Console > Stores) and the reviewer logins (Console >
 *   Settings): a fixed phone number and code for Google's and Cashfree's reviewers that skip the
 *   SMS. The apps try a code with the login service first and only then as a reviewer login.
 *
 * Fixed settings the team controls, not AI.
 */
import type { Client } from "./client";

type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** What visitors read. */
export interface OpeningSoon {
  on: boolean;
  city: string;
  areas: string[];
}

export const OPENING_SOON_OFF: OpeningSoon = { on: false, city: "Hyderabad", areas: [] };

/** Where a location or checkout meets "opening soon". */
export const openingSoonTitle = (s: Pick<OpeningSoon, "city">): string => `We're opening soon in ${s.city}.`;
export const OPENING_SOON_JOIN = "Join the list and we'll tell you.";

/**
 * Honest while Opening soon (waitlist build, decided 30 Nov 2026): with Opening soon on, no screen
 * claims we deliver now. Delivery-time pills, the header's line and other "in 10 minutes" texts say
 * this instead; the catalogue, prices and policies stay.
 */
export const openingSoonLine = (s: Pick<OpeningSoon, "city">): string => `Opening soon in ${s.city}`;

/** The text to show: the delivery claim, or "Opening soon in <city>" while Opening soon is on. */
export const honestPromise = (soon: OpeningSoon | null | undefined, claim: string): string => (soon?.on ? openingSoonLine(soon) : claim);

/** The policy pages' line. */
export const launchingSoonLine = (s: OpeningSoon): string =>
  `RationMart is launching soon in ${s.city}.${s.areas.length ? ` The first areas we plan to serve: ${s.areas.join(", ")}.` : ""} Until then you can look around the shop and join the list to be told when we deliver to you.`;

/** The read the website's pages and the apps make (a database without 0116 answers "off"). */
export const fetchOpeningSoon = async (client: Client): Promise<OpeningSoon> => {
  try {
    const s = await call<Partial<OpeningSoon> | null>(client, "opening_soon");
    return { on: s?.on === true, city: s?.city || OPENING_SOON_OFF.city, areas: Array.isArray(s?.areas) ? s.areas.filter((a): a is string => typeof a === "string") : [] };
  } catch {
    return OPENING_SOON_OFF;
  }
};

/** Console > Settings > Opening soon. */
export interface OpeningSoonSettings {
  is_on: boolean;
  city: string;
  areas: string[];
  updated_at: string;
  updated_by_name: string | null;
  /** Dark stores and godowns customers do not see while it is on. */
  stores_hidden: number;
}

export type ReviewerApp = "customer" | "delivery";
export const REVIEWER_APP_LABEL: Record<ReviewerApp, string> = { customer: "Customer app and website", delivery: "Delivery app" };

export interface ReviewerLogin {
  id: string;
  phone: string;
  app: ReviewerApp;
  note: string | null;
  enabled: boolean;
  /** The reviewer has logged in at least once. */
  linked: boolean;
  last_login_at: string | null;
  locked_until: string | null;
  created_at: string;
  /** The delivery reviewer's test order waiting in the demo store. */
  test_order: string | null;
}

export interface ReviewerTry {
  at: string;
  phone: string;
  app: string;
  outcome: "ok" | "wrong_code" | "locked" | "off" | "disabled" | "wrong_app" | "staff_account";
  detail: string | null;
}

export const REVIEWER_TRY_LABEL: Record<ReviewerTry["outcome"], string> = {
  ok: "Logged in",
  wrong_code: "Wrong code",
  locked: "Locked (too many wrong codes)",
  off: "Refused: reviewer logins are off",
  disabled: "Refused: this login is switched off",
  wrong_app: "Refused: the other app",
  // 0132: a fixed code never opens a staff, partner, admin or owner account.
  staff_account: "Refused: a staff number (it logs in with an SMS code)",
};

export interface ReviewerLogins {
  is_on: boolean;
  logins: ReviewerLogin[];
  demo_stores: { id: string; name: string; code: string; kind: "dark_store" | "godown"; items: number; in_stock: number }[];
  tries: ReviewerTry[];
}

/** The same rule as the database: 6 digits, not all the same, not a run. */
export const reviewerCodeOk = (code: string): boolean =>
  /^\d{6}$/.test(code) && !/^(\d)\1{5}$/.test(code) && !["123456", "654321", "012345", "123123"].includes(code);

const REVIEWER_ERRORS: Record<string, string> = {
  FORBIDDEN: "Only admins can change this.",
  WEAK_CODE: "Choose a 6-digit code that is not easy to guess (not 111111 or 123456).",
  INVALID_PHONE: "Enter a 10-digit Indian mobile number.",
  ALREADY_ADDED: "That number is already a reviewer login.",
  STAFF_NUMBER: "That number belongs to a staff member, a shop partner, an admin or the owner. Use a number nobody works with.",
  NOT_A_DEMO_STORE: "Mark the store as Demo for reviewers first (Stores).",
  BAD_REQUEST: "Check the details and try again.",
};

export const describeOpeningSoonError = (e: unknown): string => {
  const m = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  return REVIEWER_ERRORS[m.split(":")[0]] ?? (m || "Something went wrong. Try again.");
};

export const createOpeningSoonApi = (client: Client) => ({
  status: () => fetchOpeningSoon(client),
  settings: () => call<OpeningSoonSettings>(client, "admin_opening_soon"),
  save: (on: boolean, city: string, areas: string[]) => call<OpeningSoonSettings>(client, "admin_set_opening_soon", { p_on: on, p_city: city, p_areas: areas }),
  reviewers: () => call<ReviewerLogins>(client, "admin_reviewer_logins"),
  setReviewersOn: (on: boolean) => call<ReviewerLogins>(client, "admin_set_reviewer_logins_on", { p_on: on }),
  /** id null adds one (phone, app and code needed); otherwise the note, on or off, and a new code when given. */
  saveReviewer: (r: { id: string | null; phone?: string | null; app?: ReviewerApp | null; code?: string | null; note?: string | null; enabled: boolean }) =>
    call<string>(client, "admin_save_reviewer_login", { p_id: r.id, p_phone: r.phone ?? null, p_app: r.app ?? null, p_code: r.code || null, p_note: r.note ?? null, p_enabled: r.enabled }),
  removeReviewer: (id: string) => call<void>(client, "admin_remove_reviewer_login", { p_id: id }),
  /**
   * Makes a reviewer login's account (0132; the reviewer-login function, where reviewer logins work):
   * the delivery app sends codes only to numbers with an account. Answers false when nothing was
   * needed or it could not be made here (another system: logging in there is off anyway).
   */
  prepareReviewer: async (id: string): Promise<boolean> => {
    const { data, error } = await client.functions.invoke<{ made?: boolean }>("reviewer-login", { body: { prepare: id } });
    return !error && data?.made === true;
  },
  /** Demo stock on every listed item of the demo store (not real goods). Answers how many items. */
  demoStock: (storeId: string, units = 50) => call<number>(client, "admin_demo_store_stock", { p_store_id: storeId, p_units: units }),
});

/**
 * A failure to reach the login service (no internet, a timeout, the service down), not an answer
 * about the code: the login service's client names it AuthRetryableFetchError (status 0 or a 5xx).
 */
export const isLoginNetworkError = (e: unknown): boolean => {
  if (!e || typeof e !== "object") return false;
  const { name, status } = e as { name?: unknown; status?: unknown };
  return name === "AuthRetryableFetchError" || status === 0 || (typeof status === "number" && status >= 500);
};

/**
 * Logs in with a code: the login service's own (an SMS code or a tester's fixed code) and, when it
 * refuses, a reviewer login (on production only; the reviewer-login function answers a session).
 * Answers the login service's error when neither worked. A network failure is THROWN (never answered
 * as an error): the screens say "That code did not match" for an answered error and "Check your
 * internet connection" for a thrown one, so a dropped connection is never shown as a wrong code.
 */
export const verifyLoginCode = async (client: Client, phone: string, token: string, app: ReviewerApp): Promise<{ error: unknown }> => {
  const first = await client.auth.verifyOtp({ phone, token, type: "sms" });
  if (!first.error) return { error: null };
  // A network failure is not a wrong code: it is thrown, so the screen says to check the internet.
  if (isLoginNetworkError(first.error)) throw first.error;
  try {
    const { data, error } = await client.functions.invoke<{ access_token?: string; refresh_token?: string }>("reviewer-login", { body: { phone, code: token, app } });
    if (!error && data?.access_token && data.refresh_token) {
      const set = await client.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
      if (!set.error) return { error: null };
    }
  } catch {
    // Not a reviewer login (or the system has none): the login service's answer stands.
  }
  return { error: first.error };
};
