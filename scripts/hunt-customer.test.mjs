// The customer bug hunt (hunt-customer build): pure rules in the website and the app that the hunt fixed.
// Run: node --test scripts/hunt-customer.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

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
