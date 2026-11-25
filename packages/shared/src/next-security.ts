/**
 * Build settings the website (apps/web) and the Business Console (apps/admin) share, read by each
 * app's next.config.ts with its process.env (Node, at build and start time; not part of the browser
 * bundle):
 *   - requireBuildSettings: a production build without its API address fails, rather than quietly
 *     pointing at 127.0.0.1 (a computer, not RATION's API);
 *   - securityHeaders: the browser protections every page is sent with;
 *   - imagePatterns: the only hosts Next.js's image optimiser fetches from (never "any host").
 */

type Env = Record<string, string | undefined>;

/** The settings every production build needs, with what each is. */
const REQUIRED: [name: string, what: string][] = [
  ["NEXT_PUBLIC_SUPABASE_URL", "the API address, for example https://api.rationmart.in"],
  ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "the API's public (anon) key"],
];

/** Throws, naming what is missing, when a production build lacks its API settings. */
export const requireBuildSettings = (app: string, env: Env): void => {
  const missing = REQUIRED.filter(([name]) => !(env[name] ?? "").trim());
  if (!missing.length) return;
  throw new Error(
    `${app}: a production build needs ${missing.map(([name, what]) => `${name} (${what})`).join(" and ")}. ` +
      "Set them in the environment or in .env.local (npm run oss:start writes them for the local stack; the runner sets them for production and the test system).",
  );
};

/**
 * Sent with every page. No page of either app is meant to be shown inside another site's frame
 * (clickjacking on checkout or the Console), so framing is refused outright. The content policy
 * covers only what cannot break a payment or map script (frames, <base>, plugins); scripts, styles
 * and connections stay open because the payment gateways, Turnstile and the map tiles load from
 * their own hosts.
 */
export const securityHeaders = (): { key: string; value: string }[] => [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The website uses the location (delivery pin), the microphone (shopping assistant) and the camera
  // (photos of a list); the Console the location (store pin) and the microphone (assistant). Only
  // our own pages may ask; embedded frames may not.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), usb=(), browsing-topics=()" },
  // Browsers keep to HTTPS for a year once they have seen it over HTTPS (ignored over plain http,
  // so local and test addresses are unaffected).
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

type RemotePattern = { protocol: "http" | "https"; hostname: string; port?: string; pathname?: string };

/** Where catalogue photos come from (supabase/catalog: Open Food / Beauty / Products Facts, Wikimedia, Flickr, WordPress photos). */
export const CATALOGUE_IMAGE_HOSTS = [
  "images.openfoodfacts.org",
  "images.openbeautyfacts.org",
  "images.openproductsfacts.org",
  "upload.wikimedia.org",
  "live.staticflickr.com",
  "pd.w.org",
];

/**
 * The image optimiser's allowed sources: this system's own storage (product photos, banners) and
 * the catalogue's photo hosts. Anything else is refused, so /_next/image is no open image proxy.
 */
export const imagePatterns = (env: Env, dev = env.NODE_ENV !== "production"): RemotePattern[] => {
  const patterns: RemotePattern[] = CATALOGUE_IMAGE_HOSTS.map((hostname) => ({ protocol: "https", hostname, pathname: "/**" }));
  const api = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim() || (dev ? "http://127.0.0.1:54321" : "");
  if (api) {
    const u = new URL(api);
    patterns.push({ protocol: u.protocol === "http:" ? "http" : "https", hostname: u.hostname, ...(u.port ? { port: u.port } : {}), pathname: "/storage/v1/object/**" });
  }
  return patterns;
};

/**
 * Whether the image optimiser may fetch from private addresses. Next.js 16 refuses any image whose
 * host resolves to a private address (protection against requests to internal machines), and on
 * the PC this system's own address on Tailscale (<machine>.<tailnet>.ts.net, a 100.x address there)
 * or this computer counts as private: every photo in the system's own storage was refused, so the
 * website showed none (found on rationmart.in's preview, 25 Nov 2026). Allowed only then; the
 * optimiser still fetches only from imagePatterns' hosts (this storage and the catalogue's photo
 * hosts), so it is no open door. A public API address (api.rationmart.in) keeps the protection.
 */
export const allowLocalImages = (env: Env, dev = env.NODE_ENV !== "production"): boolean => {
  const api = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim() || (dev ? "http://127.0.0.1:54321" : "");
  if (!api) return false;
  const host = new URL(api).hostname.toLowerCase();
  return host.endsWith(".ts.net") || host === "localhost" || host === "127.0.0.1" || host === "[::1]";
};
