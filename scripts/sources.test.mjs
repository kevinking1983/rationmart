// sources build (0190; next-level review points 151 and 152): where each customer came from and one welcome offer per
// home. The shared helpers (packages/api/src/sources.ts), the website's and the app's links, and the screens read as
// code. The database side is tested by supabase/tests/sources.sql (CI's database job).
// Run: node --test scripts/sources.test.mjs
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
const S = await import("../packages/api/src/sources.ts");
const B = await import("../packages/api/src/browse.ts");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("a link's label: small letters, digits and dashes, as typed or as a link carried it", () => {
  assert.equal(S.cleanSourceLabel("Poster Kukatpally"), "poster-kukatpally");
  assert.equal(S.cleanSourceLabel("  leaflet_Miyapur!! "), "leaflet-miyapur");
  assert.equal(S.cleanSourceLabel("--wa--group--"), "wa-group");
  assert.equal(S.cleanSourceLabel("x"), "", "one character is too short");
  assert.equal(S.cleanSourceLabel(null), "");
  assert.equal(S.cleanSourceLabel("a".repeat(60)).length, 40);
  assert.ok(S.SOURCE_LABEL_RE.test("poster-1"));
  assert.ok(!S.SOURCE_LABEL_RE.test("-poster"));
});

test("the printed link, its QR code and the label read back from a link", () => {
  assert.equal(S.sourceLinkUrl("https://rationmart.in/", "poster-kukatpally"), "https://rationmart.in/from/poster-kukatpally");
  assert.equal(S.sourceQrUrl("https://rationmart.in", "poster-kukatpally"), "https://rationmart.in/from/poster-kukatpally/qr");
  assert.equal(S.sourceLabelFromPath("/from/Poster-Kukatpally"), "poster-kukatpally");
  assert.equal(S.sourceLabelFromPath("https://rationmart.in/from/leaflet-miyapur?x=1"), "leaflet-miyapur");
  assert.equal(S.sourceLabelFromPath("ration://from/wa-group"), "wa-group");
  assert.equal(S.sourceLabelFromPath("/product/from"), "");
  assert.equal(S.sourceLabelFromPath("/from/%E0%A4"), "", "a broken link is no label");
});

test("the app opens /from/<label> links (the next store build), and names itself", () => {
  assert.equal(B.appPathFor("https://rationmart.in/from/Poster-Kukatpally"), "/from/poster-kukatpally");
  assert.equal(B.appPathFor("https://rationmart.in/from/x"), "/", "no label: Home");
  assert.equal(S.sourceAppOf("android", "play"), "play");
  assert.equal(S.sourceAppOf("android", "preview"), "android");
  assert.equal(S.sourceAppOf("ios", "play"), "ios");
  assert.equal(S.sourceAppOf("web", null), "web");
  assert.match(read("apps/mobile/app.config.js"), /pathPrefix: "\/from\/"/, "the Android app link for /from/");
});

test("the device forgets the label once the account holds it, it is no link, or the account has ordered", () => {
  assert.equal(S.arrivalDone({ known: true, kept: true, ordered: false }), true);
  assert.equal(S.arrivalDone({ known: false, kept: false, ordered: false }), true);
  assert.equal(S.arrivalDone({ known: true, kept: false, ordered: true }), true);
  assert.equal(S.arrivalDone({ known: true, kept: false, ordered: false }), false, "not logged in yet, or the call failed: keep it");
  assert.deepEqual([...S.HEARD_ANSWERS], ["friend", "poster", "whatsapp", "google", "other"]);
});

test("the website keeps the label in the tab only (no cookie) and draws the QR code with its own library", () => {
  const arrival = read("apps/web/src/lib/arrival.ts");
  assert.match(arrival, /sessionStorage/);
  assert.doesNotMatch(arrival, /localStorage|document\.cookie/);
  assert.match(read("apps/web/src/components/providers.tsx"), /useArrivalNote\(\)/);
  assert.match(read("apps/web/src/app/from/[label]/page.tsx"), /keepLinkLabel/);
  const qr = read("apps/web/src/app/from/[label]/qr/route.ts");
  assert.match(qr, /from "qrcode"/);
  assert.match(qr, /image\/svg\+xml/);
  assert.match(read("apps/web/src/lib/privatePaths.ts"), /"\/from"/, "not for search engines");
});

test("the one-tap question is on the first order's page in the website and the app, and can be skipped", () => {
  for (const f of ["apps/web/src/components/orders/HowHeard.tsx", "apps/mobile/src/components/orders/HowHeard.tsx"]) {
    const c = read(f);
    assert.match(c, /heardAsk/);
    assert.match(c, /"skipped"/);
    assert.match(c, /sources\.howDidYouHear/);
  }
  assert.match(read("apps/web/src/app/account/orders/[id]/page.tsx"), /<HowHeard orderId=/);
  assert.match(read("apps/mobile/src/app/order/[id].tsx"), /<HowHeard orderId=/);
  assert.match(read("apps/mobile/src/app/_layout.tsx"), /useArrivalNote\(\)/);
  assert.match(read("apps/mobile/src/app/from/[label].tsx"), /keep\(label\)/);
  const mobile = read("apps/mobile/src/lib/api/sources.ts");
  assert.doesNotMatch(mobile, /AsyncStorage|SecureStore|safe\.setItem/, "memory only on the phone");
});

test("apps/admin/src/app/reports/sources/page.tsx: Where customers came from, admins only, with Console 2's real-figures filter", () => {
  assert.match(read("apps/admin/src/app/reports/sources/page.tsx"), /CustomerSourcesPage/);
  const page = read("apps/admin/src/components/customer-sources.tsx");
  assert.match(page, /if \(!admin\) return <NotForRole/, "admins only");
  assert.ok(page.includes('<ExtensionStatsFilter report="customerSources" />'), "the real-figures filter");
  assert.match(page, /source\.load\("customerSources"/);
  assert.match(page, /sourceQrUrl/, "each link's QR code");
  assert.match(read("apps/admin/src/components/shell.tsx"), /\["\/reports\/sources", "Where customers came from"\]/, "in the menu");
  assert.match(read("apps/admin/src/extension/types.ts"), /customerSources: \{ args: \{ weeks: number \}; result: CustomerSourcesReport \}/);
});

test("one welcome offer per home: a Settings card (logged) and the refusals on Coupons with Allow", () => {
  const c = read("apps/admin/src/components/welcome-home.tsx");
  assert.match(c, /<SettingChanges setting="welcome_rules" \/>/);
  assert.match(c, /sourcesApi\.allow\(/);
  assert.match(read("apps/admin/src/app/settings/page.tsx"), /id: "welcome-per-home".*<WelcomeHomeSettingsCard \/>/);
  // (Coupons shows the refusals card; that page is left on known-untested.mjs: this test reads only the card.)
  assert.match(read("apps/admin/src/lib/settings-log.ts"), /welcome_rules: "/);
  const m = read("supabase/migrations/0190_customer_sources_welcome_home.sql");
  assert.match(m, /per_home_on boolean not null default false/, "built and kept Off");
  assert.match(m, /'welcome_rules', ?'per_home_on'/, "in the ready-features list");
  assert.match(read("supabase/functions/place-order/index.ts"), /noteWelcomeRefusal\(/, "a refused coupon is listed");
  assert.match(read("packages/api/src/orders.ts"), /WELCOME_USED_AT_HOME/);
});
