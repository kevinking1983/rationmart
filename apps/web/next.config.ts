import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A system's runner builds into its own folder (NEXT_DIST_DIR) so it never overwrites dev builds.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // The storefront is per-user and per-location dynamic; render on request and let
  // React Query cache on the client. Static marketing/legal pages stay static.
  cacheComponents: false,
  images: {
    remotePatterns: [{ protocol: "https", hostname: "**" }, { protocol: "http", hostname: "127.0.0.1" }, { protocol: "http", hostname: "localhost" }],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
