// The speed build (0152): the seven targets and their names, the screen timer the app and the website
// use (only screen, milliseconds, version and network type are sent), the Console report pages'
// timing, and the website's saved catalogue pages: the cached part is the description only. The last
// test fails if a money or stock field (price, MRP, offer, coupon, stock, limit, pack size, veg mark,
// delivery time) reaches the cached part of a product page.
// Run: node --test scripts/speed.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const S = await import("../packages/api/src/speed.ts");
const D = await import("../apps/web/src/lib/described.ts");

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/0152_speed.sql");

test("the seven targets: the same keys and goals as the database's settings, each with a name", () => {
  const seeded = [...migration.matchAll(/\('([a-z_]+)', (\d+)\)/g)].map((m) => m[1]).filter((k) => S.SPEED_TARGETS.some((t) => t.key === k));
  assert.deepEqual(S.SPEED_TARGETS.map((t) => t.key).sort(), [...new Set(seeded)].sort());
  assert.equal(S.SPEED_TARGETS.length, 7);
  for (const t of S.SPEED_TARGETS) assert.ok(t.label && t.how, t.key);
  assert.match(migration, /\('server', 300\), \('home', 2000\), \('reopen', 500\), \('search', 400\), \('add_to_cart', 100\)/);
  assert.match(migration, /\('checkout_to_payment', 1500\), \('web_first_page', 2500\)/);
  assert.equal(S.speedTargetLabel("web_first_page"), "Website's first page");
  assert.equal(S.speedTargetLabel("odd_one"), "odd one");
});

test("green at or under the goal, red over it, nothing without timings", () => {
  assert.equal(S.speedStatus(300, 300), "green");
  assert.equal(S.speedStatus(300, 301), "red");
  assert.equal(S.speedStatus(300, null), null);
  assert.equal(S.formatMs(85), "85 ms");
  assert.equal(S.formatMs(1200), "1.2 s");
  assert.equal(S.formatMs(2000), "2 s");
  assert.equal(S.formatMs(12_400), "12 s");
  assert.equal(S.formatMs(null), "–");
});

test("a goal typed in the Console: milliseconds or seconds, within 10 ms and 60 s", () => {
  assert.equal(S.parseGoalMs("300"), 300);
  assert.equal(S.parseGoalMs(" 1.5 s "), 1500);
  assert.equal(S.parseGoalMs("2 seconds"), 2000);
  assert.equal(S.parseGoalMs("1,500 ms"), 1500);
  assert.equal(S.parseGoalMs("5"), null);
  assert.equal(S.parseGoalMs("61 s"), null);
  assert.equal(S.parseGoalMs("fast"), null);
  assert.match(S.describeSpeedError(new Error("BAD_VALUE")), /between 10 ms and 60 s/);
  assert.equal(S.describeSpeedError({ message: "FORBIDDEN" }), "Only admins can change this.");
});

test("the screen timer sends only the screen, the milliseconds, the version and a known network type", () => {
  const sent = [];
  let t = 1000;
  const timer = S.createScreenTimer({ track: (e) => sent.push(e) }, { version: "1.4.0", network: () => "4g", now: () => t });
  timer.start("search");
  t += 234.4;
  assert.equal(timer.done("search"), true);
  assert.equal(timer.done("search"), false, "done once");
  assert.deepEqual(sent, [{ event: "screen_timing", payload: { screen: "search", ms: 234, v: "1.4.0", net: "4g" } }]);
  // The screens the database keeps are the ones the timer names.
  for (const screen of ["home", "reopen", "search", "add_to_cart", "checkout_to_payment", "first_page"]) assert.match(migration, new RegExp(`'${screen}'`));
  const plain = S.createScreenTimer({ track: (e) => sent.push(e) }, { network: () => "carrier-pigeon" });
  plain.record("home", 1500);
  assert.deepEqual(sent.at(-1).payload, { screen: "home", ms: 1500 }, "no version, no unknown network");
});

test("the screen timer drops a time over two minutes and sends at most five of one screen a visit", () => {
  const sent = [];
  const timer = S.createScreenTimer({ track: (e) => sent.push(e) });
  assert.equal(timer.record("home", 120_001), false);
  assert.equal(timer.record("home", -1), false);
  assert.equal(timer.record("home", Number.NaN), false);
  for (let i = 0; i < 8; i++) timer.record("add_to_cart", 40 + i);
  assert.equal(sent.filter((e) => e.payload.screen === "add_to_cart").length, S.TIMINGS_PER_SCREEN);
  timer.start("checkout_to_payment");
  timer.cancel("checkout_to_payment");
  assert.equal(timer.isStarted("checkout_to_payment"), false);
  assert.equal(timer.done("checkout_to_payment"), false);
  assert.equal(S.networkType("WIFI"), "wifi");
  assert.equal(S.networkType(undefined), null);
});

test("a Console report page's loading is timed and the answer passed on", async () => {
  const logged = [];
  let t = 0;
  const load = S.timedConsoleLoad((ms) => logged.push(ms), async () => {
    t += 2400;
    return { rows: 3 };
  }, () => t);
  assert.deepEqual(await load(), { rows: 3 });
  assert.deepEqual(logged, [2400]);
});

