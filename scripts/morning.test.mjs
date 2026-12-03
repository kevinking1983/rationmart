// Morning deliveries (morning build, 0144): the screens' helpers in packages/api morning.ts. The
// server's rules (the fee at every threshold, the dates of a pattern, the booking rules) are tested in
// supabase/tests/morning.sql; these mirror them for what the screens show before asking.
// Run: node --test scripts/morning.test.mjs
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) { try { return await n(s + ".ts", c); } catch { return n(s + "/index.ts", c); } } throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const M = await import("../packages/api/src/morning.ts");

test("the deliveries a customer may book", () => {
  for (const n of [1, 3, 7, 10, 23, 60]) assert.equal(M.deliveriesAllowed(n, true), true, String(n));
  for (const n of [0, 2, 4, 9, 61, 7.5]) assert.equal(M.deliveriesAllowed(n, true), false, String(n));
  for (const n of [1, 3, 7, 9]) assert.equal(M.deliveriesAllowed(n, false), false, String(n));
  assert.equal(M.deliveriesAllowed(10, false), true);
});

test("pattern dates as the database works them out (weekdays from Fri 4 Dec 2026)", () => {
  assert.deepEqual(M.patternDates([1, 2, 3, 4, 5], "2026-12-04", 7), ["2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14"]);
  assert.deepEqual(M.patternDates([1, 3, 5], "2026-12-04", 3, ["2026-12-07"]), ["2026-12-04", "2026-12-09", "2026-12-11"]);
  assert.deepEqual(M.patternDates([7], "2026-12-04", 1), ["2026-12-06"]);
});

test("pattern names, dates and times as the screens show them", () => {
  assert.equal(M.patternLabel([5, 1, 2, 3, 4]), "Weekdays");
  assert.equal(M.patternLabel([6, 7]), "Weekends");
  assert.equal(M.patternLabel([2, 4]), "Tue, Thu");
  assert.equal(M.morningDate("2026-12-04"), "Fri 4 Dec");
  assert.equal(M.morningClockText("05:30"), "5:30 am");
  assert.equal(M.morningClockText("21:00"), "9 pm");
  assert.equal(M.itemsLine([{ name: "Toned milk", quantity: 2 }, { name: "Curd", quantity: 1 }]), "Toned milk × 2, Curd");
});

test("the free-delivery line and the nudge as items are added", () => {
  assert.equal(M.freeDeliveryLine(12000, 30), "Free delivery if each morning is ₹120 or more, or if you book 30 or more deliveries.");
  assert.equal(M.freeDeliveryLine(null, 30), null);
  assert.deepEqual(M.feeNudge(10000, 12000, 7, 30), { free: false, text: "Add ₹20 more each morning for free delivery" });
  assert.deepEqual(M.feeNudge(14400, 12000, 7, 30), { free: true, text: "Free delivery: each morning is ₹144" });
  assert.deepEqual(M.feeNudge(4000, 12000, 30, 30), { free: true, text: "Free delivery: 30 deliveries" });
});

test("refusals in plain words", () => {
  assert.equal(M.describeMorningError({ message: "MORNING_CLOSED" }), "Changes for that morning closed at 9 pm the night before.");
  assert.equal(M.describeMorningError(new Error("PRICE_CHANGED:100800")), "The total changed to ₹1,008. Check it and pay again.");
  assert.equal(M.describeMorningError(new Error("SOMETHING_ELSE")), null);
});
