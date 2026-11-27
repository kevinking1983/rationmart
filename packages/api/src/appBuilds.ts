/**
 * "Update" inside the phone apps (apps build, 27 Nov 2026), the parts both apps share:
 *
 * - A code update over the air (EAS Update) that finished downloading: "An update is ready" with
 *   Restart now, instead of waiting for the next-but-one open.
 * - A newer build on the website's download page than the one installed (its version code, which
 *   /download/builds says): "A new version is available" with Update, which opens the download.
 *   Android installs it over this app as an update (same package and signing key), so the login stays.
 *
 * Never while it would get in the way: the customer's checkout and payment, the rider's delivery in
 * progress. Each notice can be closed; it comes back at the next start.
 */
import type { AppName } from "./launch";

/** One app's build on the download page, as /download/builds gives it. */
export interface PublishedBuild {
  package: string;
  version_code: number;
  version_name: string | null;
  /** The APK's path on the website, such as /download/ration.apk. */
  url: string;
}

/** This app's build: its package (Android application id) and version code. */
export interface InstalledBuild {
  package: string | null;
  versionCode: number | null;
}

/** The app's entry in the /download/builds answer, or null when it is missing or not one. */
export const readPublishedBuild = (body: unknown, app: AppName): PublishedBuild | null => {
  const v = body && typeof body === "object" ? (body as Record<string, unknown>)[app] : null;
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  if (typeof b.package !== "string" || !b.package) return null;
  if (typeof b.version_code !== "number" || !Number.isInteger(b.version_code) || b.version_code <= 0) return null;
  // Only a path on the same website: the notice never sends anyone elsewhere.
  if (typeof b.url !== "string" || !/^\/download\/[A-Za-z0-9][A-Za-z0-9._-]*\.apk$/.test(b.url)) return null;
  return { package: b.package, version_code: b.version_code, version_name: typeof b.version_name === "string" ? b.version_name : null, url: b.url };
};

/**
 * True when the download page has a newer build of this very app: the same package (a test copy,
 * "….test", never offers the real app and the other way round) and a higher version code.
 */
export const isNewerBuild = (published: PublishedBuild | null, installed: InstalledBuild): boolean =>
  !!published && !!installed.package && installed.versionCode !== null && Number.isFinite(installed.versionCode) && published.package === installed.package && published.version_code > installed.versionCode;

/** The version code as the phone reports it ("12"), or null. */
export const versionCodeOf = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** The download link the Update button opens: the website's address and the APK's path. */
export const buildDownloadUrl = (siteUrl: string, build: PublishedBuild): string => `${siteUrl.replace(/\/$/, "")}${build.url}`;

/**
 * Asks the website which build it offers (/download/builds). Null without a website, without an
 * answer in time or with an answer that is not one: the app then simply offers nothing.
 */
export const fetchPublishedBuild = async (siteUrl: string, app: AppName, fetcher: typeof fetch = fetch, timeoutMs = 8000): Promise<PublishedBuild | null> => {
  const site = siteUrl.replace(/\/$/, "");
  if (!/^https:\/\//.test(site)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetcher(`${site}/download/builds`, { headers: { Accept: "application/json" }, signal: controller.signal });
    return res.ok ? readPublishedBuild(await res.json(), app) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * The customer app's screens where no update notice shows: the cart (it is the checkout), choosing
 * the delivery address on the way, payment, and paying dues. A restart there would lose the step.
 */
export const CUSTOMER_QUIET_PATHS = ["/cart", "/payment", "/location", "/account/dues"] as const;

/** The delivery app's screens where no update notice shows: an order being delivered. */
export const DELIVERY_QUIET_PATHS = ["/order"] as const;

/** True on a screen (expo-router's pathname) where update notices wait. */
export const isQuietPath = (pathname: string, quiet: readonly string[]): boolean => quiet.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** Which notice shows, one at a time: the downloaded code update first (one tap), then the new build, then Console's notice. */
export type UpdateBanner = "restart" | "download" | "notice" | null;

export const updateBanner = (s: {
  /** A code update is downloaded and waits for a restart. */
  restartReady: boolean;
  /** The download page has a newer build. */
  newBuild: boolean;
  /** Console > Settings > Owner settings says a newer version is out ("A new version is ready"). */
  consoleNotice: boolean;
  /** Checkout, payment or a delivery in progress: nothing shows. */
  quiet: boolean;
  /** The notices the person closed (they come back at the next start). */
  closed: ReadonlySet<Exclude<UpdateBanner, null>>;
}): UpdateBanner => {
  if (s.quiet) return null;
  if (s.restartReady && !s.closed.has("restart")) return "restart";
  if (s.newBuild && !s.closed.has("download")) return "download";
  // The new build is the same news as Console's notice: once it is closed, so is that.
  if (s.consoleNotice && !s.closed.has("notice") && !(s.newBuild && s.closed.has("download"))) return "notice";
  return null;
};
