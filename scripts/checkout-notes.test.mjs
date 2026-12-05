// checkout build (0176, next-level review point 127): the delivery note and the ticked tiles kept
// with the address, filled in at checkout, changeable for one order (packages/api/src/deliveryNotes.ts),
// and the "Pay with any UPI app" rule (point 133, the app's checkoutRules.ts).
// Run: node --test scripts/checkout-notes.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

process.removeAllListeners("warning");
const N = await import("../packages/api/src/deliveryNotes.ts");
const R = await import("../apps/mobile/src/components/cart/checkoutRules.ts");

const note = (n, tiles = []) => ({ note: n, tiles });

test("what an address has saved: known tiles only, in their own order", () => {
  assert.deepEqual(N.savedNoteOf(null), note("", []));
  assert.deepEqual(N.savedNoteOf({ delivery_note: "  Gate 2 ", delivery_tiles: ["Pet at home", "Ring twice", "Avoid calling"] }), note("Gate 2", ["Avoid calling", "Pet at home"]));
  assert.deepEqual(N.savedNoteOf({ delivery_note: null, delivery_tiles: null }), note("", []));
  assert.deepEqual([...N.DELIVERY_TILES], [...R.INSTRUCTIONS], "the app's tiles and the saved ones are the same four");
});

test("filled in by themselves when the address is chosen; the customer's own typing is not lost", () => {
  const a = note("Gate 2, tower B", ["Leave at the door"]);
  // Address with a saved note: it fills in.
  assert.deepEqual(N.fillNote(note(""), note(""), a), a);
  // From that address to one with nothing saved: the filled note is not carried over.
  assert.deepEqual(N.fillNote(a, a, note("")), note("", []));
  // Typed for a new family address (nothing saved yet): kept.
  assert.deepEqual(N.fillNote(note(""), note("Call Amma first"), note("")), note("Call Amma first"));
  // A changed note, then another address with its own: the other address's note.
  assert.deepEqual(N.fillNote(a, note("x"), note("Back gate", ["Pet at home"])), note("Back gate", ["Pet at home"]));
});

test("saved once; a change at checkout is for this order unless ticked", () => {
  const a = note("Gate 2", ["Leave at the door"]);
  // As saved: no choice shown.
  assert.equal(N.saveNoteDefault(a, note(" Gate 2 ", ["Leave at the door"])), null);
  assert.equal(N.saveNoteDefault(note(""), note("")), null);
  // Nothing saved yet: what is typed is saved (ticked by default).
  assert.equal(N.saveNoteDefault(note(""), note("Gate 2")), true);
  assert.equal(N.saveNoteDefault(note(""), note("", ["Pet at home"])), true);
  // A saved note changed: this order only, unless ticked.
  assert.equal(N.saveNoteDefault(a, note("Gate 3", ["Leave at the door"])), false);
  assert.equal(N.saveNoteDefault(a, note("")), false);
  // What is saved at Place order.
  assert.equal(N.noteToSave(a, note("Gate 3"), false), null);
  assert.equal(N.noteToSave(a, a, true), null);
  assert.deepEqual(N.noteToSave(a, note(" Gate 3 ", ["Pet at home", "Avoid calling"]), true), note("Gate 3", ["Avoid calling", "Pet at home"]));
  assert.deepEqual(N.noteToSave(a, note(""), true), note("", []), "ticked with everything cleared: the saved note goes");
  assert.equal(N.noteToSave(note(""), note("x".repeat(250)), true).note.length, 200);
});

test("Pay with any UPI app: Android, Cashfree and UPI on; never for the website's page or the wallet alone", () => {
  assert.equal(R.upiAppPay({ os: "android", provider: "cashfree", upiOn: true }), true);
  assert.equal(R.upiAppPay({ os: "ios", provider: "cashfree", upiOn: true }), false);
  assert.equal(R.upiAppPay({ os: "android", provider: "razorpay", upiOn: true }), false);
  assert.equal(R.upiAppPay({ os: "android", provider: "cashfree", upiOn: false }), false);
  assert.equal(R.upiAppPay({ os: "android", provider: null, upiOn: true }), false);
});
