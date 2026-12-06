// reports build (0192; next-level review points 153, 155 and 157): the helpers in packages/api/src/rationReports.ts
// and the Console pages that use them, read as code. The database side is supabase/tests/ration-reports.sql.
// Run: node --test scripts/ration-reports.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const R = await import("../packages/api/src/rationReports.ts");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("the ration bands: 1 to 3 topping up, 4 to 9 part, 10 or more the full ration, as the database counts", () => {
  assert.equal(R.rationBandOf(0), "none");
  for (const g of [1, 3]) assert.equal(R.rationBandOf(g), "topping_up");
  for (const g of [4, 9]) assert.equal(R.rationBandOf(g), "part");
  for (const g of [10, 17]) assert.equal(R.rationBandOf(g), "full_ration");
  assert.deepEqual(R.RATION_BANDS.map((b) => b.key).sort(), ["full_ration", "none", "part", "topping_up"]);
  const sql = read("supabase/migrations/0192_ration_scorecard_complaints_expansion.sql");
  assert.match(sql, /between 1 and 3/);
  assert.match(sql, /between 4 and 9/);
  assert.match(sql, />= 10/);
});

test("a band's share and its trend month on month", () => {
  assert.equal(R.sharePct(1, 3), 33.3);
  assert.equal(R.sharePct(0, 0), null);
  const rows = [
    { month: "2026-10-01", families: 10, none: 0, topping_up: 5, part: 3, full_ration: 2, avg_groups: 4 },
    { month: "2026-11-01", families: 20, none: 0, topping_up: 6, part: 8, full_ration: 6, avg_groups: 6 },
    { month: "2026-12-01", families: 0, none: 0, topping_up: 0, part: 0, full_ration: 0, avg_groups: null },
  ];
  assert.equal(R.bandTrend(rows, "full_ration", 0), null, "nothing before the first month");
  assert.equal(R.bandTrend(rows, "full_ration", 1), 10, "20% to 30%: up 10 points");
  assert.equal(R.bandTrend(rows, "topping_up", 1), -20);
  assert.equal(R.bandTrend(rows, "part", 2), null, "a month with no families has no trend");
  assert.equal(R.monthLabel("2026-12-01"), new Date("2026-12-01T00:00:00Z").toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }));
});

test("the complaint line: more than the line per 100, once enough are sold", () => {
  assert.equal(R.aboveComplaintLine(50, 2, 2, 50), true, "4 per 100 at 50 sold is above a line of 2");
  assert.equal(R.aboveComplaintLine(50, 2, 4, 50), false, "on the line is not above it");
  assert.equal(R.aboveComplaintLine(50, 3, 4, 50), true);
  assert.equal(R.aboveComplaintLine(49, 10, 2, 50), false, "too few sold to judge");
  assert.equal(R.aboveComplaintLine(0, 0, 2, 0), false);
  assert.equal(R.per100Text(null), "—");
  assert.match(R.per100Text(2.5), /^2\.5 per 100$/);
  assert.deepEqual(R.COMPLAINT_TYPES.map((t) => t.key), ["damaged", "stale", "wrong", "missing", "quality"]);
});

test("the cells: about 500 m, the cell's centre only, never the point", () => {
  assert.equal(R.CELL_DEGREES, 0.0045);
  const c = R.cellOf(17.385, 78.4867);
  assert.equal(c.row, Math.floor(17.385 / 0.0045));
  assert.equal(c.col, Math.floor(78.4867 / 0.0045));
  assert.ok(Math.abs(c.lat - 17.385) <= 0.0045 / 2 + 1e-9 && Math.abs(c.lng - 78.4867) <= 0.0045 / 2 + 1e-9);
  assert.deepEqual(R.cellOf(17.3851, 78.4868).row, c.row, "two points in one cell give one cell");
  const cells = [
    { lat: 17.38, lng: 78.48, days: 3, ten_min: 3, two_day: 0 },
    { lat: 17.39, lng: 78.49, days: 2, ten_min: 0, two_day: 2 },
  ];
  assert.equal(R.heatPoints(cells, "all").features.length, 2);
  assert.deepEqual(R.heatPoints(cells, "two_day").features.map((f) => f.properties.w), [2]);
  assert.deepEqual(R.heatPoints(cells, "ten_min").features[0].geometry.coordinates, [78.48, 17.38]);
  assert.equal(R.busyShare([{ orders_today: 4 }, { orders_today: 1 }], { orders_today: 1 }), 0.25);
  assert.equal(R.busyShare([{ orders_today: 0 }], { orders_today: 0 }), 0);
});

