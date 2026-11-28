// Logging in with a code (verifyLoginCode, packages/api/src/openingSoon.ts): a wrong code is answered
// as an error ("That code did not match"), a dropped connection is thrown ("Check your internet").
// Run: node --test scripts/login-code.test.mjs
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
const O = await import("../packages/api/src/openingSoon.ts");

const client = (verify, reviewer = { data: null, error: { message: "no" } }) => ({
  auth: { verifyOtp: async () => verify, setSession: async () => ({ error: null }) },
  functions: { invoke: async () => reviewer },
});
const network = Object.assign(new Error("Failed to fetch"), { name: "AuthRetryableFetchError", status: 0 });
const wrong = Object.assign(new Error("Token has expired or is invalid"), { name: "AuthApiError", status: 403 });

test("a right code logs in", async () => {
  assert.deepEqual(await O.verifyLoginCode(client({ error: null }), "+919800000001", "123456", "customer"), { error: null });
});

test("a wrong code is answered as an error, never thrown", async () => {
  const r = await O.verifyLoginCode(client({ error: wrong }), "+919800000001", "000000", "customer");
  assert.equal(r.error, wrong);
});

test("a dropped connection is thrown, so the screen says to check the internet", async () => {
  await assert.rejects(() => O.verifyLoginCode(client({ error: network }), "+919800000001", "123456", "delivery"), (e) => e === network);
  const down = Object.assign(new Error("Bad gateway"), { name: "AuthApiError", status: 502 });
  await assert.rejects(() => O.verifyLoginCode(client({ error: down }), "+919800000001", "123456", "customer"));
});

test("a reviewer login still works when the SMS code is refused", async () => {
  const r = await O.verifyLoginCode(client({ error: wrong }, { data: { access_token: "a", refresh_token: "b" }, error: null }), "+919800000001", "424242", "customer");
  assert.deepEqual(r, { error: null });
});

test("what counts as a network failure", () => {
  assert.equal(O.isLoginNetworkError(network), true);
  assert.equal(O.isLoginNetworkError({ status: 503 }), true);
  assert.equal(O.isLoginNetworkError(wrong), false);
  assert.equal(O.isLoginNetworkError(null), false);
});

// Asking for a code (requestLoginCode, packages/api/src/humanCheck.ts; login build): the apps and a
// page without the check ask the login service; with a token the website goes through login-code.
const H = await import("../packages/api/src/humanCheck.ts");
const codeClient = ({ otp = { error: null }, fn = { data: { sent: true }, error: null } } = {}) => {
  const calls = [];
  return {
    calls,
    auth: { signInWithOtp: async (a) => (calls.push(["otp", a]), otp) },
    functions: { invoke: async (name, a) => (calls.push([name, a.body]), fn) },
  };
};

test("without a token the code comes straight from the login service (the apps never ask for the check)", async () => {
  const c = codeClient();
  assert.deepEqual(await H.requestLoginCode(c, "+919800000001"), { error: null });
  assert.deepEqual(c.calls, [["otp", { phone: "+919800000001", options: { channel: "sms" } }]]);
  const c2 = codeClient({ otp: { error: Object.assign(new Error("Signups not allowed for otp"), { status: 422, code: "otp_disabled" }) } });
  assert.deepEqual(await H.requestLoginCode(c2, "+919800000001", { shouldCreateUser: false }), { error: { message: "Signups not allowed for otp", status: 422, code: "otp_disabled" } });
  assert.deepEqual(c2.calls[0][1].options, { channel: "sms", shouldCreateUser: false });
});

test("with a token the website asks login-code, and its refusals read like the login service's", async () => {
  const c = codeClient();
  assert.deepEqual(await H.requestLoginCode(c, "+919800000001", { captchaToken: "tok" }), { error: null });
  assert.deepEqual(c.calls, [["login-code", { phone: "+919800000001", token: "tok", shouldCreateUser: true }]]);
  const refused = new Response(JSON.stringify({ error: "captcha_failed", code: "captcha_failed", message: "captcha protection: the check that you are human did not pass" }), { status: 400 });
  const r = await H.requestLoginCode(codeClient({ fn: { data: null, error: { context: refused } } }), "+919800000001", { captchaToken: "old" });
  assert.equal(H.loginCodeError(r.error), H.HUMAN_CHECK_FAILED);
  const tooSoon = new Response(JSON.stringify({ error: "over_sms_send_rate_limit", code: "over_sms_send_rate_limit", message: "Please wait before asking again." }), { status: 429 });
  const r2 = await H.requestLoginCode(codeClient({ fn: { data: null, error: { context: tooSoon } } }), "+919800000001", { captchaToken: "t" });
  assert.deepEqual(r2.error, { message: "Please wait before asking again.", status: 429, code: "over_sms_send_rate_limit" });
  const r3 = await H.requestLoginCode(codeClient({ fn: { data: null, error: { message: "Failed to send a request" } } }), "+919800000001", { captchaToken: "t" });
  assert.match(r3.error.message, /internet connection/);
});

test("an app is never told to finish a check it cannot show", () => {
  const refused = { message: "captcha protection: request disallowed (no captcha response)" };
  assert.doesNotMatch(H.loginCodeError(refused, true), /finish the check/);
  assert.match(H.loginCodeError(refused, true), /website/);
});
