// rv-screens3 review (7 Dec 2026): fixes to this pause's screens.
// Run: node --test scripts/rv-screens3.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const R = await import("../apps/admin/src/lib/reorder-chosen.ts");
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const rows = [
  { product_id: "rice", supplier_id: "s1", within_budget: true, short_by: 4 },
  { product_id: "dal", supplier_id: "s1", within_budget: true, short_by: 0 },
  { product_id: "oil", supplier_id: "s2", within_budget: true },
  { product_id: "salt", supplier_id: null, within_budget: true, short_by: 2 },
  { product_id: "atta", supplier_id: "s2", within_budget: false, short_by: 9 },
];

test("Reorder suggestions: with Only what falls short, the drafts hold only the lines on screen", () => {
  assert.deepEqual(R.reorderShown(rows, true).map((r) => r.product_id), ["rice", "salt", "atta"]);
  assert.deepEqual(R.reorderChosen(rows, { shortOnly: true, skip: {}, budgetSet: false }).map((r) => r.product_id), ["rice", "atta"]);
  assert.deepEqual(R.reorderChosen(rows, { shortOnly: true, skip: {}, budgetSet: true }).map((r) => r.product_id), ["rice"]);
  assert.deepEqual(R.reorderChosen(rows, { shortOnly: true, skip: { rice: true }, budgetSet: false }).map((r) => r.product_id), ["atta"]);
  // All lines shown: every line with a supplier, as before.
  assert.deepEqual(R.reorderChosen(rows, { shortOnly: false, skip: {}, budgetSet: false }).map((r) => r.product_id), ["rice", "dal", "oil", "atta"]);
  assert.deepEqual(R.reorderChosen(rows, { shortOnly: false, skip: { dal: true }, budgetSet: true }).map((r) => r.product_id), ["rice", "oil"]);
});

test("Reorder suggestions: the page makes its table and its drafts from the same rule", () => {
  const page = read("apps/admin/src/app/buying/suggestions/page.tsx");
  assert.match(page, /const chosen = reorderChosen\(rows\.data \?\? \[\], \{ shortOnly, skip, budgetSet: budgetPaise !== null \}\)/);
  assert.match(page, /const shown = reorderShown\(all, shortOnly\)/);
  assert.match(page, /\{shown\.map\(/);
});
