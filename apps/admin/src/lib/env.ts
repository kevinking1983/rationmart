const strip = (v: string | undefined, fallback: string) => (v ?? fallback).replace(/\/$/, "");
/** Test builds only (the test system's test sets): fake numbers in the 5-series, which no Indian mobile uses. */
export const TEST_NUMBERS = process.env.NEXT_PUBLIC_TEST_NUMBERS === "on";

export const env = {
  supabaseUrl: strip(process.env.NEXT_PUBLIC_SUPABASE_URL, "http://127.0.0.1:54321"),
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "local-dev-anon-key",
  mapsProvider: (process.env.NEXT_PUBLIC_MAPS_PROVIDER ?? (process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY ? "ola" : "osm")) as "ola" | "osm",
  olaMapsApiKey: process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY ?? "",
  photonUrl: strip(process.env.NEXT_PUBLIC_PHOTON_URL, "https://photon.komoot.io"),
  /** The sign-in's cookie name, for a Console built to run beside another on the same computer (browsers share cookies across ports). */
  authCookie: process.env.NEXT_PUBLIC_AUTH_COOKIE ?? "",
  /** Cloudflare Turnstile's site key: "are you human?" before a login code (empty: off). */
  turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "",
} as const;
