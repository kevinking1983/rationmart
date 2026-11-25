// node --test scripts/system/
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { production } from "../prod.mjs";
import { appEnv, appKeysText, appTargets, buildApps, builtUrls, fingerprint, staleTargets } from "./apps.mjs";
import { fakeProfile, tmpDir } from "./fixtures.mjs";
import { isWindows } from "./procs.mjs";
import { features } from "./profile.mjs";
import { funnelUrls } from "./tunnel.mjs";

const st = { ANON_KEY: "anon-key", SERVICE_ROLE_KEY: "service-role-key" };
const prodSys = (settings = {}) => ({ profile: production, settings, features: features(settings), urls: () => funnelUrls("ration-prod.tail1234.ts.net") });

test("production's website and Console 1 are built into .next-prod against production's public API", () => {
  const env = appEnv(prodSys(), st);
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, "https://ration-prod.tail1234.ts.net:10000");
  assert.equal(env.NEXT_PUBLIC_SITE_URL, "https://ration-prod.tail1234.ts.net");
  assert.equal(env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "anon-key");
  assert.equal(env.NEXT_PUBLIC_ONLINE_PAYMENTS, undefined, "online payment follows the server (payment-options), not the build");
  assert.equal(env.NEXT_PUBLIC_MAPS_PROVIDER, "osm");
  assert.equal(env.NEXT_DIST_DIR, ".next-prod");
  assert.equal(env.RATION_APPS_DIR, path.join(production.root, "infra", "production", "apps"));
  assert.ok(!Object.values(env).includes("service-role-key"), "the service key never goes into a build");
  assert.deepEqual(appTargets(production).map((t) => [t.workspace, t.port, t.label]), [
    ["@ration/web", 3300, "website"],
    ["@ration/admin", 3400, "Console 1"],
  ]);
});

test("a build is redone when the code, an address, the key or a setting baked into the pages changes", () => {
  const env = appEnv(prodSys(), st);
  const fp = fingerprint("abc123", env);
  assert.equal(fingerprint("abc123", { ...env }), fp);
  assert.notEqual(fingerprint("def456", env), fp);
  assert.notEqual(fingerprint("abc123", { ...env, NEXT_PUBLIC_SUPABASE_ANON_KEY: "other" }), fp);
  assert.notEqual(fingerprint("abc123", appEnv(prodSys({ OLA_MAPS_API_KEY: "o" }), st)), fp);
  // Only what is baked in counts: the apps folder is read when the website runs.
  assert.equal(fingerprint("abc123", { ...env, RATION_APPS_DIR: "elsewhere" }), fp);
  assert.ok(!fp.includes("anon-key"));
});

test("app-keys: production prints the EAS production environment and the signed APK build profile", () => {
  const text = appKeysText(prodSys(), st);
  assert.match(text, /eas env:create --environment production --name EXPO_PUBLIC_SUPABASE_URL --value https:\/\/ration-prod\.tail1234\.ts\.net:10000 /);
  assert.match(text, /--name EXPO_PUBLIC_SUPABASE_ANON_KEY --value anon-key /);
  assert.doesNotMatch(text, /ONLINE_PAYMENTS/, "online payment follows the server (payment-options), not the build");
  assert.match(text, /--name EXPO_PUBLIC_MAPS_PROVIDER --value osm /);
  assert.match(text, /eas build --profile production-apk --platform android/);
  assert.doesNotMatch(text, /preview|service-role-key/);
  // The Ola Maps key is not printed.
  const withOla = appKeysText(prodSys({ OLA_MAPS_API_KEY: "ola-secret-key" }), st);
  assert.doesNotMatch(withOla, /ola-secret-key/);
  assert.match(withOla, /EXPO_PUBLIC_OLA_MAPS_API_KEY/);
});

test("app-keys for a profile with its own EAS environment and build profile", () => {
  const p = fakeProfile({ eas: { environment: "preview", buildProfile: "demo" } });
  const text = appKeysText({ profile: p, settings: {}, features: features({}), urls: () => funnelUrls("ration-pc.tail1234.ts.net") }, st);
  assert.match(text, /--environment preview --name EXPO_PUBLIC_SUPABASE_URL --value https:\/\/ration-pc\.tail1234\.ts\.net:10000/);
  assert.match(text, /eas build --profile demo --platform android/);
  assert.doesNotMatch(text, /ONLINE_PAYMENTS/);
});

