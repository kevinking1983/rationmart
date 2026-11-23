import path from "node:path";

import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

import { imagePatterns, requireBuildSettings, securityHeaders } from "../../packages/shared/src/next-security";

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
  // Only known image hosts (this system's storage and the catalogue's photo sources), never any host.
  images: { remotePatterns: imagePatterns(process.env) },
  // Security headers on every page (packages/shared/src/next-security.ts).
  headers: async () => [{ source: "/:path*", headers: securityHeaders() }],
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
