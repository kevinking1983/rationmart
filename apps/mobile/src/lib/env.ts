/**
 * Public runtime configuration. Only EXPO_PUBLIC_* variables are inlined into the bundle;
 * anything secret lives in Supabase Edge Function secrets.
 *
 * Release builds inline only literal `process.env.EXPO_PUBLIC_NAME` references: a computed lookup
 * by key is empty there (it only works in development), so every value is read by its name.
 */
const read = (key: string, value: string | undefined, fallback?: string): string => {
  value = value || fallback;
  if (!value) {
    throw new Error(`Missing environment variable ${key}. Copy .env.example to apps/mobile/.env, or set it in the EAS environment for release builds.`);
  }
  return value;
};

export const env = {
  // Local defaults only in development: a release build without these must fail, not talk to localhost.
  supabaseUrl: read("EXPO_PUBLIC_SUPABASE_URL", process.env.EXPO_PUBLIC_SUPABASE_URL, __DEV__ ? "http://127.0.0.1:54321" : undefined),
  supabaseAnonKey: read("EXPO_PUBLIC_SUPABASE_ANON_KEY", process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY, __DEV__ ? "local-dev-anon-key" : undefined),
  olaMapsApiKey: process.env.EXPO_PUBLIC_OLA_MAPS_API_KEY ?? "",
  /** Our own map's style (livemap: the runner's map-tiles service, served under the website's /map-tiles). Empty: OpenFreeMap / Ola as before. */
  mapStyleUrl: process.env.EXPO_PUBLIC_MAP_STYLE_URL ?? "",
  /** Razorpay (the backup gateway): "razorpay" (native SDK) or "mock" (open-source test stack hosted checkout).
   *  Whether online payment is offered comes from the server (payment-options), not the build. */
  paymentProvider: (process.env.EXPO_PUBLIC_PAYMENT_PROVIDER ?? "razorpay") as "razorpay" | "mock",
  mockGatewayUrl: (process.env.EXPO_PUBLIC_MOCK_GATEWAY_URL ?? "http://127.0.0.1:4010").replace(/\/$/, ""),
  /** "ola" (default when a key is set), "osm" (OpenStreetMap services) or "device" (OS geocoder only). */
  mapsProvider: (process.env.EXPO_PUBLIC_MAPS_PROVIDER ?? (process.env.EXPO_PUBLIC_OLA_MAPS_API_KEY ? "ola" : "device")) as "ola" | "osm" | "device",
  nominatimUrl: (process.env.EXPO_PUBLIC_NOMINATIM_URL ?? "https://nominatim.openstreetmap.org").replace(/\/$/, ""),
  photonUrl: (process.env.EXPO_PUBLIC_PHOTON_URL ?? "https://photon.komoot.io").replace(/\/$/, ""),
  /** The website (shared product links open there, or in this app where it is installed). Empty: share text only. */
  siteUrl: (process.env.EXPO_PUBLIC_SITE_URL ?? "").replace(/\/$/, ""),
  isLocalSupabase: (process.env.EXPO_PUBLIC_SUPABASE_URL ?? "").includes("127.0.0.1") || !process.env.EXPO_PUBLIC_SUPABASE_URL,
} as const;