test("the build record keeps the public address the website and console were built for", () => {
  const p = fakeProfile();
  assert.equal(builtUrls(p), null);
  fs.mkdirSync(p.dirs.work, { recursive: true });
  fs.writeFileSync(p.files.built, JSON.stringify({ web: "f", console: "f", head: "abc" }));
  assert.equal(builtUrls(p), null, "a record from before the address was kept");
  fs.writeFileSync(p.files.built, JSON.stringify({ web: "f", head: "abc", urls: { web: "https://x.ts.net", api: "https://x.ts.net:10000" } }));
  assert.deepEqual(builtUrls(p), { web: "https://x.ts.net", api: "https://x.ts.net:10000" });
});

test("a build records the address it was made for; nothing is built again while nothing changed", { skip: isWindows && "the fake npm is a shell script" }, () => {
  const bin = tmpDir();
  const calls = path.join(bin, "calls.log");
  // npm run build -w <workspace>: records the call and makes the build folder Next.js would make.
  fs.writeFileSync(path.join(bin, "npm"), `#!/bin/sh\necho "$@ $NEXT_PUBLIC_SUPABASE_URL" >> "${calls}"\ncase "$4" in @ration/web) app=web ;; @ration/admin) app=admin ;; esac\nmkdir -p apps/$app/$NEXT_DIST_DIR\necho "build-$$" > apps/$app/$NEXT_DIST_DIR/BUILD_ID\n`);
  fs.chmodSync(path.join(bin, "npm"), 0o755);
  const before = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  try {
    const p = fakeProfile();
    const urls = funnelUrls("ration-prod.tail1234.ts.net");
    const sys = { profile: p, settings: {}, features: features({}), urls: () => urls };
    buildApps(sys, st);
    assert.deepEqual(builtUrls(p), { web: urls.web, api: urls.api });
    assert.equal(fs.readFileSync(calls, "utf8").trim().split("\n").length, 2);
    assert.deepEqual(staleTargets(sys, st), []);
    buildApps(sys, st);
    assert.equal(fs.readFileSync(calls, "utf8").trim().split("\n").length, 2, "nothing built again");
  } finally {
    process.env.PATH = before;
  }
});

test("a build that ends without a build (Next.js's upgrade menu answered) is a failed build; builds never get the keyboard", { skip: isWindows && "the fake npm is a shell script" }, () => {
  const bin = tmpDir();
  const calls = path.join(bin, "calls.log");
  // Exits 0 having made the folder but no BUILD_ID; records whether it could read the keyboard.
  fs.writeFileSync(path.join(bin, "npm"), `#!/bin/sh\nif [ -t 0 ]; then echo "keyboard" >> "${calls}"; else echo "no keyboard" >> "${calls}"; fi\ncase "$4" in @ration/web) mkdir -p apps/web/$NEXT_DIST_DIR ;; @ration/admin) mkdir -p apps/admin/$NEXT_DIST_DIR ;; esac\n`);
  fs.chmodSync(path.join(bin, "npm"), 0o755);
  const before = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  try {
    const p = fakeProfile();
    const urls = funnelUrls("ration-prod.tail1234.ts.net");
    const sys = { profile: p, settings: {}, features: features({}), urls: () => urls };
    assert.throws(() => buildApps(sys, st), /ended without a build in .*apps.web.* \(no BUILD_ID\)/);
    assert.deepEqual(fs.readFileSync(calls, "utf8").trim().split("\n"), ["no keyboard"]);
    assert.equal(builtUrls(p), null, "nothing recorded as built");
    assert.deepEqual(staleTargets(sys, st).map((t) => t.key), ["web", "console"], "the next start builds both again");
  } finally {
    process.env.PATH = before;
  }
});

test("app links: the website serves the customer app's package and fingerprint (runtime only); the app builds get the website's host", () => {
  const off = appEnv(prodSys(), st);
  assert.equal(off.RATION_ANDROID_APP_ID, "com.zrainbowpride.ration");
  assert.equal(off.RATION_ANDROID_CERT_SHA256, "");
  const on = appEnv(prodSys({ ANDROID_CERT_SHA256: "AB:CD", ANDROID_APP_ID: "com.example.app" }), st);
  assert.equal(on.RATION_ANDROID_APP_ID, "com.example.app");
  assert.equal(on.RATION_ANDROID_CERT_SHA256, "AB:CD");
  // Read when the website runs: changing it needs no rebuild.
  assert.equal(fingerprint("abc123", on), fingerprint("abc123", off));
  const text = appKeysText(prodSys(), st);
  assert.match(text, /--name EXPO_PUBLIC_SITE_URL --value https:\/\/ration-prod\.tail1234\.ts\.net /);
  assert.match(text, /--name APP_LINK_HOST --value ration-prod\.tail1234\.ts\.net /);
});
