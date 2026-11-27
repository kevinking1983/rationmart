// The customer's Account screen words (packages/api/src/accountScreen.ts, m-account build) and the
// family cart invite link opening in the app (browse.ts appPathFor).
// Run: node --test scripts/account-screen.test.mjs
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
const A = await import("../packages/api/src/accountScreen.ts");
const B = await import("../packages/api/src/browse.ts");
const F = await import("../packages/api/src/familyCart.ts");

test("ordinal days", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(A.ordinalDay), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "31st"]);
});

test("the green header's line", () => {
  const now = new Date("2026-11-27T10:00:00+05:30");
  assert.equal(A.accountHeaderLine("Madhapur", "2026-03-04T06:00:00Z", now), "Madhapur · ordering with us since March");
  // 31 Dec 20:00 UTC is already 1 January in India.
  assert.equal(A.accountHeaderLine(null, "2025-12-31T20:00:00Z", now), "ordering with us since January");
  assert.equal(A.accountHeaderLine("Kukatpally", "2024-07-10T06:00:00Z", now), "Kukatpally · ordering with us since July 2024");
  assert.equal(A.accountHeaderLine("  ", null, now), null);
  assert.equal(A.accountHeaderLine("Madhapur", "not a date", now), "Madhapur");
});

test("You saved this year hides at zero and says where the saving came from", () => {
  assert.equal(A.savedThisYear(null), null);
  assert.equal(A.savedThisYear({ period: "year", from: "2026-01-01", orders: 3, on_mrp: 0, coupons: 0, combos: 0, total: 0 }), null);
  assert.deepEqual(A.savedThisYear({ period: "year", from: "2026-01-01", orders: 31, on_mrp: 234000, coupons: 0, combos: 0, total: 234000 }), { amount: 234000, line: "on MRP, across 31 orders" });
  assert.deepEqual(A.savedThisYear({ period: "year", from: "2026-01-01", orders: 1, on_mrp: 500, coupons: 5000, combos: 0, total: 5500 }), { amount: 5500, line: "on MRP and offers, across 1 order" });
});

test("the monthly list box", () => {
  assert.equal(A.monthlyListLine(null), null);
  assert.equal(A.monthlyListLine({ section: "two_day", items: 0, next_date: "2026-12-01" }), null);
  assert.equal(A.monthlyListLine({ section: "two_day", items: 18, next_date: "2026-12-01" }), "18 items, ready for the 1st");
  assert.equal(A.monthlyListLine({ section: "two_day", items: 1, next_date: "" }), "1 item, ready when you are");
});

test("the rating card and notification words never poke", () => {
  assert.equal(A.lastOrderLine({ minutes: 9 }), "Your last order: delivered in 9 minutes");
  assert.equal(A.lastOrderLine({ minutes: 1 }), "Your last order: delivered in 1 minute");
  assert.equal(A.lastOrderLine({ minutes: null }), "Your last order was delivered");
  assert.equal(A.notificationsSummary({ order_updates: true, offers: "weekly" }), "Order updates on; offers once a week");
  assert.equal(A.notificationsSummary({ order_updates: false, offers: "off" }), "Order updates off; no offers");
  assert.equal(A.notificationsSummary(undefined), null);
  assert.deepEqual(A.OFFERS_CHOICES.map((c) => c.value), ["off", "weekly", "daily"]);
});

test("addresses by who they are for", () => {
  const base = { label: "home", line1: "Flat 4", line2: "MG Road", city: "Hyderabad", pincode: "500081", recipient_name: null, for_name: null, saved: true };
  const list = [
    { ...base, kind: "mine" },
    { ...base, kind: "family", for_name: "Amma & Nanna", recipient_name: "Nanna" },
    { ...base, kind: "someone_else", recipient_name: "Ravi" },
    { ...base, kind: "someone_else", recipient_name: "One time", saved: false },
  ];
  const g = A.addressesByKind(list);
  assert.equal(g.mine.length, 1);
  assert.equal(g.family.length, 1);
  assert.equal(g.someone_else.length, 1, "one-time addresses are never listed");
  assert.equal(A.addressTitle(list[0]), "Home");
  assert.equal(A.addressTitle({ ...base, kind: "mine", label: "other" }), "Flat 4");
  assert.equal(A.addressTitle(list[1]), "Amma & Nanna");
  assert.equal(A.addressTitle(list[2]), "Ravi");
  assert.equal(A.addressText(list[0]), "Flat 4, MG Road, Hyderabad, 500081");
  assert.equal(A.receiverLine(list[0]), null);
  assert.equal(A.receiverLine(list[1]), "Receiver: Nanna");
  assert.equal(A.receiverLine(list[2]), null, "the name is already the title");
});

test("a family cart invite link opens the join screen in the app", () => {
  const token = "Ab3_-x9QzLmN0pRsTuVwXy";
  const link = F.familyInviteLink("https://rationmart.in", token);
  assert.equal(B.appPathFor(link), `/family/join?code=${token}`);
  assert.equal(B.appPathFor(`${link}&utm=wa`), `/family/join?code=${token}`);
  assert.equal(B.appPathFor("https://rationmart.in/family/join"), "/family");
  assert.equal(B.appPathFor("https://rationmart.in/family/join?code=short"), "/family");
  assert.equal(B.appPathFor(`ration://family/join?code=${token}`), `ration://family/join?code=${token}`);
});