test("the Console's speed calls: the functions and arguments the database has; a timing never throws", async () => {
  const calls = [];
  const client = { rpc: async (fn, args) => (calls.push([fn, args]), fn === "speed_log_console" ? { data: null, error: { message: "FORBIDDEN" } } : { data: { ok: fn }, error: null }) };
  const api = S.createSpeedApi(client);
  await api.settings();
  await api.setTarget("search", 350);
  await api.set({ reportBuildMs: 2500 });
  await api.report();
  await api.purgeAlert();
  await api.logConsole("morning", 2412.6);
  assert.deepEqual(calls, [
    ["admin_speed_settings", undefined],
    ["admin_speed_set_target", { p_key: "search", p_goal_ms: 350 }],
    ["admin_speed_set", { p_report_build_ms: 2500, p_purge_alert_minutes: null }],
    ["admin_speed_report", { p_weeks: 8 }],
    ["catalog_purge_alert", undefined],
    ["speed_log_console", { p_page: "morning", p_ms: 2413 }],
  ]);
  for (const [fn] of calls) assert.match(migration, new RegExp(`function public\\.${fn}\\(`), fn);
});

// ---------------------------------------------------------------------------------------------
// The website's saved catalogue pages: description only, never money or stock
// ---------------------------------------------------------------------------------------------
const MONEY_OR_STOCK = /price|mrp|offer|coupon|discount|stock|available|max_|unit_label|pack|weight|net_quantity|is_veg|veg|promise|delivery|eta|orderable|sizes|inventory/i;

test("the cached part of a product page carries no money or stock field", () => {
  for (const f of D.DESCRIBED_PRODUCT_FIELDS) assert.doesNotMatch(f, MONEY_OR_STOCK, `${f} is live-only, never cached`);
  for (const f of D.DESCRIBED_PRODUCT_FIELDS) assert.ok(!D.LIVE_ONLY_FIELDS.includes(f), f);
  const columns = D.DESCRIBED_PRODUCT_SELECT.replace(/brands\(name\)/, "brand").split(",").map((c) => c.trim());
  for (const c of columns) assert.doesNotMatch(c, MONEY_OR_STOCK, `the server reads ${c} for the saved page`);
  // A full product as the store answers it: only the description survives.
  const full = {
    id: "p1", slug: "toor-dal-1kg", name: "Toor Dal", brand_name: "Tata", description: "Unpolished.", images: ["https://x/1.jpg", " "], image_credit: "Photo: RATION",
    category_id: "c1", price: 16500, mrp: 18000, unit_label: "1 kg", is_veg: true, available: 12, few_left: false, orderable: true, store_stock: [{ price_override: 15000 }],
    sizes: [{ id: "p2", price: 30000 }], offer: { pct: 10 }, coupon: "WELCOME50", max_per_customer: 5, promise_minutes: 10,
  };
  const d = D.describedProduct(full);
  assert.deepEqual(Object.keys(d).sort(), [...D.DESCRIBED_PRODUCT_FIELDS].sort());
  for (const k of Object.keys(d)) assert.ok(!D.LIVE_ONLY_FIELDS.includes(k), `${k} reached the cached part`);
  assert.doesNotMatch(JSON.stringify(d), /16500|18000|15000|30000|1 kg|WELCOME50/);
  assert.deepEqual(d.images, ["https://x/1.jpg"]);
  assert.equal(D.describedProduct({ ...full, brand_name: undefined, brands: { name: "Tata" } }).brand_name, "Tata");
  assert.equal(D.describedProduct({ ...full, images: [] }), null, "no photo: never shown (0108)");
  assert.equal(D.describedProduct(null), null);
  // The preview under a shared link: no price, no pack size.
  assert.equal(D.describedPreview(d), "Tata · Unpolished.");
});

test("the saved product and category pages: description only, refreshed every minute, live parts read on the phone", () => {
  const page = read("apps/web/src/app/product/[slug]/page.tsx").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(page, /\.price|mrp|unit_label|in_stock|is_veg|available|formatInr|store_stock|productStructuredData/, "no money or stock in the saved product page");
  assert.match(page, /export const revalidate = 60;/);
  assert.doesNotMatch(page, /force-dynamic/);
  const category = read("apps/web/src/app/category/[slug]/page.tsx");
  assert.match(category, /export const revalidate = 60;/);
  assert.doesNotMatch(category, /force-dynamic/);
  const seo = read("apps/web/src/lib/seo.ts").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.match(seo, /select\(DESCRIBED_PRODUCT_SELECT\)/);
  assert.doesNotMatch(seo, /\bprice\b|mrp|inventory/);
  // The structured data with the price is built on the phone from the live product.
  assert.match(read("apps/web/src/app/product/[slug]/ProductClient.tsx"), /function LiveStructuredData[\s\S]*price: size\.price/);
});

test("Cloudflare keeps the pages 5 minutes, refreshes in the background, and never saves the app's page data", () => {
  assert.equal(D.CATALOG_PAGE_CACHE, "public, max-age=0, s-maxage=300, stale-while-revalidate=60");
  const config = read("apps/web/next.config.ts");
  assert.match(config, /\["\/product\/:slug", "\/category\/:slug"\]\.map/);
  assert.match(config, /missing: \[\{ type: "header" as const, key: "rsc" \}, \{ type: "query" as const, key: "_rsc" \}\]/);
  assert.match(config, /key: "Cache-Control", value: CATALOG_PAGE_CACHE/);
  // The purge queue's paths are exactly these pages.
  assert.match(migration, /\^\/\(product\|category\)\//);
});
