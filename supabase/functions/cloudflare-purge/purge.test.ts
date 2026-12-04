import { assertEquals } from "jsr:@std/assert@1";

import { CLOUDFLARE_TIMEOUT_MS, encodedPath, findZone, purgeCalls, sendPurge, siteOrigin, warmPages } from "./purge.ts";

Deno.test("the site's origin from the configured address", () => {
  assertEquals(siteOrigin("https://rationmart.in/"), "https://rationmart.in");
  assertEquals(siteOrigin("https://rationmart.in/some/page?x=1"), "https://rationmart.in");
  assertEquals(siteOrigin(""), null);
  assertEquals(siteOrigin("rationmart.in"), null);
  assertEquals(siteOrigin("ftp://rationmart.in"), null);
});

Deno.test("product pages by address, categories by prefix (their ?sub= and filters go with them)", () => {
  const calls = purgeCalls(["/product/toor-dal-1kg", "/category/atta-rice-dal", "/category/atta-rice-dal-dal", "/product/toor-dal-1kg"], "https://rationmart.in");
  assertEquals(calls, [
    { body: { files: ["https://rationmart.in/product/toor-dal-1kg"] }, paths: ["/product/toor-dal-1kg"] },
    { body: { prefixes: ["rationmart.in/category/atta-rice-dal", "rationmart.in/category/atta-rice-dal-dal"] }, paths: ["/category/atta-rice-dal", "/category/atta-rice-dal-dal"] },
  ]);
});

Deno.test("at most 30 to a call, and odd characters encoded once", () => {
  const paths = Array.from({ length: 65 }, (_, i) => `/product/p-${i}`);
  const calls = purgeCalls(paths, "https://rationmart.in");
  assertEquals(calls.map((c) => c.paths.length), [30, 30, 5]);
  assertEquals(purgeCalls(["/product/dal and rice", "/product/a%20b"], "https://x.in")[0].body, { files: ["https://x.in/product/dal%20and%20rice", "https://x.in/product/a%20b"] });
});

Deno.test("one call to Cloudflare: success, a refusal with its reason, no connection", async () => {
  const seen: { url: string; init?: RequestInit }[] = [];
  const ok = (url: string, init?: RequestInit) => {
    seen.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 }));
  };
  assertEquals(await sendPurge(ok, "tok", "zone1", { files: ["https://x.in/product/a"] }), "");
  assertEquals(seen[0].url, "https://api.cloudflare.com/client/v4/zones/zone1/purge_cache");
  assertEquals((seen[0].init?.headers as Record<string, string>).Authorization, "Bearer tok");
  assertEquals(JSON.parse(String(seen[0].init?.body)), { files: ["https://x.in/product/a"] });
  const refused = () => Promise.resolve(new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: "Authentication error" }] }), { status: 403 }));
  assertEquals(await sendPurge(refused, "tok", "zone1", { files: [] }), "Cloudflare answered 403: 10000 Authentication error");
  const down = () => Promise.reject(new Error("connection refused"));
  assertEquals(await sendPurge(down, "tok", "zone1", { files: [] }), "Could not reach Cloudflare: connection refused");
});

Deno.test("the zone found by the domain (www left out)", async () => {
  let asked = "";
  const f = (url: string) => {
    asked = url;
    return Promise.resolve(new Response(JSON.stringify({ result: [{ id: "z9" }] }), { status: 200 }));
  };
  assertEquals(await findZone(f, "tok", "https://www.rationmart.in"), "z9");
  assertEquals(asked, "https://api.cloudflare.com/client/v4/zones?name=rationmart.in");
  assertEquals(await findZone(() => Promise.resolve(new Response("{}", { status: 403 })), "tok", "https://rationmart.in"), null);
});

// rv-home (0159): before the second purge the website is asked for each page once (so its own copy is
// made again), past Cloudflare's saved copy, and a page that cannot be reached never stops the purge.
Deno.test("the website is asked for each page once before the second purge", async () => {
  const seen: { url: string; init?: RequestInit }[] = [];
  const site = (url: string, init?: RequestInit) => {
    seen.push({ url, init });
    return Promise.resolve(new Response("<html></html>", { status: 200 }));
  };
  const n = await warmPages(site, "https://rationmart.in", ["/product/toor-dal-1kg", "/category/atta-rice-dal", "/product/toor-dal-1kg", "/other/x"], 42);
  assertEquals(n, 2);
  assertEquals(seen.map((s) => s.url), ["https://rationmart.in/product/toor-dal-1kg?_purge=42", "https://rationmart.in/category/atta-rice-dal?_purge=42"]);
  assertEquals((seen[0].init?.headers as Record<string, string>)["Cache-Control"], "no-cache");
  const down = () => Promise.reject(new Error("connection refused"));
  assertEquals(await warmPages(down, "https://rationmart.in", ["/product/a"], 1), 0);
  assertEquals(await warmPages(site, "https://rationmart.in", [], 1), 0);
});

Deno.test("build pay: a slug with a stray % is purged as written and never stops the run", () => {
  assertEquals(encodedPath("/product/flat-50%-off"), "/product/flat-50%25-off");
  assertEquals(encodedPath("/product/caf%C3%A9"), "/product/caf%C3%A9");
  const calls = purgeCalls(["/product/flat-50%-off", "/category/dal"], "https://rationmart.in");
  assertEquals(calls[0].body, { files: ["https://rationmart.in/product/flat-50%25-off"] });
});

Deno.test("build pay (P9): Cloudflare's calls carry a time limit", async () => {
  const signals: (AbortSignal | null | undefined)[] = [];
  const f = (_url: string, init?: RequestInit) => {
    signals.push(init?.signal);
    return Promise.resolve(Response.json({ success: true, result: [{ id: "zone1" }] }));
  };
  assertEquals(await findZone(f, "tok", "https://rationmart.in"), "zone1");
  assertEquals(await sendPurge(f, "tok", "zone1", { files: ["https://rationmart.in/product/x"] }), "");
  assertEquals(signals.length, 2);
  assertEquals(signals.every((s) => s instanceof AbortSignal), true);
  assertEquals(CLOUDFLARE_TIMEOUT_MS, 10_000);
  // A call that never answers in time is an answer, not a stuck run.
  const stuck = () => Promise.reject(new DOMException("timed out", "TimeoutError"));
  assertEquals(await findZone(stuck, "tok", "https://rationmart.in"), null);
  assertEquals((await sendPurge(stuck, "tok", "zone1", { files: [] })).startsWith("Could not reach Cloudflare"), true);
});
