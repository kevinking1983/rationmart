// The website's checkout, Account and sharing words (w-account build, wave 2 of the redesign):
// the delivery partner's note, what an order saves, someone else's address, the Account header's
// words and the share helpers. Run: node --test scripts/w-account.test.mjs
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
const R = await import("../apps/web/src/components/checkout/checkoutRules.ts");
const F = await import("../apps/web/src/components/account/format.ts");
const S = await import("../apps/web/src/lib/share.ts");

test("the note the delivery partner sees: tiles in their own order, then what was typed", () => {
  assert.equal(R.orderNote([], ""), null);
  assert.equal(R.orderNote([], "   "), null);
  assert.equal(R.orderNote(["Pet at home", "Avoid calling"], ""), "Avoid calling. Pet at home");
  assert.equal(R.orderNote(["Leave at the door"], " Blue gate "), "Leave at the door. Blue gate");
  assert.equal(R.orderNote([], "x".repeat(300)).length, 200);
});

test("your savings on this order: MRP, the coupon and a waived delivery fee, never counted twice", () => {
  const bill = (item_savings, discount, delivery_fee) => ({ item_savings, discount, delivery_fee });
  // Free delivery above the store's amount: the usual fee counts as saved.
  assert.equal(R.orderSavings(bill(14600, 0, 0), 2500), 17100);
  // Delivery paid: only MRP and the coupon.
  assert.equal(R.orderSavings(bill(14600, 5000, 2500), 2500), 19600);
  // A free-delivery coupon: its discount already is the fee.
  assert.equal(R.orderSavings(bill(0, 2500, 0), 2500, true), 2500);
  // A store with no delivery fee saves nothing on delivery.
  assert.equal(R.orderSavings(bill(100, 0, 0), 0), 100);
});

const ready = { ...R.EMPTY_RECEIVER, name: "Ravi Kumar", phone: "9848012345", house: "Plot 14", floor: 3, lift: false, point: { lat: 17.46, lng: 78.36, label: "Kondapur", line1: "Kondapur, Hyderabad", city: "Hyderabad", state: "Telangana", pincode: "500084" } };

test("someone else: what is missing before Deliver to <name>", () => {
  assert.equal(R.receiverProblem(R.EMPTY_RECEIVER), "Add who receives it.");
  assert.equal(R.receiverProblem({ ...ready, phone: "12345" }), "Add their 10-digit mobile number.");
  assert.equal(R.receiverProblem({ ...ready, point: null }), "Choose where to deliver.");
  assert.equal(R.receiverProblem({ ...ready, house: " " }), "Add the house, flat or building.");
  assert.equal(R.receiverProblem({ ...ready, point: { ...ready.point, pincode: "" } }), "Add the 6-digit pincode.");
  assert.equal(R.receiverProblem(ready), null);
  // leftovers build (0185): the floor and the lift, as the address forms ask them.
  assert.equal(R.receiverProblem({ ...ready, floor: null }), "Choose the floor (Ground if it is a house).");
  assert.equal(R.receiverProblem({ ...ready, lift: null }), "Choose Yes or No for the lift.");
  assert.equal(R.receiverProblem({ ...ready, floor: 0, lift: null }), null);
});

test("someone else's address: kind someone_else, saved or one-time, never the default, the request kept", () => {
  const a = R.receiverAddress({ ...ready, save: false, requestId: "req-1", landmark: " Near the park " });
  assert.equal(a.kind, "someone_else");
  assert.equal(a.saved, false);
  assert.equal(a.is_default, false);
  assert.equal(a.recipient_name, "Ravi Kumar");
  assert.equal(a.recipient_phone, "+919848012345");
  assert.equal(a.line1, "Plot 14");
  assert.equal(a.line2, "Kondapur, Hyderabad");
  assert.equal(a.landmark, "Near the park");
  assert.equal(a.location_request_id, "req-1");
  assert.equal(a.floor, 3);
  assert.equal(a.lift, false);
  assert.equal(R.receiverAddress({ ...ready, floor: 0, lift: true }).lift, null);
  assert.equal(R.receiverAddress(ready).saved, true);
});

test("the Account header's words", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(F.ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "31st"]);
  assert.equal(F.dayOfMonth("2026-12-01"), "the 1st");
  const now = new Date("2026-11-28T10:00:00+05:30");
  assert.equal(F.sinceMonth("2026-03-04T10:00:00Z", now), "since March");
  assert.equal(F.sinceMonth("2025-08-04T10:00:00Z", now), "since August 2025");
  assert.equal(F.initialOf("lakshmi devi"), "L");
  assert.equal(F.initialOf(null), "R");
});

test("sharing: the WhatsApp link carries the whole message; what to say after a share", () => {
  const msg = "Hi Ravi, follow it here: https://rationmart.in/track/abc?x=1&y=2";
  assert.equal(decodeURIComponent(S.whatsappLink(msg).replace("https://wa.me/?text=", "")), msg);
  assert.match(S.shareNote("copied"), /Copied/);
  assert.equal(S.shareNote("shared"), null);
  assert.equal(S.shareNote("cancelled"), null);
});
