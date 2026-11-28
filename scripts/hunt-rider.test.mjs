// hunt-rider (p30 bug hunt): the delivery app dials numbers the phone can call. Numbers are stored
// as 91 and the 10 digits; dialled without the plus, an Indian network does not connect the call.
// Run: node --test scripts/hunt-rider.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

process.removeAllListeners("warning");
const { telUrl } = await import("../apps/rider/src/lib/phone.ts");

test("stored Indian mobiles dial with +91", () => {
  assert.equal(telUrl("919876543210"), "tel:+919876543210");
  assert.equal(telUrl("+919876543210"), "tel:+919876543210");
  assert.equal(telUrl("98765 43210"), "tel:+919876543210");
  assert.equal(telUrl("+91 98765-43210"), "tel:+919876543210");
});

test("short and other numbers stay as they are", () => {
  assert.equal(telUrl("112"), "tel:112");
  assert.equal(telUrl("18001234567"), "tel:18001234567");
  assert.equal(telUrl("04012345678"), "tel:04012345678");
});
