// The websites' image settings (packages/shared/src/next-security.ts): photos from the system's own
// storage on a Tailscale or local address are allowed through Next.js's private-address check (every
// photo was refused on rationmart.in's preview, 25 Nov 2026); a public address keeps the check.
import assert from "node:assert/strict";
import test from "node:test";

import { allowLocalImages, imagePatterns } from "../packages/shared/src/next-security.ts";

test("private addresses for images only when the system's own API is on Tailscale or this computer", () => {
  const prod = (url) => ({ NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: url });
  assert.equal(allowLocalImages(prod("https://ration-pc.tailexample.ts.net:10000")), true, "the test system (Tailscale Funnel)");
  assert.equal(allowLocalImages(prod("https://ration-pc.tailexample.ts.net:9446")), true, "production while private (Tailscale Serve)");
  assert.equal(allowLocalImages(prod("http://127.0.0.1:54321")), true, "this computer");
  assert.equal(allowLocalImages(prod("https://api.rationmart.in")), false, "a public API keeps the protection");
  assert.equal(allowLocalImages(prod("https://evil.ts.net.example.com")), false, "only a real .ts.net name");
  assert.equal(allowLocalImages({ NODE_ENV: "production" }), false, "no API address");
  // The hosts stay the same either way: the system's storage and the catalogue's photo hosts.
  const hosts = imagePatterns(prod("https://ration-pc.tailexample.ts.net:10000")).map((p) => p.hostname);
  assert.ok(hosts.includes("ration-pc.tailexample.ts.net"));
  assert.equal(hosts.length, 7);
});
