// B2B only after login and a GSTIN (0099): the GSTIN check character on screen matches the
// database's (public.gstin_valid), the messages for a mistyped number, and who B2B opens for.
// Run: node --test scripts/b2b-gstin.test.mjs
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
const B = await import("../packages/api/src/b2b.ts");

test("the check character: correct GSTINs pass, a mistyped or made-up one fails", () => {
  for (const g of ["27AAPFU0939F1ZV", "29ABCDE1234F1ZW", "29AAGCB7383J1Z4", "33AAACH7409R1Z8", B.GSTIN_EXAMPLE]) assert.ok(B.gstinValid(g), g);
  // Only one last character fits.
  const C = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  assert.deepEqual([...C].filter((c) => B.gstinValid(`27AAPFU0939F1Z${c}`)), ["V"]);
  for (const g of ["29ABCDE1234F1Z5", "27AAPFU0938F1ZV", "27AAPUF0939F1ZV", "27aapfu0939f1zv", "27AAPFU0939F1V", "", null, undefined]) assert.equal(B.gstinValid(g), false, String(g));
});

test("what the save says before it goes to the server", () => {
  assert.equal(B.businessProfileProblem("", "27AAPFU0939F1ZV"), "Enter your business name.");
  assert.equal(B.businessProfileProblem("Gate Cafe", " "), "Enter your GSTIN.");
  assert.match(B.businessProfileProblem("Gate Cafe", "27AAPFU0939") ?? "", /15 letters and numbers/);
  assert.match(B.businessProfileProblem("Gate Cafe", "29ABCDE1234F1Z5") ?? "", /does not look right/);
  assert.equal(B.businessProfileProblem("Gate Cafe", " 27aapfu 0939f1zv"), null, "typed in small letters with spaces: fine");
  assert.equal(B.tidyGstin(" 27aapfu 0939f1zv"), "27AAPFU0939F1ZV");
  assert.match(B.describeBusinessError(new Error("GSTIN_INVALID")), /does not look right/);
  assert.match(B.describeBusinessError({ message: "GSTIN_REQUIRED" }), /Enter your GSTIN/);
});

test("B2B opens after login and a GSTIN that passes", () => {
  assert.equal(B.b2bAccessFor(false, null), "login");
  assert.equal(B.b2bAccessFor(true, null), "business");
  assert.equal(B.b2bAccessFor(true, { business_name: "Old Traders", gstin: null }), "business");
  assert.equal(B.b2bAccessFor(true, { business_name: "Old Traders", gstin: "29ABCDE1234F1Z5" }), "business", "an old made-up GSTIN");
  // b2border (0151): and the type of business (a must on the business form).
  assert.equal(B.b2bAccessFor(true, { business_name: "Gate Cafe", gstin: "29ABCDE1234F1ZW" }), "business", "no type of business yet");
  assert.equal(B.b2bAccessFor(true, { business_name: "Gate Cafe", gstin: "29ABCDE1234F1ZW", business_type: "tea_cafe" }), "ok");
  assert.equal(B.B2B_LOGIN_TEXT, "B2B is for GST-registered businesses. Log in to continue.");
});
