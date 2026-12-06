// Needs you today and Built, waiting for you (needs build, 0178; review points 211 and 209): the Console's
// words in apps/admin/src/lib/needs-words.ts against the lines the database sends (core.needs_you_today) and
// the timed jobs the migrations schedule (core.setup_jobs). The database side is in supabase/tests/needs.sql.
// Run: node --test scripts/needs-words.test.mjs
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) { try { return await n(s + ".ts", c); } catch { return n(s + "/index.ts", c); } } throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const W = await import("../apps/admin/src/lib/needs-words.ts");

const root = new URL("../", import.meta.url);
// The latest definition of each function wins (a later build replaces it whole, as messages, 0186, does
// core.needs_you_today to add its line).
const migrations = readdirSync(new URL("supabase/migrations/", root)).filter((f) => f.endsWith(".sql")).sort()
  .map((f) => readFileSync(new URL(`supabase/migrations/${f}`, root), "utf8"));
const fnBody = (name) => {
  const mig = migrations.findLast((m) => m.includes(`create or replace function ${name}(`));
  assert.ok(mig, name);
  const at = mig.indexOf(`create or replace function ${name}(`);
  return mig.slice(at, mig.indexOf("\n$$;", at));
};

test("every line the database sends has words, in a group the card knows", () => {
  const body = fnBody("core.needs_you_today");
  const keys = new Set([...body.matchAll(/'key',\s*'([a-z0-9_]+)'/g)].map((m) => m[1]));
  assert.ok(keys.size >= 19, `found ${keys.size} keys`);
  for (const k of keys) assert.ok(W.NEED_WORDS[k], `no words for ${k}`);
  for (const k of Object.keys(W.NEED_WORDS)) assert.ok(keys.has(k), `${k} has words but the database never sends it`);
  const groups = new Set([...body.matchAll(/'group',\s*'([a-z]+)'/g)].map((m) => m[1]));
  for (const g of groups) assert.ok(W.NEED_GROUPS.some((x) => x.key === g), `unknown group ${g}`);
});

test("the groups in the owner's order, a group only when it has something", () => {
  assert.deepEqual(W.NEED_GROUPS.map((g) => g.key), ["money", "orders", "stock", "customers", "stores", "checks"]);
  const lines = [
    { group: "checks", key: "purges_stuck", count: 1, oldest_at: null, href: "/reports/speed#purge" },
    { group: "money", key: "refunds_failed", count: 2, oldest_at: null, href: "/support/refunds" },
    { group: "stock", key: "low_stock", count: 0, oldest_at: null, href: "/inventory/levels" },
    { group: "money", key: "dues_open", count: 3, oldest_at: null, href: "/orders/door#dues" },
  ];
  const g = W.groupNeeds(lines);
  assert.deepEqual(g.map((x) => x.key), ["money", "checks"]);
  assert.equal(g[0].count, 5);
  assert.deepEqual(W.groupNeeds([]), []);
});

test("each line in plain words, one and many", () => {
  assert.equal(W.needText({ key: "refunds_failed", count: 1 }), "1 refund failed: the gateway could not pay it back");
  assert.equal(W.needText({ key: "low_stock", count: 1200 }), "1,200 items at or below their stock level");
  assert.equal(W.needText({ key: "some_new_line", count: 2 }), "2 some new line");
  // forecast build (0188): the "falling short" line names each item, its store and the shortfall.
  assert.equal(W.needText({ key: "falling_short", count: 2 }), "2 items falling short before the supplier can deliver");
  assert.deepEqual(W.shortItemsText({ items: [{ name: "Toned Milk", unit_label: "500 ml", store_code: "HYD01", short_by: 12 }] }), ["Toned Milk 500 ml at HYD01, 12 short"]);
  assert.deepEqual(W.shortItemsText({}), []);
});

test("how long the oldest has waited", () => {
  const now = Date.parse("2026-12-05T10:00:00Z");
  assert.equal(W.waitedText(null, now), null);
  assert.equal(W.waitedText("not a date", now), null);
  assert.equal(W.waitedText("2026-12-05T09:59:40Z", now), "just now");
  assert.equal(W.waitedText("2026-12-05T09:20:00Z", now), "40 min");
  assert.equal(W.waitedText("2026-12-05T07:00:00Z", now), "3 h");
  assert.equal(W.waitedText("2026-12-03T11:00:00Z", now), "47 h");
  assert.equal(W.waitedText("2026-12-01T10:00:00Z", now), "4 days");
  assert.equal(W.waitedText("2026-12-06T10:00:00Z", now), "just now");
});

test("every timed job the migrations schedule is in the list the card checks", () => {
  const dir = new URL("supabase/migrations/", root);
  // search build (0191): core.setup_jobs is replaced by later migrations as jobs are added; read the newest one.
  const latest = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().reverse()
    .map((f) => readFileSync(new URL(f, dir), "utf8")).find((sql) => sql.includes("create or replace function core.setup_jobs("));
  const jobsBody = latest.slice(latest.indexOf("create or replace function core.setup_jobs("), latest.indexOf("\n$$;", latest.indexOf("create or replace function core.setup_jobs(")));
  const scheduled = new Set();
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
    const sql = readFileSync(new URL(f, dir), "utf8");
    for (const m of sql.matchAll(/cron\.schedule\(\s*'(ration-[a-z0-9-]+)'/g)) scheduled.add(m[1]);
  }
  const listed = new Set([...jobsBody.matchAll(/\('(ration-[a-z0-9-]+)'/g)].map((m) => m[1]));
  assert.ok(scheduled.size > 0);
  for (const j of scheduled) assert.ok(listed.has(j), `${j} is scheduled but not in core.setup_jobs()`);
  for (const j of listed) assert.ok(scheduled.has(j), `${j} is in core.setup_jobs() but never scheduled`);
});

test("the count on the card", () => {
  const s = { at: "", switches: [{ key: "a", label: "", does: "", href: "" }], ai_off: [{ key: "x", name: "" }], cron: true, jobs: [] };
  const sv = { keys: [{ name: "K", label: "", does: "", present: false, waiting: true }, { name: "O", label: "", does: "", present: false, waiting: false }], functions: [{ name: "f", does: "", deployed: false }, { name: "g", does: "", deployed: null }] };
  assert.equal(W.setupCount(s, sv), 4);
  assert.equal(W.setupCount({ ...s, cron: false }, null), 3);
  assert.equal(W.setupCount(null, null), 0);
});
