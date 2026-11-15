// The delivery promise range and the busy rule on the website and in the app (packages/api, 0081),
// and the "are you human?" token plumbing for login codes (packages/api/src/humanCheck.ts, point 61).
// Run: node --test scripts/busy.test.mjs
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
const S = await import("../packages/api/src/stores.ts");
const Sec = await import("../packages/api/src/sections.ts");
const H = await import("../packages/api/src/humanCheck.ts");
const C = await import("../packages/api/src/storeControl.ts");

const store = { id: "s1", name: "RATION Central", code: "RC01", is_open: true, promised_minutes: 15, min_order_amount: 0, delivery_fee: 0, free_delivery_above: 0, opens_at: "00:00", closes_at: "00:00", distance_m: 100 };

test("the promise is a range: the store's, or the stretched one while riders are busy", () => {
  assert.equal(S.promiseRange(10, 15), "10–15 minutes");
  assert.equal(S.promiseRange(15, 15), "15 minutes");
  assert.equal(S.promiseRange(null, 15, "min"), "15 min");
  assert.equal(S.promiseLabel(store), "15 minutes", "before the busy answer arrives: the end only");
  assert.equal(S.promiseLabel({ ...store, promise_from: 10, promise_to: 15 }), "10–15 minutes");
  assert.equal(S.promiseLabel({ ...store, busy_state: "stretched", promise_from: 20, promise_to: 25 }), "20–25 minutes");
  assert.equal(Sec.deliveryPromise("ten_min", { ...store, promise_from: 10, promise_to: 15 }), "Delivery in 10–15 min");
  assert.equal(Sec.deliveryPromise("two_day", store), "Delivery in 2 days, in your slot", "2-day is not a range");
});

test("paused: the real reason and when to try again; normal and stretched take orders", () => {
  assert.equal(S.busyNotice({ busy_state: "paused_busy", retry_minutes: 10 }), "All our riders are busy right now. Try again in about 10 minutes.");
  assert.equal(S.busyNotice({ busy_state: "paused_no_riders", retry_minutes: 15 }), "No riders are available right now. Try again in about 15 minutes.");
  assert.equal(S.busyNotice({ busy_state: "stretched", retry_minutes: null }), null);
  assert.equal(S.busyNotice({ busy_state: "normal" }), null);
  assert.equal(S.busyNotice(null), null);
  // The "Closed for now" notice carries it while the store is open; a closed store says closed.
  assert.equal(S.closedNotice({ open_state: "open", busy_state: "paused_busy", retry_minutes: 10 }), "All our riders are busy right now. Try again in about 10 minutes.");
  assert.equal(S.closedNotice({ open_state: "closed_now", busy_state: "paused_busy", retry_minutes: 10 }), "Closed for now");
  assert.equal(S.closedNotice({ open_state: "open", busy_state: "stretched" }), null);
  assert.match(S.closedHint({ open_state: "open", busy_state: "paused_no_riders" }), /opens again by itself/);
  assert.match(S.closedHint({ open_state: "closed_hours" }), /opens then/);
  assert.match(S.closedHint({ open_state: "closed_now" }), /when the store opens again/);
});

test("the busy answer joins each location by id; locations it does not mention stay as they were", () => {
  const out = S.withBusy([store, { ...store, id: "gd" }], [{ id: "s1", state: "paused_no_riders", promise_from: 10, promise_to: 15, retry_minutes: 15 }]);
  assert.equal(out[0].busy_state, "paused_no_riders");
  assert.equal(out[0].retry_minutes, 15);
  assert.equal(out[1].busy_state, undefined);
});

