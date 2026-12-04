import type { Client } from "./client";
import { errorMessage } from "./errors";

/** The two phone apps that check their version ("please update"). */
export type AppName = "customer" | "delivery";

export interface AppStatus {
  app: AppName;
  /** Below this build number the app cannot be used until it is updated (the column keeps its old name). */
  min_version: string | null;
  /** Below this build number the app suggests an update (the person can close the notice). */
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

/**
 * What this copy of the app must show: "required" (it cannot be used), "available" (a notice) or null.
 * release build (R66): the apps pass their build number (Android version code), since every build
 * carries the same version text; the settings are build numbers such as "12". No number: no check.
 */
export const updateNeed = (status: AppStatus | null, build: number | string | null): "required" | "available" | null => {
  if (!status || build === null || build === "") return null;
  const version = String(build);
  if (status.min_version && compareVersions(version, status.min_version) < 0) return "required";
  if (status.latest_version && compareVersions(version, status.latest_version) < 0) return "available";
  return null;
};

/** Thrown by addPhone / verifyPhone with a message to show as it is. */
export class PhoneError extends Error {}

const statusOf = (e: unknown): number | undefined => (e && typeof e === "object" && typeof (e as { status?: unknown }).status === "number" ? (e as { status: number }).status : undefined);
const codeOf = (e: unknown): string | undefined => (e && typeof e === "object" && typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : undefined);

/**
 * A phone number added later (accounts made without one: the event guests of 0051; the event code
 * itself was removed in 0132) and "please update".
 */
export const createLaunchApi = (client: Client) => ({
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

/**
 * release build (R66): the apps compare build numbers, so the settings are whole numbers ("12").
 * The database still takes "1.2.0" (its check is older); the Console asks for a whole number.
 */
export const isBuildNumber = (v: string): boolean => v.trim() === "" || /^\d{1,9}$/.test(v.trim());

/** The owner's settings refused: in plain words. */
export const describeOwnerSettingsError = (e: unknown): string => {
  const m = errorMessage(e);
  if (m.startsWith("FORBIDDEN")) return "Only the company owner can change this.";
  if (m.startsWith("BAD_VERSION")) return "Write the build number as a whole number, for example 12.";
  if (m.startsWith("MIN_ABOVE_LATEST")) return "The lowest allowed build cannot be newer than the latest build.";
  if (m.startsWith("BAD_URL")) return "The update link must start with https://.";
  if (m.startsWith("URL_REQUIRED")) return "Add the update link: the apps open it when they ask people to update.";
  return m;
};
