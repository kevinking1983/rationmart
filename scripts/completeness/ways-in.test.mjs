// Completeness check 3 (next-level review point 208): every Console page has a way in. A page is
// reached when another Console file sends people to its address: a menu link (components/shell.tsx),
// a link or button (href="/…", router.push(`/…/${id}`), redirect("/…")), with or without a query or a
// #part. A page's link to itself does not count. Console 2's pages (/x/…) are reached from its own menu
// (ration-owner console/src/menu.ts), through /x/[...slug].
// Run: node --test scripts/completeness/ways-in.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { addressesIn, consolePages, consoleSources, reaches } from "./lib.mjs";

/** Pages reached without a link, and how. */
const REACHED_OTHERWISE = {
  "/login": "the Console sends anyone not signed in there (the shell)",
};

const pages = consolePages();
const sources = consoleSources().map((s) => ({ file: s.file, addresses: addressesIn(s.text) }));

/** The files that send people to a route (not the page itself). */
const waysIn = (page) => sources.filter((s) => s.file !== page.file && [...s.addresses].some((a) => reaches(a, page.route))).map((s) => s.file);

test("the addresses in a file are read as the Console uses them", () => {
  const a = addressesIn('<Link href="/reports/margin?from=1">x</Link> ["/ops/cash", "Cash"] router.push(`/orders/${o.id}`) href={`/settings#cash`} "/settings/log"');
  assert.deepEqual([...a].sort(), ["/ops/cash", "/orders/_", "/reports/margin", "/settings", "/settings/log"]);
  assert.ok(reaches("/orders/_", "/orders/[id]"));
  assert.ok(!reaches("/orders/_/x", "/orders/[id]"));
  assert.ok(reaches("/x/books/gst", "/x/[...slug]"));
  assert.ok(!reaches("/orders", "/orders/history"));
});

test("every Console page has a way in: a menu link or a link or button on another page", () => {
  assert.ok(pages.length >= 100, `${pages.length} pages`);
  const none = pages.filter((p) => !REACHED_OTHERWISE[p.route] && waysIn(p).length === 0).map((p) => p.route);
  assert.deepEqual(none, [], "a Console page nothing links to: add it to the menu (apps/admin/src/components/shell.tsx) or a link or button on the page it belongs to");
  for (const r of Object.keys(REACHED_OTHERWISE)) assert.ok(pages.some((p) => p.route === r), `${r}: no such page any more`);
});