test("refused orders: RIDERS_BUSY and NO_RIDERS from place-order or a database call (describeOrderError uses these)", () => {
  // place-order answers { error: "RIDERS_BUSY", message: "10" } (an OrderError in the apps).
  const busy = Object.assign(new Error("10"), { code: "RIDERS_BUSY" });
  assert.deepEqual(S.ridersPaused(busy), { code: "RIDERS_BUSY", minutes: 10 });
  assert.equal(S.ridersPausedText(S.ridersPaused(busy)), "All our riders are busy right now. Try again in about 10 minutes. Your cart is saved.");
  const none = { code: "P0001", message: "NO_RIDERS:15" }; // a photo list, straight from the database
  assert.deepEqual(S.ridersPaused(none), { code: "NO_RIDERS", minutes: 15 });
  assert.equal(S.ridersPausedText(S.ridersPaused(none)), "No riders are available right now. Try again in about 15 minutes. Your cart is saved.");
  assert.equal(S.ridersPaused(Object.assign(new Error("Dal"), { code: "OUT_OF_STOCK" })), null);
  assert.equal(S.ridersPaused({ message: "STORE_CLOSED" }), null);
});

test("the busy log reads plainly", () => {
  assert.equal(C.busyReasonLabel({ reason: "over_pause", open_orders: 6, riders: 1, per_rider_limit: 5 }), "6 open orders, 1 rider online: over 5 per rider");
  assert.equal(C.busyReasonLabel({ reason: "no_riders", open_orders: 2, riders: 0, per_rider_limit: null }), "No rider online (2 open orders)");
  assert.equal(C.busyReasonLabel({ reason: "rule_off", open_orders: 0, riders: 0, per_rider_limit: null }), "The rule was switched off");
  assert.match(C.describeBusyError("BAD_RULES"), /must start before it ends/);
});

test("human check: off without a site key; the token goes into the code request only when there is one", () => {
  assert.equal(H.humanCheckOn(""), false);
  assert.equal(H.humanCheckOn("   "), false);
  assert.equal(H.humanCheckOn(undefined), false);
  assert.equal(H.humanCheckOn("0x4AAAA"), true);
  assert.deepEqual(H.otpOptions(), { channel: "sms" }, "off: exactly today's request");
  assert.deepEqual(H.otpOptions({ captchaToken: null }), { channel: "sms" });
  assert.deepEqual(H.otpOptions({ captchaToken: "tok" }), { channel: "sms", captchaToken: "tok" });
  assert.deepEqual(H.otpOptions({ captchaToken: "tok", shouldCreateUser: false }), { channel: "sms", shouldCreateUser: false, captchaToken: "tok" });
  assert.deepEqual(H.otpOptions({ shouldCreateUser: false }), { channel: "sms", shouldCreateUser: false });
});

test("human check: the login service's refusal reads plainly (apps without the check are told to update)", () => {
  const refused = { message: "captcha protection: request disallowed (no captcha response)" };
  assert.equal(H.isHumanCheckError(refused), true);
  assert.equal(H.loginCodeError(refused), H.HUMAN_CHECK_FAILED);
  assert.equal(H.loginCodeError(refused, true), H.HUMAN_CHECK_APP_UPDATE);
  assert.equal(H.loginCodeError({ message: "Signups not allowed for otp" }), "Signups not allowed for otp");
  assert.equal(H.isHumanCheckError(null), false);
});

test("human check: the app's web view gets the token from /human-check, and nothing else", () => {
  assert.equal(H.humanCheckPageUrl("https://rationmart.in/"), "https://rationmart.in/human-check");
  assert.equal(H.humanCheckToken(H.humanCheckMessage("abc.def")), "abc.def");
  assert.equal(H.humanCheckToken({ type: "ration-human-check", token: "t" }), "t");
  assert.equal(H.humanCheckToken('{"type":"other","token":"t"}'), null);
  assert.equal(H.humanCheckToken('{"type":"ration-human-check","token":""}'), null);
  assert.equal(H.humanCheckToken("not json"), null);
  assert.equal(H.humanCheckToken(42), null);
  assert.equal(H.humanCheckToken(H.humanCheckMessage("x".repeat(5000))), null, "no huge tokens");
});
