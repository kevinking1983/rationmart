// p35 console build: the Console assistant's price boxes keep what is typed (apps/admin/src/lib/typed-price.ts),
// the morning calendar shows every month of a booking (packages/api/src/morning.ts morningMonths, used by the
// web and phone apps) and the support inbox marks tickets open past Support limits' hours (lib/support-times.ts).
// Run: node --test scripts/fix-console.test.mjs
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
const P = await import("../apps/admin/src/lib/typed-price.ts");
const M = await import("../packages/api/src/morning.ts");
const S = await import("../apps/admin/src/lib/support-times.ts");

test("a price box: clearing it and typing 45 gives ₹45, not ₹145", () => {
  // Typed key by key after clearing the box: nothing reaches the suggestion until it is an amount.
  assert.equal(P.typedRupees(""), null);
  assert.equal(P.typedRupees("4"), 400);
  assert.equal(P.typedRupees("45"), 4500);
  assert.equal(P.typedRupees("45."), 4500);
  assert.equal(P.typedRupees("45.5"), 4550);
  assert.equal(P.typedRupees("0"), null);
  assert.equal(P.typedRupees("4a"), null);
  assert.equal(P.typedRupees("-4"), null);
  assert.equal(P.typedRupees("45.555"), null);
  assert.equal(P.rupeesText(4500), "45");
  assert.equal(P.rupeesText(4550), "45.5");
});

test("the morning calendar shows every month of a long booking", () => {
  const days = ["2026-12-05", "2027-01-10", "2027-03-02", "2027-05-20", "2027-06-01"].map((on_date) => ({ on_date }));
  assert.deepEqual(M.morningMonths(days, "2026-12-04"), ["2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06"]);
  assert.deepEqual(M.morningMonths([], "2026-12-04"), ["2026-12"]);
  // Only a wrong date is cut short.
  assert.equal(M.morningMonths([{ on_date: "2035-01-01" }], "2026-12-04").length, M.MORNING_MONTHS_MAX);
});

test("a ticket open longer than the support limits' hours is marked", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const t = (status, hoursAgo) => ({ status, created_at: new Date(now - hoursAgo * 3_600_000).toISOString() });
  assert.equal(S.openTooLong(t("open", 25), 24, now), true);
  assert.equal(S.openTooLong(t("waiting_customer", 25), 24, now), true);
  assert.equal(S.openTooLong(t("open", 23), 24, now), false);
  assert.equal(S.openTooLong(t("resolved", 99), 24, now), false);
  assert.equal(S.openTooLong(t("closed", 99), 24, now), false);
  assert.equal(S.openTooLong(t("open", 99), undefined, now), false);
});
