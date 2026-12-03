import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";

import { HttpError } from "../_shared/http.ts";
import { computeEta, createRouteCache, haversine, routeKey, type RoutePoints } from "./eta.ts";
import { handleEta, type EtaDeps } from "./handler.ts";

const at = "2026-12-03T10:00:00Z";
const points = (over: Partial<RoutePoints> = {}): RoutePoints => ({
  rider: { lat: 17.4, lng: 78.4, updated_at: at },
  destination: { lat: 17.41, lng: 78.41 },
  stops: [],
  stops_before: 0,
  stop_min: 4,
  ...over,
});

const osrmOk = (distance: number, duration: number) => {
  const urls: string[] = [];
  const fn = ((url: string) => {
    urls.push(String(url));
    return Promise.resolve(new Response(JSON.stringify({ code: "Ok", routes: [{ distance, duration }] })));
  }) as unknown as typeof fetch;
  return { fn, urls };
};

/** A road map that never answers: only the timeout ends the wait. */
const osrmSilent = ((_url: string, init?: RequestInit) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")));
  })) as unknown as typeof fetch;

Deno.test("the road answer: minutes and km by road", async () => {
  const { fn, urls } = osrmOk(1820, 330);
  const eta = await computeEta(points(), { osrmUrl: "http://osrm:5000/", cache: createRouteCache(), fetch: fn });
  assertEquals(eta, { on_the_way: true, source: "road", minutes: 6, metres: 1820, stops_before: 0, updated_at: at });
  assertEquals(urls[0], "http://osrm:5000/route/v1/driving/78.400000,17.400000;78.410000,17.410000?overview=false&steps=false");
});

Deno.test("through the drop before yours, with the minutes at that door", async () => {
  const { fn, urls } = osrmOk(3000, 600);
  const eta = await computeEta(points({ stops: [{ lat: 17.405, lng: 78.402 }], stops_before: 1, stop_min: 4 }), { osrmUrl: "http://osrm:5000", cache: createRouteCache(), fetch: fn });
  assert(eta.on_the_way);
  assertEquals(eta.minutes, 14);
  assertEquals(eta.stops_before, 1);
  assert(urls[0].includes("78.400000,17.400000;78.402000,17.405000;78.410000,17.410000"), urls[0]);
  // The other drop's point never goes back to the caller.
  assert(!JSON.stringify(eta).includes("17.405"));
});

Deno.test("the road map does not answer in time: the distance only, never a guessed time", async () => {
  const started = Date.now();
  const eta = await computeEta(points(), { osrmUrl: "http://osrm:5000", cache: createRouteCache(), fetch: osrmSilent, timeoutMs: 50 });
  assert(Date.now() - started < 2000);
  assert(eta.on_the_way);
  assertEquals(eta.source, "distance");
  assertEquals(eta.minutes, null);
  assertEquals(eta.metres, Math.round(haversine(points().rider, points().destination)));
});

Deno.test("no road map set, a refusal or a route it cannot find: the distance only", async () => {
  const off = await computeEta(points(), { osrmUrl: null, cache: createRouteCache() });
  assert(off.on_the_way && off.source === "distance" && off.minutes === null);
  const refused = (() => Promise.resolve(new Response("down", { status: 503 }))) as unknown as typeof fetch;
  const r1 = await computeEta(points(), { osrmUrl: "http://osrm:5000", cache: createRouteCache(), fetch: refused });
  assert(r1.on_the_way && r1.source === "distance");
  const noRoute = (() => Promise.resolve(new Response(JSON.stringify({ code: "NoRoute" })))) as unknown as typeof fetch;
  const r2 = await computeEta(points(), { osrmUrl: "http://osrm:5000", cache: createRouteCache(), fetch: noRoute });
  assert(r2.on_the_way && r2.source === "distance");
});

Deno.test("not on its way: nothing to show", async () => {
  assertEquals(await computeEta(null, { osrmUrl: "http://osrm:5000", cache: createRouteCache() }), { on_the_way: false });
});

Deno.test("the cache: one road question per route; a silent road map is not asked again for a while", async () => {
  let now = 1_000_000;
  const cache = createRouteCache(() => now);
  const { fn, urls } = osrmOk(1000, 120);
  await computeEta(points(), { osrmUrl: "http://osrm:5000", cache, fetch: fn });
  // A few metres of GPS jitter: the same answer.
  await computeEta(points({ rider: { lat: 17.40001, lng: 78.40002, updated_at: at } }), { osrmUrl: "http://osrm:5000", cache, fetch: fn });
  assertEquals(urls.length, 1);
  now += 31_000;
  await computeEta(points(), { osrmUrl: "http://osrm:5000", cache, fetch: fn });
  assertEquals(urls.length, 2);

  let asked = 0;
  const silent = ((url: string, init?: RequestInit) => {
    asked++;
    return (osrmSilent as unknown as (u: string, i?: RequestInit) => Promise<Response>)(url, init);
  }) as unknown as typeof fetch;
  const far = points({ destination: { lat: 17.5, lng: 78.5 } });
  await computeEta(far, { osrmUrl: "http://osrm:5000", cache, fetch: silent, timeoutMs: 20 });
  await computeEta(far, { osrmUrl: "http://osrm:5000", cache, fetch: silent, timeoutMs: 20 });
  assertEquals(asked, 1);
  now += 16_000;
  await computeEta(far, { osrmUrl: "http://osrm:5000", cache, fetch: silent, timeoutMs: 20 });
  assertEquals(asked, 2);
  assertEquals(routeKey([{ lat: 17.123456, lng: 78.654321 }]), "78.6543,17.1235");
});

const deps = (over: Partial<EtaDeps> = {}): EtaDeps & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    osrmUrl: null,
    cache: createRouteCache(),
    pointsByToken: (t) => {
      calls.push(`token:${t}`);
      return Promise.resolve(points());
    },
    checkOrder: (id) => {
      calls.push(`check:${id}`);
      return Promise.resolve();
    },
    pointsByOrder: (id) => {
      calls.push(`order:${id}`);
      return Promise.resolve(points());
    },
    ...over,
  };
};

Deno.test("who may ask: a share link, or a person checked for the order", async () => {
  const d = deps();
  const token = "0123456789abcdef0123456789abcdef";
  assert((await handleEta(d, { token })).on_the_way);
  const id = "6f1c1d2e-3b4a-4c5d-8e9f-0a1b2c3d4e5f";
  await handleEta(d, { order_id: id });
  assertEquals(d.calls, [`token:${token}`, `check:${id}`, `order:${id}`]);

  const refused = deps({ checkOrder: () => Promise.reject(new HttpError(403, "FORBIDDEN")) });
  await assertRejects(() => handleEta(refused, { order_id: id }), HttpError, "FORBIDDEN");
  assertEquals(refused.calls, []);
  await assertRejects(() => handleEta(d, { token: "nope" }), HttpError, "SHARE_NOT_FOUND");
  await assertRejects(() => handleEta(d, { order_id: "1; drop" }), HttpError, "BAD_REQUEST");
  await assertRejects(() => handleEta(d, null), HttpError, "BAD_REQUEST");
});
