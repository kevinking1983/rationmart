/**
 * Telling Cloudflare to forget catalogue pages (speed build, 0152; next-level review point 22). Pure
 * helpers, tested in purge.test.ts: which call purges which paths, and one call to Cloudflare's API.
 *
 * A product page is purged as that one address (https://rationmart.in/product/<slug>). A category is
 * purged by prefix (rationmart.in/category/<slug>), so its ?sub= and filter addresses go with it.
 * Cloudflare takes at most 30 addresses or prefixes per call.
 */

export const PER_CALL = 30;

export interface Due {
  id: number;
  path: string;
  second: boolean;
}

export type PurgeBody = { files: string[] } | { prefixes: string[] };

/** The site's origin from a configured address ("https://rationmart.in/" -> https://rationmart.in), or null. */
export const siteOrigin = (raw: string | null | undefined): string | null => {
  try {
    const u = new URL(String(raw ?? "").trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
};

/** A segment as written when it holds a stray % (build pay: a slug like "flat-50%-off" threw and blocked every purge). */
const decoded = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Each path segment encoded once (slugs are plain, but nothing odd ever reaches Cloudflare). */
export const encodedPath = (path: string) => path.split("/").map((s) => encodeURIComponent(decoded(s))).join("/");

/** Cloudflare's API calls give up after this long (build pay, P9): a stuck call never holds the run. */
export const CLOUDFLARE_TIMEOUT_MS = 10_000;

/** The calls for these paths: product pages by address, categories by prefix, 30 to a call. */
export const purgeCalls = (paths: string[], origin: string): { body: PurgeBody; paths: string[] }[] => {
  const host = new URL(origin).host;
  const files = [...new Set(paths.filter((p) => p.startsWith("/product/")))];
  const prefixes = [...new Set(paths.filter((p) => p.startsWith("/category/")))];
  const out: { body: PurgeBody; paths: string[] }[] = [];
  for (let i = 0; i < files.length; i += PER_CALL) {
    const part = files.slice(i, i + PER_CALL);
    out.push({ body: { files: part.map((p) => `${origin}${encodedPath(p)}`) }, paths: part });
  }
  for (let i = 0; i < prefixes.length; i += PER_CALL) {
    const part = prefixes.slice(i, i + PER_CALL);
    out.push({ body: { prefixes: part.map((p) => `${host}${encodedPath(p)}`) }, paths: part });
  }
  return out;
};

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
const API = "https://api.cloudflare.com/client/v4";

/** Cloudflare's answer in one line: "" when it succeeded, else why. */
const failure = async (res: Response): Promise<string> => {
  const body = (await res.json().catch(() => null)) as { success?: boolean; errors?: { code?: number; message?: string }[] } | null;
  if (res.ok && body?.success !== false) return "";
  const why = body?.errors?.map((e) => `${e.code ?? ""} ${e.message ?? ""}`.trim()).join("; ");
  return `Cloudflare answered ${res.status}${why ? `: ${why}` : ""}`.slice(0, 300);
};

/** The zone of the site's domain, when no zone id is configured (the token needs Zone: Read for this). */
export const findZone = async (fetcher: Fetch, token: string, origin: string): Promise<string | null> => {
  const domain = new URL(origin).hostname.replace(/^www\./, "");
  let res: Response;
  try {
    res = await fetcher(`${API}/zones?name=${encodeURIComponent(domain)}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(CLOUDFLARE_TIMEOUT_MS) });
  } catch {
    return null;
  }
  const body = (await res.json().catch(() => null)) as { result?: { id?: string }[] } | null;
  return res.ok ? body?.result?.[0]?.id ?? null : null;
};

/** How long the website takes to make a page again after it was asked once (rv-home, 0159). */
export const WARM_WAIT_MS = 3000;

/**
 * Before the second purge (rv-home, 0159): asks the website for each page once, so its own saved copy
 * (Next.js keeps it 60 seconds, then makes it again in the background on the next visit while still
 * answering that visit with the old copy) is made again from the database. Without this, the first
 * visitor after the second purge got the website's old copy, and Cloudflare kept it 5 more minutes.
 * The address carries a one-off query so Cloudflare passes it to the website (the page itself ignores
 * it). Never fails: a page that cannot be reached is simply purged as before.
 */
export const warmPages = async (fetcher: Fetch, origin: string, paths: string[], stamp: number = Date.now()): Promise<number> => {
  const unique = [...new Set(paths.filter((p) => p.startsWith("/product/") || p.startsWith("/category/")))];
  const answers = await Promise.all(
    unique.map(async (p) => {
      try {
        const res = await fetcher(`${origin}${encodedPath(p)}?_purge=${stamp}`, { headers: { "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(8000) });
        await res.body?.cancel().catch(() => undefined);
        return 1;
      } catch {
        return 0;
      }
    }),
  );
  return answers.reduce<number>((a, b) => a + b, 0);
};

/** One purge call; "" when Cloudflare took it. */
export const sendPurge = async (fetcher: Fetch, token: string, zone: string, body: PurgeBody): Promise<string> => {
  try {
    const res = await fetcher(`${API}/zones/${encodeURIComponent(zone)}/purge_cache`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(CLOUDFLARE_TIMEOUT_MS),
    });
    return await failure(res);
  } catch (e) {
    return `Could not reach Cloudflare: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300);
  }
};
