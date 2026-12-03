// rv-share review: a shared map (website /track/<token> and the app's shared view) stops asking
// share_track once the link stopped working or the order ended; a network failure is asked again.
// Run: node --test scripts/rv-share.test.mjs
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

const pin = { lat: 17.4, lng: 78.4 };
const rider = { lat: 17.41, lng: 78.41, heading: null, updated_at: "2026-12-03T10:00:00Z" };

test("the shared map asks every 10 s on the way, 30 s before pickup, never once ended", () => {
  assert.equal(T.sharedTrackRefetchMs({ destination: pin, rider }), 10_000);
  assert.equal(T.sharedTrackRefetchMs({ destination: pin, rider: null }), 30_000);
  assert.equal(T.sharedTrackRefetchMs({ destination: null, rider: null }), false);
  assert.equal(T.sharedTrackRefetchMs(null), false);
});

test("a link turned off, expired or unknown while the page is open: no more asking", () => {
  for (const code of ["SHARE_OFF", "SHARE_EXPIRED", "SHARE_NOT_FOUND"]) {
    assert.equal(T.sharedTrackRefetchMs({ destination: pin, rider }, new Error(code)), false, code);
  }
  // A network failure keeps the last map and tries again by itself.
  assert.equal(T.sharedTrackRefetchMs({ destination: pin, rider }, new Error("Failed to fetch")), 10_000);
});
