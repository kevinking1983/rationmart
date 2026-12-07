// Console > AI > Waiting for you (aiwait build, 0196; review point 149): the words of the list
// (apps/admin/src/lib/ai-waiting-words.ts) and that every page the database opens (core.ai_waiting_page) is a
// Console page the list can name. The database side is in supabase/tests/aiwait.sql.
// Run: node --test scripts/ai-waiting.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { consolePages, read, reaches } from "./completeness/lib.mjs";

const W = await import("../apps/admin/src/lib/ai-waiting-words.ts");

test("what each suggestion is about, in words", () => {
  assert.equal(W.aboutText({ prices: 1 }), "1 price to decide");
  assert.equal(W.aboutText({ prices: 1200 }), "1,200 prices to decide");
  assert.equal(W.aboutText({ ideas: 2 }), "2 ideas for the reminders");
  assert.equal(W.aboutText({ store: "HYD01" }), "This week's shelf guide for HYD01");
  assert.equal(W.aboutText({ search: "biyyam" }), 'A customer word for "biyyam"');
  assert.equal(W.aboutText({ advice: "raise" }), "A higher ceiling for login codes");
  assert.equal(W.aboutText({ advice: "warning" }), "A warning about login codes");
  assert.equal(W.aboutText({ title: "Purchase order for HYD01", kind: "reorder" }), "Purchase order for HYD01");
  assert.equal(W.aboutText({}), "A suggestion");
  assert.equal(W.aboutText(null), "A suggestion");
});

test("when it expires", () => {
  const now = Date.parse("2026-12-06T10:00:00Z");
  assert.equal(W.expiresText("2026-12-10T10:00:00Z", now), "expires in 4 days");
  assert.equal(W.expiresText("2026-12-07T09:00:00Z", now), "expires within a day");
  assert.equal(W.expiresText("2026-12-05T10:00:00Z", now), "expires tonight");
  assert.equal(W.expiresText("not a date", now), "");
});

test("every page the database opens is a Console page, named in words", () => {
  const sql = read("supabase/migrations/0196_ai_waiting_whatif_pieces.sql");
  const body = sql.slice(sql.indexOf("create or replace function core.ai_waiting_page("), sql.indexOf("\n$$;", sql.indexOf("create or replace function core.ai_waiting_page(")));
  const hrefs = [...body.matchAll(/'(\/[a-z/-]+)[^']*'/g)].map((m) => m[1]);
  // Prices, the notifier's ideas, a shelf guide, words, the login-code advice, the assistant.
  assert.equal(new Set(hrefs).size, 6, [...new Set(hrefs)].join(" "));
  const pages = consolePages();
  for (const h of hrefs) {
    assert.ok(pages.some((p) => reaches(h, p.route)), `${h} is a Console page`);
    assert.notEqual(W.pageText(h), h, `${h} has a name on the list`);
  }
});

test("the list has a way in, a Needs you today line and a Settings card", () => {
  assert.ok(consolePages().some((p) => p.route === "/ai/waiting"), "the page");
  assert.match(read("apps/admin/src/components/shell.tsx"), /\["\/ai\/waiting", "AI waiting for you"\]/, "in the Admin menu");
  assert.match(read("apps/admin/src/lib/needs-words.ts"), /ai_waiting: \{ one: "AI suggestion waiting for a person to decide"/);
  assert.match(read("apps/admin/src/app/settings/page.tsx"), /id: "ai-waiting", title: "AI suggestions nobody decides", el: <AiWaitingSettingsCard \/>/);
  assert.match(read("apps/admin/src/components/ai-waiting.tsx"), /<SettingChanges setting="ai_waiting" \/>/);
  assert.match(read("apps/admin/src/app/settings/page.tsx"), /AiWaitingSettingsCard/);
});
