import path from "node:path";

import type { NextConfig } from "next";

import { optimizedHosts } from "./src/lib/images";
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
  // Product photos are resized per screen and served as AVIF or WebP from RATION's photo store and
  // the open photo libraries only (src/lib/images.ts); other photos are shown as they are.
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: optimizedHosts(process.env.NEXT_PUBLIC_SUPABASE_URL).map((hostname) => ({ protocol: "https" as const, hostname })),
    minimumCacheTTL: 86400,
  },
  // A customer's own pages never appear in search results (robots.ts asks crawlers to stay away too).
  // The service worker is always fetched fresh so a new offline page reaches everyone.
  headers: async () => [
    ...PRIVATE_PATHS.flatMap((p) => [p, `${p}/:path*`]).map((source) => ({ source, headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] })),
    { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
  ],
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

export default nextConfig;
