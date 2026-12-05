// The waitlist without a login (packages/api/src/waitlistOpen.ts, waitlist build): the phone rule,
// the call to the waitlist-join function and the visitor's words; honest while Opening soon
// (openingSoon.ts). Run: node --test scripts/waitlist.test.mjs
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
const W = await import("../packages/api/src/waitlistOpen.ts");
const O = await import("../packages/api/src/openingSoon.ts");

test("real Indian mobiles only: 10 digits from 6 to 9, with +91, 0 or spaces in front", () => {
  assert.equal(W.waitlistPhone("98765 43210"), "9876543210");
  assert.equal(W.waitlistPhone("+91 98765-43210"), "9876543210");
  assert.equal(W.waitlistPhone("09876543210"), "9876543210");
  assert.equal(W.waitlistPhone("6000000000"), "6000000000");
  for (const bad of ["5876543210", "987654321", "98765432101", "", "abcdefghij", "0123456789"]) assert.equal(W.waitlistPhone(bad), null, bad);
});

const client = (answer) => {
  const calls = [];
  return { calls, functions: { invoke: async (name, a) => (calls.push([name, a.body]), answer) } };
};
const form = { name: " Ravi ", phone: "9876543210", area: " Kondapur ", consent: true };

test("joins through the waitlist-join function, with the token only from the website", async () => {
  const c = client({ data: { status: "joined" }, error: null });
  assert.equal(await W.joinOpenWaitlist(c, form, { from: "web", device: "browser-1", token: "tok" }), "joined");
  assert.equal(c.calls[0][0], "waitlist-join");
  assert.deepEqual(c.calls[0][1], { name: "Ravi", phone: "9876543210", area: "Kondapur", lat: null, lng: null, pincode: null, consent: true, from: "web", device: "browser-1", token: "tok" });
  const a = client({ data: { status: "already" }, error: null });
  assert.equal(await W.joinOpenWaitlist(a, form, { from: "app", device: "install-1" }), "already");
  assert.equal("token" in a.calls[0][1], false);
});

test("a refusal carries its code; no answer is a lost connection", async () => {
  const refused = (status, body) => client({ data: null, error: { context: new Response(JSON.stringify(body), { status }) } });
  await assert.rejects(() => W.joinOpenWaitlist(refused(429, { error: "DAILY_LIMIT" }), form, { from: "app", device: "install-1" }), (e) => e.code === "DAILY_LIMIT");
  await assert.rejects(() => W.joinOpenWaitlist(refused(400, { error: "captcha_failed", code: "captcha_failed" }), form, { from: "web", device: "b-1" }), (e) => e.code === "captcha_failed");
  await assert.rejects(() => W.joinOpenWaitlist(client({ data: null, error: { message: "Failed to fetch" } }), form, { from: "web", device: "b-1" }), (e) => e.code === "OFFLINE");
});

test("the visitor's words", () => {
  assert.equal(W.describeOpenWaitlistError(new W.OpenWaitlistError("DAILY_LIMIT")), "This phone or computer has added enough numbers for today. Please try again tomorrow.");
  assert.equal(W.describeOpenWaitlistError(new W.OpenWaitlistError("captcha_failed")), "Please finish the check that you are human, then try again.");
  assert.equal(W.describeOpenWaitlistError(new W.OpenWaitlistError("INVALID_PHONE")), "Enter a 10-digit Indian mobile number.");
  assert.match(W.describeOpenWaitlistError(new W.OpenWaitlistError("WHATEVER")), /Something went wrong/);
  assert.equal(W.openWaitlistDone("already", "Kondapur "), "You're already on the list for Kondapur.");
  assert.equal(W.openWaitlistDone("joined", "Kondapur"), "You're on the list for Kondapur. We'll send you one message when we open there.");
  // Design system section 8: no exclamation marks in what we say.
  for (const t of [W.OPEN_WAITLIST_CONSENT, W.OPEN_WAITLIST_PRIVACY, W.openWaitlistDone("joined", "X")]) assert.equal(t.includes("!"), false);
});

