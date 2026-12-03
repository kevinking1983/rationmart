// The live tracking map's words and map style (packages/api tracking.ts and mapStyle.ts, livemap):
// the road time or the distance only (never a straight-line guess), "1 stop before yours",
// "Last updated location", our own map's style first, and how the app and website ask for the time.
// Run: node --test scripts/livemap.test.mjs
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const T = await import("../packages/api/src/tracking.ts");
const M = await import("../packages/api/src/mapStyle.ts");

test("the time line: the road answer, else the distance only, never a guessed time", () => {
  const road = { on_the_way: true, source: "road", minutes: 6, metres: 1820, stops_before: 0, updated_at: "2026-12-03T10:00:00Z" };
  assert.equal(T.etaLine(road, 1200), "About 6 min · 1.8 km by road");
  const distance = { ...road, source: "distance", minutes: null, metres: 1240 };
  assert.equal(T.etaLine(distance, 999), "1.2 km away");
  // Before the server answers: the straight distance only.
  assert.equal(T.etaLine(null, 1240), "1.2 km away");
  assert.equal(T.etaLine({ on_the_way: false }, 300), "0.3 km away");
  assert.equal(T.etaLine(null, null), null);
  for (const line of [T.etaLine(distance, 1), T.etaLine(null, 5000)]) assert.doesNotMatch(line, /min/);
});

test("stops before yours: a count, never where", () => {
  assert.equal(T.stopsBeforeLine(1), "1 stop before yours");
  assert.equal(T.stopsBeforeLine(2), "2 stops before yours");
  assert.equal(T.stopsBeforeLine(0), null);
  assert.equal(T.stopsBeforeLine(null), null);
  assert.equal(T.stopsBeforeLine(undefined), null);
});

test("Last updated location, in India time", () => {
  assert.equal(T.lastUpdatedLine("2026-12-03T10:02:00Z"), "Last updated location 3:32 pm");
});

test("our own map's style comes first; OpenFreeMap stays the fallback", () => {
  const own = "https://rationmart.in/map-tiles/styles/basic-preview/style.json";
  assert.equal(M.mapStyleFor("osm", undefined, undefined, own), own);
  assert.equal(M.mapStyleFor("ola", "key", undefined, own), own, "no outside map service once ours is set");
  assert.equal(M.mapStyleFor("osm"), "https://tiles.openfreemap.org/styles/liberty");
  assert.equal(M.mapStyleFor("osm", undefined, undefined, ""), "https://tiles.openfreemap.org/styles/liberty");
  assert.equal(M.mapStyleFor("osm", undefined, undefined, "not a url"), "https://tiles.openfreemap.org/styles/liberty");
  assert.match(M.mapStyleFor("ola", "k"), /olamaps/);
});

test("asking for the time: by order or by link; the function's own error code comes through", async () => {
  const asked = [];
  const client = (answer) => ({ functions: { invoke: async (name, opts) => (asked.push([name, opts.body]), answer) } });
  const ok = { data: { on_the_way: false }, error: null };
  await T.createTrackingApi(client(ok)).eta({ orderId: "o1" });
  await T.createTrackingApi(client(ok)).eta({ token: "t1" });
  assert.deepEqual(asked, [["delivery-eta", { order_id: "o1" }], ["delivery-eta", { token: "t1" }]]);
  const refused = { data: null, error: { message: "Edge Function returned a non-2xx status code", context: new Response(JSON.stringify({ error: "SHARE_OFF" }), { status: 400 }) } };
  await assert.rejects(T.createTrackingApi(client(refused)).eta({ token: "t1" }), /SHARE_OFF/);
});

test("the shared map by link: share_track, its refusal as the error", async () => {
  const calls = [];
  const client = (answer) => ({ rpc: async (fn, args) => (calls.push([fn, args]), answer) });
  const data = { status: "picked_up", rider: { lat: 1, lng: 2, heading: null, updated_at: "x" } };
  assert.deepEqual(await T.createTrackingApi(client({ data, error: null })).sharedTrack("abc"), data);
  assert.deepEqual(calls[0], ["share_track", { p_token: "abc" }]);
  await assert.rejects(T.createTrackingApi(client({ data: null, error: { message: "SHARE_EXPIRED" } })).sharedTrack("abc"), /SHARE_EXPIRED/);
});
