import type { Client } from "./client";
import { errorMessage } from "./errors";
import { HUMAN_CHECK_FAILED, isHumanCheckError } from "./humanCheck";

/** The two phone apps that check their version ("please update"). */
export type AppName = "customer" | "delivery";

export interface AppStatus {
  app: AppName;
  /** Below this version the app cannot be used until it is updated. */
  min_version: string | null;
  /** Below this version the app suggests an update (the person can close the notice). */
  latest_version: string | null;
  update_url: string | null;
  message: string | null;
  updated_at: string;
}

export interface OrderingSettings {
  /** False: every store shows offline and nobody but the company owner can order. */
  customer_ordering_open: boolean;
  updated_at: string;
}

/** "1.2.3" → [1, 2, 3]; missing parts are 0 and anything unreadable counts as 0. */
const versionParts = (v: string): number[] => {
  const parts = v.split(".").map((p) => Number.parseInt(p, 10));
  return [0, 1, 2].map((i) => (Number.isFinite(parts[i]) ? parts[i] : 0));
};

/** Below zero when a is older than b, zero when the same, above zero when newer. */
export const compareVersions = (a: string, b: string): number => {
  const x = versionParts(a);
  const y = versionParts(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

/** What this copy of the app must show: "required" (it cannot be used), "available" (a notice) or null. */
export const updateNeed = (status: AppStatus | null, version: string | null): "required" | "available" | null => {
  if (!status || !version) return null;
  if (status.min_version && compareVersions(version, status.min_version) < 0) return "required";
  if (status.latest_version && compareVersions(version, status.latest_version) < 0) return "available";
  return null;
};

/** Thrown by eventSignUp with a message to show as it is. */
export class EventSignUpError extends Error {}

/** Thrown by addPhone / verifyPhone with a message to show as it is. */
export class PhoneError extends Error {}

const statusOf = (e: unknown): number | undefined => (e && typeof e === "object" && typeof (e as { status?: unknown }).status === "number" ? (e as { status: number }).status : undefined);
const codeOf = (e: unknown): string | undefined => (e && typeof e === "object" && typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : undefined);

/** The launch event (sign-up with the event code, a phone number added later) and "please update". */
export const createLaunchApi = (client: Client) => ({
  /**
   * Signs up an event guest: no phone number, only a name and the event code. The database checks
   * the code; when it refuses, the login service says only that the sign-up failed, so the event's
   * state (open, full, closed) tells which message to show.
   */
  eventSignUp: async (input: { code: string; name: string; captchaToken?: string | null }): Promise<void> => {
    // With the "are you human?" check on (humanCheck.ts), the login service wants its token here too.
    const { error } = await client.auth.signInAnonymously({ options: { data: { event_code: input.code.trim(), full_name: input.name.trim() }, ...(input.captchaToken ? { captchaToken: input.captchaToken } : {}) } });
    if (!error) return;
    if (isHumanCheckError(error)) throw new EventSignUpError(HUMAN_CHECK_FAILED);
    if (statusOf(error) === 429) throw new EventSignUpError("Too many people are signing up from this network right now. Wait a minute and try again.");
    if (statusOf(error) === undefined || statusOf(error) === 0) throw new EventSignUpError("Could not sign up. Check your internet connection and try again.");
    const { data: state } = await client.rpc("event_sign_up_state");
    if (state === "full") throw new EventSignUpError("This event is full.");
    if (state === "closed") throw new EventSignUpError("Event sign-up is not open right now.");
    if (state === "open") throw new EventSignUpError("That event code is not right. Check it and try again.");
    throw new EventSignUpError("Could not sign up. Try again in a moment.");
  },

  /** Sends a code to the number (E.164) the person wants on their account; the account stays the same. */
  addPhone: async (phone: string): Promise<void> => {
    const { error } = await client.auth.updateUser({ phone });
    if (!error) return;
    if (codeOf(error) === "phone_exists") throw new PhoneError("This number already has a RationMart account. Log out, then log in with that number.");
    if (statusOf(error) === 429 || codeOf(error) === "over_sms_send_rate_limit") throw new PhoneError("Please wait a minute before asking for another code.");
    throw new PhoneError(errorMessage(error) || "Could not send a code. Try again in a moment.");
  },

  /** Checks the code sent by addPhone; the number is then the account's (profiles.phone too). */
  verifyPhone: async (phone: string, token: string): Promise<void> => {
    const { error } = await client.auth.verifyOtp({ phone, token, type: "phone_change" });
    if (error) throw new PhoneError("That code did not match. Check it and try again.");
  },

  /** The app's version settings, or null when they cannot be read (the app then carries on). */
  appStatus: async (app: AppName): Promise<AppStatus | null> => {
    const { data, error } = await client.from("app_status").select("app, min_version, latest_version, update_url, message, updated_at").eq("app", app).maybeSingle();
    if (error) return null;
    return (data as AppStatus | null) ?? null;
  },
});

const ok = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

/** The company owner's switches in Console 1 > Settings: customer ordering and the app versions. */
export const createOwnerSettingsApi = (client: Client) => ({
  isOwner: async (): Promise<boolean> => !!(await ok(client.rpc("is_owner", {}))),
  ordering: async (): Promise<OrderingSettings> => (await ok(client.rpc("ordering_settings_get"))) as unknown as OrderingSettings,
  setOrdering: async (open: boolean): Promise<OrderingSettings> => (await ok(client.rpc("ordering_settings_set", { p_open: open }))) as unknown as OrderingSettings,
  appStatuses: async (): Promise<AppStatus[]> => (await ok(client.from("app_status").select("app, min_version, latest_version, update_url, message, updated_at").order("app"))) as AppStatus[],
  setAppStatus: async (s: Pick<AppStatus, "app" | "min_version" | "latest_version" | "update_url" | "message">): Promise<AppStatus> =>
    (await ok(
      client.rpc("app_status_set", { p_app: s.app, p_min_version: s.min_version ?? "", p_latest_version: s.latest_version ?? "", p_update_url: s.update_url ?? "", p_message: s.message ?? "" }),
    )) as unknown as AppStatus,
});

/** The owner's settings refused: in plain words. */
export const describeOwnerSettingsError = (e: unknown): string => {
  const m = errorMessage(e);
  if (m.startsWith("FORBIDDEN")) return "Only the company owner can change this.";
  if (m.startsWith("BAD_VERSION")) return "Write versions as numbers with dots, for example 1.2.0.";
  if (m.startsWith("MIN_ABOVE_LATEST")) return "The lowest allowed version cannot be newer than the latest version.";
  if (m.startsWith("BAD_URL")) return "The update link must start with https://.";
  if (m.startsWith("URL_REQUIRED")) return "Add the update link: the apps open it when they ask people to update.";
  return m;
};
