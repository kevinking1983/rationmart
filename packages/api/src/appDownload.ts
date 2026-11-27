/**
 * "Get the app" on the website (0095): Console > Settings > App download on the website (on or off
 * and the link), what visitors read (on and the link only), the downloads counted for Reports, and
 * which device the visitor is on. A fixed setting the team controls, not AI.
 */
import type { Client } from "./client";

type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** What the website reads: nothing shows while `on` is false. */
export interface AppDownloadLink {
  on: boolean;
  link: string | null;
}

export interface AppDownloadSettings {
  is_on: boolean;
  link: string | null;
  updated_at: string;
  updated_by_name: string | null;
  /** The last changes, newest first, each under the admin who made it. */
  log: { at: string; admin_name: string | null; admin_phone: string | null; before: { is_on: boolean; link: string | null } | null; after: { is_on: boolean; link: string | null } | null }[];
}

export interface AppDownloads {
  /** Taps on the download button on an Android phone (as before 0101). */
  clicks: number;
  /** The same as clicks (0101). */
  taps?: number;
  /** Scans of the popup's QR code: visits to rationmart.in/get-app (0101). */
  scans?: number;
  /** Taps and scans (0101). */
  total?: number;
  /** Visits that tapped. */
  visits: number;
  from_popup: number;
  from_top_bar: number;
  days: { day: string; clicks: number; taps?: number; scans?: number; total?: number }[];
}

/** The short address the QR code points to: counts the scan, then passes the phone on to the download link (0101). */
export const APP_DOWNLOAD_QR_PATH = "/get-app";

export const APP_DOWNLOAD_OFF: AppDownloadLink = { on: false, link: null };

/** The same rule as the database: an https address with no spaces. */
export const isAppDownloadLink = (link: string): boolean =>
  link.length <= 500 && /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?(\/[^\s<>"]*)?$/.test(link);

/** The visitor's device, for what the popup offers: Android a download, iPhone "coming soon", a computer a QR code. */
export type VisitorDevice = "android" | "ios" | "computer";

/** From the browser's user agent (and touch points: an iPad asking for the desktop site says "Macintosh"). */
export const visitorDevice = (userAgent: string, maxTouchPoints = 0): VisitorDevice => {
  if (/android/i.test(userAgent)) return "android";
  if (/iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && maxTouchPoints > 1)) return "ios";
  return "computer";
};

/** The popup shows again this long after it was closed. */
export const APP_POPUP_AGAIN_MS = 7 * 24 * 60 * 60 * 1000;

/** Whether the popup is due: never shown, or closed more than 7 days ago (a broken saved value counts as never). */
export const appPopupDue = (lastShown: string | null, now: number = Date.now()): boolean => {
  const at = lastShown ? Number(lastShown) : NaN;
  return !Number.isFinite(at) || at > now || now - at >= APP_POPUP_AGAIN_MS;
};

/**
 * Pages where the popup never opens: checkout and payment (the customer is paying), the login flow,
 * the download page itself, and a shared order or location request (/track, /where: those pages offer
 * the app themselves). The top bar's button stays everywhere.
 */
export const appPopupBlocked = (pathname: string | null): boolean =>
  !pathname || /^\/(checkout|pay|payment|login|human-check|download|track|where)(\/|$)/.test(pathname) || pathname === "/account/dues";

/** Why a change was refused, for the settings card. */
export const describeAppDownloadError = (e: unknown): string => {
  const m = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e);
  if (m.includes("BAD_LINK")) return "The link must start with https:// and have no spaces.";
  if (m.includes("LINK_NEEDED")) return "Add the download link before switching it on.";
  if (m.includes("FORBIDDEN")) return "Only admins can change this.";
  return "Could not save. Please try again.";
};

export const createAppDownloadApi = (client: Client) => ({
  /** For every visitor (no login needed). Off when it cannot be read: nothing shows. */
  link: async (): Promise<AppDownloadLink> => {
    try {
      const v = await call<AppDownloadLink | null>(client, "app_download_link");
      return v && v.on && v.link ? { on: true, link: v.link } : APP_DOWNLOAD_OFF;
    } catch {
      return APP_DOWNLOAD_OFF;
    }
  },
  /** Admins: the setting and its last changes. */
  settings: (): Promise<AppDownloadSettings> => call(client, "admin_app_download_settings"),
  /** Admins: on needs an https link; logged under the admin. */
  update: (on: boolean, link: string | null): Promise<AppDownloadSettings> =>
    call(client, "admin_update_app_download_settings", { p_on: on, p_link: link?.trim() || null }),
  /** Admins: phone taps and QR scans in the dates (YYYY-MM-DD, India time, both included). */
  downloads: (from: string, to: string): Promise<AppDownloads> => call(client, "admin_app_downloads", { p_from: from, p_to: to }),
});
