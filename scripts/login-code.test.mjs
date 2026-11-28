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