test("the calls name the admin functions; the errors read in words", async () => {
  const seen = [];
  const client = { rpc: async (fn, args) => (seen.push([fn, args]), { data: {}, error: null }) };
  const api = R.createRationReportsApi(client);
  await Promise.all([
    api.scorecard({ month: "2026-12-01", storeId: null }),
    api.complaints({ from: null, to: null, storeId: "s" }),
    api.complaintSettings(),
    api.setComplaintSettings(2, 50),
    api.expansionMap({ from: "2026-11-01", to: "2026-12-06" }),
  ]);
  assert.deepEqual(seen.map(([f]) => f), ["admin_ration_scorecard", "admin_complaints_report", "admin_complaint_settings", "admin_set_complaint_settings", "admin_expansion_map"]);
  assert.deepEqual(seen[3][1], { p_line_per_100: 2, p_min_sold: 50 });
  assert.equal(R.describeRationReportsError({ message: "FORBIDDEN: admins only" }), "Only admins can see this.");
  assert.equal(R.describeRationReportsError({ message: "something else" }), null);
});

test("apps/admin/src/app/reports/ration-scorecard/page.tsx: the monthly ration scorecard, admins only, with Console 2's filter", () => {
  assert.match(read("apps/admin/src/app/reports/ration-scorecard/page.tsx"), /RationScorecardPage/);
  const c = read("apps/admin/src/components/ration-reports.tsx");
  assert.ok(c.includes('<ExtensionStatsFilter report="rationScorecard" />'));
  assert.match(read("apps/admin/src/components/shell.tsx"), /\["\/reports\/ration-scorecard", "Monthly ration scorecard"\]/, "in the menu");
});

test("apps/admin/src/app/reports/complaints/page.tsx: complaints per 100 sold, the supplier scorecard's column, the setting and the Needs you today line", () => {
  assert.match(read("apps/admin/src/app/reports/complaints/page.tsx"), /ComplaintsPage/);
  const c = read("apps/admin/src/components/ration-reports.tsx");
  assert.ok(c.includes('<ExtensionStatsFilter report="complaints" />'));
  assert.match(c, /<SettingChanges setting="complaint_settings" \/>/, "the setting's changes show on its card");
  assert.doesNotMatch(c, /\.(phone|address)\b/, "nothing about a customer");
  const sc = read("apps/admin/src/app/buying/scorecard/page.tsx");
  assert.match(sc, /useSupplierComplaints/, "the supplier scorecard gains the figure");
  assert.match(sc, /Complaints per 100 sold/);
  assert.match(read("apps/admin/src/app/settings/page.tsx"), /ComplaintSettingsCard/);
  assert.match(read("apps/admin/src/lib/needs-words.ts"), /complaints_above/);
  assert.match(read("apps/admin/src/components/shell.tsx"), /\["\/reports\/complaints", "Complaints per 100 sold"\]/, "in the menu");
});

test("apps/admin/src/app/stores/demand/page.tsx: where people want us, on the MapLibre map, reached from Stores", () => {
  assert.match(read("apps/admin/src/app/stores/demand/page.tsx"), /ExpansionMapPage/);
  const page = read("apps/admin/src/components/expansion-map.tsx");
  assert.ok(page.includes('<ExtensionStatsFilter report="expansionMap" />'));
  assert.match(page, /ssr: false/, "the map loads in the browser only");
  assert.match(read("apps/admin/src/components/expansion-map-view.tsx"), /type: "heatmap"/);
  assert.match(read("apps/admin/src/app/stores/page.tsx"), /href="\/stores\/demand"/, "a way in from Stores");
  const sql = read("supabase/migrations/0192_ration_scorecard_complaints_expansion.sql");
  const table = sql.match(/create table public\.out_of_area_checks \(([\s\S]*?)\n\);/)[1];
  assert.doesNotMatch(table, /user_id|profile|phone|address|device|ip\b/, "nothing personal is kept");
});