test("the planned area the chosen place mentions", () => {
  assert.equal(W.matchPlannedArea(["Kondapur", "Gachibowli"], "Flat 4, Kondapur, Hyderabad"), "Kondapur");
  assert.equal(W.matchPlannedArea(["Kondapur"], "Madhapur"), null);
  assert.equal(W.matchPlannedArea(["Kondapur"], null), null);
});

test("the download: one row per sign-up with the number as +91", () => {
  const rows = W.openWaitlistCsv([{ id: "1", name: "Ravi", phone: "919876543210", area: "Kondapur", pincode: null, lat: null, lng: null, source: "app", created_at: "2026-12-03T10:00:00Z", open_message: null, open_queued_at: null, open_sent_at: null }]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1].slice(0, 7), ["Ravi", "+91 9876543210", "Kondapur", null, "app", "2026-12-03T10:00:00Z", "not yet"]);
});

test("honest while Opening soon: the claim, or Opening soon in the city", () => {
  assert.equal(O.honestPromise({ on: true, city: "Hyderabad", areas: [] }, "Delivery in 10–15 min"), "Opening soon in Hyderabad");
  assert.equal(O.honestPromise({ on: false, city: "Hyderabad", areas: [] }, "Delivery in 10–15 min"), "Delivery in 10–15 min");
  assert.equal(O.honestPromise(null, "In 10 minutes"), "In 10 minutes");
});

// waitlist build (0175, review point 132): told by location when a store opens.
test("the app's notification token goes with an app sign-up only; SPOT_REQUIRED has its words", async () => {
  const c = client({ data: { status: "joined" }, error: null });
  await W.joinOpenWaitlist(c, { ...form, lat: 17.4, lng: 78.3, push_token: "ExponentPushToken[x]" }, { from: "app", device: "install-1" });
  assert.equal(c.calls[0][1].push_token, "ExponentPushToken[x]");
  await W.joinOpenWaitlist(c, { ...form, push_token: "ExponentPushToken[x]" }, { from: "web", device: "browser-1" });
  assert.equal("push_token" in c.calls[1][1], false);
  await W.joinOpenWaitlist(c, form, { from: "app", device: "install-1" });
  assert.equal("push_token" in c.calls[2][1], false);
  assert.match(W.describeOpenWaitlistError(new W.OpenWaitlistError("SPOT_REQUIRED")), /spot on the map/);
  assert.match(W.describeOpenWaitlistAdminError({ message: "BY_LOCATION" }), /by location/);
});

test("the website's list says it sends nothing; the app's says how it tells", () => {
  assert.match(W.openWaitlistDoneWeb("joined", "Kondapur"), /join the list in the RationMart app/);
  assert.equal(W.openWaitlistDoneWeb("already", "Kondapur"), "You're already on the list for Kondapur.");
  assert.match(W.OPEN_WAITLIST_PRIVACY_WEB, /sends no messages/);
  for (const t of [W.OPEN_WAITLIST_CONSENT_WEB, W.OPEN_WAITLIST_PRIVACY_WEB, W.OPEN_WAITLIST_WEB_NOTE, W.OPEN_WAITLIST_SPOT_FIRST, W.openWaitlistDoneWeb("joined", "X")]) {
    assert.equal(t.includes("!"), false, t);
  }
});

test("the download: the spot, the store that told them, the app notification and the SMS", () => {
  const rows = W.openWaitlistCsv([{ id: "1", name: "Ravi", phone: "919876543210", area: "Kondapur", pincode: null, lat: 17.4, lng: 78.3, source: "app", created_at: "2026-12-03T10:00:00Z",
    open_message: "sent", open_queued_at: "2026-12-05T10:00:00Z", open_sent_at: "2026-12-05T10:01:00Z", store_name: "RationMart Kondapur", push_state: "sent", sms_skipped: true }]);
  assert.deepEqual(rows[0].slice(9, 13), ["spot", "told_by_store", "app_notification", "sms"]);
  assert.deepEqual(rows[1].slice(9, 13), ["yes", "RationMart Kondapur", "sent", "skipped"]);
  assert.deepEqual(rows[0].slice(-2), ["business", "business_type"]);
});
