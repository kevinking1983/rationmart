import path from "node:path";

import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

import { allowLocalImages, imagePatterns, requireBuildSettings, securityHeaders } from "../../packages/shared/src/next-security";

// A Console extension (src/extension/types.ts) is built in only when the build is asked for one:
//   CONSOLE_EXTENSION=<folder>       its folder, relative to the code root and inside it (Turbopack
//                                    reads nothing outside); "@ration/console-extension" is then
//                                    <folder>/src/index.tsx, otherwise src/extension/none.ts
//   CONSOLE_EXTENSION_API=<address>  its service: /x-api/<path> is passed on to <address>/<path>
//   CONSOLE_STANDALONE=1             a build that runs on its own (output "standalone")
const extensionFolder = (process.env.CONSOLE_EXTENSION ?? "").trim().replace(/\\/g, "/").replace(/^(\.\/)+|\/+$/g, "");
if (extensionFolder && (/^([a-z]:|\/)/i.test(extensionFolder) || extensionFolder.split("/").includes(".."))) {
  throw new Error(`CONSOLE_EXTENSION must be a folder inside the code root, given relative to it (for example ext/console), not "${process.env.CONSOLE_EXTENSION}".`);
}
const extensionApi = (process.env.CONSOLE_EXTENSION_API ?? "").trim().replace(/\/+$/, "");
if (extensionApi && !/^https?:\/\/[^/\s]+$/.test(extensionApi)) {
  throw new Error(`CONSOLE_EXTENSION_API must be an address like http://127.0.0.1:3501, not "${extensionApi}".`);
}

// The code root (two levels up), named outright: a system's own code copy can sit inside another
// project folder (D:\r\test-system\code), and Next.js would otherwise guess and warn.
const codeRoot = path.join(__dirname, "..", "..");

const nextConfig: NextConfig = {
  outputFileTracingRoot: codeRoot,
  // Each system builds into its own folder (NEXT_DIST_DIR), so it never overwrites another build.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  ...(process.env.CONSOLE_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  cacheComponents: false,
  // Only known image hosts (this system's storage and the catalogue's photo sources), never any host.
  images: { remotePatterns: imagePatterns(process.env), dangerouslyAllowLocalIP: allowLocalImages(process.env) },
  // Security headers on every page (packages/shared/src/next-security.ts).
  headers: async () => [{ source: "/:path*", headers: securityHeaders() }],
  turbopack: {
    root: codeRoot,
    // With an extension, Tailwind also reads its folder (scripts/extension-css-source.mjs; loaders run last to first).
    rules: {
      "*.css": {
        loaders: extensionFolder ? ["@tailwindcss/turbopack", { loader: "./scripts/extension-css-source.mjs", options: { folder: extensionFolder } }] : ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
    // Paths relative to this folder (apps/admin), starting with "./" as Turbopack needs; the code root is two levels up.
    resolveAlias: {
      "@ration/console-extension": extensionFolder ? `./../../${extensionFolder}/src/index.tsx` : "./src/extension/none.ts",
      "@ration/console-host": "./src/extension/host.ts",
    },
  },
  ...(extensionApi ? { rewrites: async () => [{ source: "/x-api/:path*", destination: `${extensionApi}/:path*` }] } : {}),
};

// A production build without its API address fails here instead of pointing at 127.0.0.1.
const config = (phase: string): NextConfig => {
  if (phase === PHASE_PRODUCTION_BUILD) requireBuildSettings("The Console", process.env);
  return nextConfig;
};

export default config;
