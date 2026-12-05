// opsreports build (0179, review points 142 and 143): the two new Console pages, read as code.
// Run: node --test scripts/opsreports-pages.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("apps/admin/src/app/ops/two-day/print/page.tsx: the 2-day print sheets, for admins and the godown's staff", () => {
  const page = read("apps/admin/src/app/ops/two-day/print/page.tsx");
  assert.match(page, /TwoDaySheetsPage/);
  for (const s of ["labels", "load"]) assert.ok(page.includes(`"${s}"`), `the page opens the ${s} sheet`);
  const sheets = read("apps/admin/src/components/two-day-sheets.tsx");
  assert.match(sheets, /isStaff\(profile\)/, "admins and store staff only");
  assert.match(sheets, /window\.print\(\)/, "a Print button");
  assert.doesNotMatch(sheets, /\.(phone|address|address_line|full_address)\b/, "no phone number or address on a sheet");
  const plan = read("apps/admin/src/app/ops/two-day/page.tsx");
  assert.match(plan, /`\/ops\/two-day\/print\?\$\{query\}`/, "the 2-day plan links to the sheets");
});

test("apps/admin/src/app/reports/riders/page.tsx: the rider scorecard, admins only, with Console 2's real-figures filter", () => {
  const page = read("apps/admin/src/app/reports/riders/page.tsx");
  assert.match(page, /RiderReportPage/);
  const cards = read("apps/admin/src/components/rider-report.tsx");
  assert.match(cards, /if \(!admin\) return <NotForRole/, "admins only");
  for (const r of ["riderScorecard", "onlineLog"]) assert.ok(cards.includes(`<ExtensionStatsFilter report="${r}" />`), `${r} has the filter`);
  assert.match(read("apps/admin/src/components/shell.tsx"), /\["\/reports\/riders", "Rider scorecard"\]/, "in the menu");
});
