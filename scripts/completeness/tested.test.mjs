// Completeness check 4 (next-level review point 208): no feature without a test. A "feature" is what
// this check can see:
//   - each public database function a migration makes (not a trigger's function, which its trigger
//     calls) is named by a test CI runs: a SQL test calls it, or a node, Deno or browser test names it;
//   - each Console page is visited by a journey (tests/e2e) or named in a test: its address, its file,
//     or a Console component or lib file it shows;
//   - each SQL test file is one CI's database job runs (a test CI never runs is not a test).
// What had no test on 5 Dec 2026 is listed in known-untested.mjs for the owner; nothing may join it.
// Run: node --test scripts/completeness/tested.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { UNTESTED_FUNCTIONS, UNTESTED_PAGES } from "./known-untested.mjs";
import { ciSqlTests, consolePages, filesUnder, functionTester, pageTester, publicFunctions } from "./lib.mjs";

const fns = publicFunctions();
const named = functionTester();
const knownFns = new Map(Object.entries(UNTESTED_FUNCTIONS).flatMap(([m, list]) => list.map((n) => [n, m])));

test("every public function a migration makes is named by a test", () => {
  assert.ok(fns.size >= 1000, `${fns.size} functions`);
  const untested = [...fns].filter(([n, f]) => !f.trigger && !named(n) && !knownFns.has(n)).map(([n, f]) => `${n} (${f.first})`);
  assert.deepEqual(untested, [], "a database function no test calls: call it in the migration's SQL test (supabase/tests/…), or name it in a node or Deno test that runs it");
});

test("the known untested functions are still untested and still there (take a tested one off known-untested.mjs)", () => {
  for (const [n, m] of knownFns) {
    assert.ok(fns.has(n), `${n}: no such function any more; take it off UNTESTED_FUNCTIONS`);
    assert.equal(fns.get(n).first, m, `${n}: made in ${fns.get(n).first}, listed under ${m}`);
    assert.ok(!named(n), `${n} has a test now: take it off UNTESTED_FUNCTIONS in scripts/completeness/known-untested.mjs`);
  }
});

test("every Console page is visited by a journey or named in a test", () => {
  const tested = pageTester();
  const pages = consolePages();
  const untested = pages.filter((p) => !tested(p) && !UNTESTED_PAGES.includes(p.route)).map((p) => p.route);
  assert.deepEqual(untested, [], "a Console page no test visits or names: add a journey (tests/e2e) or a test that reads it");
  for (const r of UNTESTED_PAGES) {
    const p = pages.find((x) => x.route === r);
    assert.ok(p, `${r}: no such page any more; take it off UNTESTED_PAGES`);
    assert.ok(!tested(p), `${r} has a test now: take it off UNTESTED_PAGES in scripts/completeness/known-untested.mjs`);
  }
});

test("every SQL test file is run by CI's database job", () => {
  const inCi = ciSqlTests();
  const files = filesUnder("supabase/tests", (f) => f.endsWith(".sql"));
  assert.ok(files.length >= 100);
  assert.deepEqual(files.filter((f) => !inCi.has(f)), [], "a SQL test CI does not run: add its step at the end of the database job in .github/workflows/ci.yml");
});
