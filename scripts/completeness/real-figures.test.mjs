// Completeness check 1 (next-level review point 208): no report or list page is missing Console 2's
// real-figures filter. Console 1 and Console 2 are the same Console; Console 2 adds the "Real numbers"
// button (ExtensionStatsFilter) beside the title of every page with totals of orders or money, and
// those pages take their numbers from useStatsSource while it is on. Every Console page is sorted in
// console-pages.mjs (filter / still counts every order / one at a time / no order figures), so a new
// page cannot slip by without that decision. Console 2's half (its service serves each report, and
// its panel names the pages still counting every order) is ration-owner's test/completeness.test.mjs.
// Run: node --test scripts/completeness/real-figures.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import * as P from "./console-pages.mjs";
import { consolePages, exists, publicFunctions, read } from "./lib.mjs";

/** A Console component's file ("@/components/x" is x.tsx or x.ts). */
const componentFile = (name) => [`apps/admin/src/components/${name}.tsx`, `apps/admin/src/components/${name}.ts`].find(exists);

/** The code of one export of a file, from its declaration to the next top-level export ("" when not found). */
const exportCode = (text, name) => {
  const i = text.search(new RegExp(`\\nexport\\s+(?:default\\s+)?(?:async\\s+)?(?:function|const|class)\\s+${name}\\b`));
  if (i < 0) return "";
  const j = text.slice(i + 1).search(/\nexport\s/);
  return text.slice(i, j < 0 ? undefined : i + 1 + j);
};

/**
 * What a page shows: its own code and the code of each Console component it uses (rv-customer review: a page that
 * shows a component with the "Real numbers" button has the button, though its own file never names it). Only the
 * exports the page imports count, so a page showing a settings card is not taken for the page beside it in the
 * same file.
 */
const shownCode = (file) => {
  const own = read(file);
  const parts = [own];
  for (const m of own.matchAll(/import\s*\{([^}]*)\}\s*from\s*"@\/components\/([a-z0-9-]+)"/g)) {
    const f = componentFile(m[2]);
    if (!f) continue;
    const text = "\n" + read(f);
    for (const name of m[1].split(",").map((x) => x.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]).filter(Boolean)) parts.push(exportCode(text, name));
  }
  return parts.join("\n");
};

/** A page, the Console components it imports and the components those import (whole files). */
const withComponents = (file) => {
  const seen = new Set([file]);
  let level = [file];
  for (let depth = 0; depth < 2; depth++) {
    level = level.flatMap((f) => [...read(f).matchAll(/from "@\/components\/([a-z0-9-]+)"/g)].map((m) => componentFile(m[1]))).filter((f) => f && !seen.has(f));
    for (const f of level) seen.add(f);
  }
  return [...seen].map(read).join("\n");
};

const pages = consolePages();
const routes = new Set(pages.map((p) => p.route));
const kinds = {
  "the filter": Object.keys(P.FILTERED),
  "still counts every order": Object.keys(P.COUNTS_EVERY_ORDER),
  "one at a time": P.ONE_AT_A_TIME,
  "no order figures": P.NO_ORDER_FIGURES,
};
const types = read("apps/admin/src/extension/types.ts");
const statsReports = (() => {
  const body = types.slice(types.indexOf("export interface StatsReports"), types.indexOf("export type StatsReport ="));
  return [...body.matchAll(/^\s+([a-zA-Z]+):\s*\{\s*args:/gm)].map((x) => x[1]);
})();

test("every Console page is sorted once: with the filter, still counting every order, one at a time, or no order figures", () => {
  const seen = new Map();
  for (const [kind, list] of Object.entries(kinds)) {
    for (const r of list) {
      assert.ok(!seen.has(r), `${r} is listed twice (${seen.get(r)} and ${kind})`);
      seen.set(r, kind);
    }
  }
  const unsorted = [...routes].filter((r) => !seen.has(r));
  assert.deepEqual(unsorted, [], `new Console pages: add each to scripts/completeness/console-pages.mjs. Does it show totals of orders or money? Then it needs Console 2's real-figures filter (ExtensionStatsFilter and useStatsSource), or the owner's yes to leave it out`);
  const gone = [...seen.keys()].filter((r) => !routes.has(r));
  assert.deepEqual(gone, [], "listed in console-pages.mjs but no such page any more: take it off the list");
});

test("each page with the filter shows the button for its reports and takes its numbers from the filter", () => {
  for (const [route, reports] of Object.entries(P.FILTERED)) {
    const page = pages.find((p) => p.route === route);
    // The page itself, or the cards it imports and theirs (Pricing and margins' real figures, the rider scorecard's two
    // cards, Business Home's real buying through components/real-figures).
    const text = withComponents(page.file);
    assert.match(text, /<ExtensionStatsFilter\s+report=/, `${route}: no "Real numbers" button (ExtensionStatsFilter)`);
    assert.match(text, /useStatsSource\(\)/, `${route}: the button is there but the numbers do not follow it (useStatsSource)`);
    for (const r of reports) {
      assert.ok(statsReports.includes(r), `${route}: ${r} is not one of StatsReports`);
      assert.ok(text.includes(`"${r}"`), `${route}: does not name its report "${r}"`);
    }
  }
});

test("no other page has the button, and every report Console 2 serves is shown on a page", () => {
  for (const p of pages) {
    if (P.FILTERED[p.route]) continue;
    assert.doesNotMatch(read(p.file), /ExtensionStatsFilter|useStatsSource/, `${p.route} has the filter: list it in FILTERED`);
    // rv-customer review: the button in a component the page shows counts too.
    assert.doesNotMatch(shownCode(p.file), /<ExtensionStatsFilter\b/, `${p.route} shows a component with the "Real numbers" button: list it in FILTERED`);
  }
  const shown = new Set(Object.values(P.FILTERED).flat());
  assert.deepEqual(statsReports.filter((r) => !shown.has(r)), [], "a report in StatsReports that no page shows");
  assert.ok(statsReports.length >= 13);
});

test("every report core that takes Console 2's lists (p_exclude / p_only) is served while the filter is on, or its other use is named", () => {
  // StatsReports names each report's database function (staff_dashboard) or its core
  // (report_morning_core, report_stock_*_core); a function's core is report_<function>_core.
  const block = types.slice(types.indexOf("export interface StatsReports"), types.indexOf("export type StatsReport ="));
  const named = [...block.matchAll(/\b([a-z][a-z_*]+[a-z*])\b/g)].flatMap((x) => {
    const n = x[1].replace(/\*/g, "[a-z_]+");
    return [new RegExp(`^${n}$`), new RegExp(`^report_${n}_core$`)];
  });
  const cores = [...publicFunctions()].filter(([, f]) => /\bp_(exclude|only)(_orders)?\b/.test(f.args)).map(([n]) => n);
  assert.ok(cores.length >= 20, `${cores.length} cores`);
  const missing = cores.filter((c) => !named.some((re) => re.test(c)) && !P.OTHER_FILTERABLE_CORES[c]);
  assert.deepEqual(missing, [], "a report core with Console 2's lists that no page's filter serves: add it to StatsReports (apps/admin/src/extension/types.ts) and Console 2's service, or name its use in OTHER_FILTERABLE_CORES");
  const stale = Object.keys(P.OTHER_FILTERABLE_CORES).filter((c) => !cores.includes(c));
  assert.deepEqual(stale, [], "OTHER_FILTERABLE_CORES names a core that no longer takes the lists");
});
