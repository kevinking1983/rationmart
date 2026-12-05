// fix-review-ops (fixer "rvops", 5 Dec 2026): the Console's cash page takes any way of typing zero
// when an admin corrects a handover recorded by mistake (before, "0.00" was refused).
// The logic is apps/admin/src/lib/handover-amount.ts (run as it is); the page is checked by reading.
// Run: node --test scripts/fix-review-ops.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

process.removeAllListeners("warning");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("a correction to zero: 0, 0.00 and 0.0 are all zero", async () => {
  const { correctedPaise } = await import("../apps/admin/src/lib/handover-amount.ts");
  for (const zero of ["0", "0.00", "0.0", " 0 ", "00"]) assert.equal(correctedPaise(zero), 0, zero);
  assert.ok(Object.is(correctedPaise("-0"), 0), "never -0");
  assert.equal(correctedPaise("3000"), 300000);
  assert.equal(correctedPaise("2,500".replace(",", "")), 250000);
  assert.equal(correctedPaise("45.5"), 4550);
  for (const bad of ["", "  ", "abc", "-5", "0.001", "Infinity"]) assert.equal(correctedPaise(bad), null, bad);
});

test("the cash page's correction form uses it (only the text 0 was taken before)", () => {
  const page = read("apps/admin/src/app/ops/cash/page.tsx");
  const form = page.slice(page.indexOf("function CorrectForm"), page.indexOf("function HandoverList"));
  assert.match(form, /correctedPaise\(amount\)/);
  assert.doesNotMatch(form, /amount\.trim\(\) !== "0"/);
});
