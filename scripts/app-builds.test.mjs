// "Update" in the apps (apps build, 27 Nov 2026): which build the website's download page offers
// (apps/web/src/lib/apps.ts, /download/builds) and what the installed apps make of it
// (packages/api/src/appBuilds.ts): a newer build of the same app, never during checkout or a
// delivery, one notice at a time.
// node --test scripts/app-builds.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ration app builds "));
process.env.RATION_APPS_DIR = DIR;
delete process.env.RATION_APP_CUSTOMER_FILE;
delete process.env.RATION_APP_DELIVERY_FILE;
const B = await import("../packages/api/src/appBuilds.ts");
const W = await import("../apps/web/src/lib/apps.ts");

test.after(() => fs.rmSync(DIR, { recursive: true, force: true }));

const CUSTOMER = { package: "com.zrainbowpride.ration", version_code: 12, version_name: "0.1.0", url: "/download/ration.apk" };

test("the website: the build publish-app recorded beside the APK, only while it describes that very file", () => {
  assert.deepEqual(W.APPS.map((a) => [a.app, a.file]), [
    ["customer", "ration.apk"],
    ["delivery", "ration-delivery.apk"],
  ]);
  const apk = path.join(DIR, "ration.apk");
  assert.equal(W.appBuild("ration.apk"), null, "no APK yet");
  fs.writeFileSync(apk, Buffer.alloc(1000, 1));
  assert.equal(W.appBuild("ration.apk"), null, "an APK without publish-app's record");
  fs.writeFileSync(`${apk}.json`, JSON.stringify({ package: "com.zrainbowpride.ration", version_code: 12, version_name: "0.1.0", size: 1000, published_at: "2026-11-27T05:00:00.000Z" }));
  assert.deepEqual(W.appBuild("ration.apk"), { package: "com.zrainbowpride.ration", version_code: 12, version_name: "0.1.0" });
  // Copied over by hand afterwards (another size): no longer known.
  fs.writeFileSync(apk, Buffer.alloc(2000, 1));
  assert.equal(W.appBuild("ration.apk"), null);
  fs.writeFileSync(`${apk}.json`, JSON.stringify({ package: "com.zrainbowpride.ration", version_code: "12", size: 2000 }));
  assert.equal(W.appBuild("ration.apk"), null, "a version code that is not a number");
  fs.writeFileSync(`${apk}.json`, "{ not json");
  assert.equal(W.appBuild("ration.apk"), null);
  assert.equal(W.appBuild("../secrets.json"), null, "only the listed files");
});

test("the app reads the website's answer: its own entry, a path on the same website only", () => {
  const body = { customer: { ...CUSTOMER, file: "ration.apk" }, delivery: null };
  assert.deepEqual(B.readPublishedBuild(body, "customer"), CUSTOMER);
  assert.equal(B.readPublishedBuild(body, "delivery"), null);
  assert.equal(B.readPublishedBuild(null, "customer"), null);
  assert.equal(B.readPublishedBuild({ customer: { ...CUSTOMER, url: "https://elsewhere.example/x.apk" } }, "customer"), null);
  assert.equal(B.readPublishedBuild({ customer: { ...CUSTOMER, url: "/download/../x.apk" } }, "customer"), null);
  assert.equal(B.readPublishedBuild({ customer: { ...CUSTOMER, version_code: 0 } }, "customer"), null);
  assert.equal(B.buildDownloadUrl("https://rationmart.in/", CUSTOMER), "https://rationmart.in/download/ration.apk");
});

test("a newer build is offered only for the same app with a higher version code", () => {
  const installed = (pkg, code) => ({ package: pkg, versionCode: code });
  assert.equal(B.isNewerBuild(CUSTOMER, installed("com.zrainbowpride.ration", 11)), true);
  assert.equal(B.isNewerBuild(CUSTOMER, installed("com.zrainbowpride.ration", 12)), false);
  assert.equal(B.isNewerBuild(CUSTOMER, installed("com.zrainbowpride.ration", 13)), false);
  assert.equal(B.isNewerBuild(CUSTOMER, installed("com.zrainbowpride.ration.test", 1)), false, "the test app is never offered the real one");
  assert.equal(B.isNewerBuild(CUSTOMER, installed(null, 1)), false, "a build that cannot say what it is");
  assert.equal(B.isNewerBuild(CUSTOMER, installed("com.zrainbowpride.ration", null)), false);
  assert.equal(B.isNewerBuild(null, installed("com.zrainbowpride.ration", 1)), false);
  assert.equal(B.versionCodeOf("12"), 12);
  assert.equal(B.versionCodeOf(" 7 "), 7);
  assert.equal(B.versionCodeOf("1.0"), null);
  assert.equal(B.versionCodeOf(undefined), null);
});

test("asking the website: https only, nothing on an error or a slow answer", async () => {
  const calls = [];
  const fetcher = async (url) => {
    calls.push(url);
    return { ok: true, json: async () => ({ customer: CUSTOMER }) };
  };
  assert.deepEqual(await B.fetchPublishedBuild("https://rationmart.in/", "customer", fetcher), CUSTOMER);
  assert.deepEqual(calls, ["https://rationmart.in/download/builds"]);
  assert.equal(await B.fetchPublishedBuild("", "customer", fetcher), null);
  assert.equal(await B.fetchPublishedBuild("http://192.168.1.5:3000", "customer", fetcher), null);
  assert.equal(await B.fetchPublishedBuild("https://x.example", "customer", async () => ({ ok: false, json: async () => ({}) })), null);
  assert.equal(await B.fetchPublishedBuild("https://x.example", "customer", async () => Promise.reject(new Error("offline"))), null);
  const slow = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
  assert.equal(await B.fetchPublishedBuild("https://x.example", "customer", slow, 20), null);
});

test("never during checkout or payment, nor on a delivery's screen", () => {
  for (const p of ["/cart", "/payment", "/location", "/location/form", "/account/dues"]) assert.equal(B.isQuietPath(p, B.CUSTOMER_QUIET_PATHS), true, p);
  for (const p of ["/", "/categories", "/account", "/order/abc", "/cartoon"]) assert.equal(B.isQuietPath(p, B.CUSTOMER_QUIET_PATHS), false, p);
  assert.equal(B.isQuietPath("/order/123", B.DELIVERY_QUIET_PATHS), true);
  assert.equal(B.isQuietPath("/pool", B.DELIVERY_QUIET_PATHS), false);
});

test("one notice at a time: restart first, then the new build, then Console's; each closes on its own", () => {
  const none = new Set();
  const at = (s) => B.updateBanner({ restartReady: false, newBuild: false, consoleNotice: false, quiet: false, closed: none, ...s });
  assert.equal(at({}), null);
  assert.equal(at({ restartReady: true, newBuild: true, consoleNotice: true }), "restart");
  assert.equal(at({ restartReady: true, newBuild: true, consoleNotice: true, quiet: true }), null, "checkout or a delivery in progress");
  assert.equal(at({ restartReady: true, newBuild: true, closed: new Set(["restart"]) }), "download");
  assert.equal(at({ newBuild: true, consoleNotice: true }), "download");
  assert.equal(at({ newBuild: true, consoleNotice: true, closed: new Set(["download"]) }), null, "the same news is not told twice");
  assert.equal(at({ consoleNotice: true }), "notice");
  assert.equal(at({ consoleNotice: true, closed: new Set(["notice"]) }), null);
});
