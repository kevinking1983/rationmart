// Close the day (closeday build, 0187; review point 146): the Console's words in
// apps/admin/src/lib/close-day-words.ts against what the database sends (core.close_day_lines adds two lines to
// Needs you today's) and the errors it raises. The database side is in supabase/tests/closeday.sql.
// Run: node --test scripts/close-day-words.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) { try { return await n(s + ".ts", c); } catch { return n(s + "/index.ts", c); } } throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const W = await import("../apps/admin/src/lib/close-day-words.ts");
const N = await import("../apps/admin/src/lib/needs-words.ts");

const mig = readFileSync(new URL("../supabase/migrations/0187_close_the_day.sql", import.meta.url), "utf8");
const fnBody = (name) => {
  const at = mig.indexOf(`create or replace function ${name}(`);
  assert.ok(at >= 0, name);
  return mig.slice(at, mig.indexOf("\n$$;", at));
};

test("closing's own lines have words, in a group the card knows, with a list staff can open", () => {
  const body = fnBody("core.close_day_lines");
  const lines = [...body.matchAll(/'group', '([a-z]+)', 'key', '([a-z_]+)'[\s\S]*?'href', '([^']+)'/g)].map((m) => ({ group: m[1], key: m[2], href: m[3] }));
  assert.deepEqual(lines.map((l) => l.key).sort(), Object.keys(W.CLOSE_WORDS).sort());
  const groups = N.NEED_GROUPS.map((g) => g.key);
  for (const l of lines) {
    assert.ok(groups.includes(l.group), l.key);
    assert.ok(W.staffCanOpen(l.href), `${l.key}: store staff can open ${l.href}`);
    assert.ok(W.closeLineList(l.key), l.key);
  }
  // And it starts from Needs you today's lines, no second checklist.
  assert.match(body, /core\.needs_you_today\(p_store_id\)/);
});

test("each line in plain words", () => {
  assert.equal(W.closeLineText({ key: "orders_open", count: 1 }), "1 order not delivered yet");
  assert.equal(W.closeLineText({ key: "orders_open", count: 3 }), "3 orders not delivered yet");
  assert.equal(W.closeLineText({ key: "cash_at_store", count: 1 }), "Rider cash still at the store, not handed to the admin");
  // Needs you today's lines keep their words.
  assert.equal(W.closeLineText({ key: "approvals", count: 2 }), N.needText({ key: "approvals", count: 2 }));
  assert.equal(W.closeLineList("approvals"), "Approvals");
  assert.equal(W.closeLineList("cash_at_store"), "Cash");
});

test("the next morning: closed with N open, or not closed", () => {
  assert.equal(W.closeStatusText(null), "Not closed");
  assert.equal(W.closeStatusText({ open_count: 0 }), "Closed, nothing open");
  assert.equal(W.closeStatusText({ open_count: 2 }), "Closed with 2 open");
});

test("store staff get Open links only for their own lists (the others stay the admins' until To-discuss #312)", () => {
  for (const h of ["/orders", "/orders/door#dues", "/ops/cash", "/ops/cash?view=over"]) assert.ok(W.staffCanOpen(h), h);
  assert.ok(!W.staffCanOpen("/ordersx"));
  // Needs you today's other links (0178) go to the admins' pages.
  const needs = readFileSync(new URL("../supabase/migrations/0178_needs_you_today.sql", import.meta.url), "utf8");
  const hrefs = [...needs.matchAll(/'href', '([^']+)'/g)].map((m) => m[1]);
  assert.ok(hrefs.length > 10);
  for (const h of hrefs.filter((x) => !/^\/(orders|ops)\//.test(x))) assert.ok(!W.staffCanOpen(h), h);
});

test("every error closing raises has words; the alert time as Settings says it", () => {
  const codes = new Set([...mig.matchAll(/raise exception '([A-Z_]+)'/g)].map((m) => m[1]));
  for (const c of codes) {
    if (c === "FORBIDDEN" || c === "NOT_FOUND") continue; // the Console's own words (describeError)
    assert.ok(W.closeDayErrorText(`${c}`), c);
  }
  assert.equal(W.closeDayErrorText("something else"), null);
  assert.equal(W.clockText("23:00"), "11 pm");
  assert.equal(W.clockText("21:30"), "9:30 pm");
  assert.equal(W.clockText("12:00"), "12 pm");
  assert.equal(W.clockText("00:15"), "12:15 am");
});
