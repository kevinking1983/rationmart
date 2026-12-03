/** Public runtime configuration. NEXT_PUBLIC_* values are inlined at build time. */
const strip = (v: string | undefined, fallback: string) => (v ?? fallback).replace(/\/$/, "");
const devOnly = (fallback: string) => (process.env.NODE_ENV === "production" ? "" : fallback);

export const env = {
  // Local defaults only in development: a production build without these fails (next.config.ts), it
  // never quietly talks to 127.0.0.1.
  supabaseUrl: strip(process.env.NEXT_PUBLIC_SUPABASE_URL, devOnly("http://127.0.0.1:54321")),
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? devOnly("local-dev-anon-key"),
  /** Whether online payment is offered comes from the server (payment-options). "mock": the open-source stack's gateway. */
  paymentProvider: (process.env.NEXT_PUBLIC_PAYMENT_PROVIDER ?? "razorpay") as "razorpay" | "mock",
  mockGatewayUrl: strip(process.env.NEXT_PUBLIC_MOCK_GATEWAY_URL, "http://127.0.0.1:4010"),
  mapsProvider: (process.env.NEXT_PUBLIC_MAPS_PROVIDER ?? (process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY ? "ola" : "osm")) as "ola" | "osm",
  olaMapsApiKey: process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY ?? "",
  /** Our own map's style (livemap: the runner's map-tiles service, served under the website's /map-tiles). Empty: OpenFreeMap / Ola as before. */
  mapStyleUrl: process.env.NEXT_PUBLIC_MAP_STYLE_URL ?? "",
  nominatimUrl: strip(process.env.NEXT_PUBLIC_NOMINATIM_URL, "https://nominatim.openstreetmap.org"),
  photonUrl: strip(process.env.NEXT_PUBLIC_PHOTON_URL, "https://photon.komoot.io"),
  siteUrl: strip(process.env.NEXT_PUBLIC_SITE_URL, "http://localhost:3000"),
  /** Cloudflare Turnstile's site key: "are you human?" before a login code (empty: off). */
  turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "",
} as const;
