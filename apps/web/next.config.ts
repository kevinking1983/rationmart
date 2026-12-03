import path from "node:path";

import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

import { allowLocalImages, imagePatterns, requireBuildSettings, securityHeaders } from "../../packages/shared/src/next-security";

import { PRIVATE_PATHS } from "./src/lib/privatePaths";

// The code root (two levels up), named outright: a system's own code copy can sit inside another
// project folder (D:\r\test-system\code), and Next.js would otherwise guess and warn.
const codeRoot = path.join(__dirname, "..", "..");

const nextConfig: NextConfig = {
  outputFileTracingRoot: codeRoot,
  // A system's runner builds into its own folder (NEXT_DIST_DIR) so it never overwrites dev builds.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // The storefront is per-user and per-location dynamic; render on request and let
  // React Query cache on the client. Static marketing/legal pages stay static.
  cacheComponents: false,
  // Only known image hosts (this system's storage and the catalogue's photo sources), never any host;
  // product photos resized per screen and served as AVIF or WebP.
  images: { remotePatterns: imagePatterns(process.env), dangerouslyAllowLocalIP: allowLocalImages(process.env), formats: ["image/avif", "image/webp"], minimumCacheTTL: 86400 },
  // Security headers on every page (packages/shared/src/next-security.ts); a customer's own pages never
  // appear in search results; the service worker is always fetched fresh.
  headers: async () => [
    { source: "/:path*", headers: securityHeaders() },
    ...PRIVATE_PATHS.flatMap((p) => [p, `${p}/:path*`]).map((source) => ({ source, headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] })),
    { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
  ],
  // Our own map (livemap, scripts/system/maptiles.mjs): the tile server listens on the PC only, so the
  // website passes /map-tiles/... to it and phones and browsers reach the map through this address.
  rewrites: async () => {
    const tiles = (process.env.RATION_MAP_TILES_URL ?? "").replace(/\/+$/, "");
    return /^http:\/\/127\.0\.0\.1:\d+$/.test(tiles) ? [{ source: "/map-tiles/:path*", destination: `${tiles}/:path*` }] : [];
  },
  turbopack: {
    root: codeRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// A production build without its API address fails here instead of pointing at 127.0.0.1.
const config = (phase: string): NextConfig => {
  if (phase === PHASE_PRODUCTION_BUILD) requireBuildSettings("The website", process.env);
  return nextConfig;
};

export default config;
