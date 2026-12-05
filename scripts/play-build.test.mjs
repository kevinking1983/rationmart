// The Play Store build of both apps (apps build, 27 Nov 2026): eas.json profile "play" and the
// check in each app.config.js that stops a Play Store build with a tester's setting or a server that
// is not production's public address.
// node --test scripts/play-build.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { readScreen } from "./words/lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const APPS = ["mobile", "rider"];

/** Runs an app's app.config.js with exactly these settings in the environment. */
const configWith = (app, vars) => {
  const file = path.join(ROOT, "apps", app, "app.config.js");
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, "apps", app, "app.json"), "utf8")).expo;
  const names = ["EAS_BUILD", "EAS_BUILD_PROFILE", "APP_ID_SUFFIX", "APP_NAME_SUFFIX", "APP_LINK_HOST", "GOOGLE_SERVICES_JSON", "EXPO_PUBLIC_TEST_NUMBERS", "EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY", "EXPO_PUBLIC_PAYMENT_PROVIDER", "EXPO_PUBLIC_MOCK_GATEWAY_URL"];
  const saved = Object.fromEntries(names.map((n) => [n, process.env[n]]));
  try {
    for (const n of names) delete process.env[n];
    Object.assign(process.env, vars);
    return require(file)({ config });
  } finally {
    for (const n of names) {
      if (saved[n] === undefined) delete process.env[n];
      else process.env[n] = saved[n];
    }
  }
};

const PROD = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "play", EXPO_PUBLIC_SUPABASE_URL: "https://api.rationmart.in", EXPO_PUBLIC_SUPABASE_ANON_KEY: "eyJhbGciOiJFUzI1NiJ9.e30.c2ln", EXPO_PUBLIC_TEST_NUMBERS: "off" };

test("the play profile: an app bundle from Expo's production environment, its own update channel, test numbers off", () => {
  for (const app of APPS) {
    const eas = JSON.parse(fs.readFileSync(path.join(ROOT, "apps", app, "eas.json"), "utf8"));
    const play = eas.build.play;
    assert.deepEqual(play, { environment: "production", autoIncrement: true, channel: "play", android: { buildType: "app-bundle" }, env: { EXPO_PUBLIC_TEST_NUMBERS: "off" } }, app);
    assert.equal(eas.cli.appVersionSource, "remote", "version codes count up on Expo, across both profiles");
    assert.equal(eas.build["production-apk"].autoIncrement, true, `${app}: every website APK gets a higher version code`);
    assert.equal(eas.build["production-apk"].channel, "production", app);
    assert.deepEqual(eas.submit.play, { android: { track: "internal" } }, app);
  }
});

test("a Play Store build with production's settings goes ahead, as the real app", () => {
  for (const app of APPS) {
    const config = configWith(app, PROD);
    assert.ok(!config.android.package.endsWith(".test"), app);
    assert.ok(!config.name.endsWith(" Test"), app);
  }
});

test("a Play Store build stops on a tester's setting or a server that is not production's public address", () => {
  const stops = (app, vars, re) => assert.throws(() => configWith(app, { ...PROD, ...vars }), (e) => /The Play Store build stopped/.test(e.message) && re.test(e.message), `${app} ${JSON.stringify(vars)}`);
  for (const app of APPS) {
    stops(app, { EXPO_PUBLIC_TEST_NUMBERS: "on" }, /test numbers/);
    stops(app, { APP_ID_SUFFIX: ".test" }, /real app/);
    stops(app, { APP_NAME_SUFFIX: " Test" }, /real app/);
    stops(app, { EXPO_PUBLIC_PAYMENT_PROVIDER: "mock" }, /test payment gateway/);
    stops(app, { EXPO_PUBLIC_SUPABASE_URL: "http://api.rationmart.in" }, /public https address/);
    stops(app, { EXPO_PUBLIC_SUPABASE_URL: "https://192.168.1.20:54321" }, /public https address/);
    stops(app, { EXPO_PUBLIC_SUPABASE_URL: "https://localhost:54321" }, /public https address/);
    stops(app, { EXPO_PUBLIC_SUPABASE_URL: "" }, /missing/);
    // On the owner's computer, before Expo has the environment's values, a missing address waits for Expo's check.
    assert.doesNotThrow(() => configWith(app, { EAS_BUILD_PROFILE: "play" }), app);
    // Other builds are not the Play Store's: the test apps keep their settings.
    assert.doesNotThrow(() => configWith(app, { EAS_BUILD: "true", EAS_BUILD_PROFILE: "test", APP_ID_SUFFIX: ".test", EXPO_PUBLIC_TEST_NUMBERS: "on" }), app);
  }
});

test("every \"Test build\" line on screen shows only in test builds (EXPO_PUBLIC_TEST_NUMBERS=on)", () => {
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : /\.tsx?$/.test(d.name) ? [path.join(dir, d.name)] : []));
  let seen = 0;
  for (const app of APPS) {
    for (const file of files(path.join(ROOT, "apps", app, "src"))) {
      // A screen's words come from the shared list (point 141): read it with its words put back.
      (file.endsWith(".tsx") ? readScreen(path.relative(ROOT, file)) : fs.readFileSync(file, "utf8"))
        .split("\n")
        .forEach((line, i) => {
          if (!/>\s*Test build:/.test(line)) return;
          seen++;
          assert.match(line, /SHOW_TEST_DETAILS|SHOW_REASON/, `${path.relative(ROOT, file)}:${i + 1} shows "Test build" without the test-build switch`);
        });
    }
  }
  assert.ok(seen > 0, "the check found the lines it guards");
});
