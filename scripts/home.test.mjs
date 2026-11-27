// The customer app's Home, For you and Cook tonight (m-home build): the warm words they show and the
// budget sum (apps/mobile/src/components/home/words.ts, components/foryou/budget.ts).
// Run: node --test scripts/home.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

process.removeAllListeners("warning");
const W = await import("../apps/mobile/src/components/home/words.ts");
const B = await import("../apps/mobile/src/components/foryou/budget.ts");

test("names read as a sentence, and long lists say how many more", () => {
  assert.equal(W.joinNames([]), "");
  assert.equal(W.joinNames(["Toor Dal"]), "Toor Dal");
  assert.equal(W.joinNames(["Toor Dal", "Oil"]), "Toor Dal and Oil");
  assert.equal(W.joinNames(["Toor Dal", "Oil", "Rice"]), "Toor Dal, Oil and Rice");
  assert.equal(W.joinNames(["Toor Dal", "Oil", "Rice", "Sugar", "Salt"]), "Toor Dal, Oil, Rice and 2 more");
});

test("rupees without paise, Indian grouping", () => {
  assert.equal(W.rupees(124000), "₹1,240");
  assert.equal(W.rupees(5549), "₹55");
  assert.equal(W.rupees(12345600), "₹1,23,456");
});

test("the meal follows India's clock", () => {
  assert.equal(W.mealNow(new Date("2026-11-28T02:00:00Z")), "breakfast"); // 7:30 am
  assert.equal(W.mealNow(new Date("2026-11-28T07:30:00Z")), "lunch"); // 1 pm
  assert.equal(W.mealNow(new Date("2026-11-28T11:00:00Z")), "snack"); // 4:30 pm
  assert.equal(W.mealNow(new Date("2026-11-28T15:00:00Z")), "dinner"); // 8:30 pm
});

test("fresh items say only what the data backs: never 'Packed today' for packed goods", () => {
  const base = { packed_for_order: false, arrived_today: false, best_before: null, shelf_life: null };
  assert.equal(W.freshWords({ ...base, packed_for_order: true, arrived_today: true }), "Packed for your order");
  assert.equal(W.freshWords({ ...base, arrived_today: true }), "Came in today");
  assert.equal(W.freshWords({ ...base, best_before: "2026-12-03" }), "Best before 3 Dec");
  assert.equal(W.freshWords({ ...base, shelf_life: "2 days from packing" }), "2 days from packing");
  assert.equal(W.freshWords(base), null);
  for (const f of [base, { ...base, arrived_today: true }, { ...base, best_before: "2026-12-03" }]) {
    assert.doesNotMatch(W.freshWords(f) ?? "", /packed today/i);
  }
});

test("this month's spending: the section's placed orders since the 1st in India", () => {
  const now = new Date("2026-11-27T10:00:00Z");
  const o = (channel, status, created_at, total) => ({ channel, status, created_at, total });
  const orders = [
    o("two_day", "delivered", "2026-11-03T05:00:00Z", 150000),
    o("two_day", "placed", "2026-11-26T05:00:00Z", 50000),
    o("two_day", "cancelled", "2026-11-10T05:00:00Z", 99900),
    o("two_day", "pending_payment", "2026-11-10T05:00:00Z", 99900),
    o("ten_min", "delivered", "2026-11-10T05:00:00Z", 30000),
    // 31 Oct, 11 pm in India: last month.
    o("two_day", "delivered", "2026-10-31T17:30:00Z", 70000),
    // 1 Nov, 12:30 am in India: this month.
    o("two_day", "delivered", "2026-10-31T19:00:00Z", 1000),
  ];
  assert.equal(B.spentThisMonth(orders, "two_day", now), 201000);
  assert.equal(B.spentThisMonth(orders, "ten_min", now), 30000);
});

test("budget words stay warm", () => {
  assert.equal(B.budgetWords(100000, 400000), "Comfortably on track");
  assert.equal(B.budgetWords(350000, 400000), "Close to your budget");
  assert.equal(B.budgetWords(450000, 400000), "A little over this month");
  assert.equal(B.budgetWords(1, 0), "");
});
