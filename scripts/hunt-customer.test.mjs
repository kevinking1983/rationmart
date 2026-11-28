// The customer bug hunt (hunt-customer build): pure rules in the website and the app that the hunt fixed.
// Run: node --test scripts/hunt-customer.test.mjs
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

// Node strips the TypeScript types; the hook finds the extensionless imports inside packages/api.
register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const L = await import("../apps/web/src/components/ui/lines.ts");

test("a row with fewer items than one line still shows them all (never hidden on a laptop)", () => {
  // Buy again with 5 regulars on a laptop (6 across): all 5 show; before, the row hid.
  assert.equal(L.fullLines(5, 6, 1), 5);
  assert.equal(L.fullLines(4, 6, 1), 4);
  assert.equal(L.fullLines(3, 4, 1), 3);
  const vis = L.lineClasses(5, [{ bp: "sm", cols: 4, lines: 1 }, { bp: "lg", cols: 6, lines: 1 }]);
  assert.equal(vis.row, "sm:block lg:block");
  assert.equal(vis.item(4), "sm:hidden lg:block"); // the 5th: trimmed to the tablet's whole line, shown on the laptop
  assert.equal(vis.item(0), "sm:block lg:block");
});

test("whole lines are still trimmed once there is more than one line", () => {
  assert.equal(L.fullLines(7, 6, 1), 6);
  assert.equal(L.fullLines(13, 6, 2), 12);
  assert.equal(L.fullLines(5, 3, 2), 3);
  assert.equal(L.fullLines(0, 6, 1), 0);
  assert.equal(L.lineClasses(0, [{ bp: "sm", cols: 4, lines: 1 }]).row, "sm:hidden");
});

test("Reorder on the website leaves out what the shop removed or swapped", async () => {
  const R = await import("../apps/web/src/components/orders/reorder.ts");
  const items = [
    { id: "a", product_id: "butter", quantity: 2, change: "removed" }, // swapped for a substitute
    { id: "b", product_id: "other-butter", quantity: 2, change: "substitute" },
    { id: "c", product_id: "dal", quantity: 0, change: "removed" }, // taken off
    { id: "d", product_id: "rice", quantity: 1, change: "reduced" },
    { id: "e", product_id: "oil", quantity: 3, change: null },
  ];
  assert.deepEqual(R.reorderLines(items).map((i) => i.id), ["b", "d", "e"]);
});

test("asking for a login code with no internet says so in plain words", async () => {
  const H = await import("../packages/api/src/humanCheck.ts");
  // requestLoginCode answers the login service's network failure with status 0 (AuthRetryableFetchError).
  assert.equal(H.loginCodeError({ message: "Failed to fetch", status: 0 }), H.LOGIN_CODE_OFFLINE);
  assert.equal(H.loginCodeError({ message: "Network request failed", status: 0 }, true), H.LOGIN_CODE_OFFLINE);
  // A real answer keeps its own words; the human check keeps its message.
  assert.equal(H.loginCodeError({ message: "For security purposes, you can only request this after 40 seconds.", status: 429 }), "For security purposes, you can only request this after 40 seconds.");
  assert.equal(H.loginCodeError({ message: "captcha protection: request disallowed", status: 400 }), H.HUMAN_CHECK_FAILED);
});

test("delivery slots read in India time on any device (half-hour slots keep their minutes)", async () => {
  const S = await import("../packages/api/src/sections.ts");
  // 9:30 to 11:30 am India time (04:00 to 06:00 UTC); before, a device in UTC showed "9 am – 11 am".
  const slot = { slot_start: "2026-11-30T04:00:00Z", slot_end: "2026-11-30T06:00:00Z" };
  assert.match(S.formatSlot(slot), /9:30 am – 11:30 am$/);
  assert.match(S.formatSlot({ slot_start: "2026-11-30T03:30:00Z", slot_end: "2026-11-30T05:30:00Z" }), /9 am – 11 am$/);
});
