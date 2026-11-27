// Orders for family or someone else (0120, forothers build): the shared links open in the app, the
// links and share messages, the order's for_whom from the address kind, and plain error sentences.
// Run: node --test scripts/forothers.test.mjs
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
const F = await import("../packages/api/src/forOthers.ts");
const B = await import("../packages/api/src/browse.ts");
const A = await import("../packages/api/src/appDownload.ts");

const token = "0b0e9a4e6c1d4f7e9d7b0d8c5c4a1e22";

test("shared order and location links open the same screens in the app", () => {
  assert.equal(B.appPathFor(`https://rationmart.in/track/${token}`), `/track/${token}`);
  assert.equal(B.appPathFor(`https://rationmart.in/where/${token}/?utm=wa`), `/where/${token}`);
  assert.equal(B.appPathFor("https://rationmart.in/track/not-a-token"), "/");
  assert.equal(B.appPathFor(`https://rationmart.in/where/${token.toUpperCase()}`), "/");
  assert.ok(B.APP_LINK_PATHS.includes("/track/") && B.APP_LINK_PATHS.includes("/where/"));
  // The app's own scheme passes through unchanged (the website's "Open in the app").
  assert.equal(B.appPathFor(`ration://track/${token}`), `ration://track/${token}`);
});

test("links and share messages", () => {
  assert.equal(F.orderShareUrl("https://rationmart.in/", token), `https://rationmart.in/track/${token}`);
  assert.equal(F.locationRequestUrl("https://rationmart.in", token), `https://rationmart.in/where/${token}`);
  assert.equal(F.appSchemeUrl("ration", `/track/${token}`), `ration://track/${token}`);
  assert.ok(F.SHARE_TOKEN.test(token) && !F.SHARE_TOKEN.test("abc"));
  const m = F.orderShareMessage("https://rationmart.in/track/x", "Ravi Kumar");
  assert.ok(m.startsWith("Hi Ravi, ") && m.endsWith("https://rationmart.in/track/x"), m);
  assert.ok(F.locationRequestMessage("https://rationmart.in/where/x", " ").startsWith("I'd like to send you"));
});

test("who the order is for follows the address kind", () => {
  assert.equal(F.forWhomOfKind("mine"), "me");
  assert.equal(F.forWhomOfKind("family"), "family");
  assert.equal(F.forWhomOfKind("someone_else"), "someone_else");
  assert.equal(F.forWhomOfKind(undefined), "me");
  assert.deepEqual(F.FOR_WHOM_CHOICES.map((c) => c.value), ["me", "family", "someone_else"]);
  assert.equal(F.firstName("  Ravi   Kumar "), "Ravi");
  assert.equal(F.firstName(""), null);
});

test("errors read as plain sentences", () => {
  assert.equal(F.describeForOthersError({ message: "SHARE_EXPIRED" }), "This order was delivered a while ago, so the link has stopped working.");
  assert.equal(F.describeForOthersError(new Error("NOT_AUTHENTICATED")), "Please log in to the RationMart app to open this.");
  assert.equal(F.describeForOthersError(new Error("Something odd")), "Something odd");
});

test("the website's track and where pages never open the get-the-app popup", () => {
  assert.equal(A.appPopupBlocked(`/track/${token}`), true);
  assert.equal(A.appPopupBlocked(`/where/${token}`), true);
  assert.equal(A.appPopupBlocked("/tracking-help"), false);
});
