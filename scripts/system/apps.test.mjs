// node --test scripts/system/
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { production } from "../prod.mjs";
import { makeElf, makeManifest, makeZip } from "./apk.fixtures.mjs";
import { appEnv, appHost, appKeyValues, appKeys, appKeysText, appTargets, startArgs, badValue, buildApps, buildInfoFile, builtUrls, easSetArgs, fingerprint, publishApp, readBuildInfo, staleTargets } from "./apps.mjs";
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

const KEY = "eyJhbGciOiJFUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.c2lnbmF0dXJl";
const stKey = { ANON_KEY: KEY, SERVICE_ROLE_KEY: "service-role-key" };
// Production without a secrets file (as in CI), so the key comes from the running stack (stKey).
const keySys = (settings = {}) => ({ ...prodSys(settings), profile: { ...production, files: { ...production.files, secrets: path.join(tmpDir(), "no-secrets.json") } } });

/** A fake Expo tool: records every call ({ args, cwd }); `answer(args)` gives its result. */
const fakeEas = (answer = () => ({ status: 0, stdout: "" })) => {
  const calls = [];
  const eas = (args, cwd) => {
    calls.push({ args, cwd });
    return args[0] === "whoami" ? { status: 0, stdout: "owner-account\n" } : answer(args);
  };
  return { calls, eas };
};

/** Runs fn with console output captured; returns { out, error }. */
const captured = (fn) => {
  const lines = [];
  const log = console.log;
  console.log = (...a) => lines.push(a.join(" "));
  const err = process.stderr.write;
  process.stderr.write = (s) => (lines.push(String(s)), true);
  try {
    fn();
    return { out: lines.join("\n"), error: null };
  } catch (e) {
    return { out: lines.join("\n"), error: e };
  } finally {
    console.log = log;
    process.stderr.write = err;
  }
};

test("app-keys: production's settings for the EAS production environment, never a key in full", () => {
  const values = appKeyValues(keySys(), stKey);
  assert.equal(values.EXPO_PUBLIC_SUPABASE_URL, "https://ration-prod.tail1234.ts.net:10000");
  assert.equal(values.EXPO_PUBLIC_SUPABASE_ANON_KEY, KEY);
  assert.equal(values.EXPO_PUBLIC_MAPS_PROVIDER, "osm");
  assert.equal(values.EXPO_PUBLIC_ONLINE_PAYMENTS, undefined, "online payment follows the server (payment-options), not the build");
  const text = appKeysText(keySys(), stKey);
  assert.match(text, /In Expo's "production" environment of both apps/);
  assert.match(text, /EXPO_PUBLIC_SUPABASE_URL\s+https:\/\/ration-prod\.tail1234\.ts\.net:10000/);
  assert.match(text, /EXPO_PUBLIC_SUPABASE_ANON_KEY\s+eyJhbGci\.\.\. \(only its first 8 characters shown\)/);
  assert.ok(!text.includes(KEY), "the key itself is never printed");
  assert.match(text, /eas build --profile production-apk --platform android/);
  assert.doesNotMatch(text, /preview|service-role-key|env:create/);
  // The Ola Maps key goes in by itself too, shown by its first 8 characters only.
  const withOla = appKeyValues(keySys({ OLA_MAPS_API_KEY: "ola-secret-key" }), stKey);
  assert.equal(withOla.EXPO_PUBLIC_OLA_MAPS_API_KEY, "ola-secret-key");
  assert.equal(withOla.EXPO_PUBLIC_MAPS_PROVIDER, "ola");
  const olaText = appKeysText(keySys({ OLA_MAPS_API_KEY: "ola-secret-key" }), stKey);
  assert.ok(!olaText.includes("ola-secret-key"));
  assert.match(olaText, /EXPO_PUBLIC_OLA_MAPS_API_KEY\s+ola-secr\.\.\./);
});

test("app-keys stores every setting in Expo itself (eas env:set, never asks), in both apps' folders", () => {
  const { calls, eas } = fakeEas();
  const { out, error } = captured(() => appKeys(keySys(), stKey, { eas, hasEas: () => true }));
  assert.equal(error, null);
  const sets = calls.filter((c) => c.args[0] === "env:set");
  const values = appKeyValues(keySys(), stKey);
  assert.equal(sets.length, 2 * Object.keys(values).length);
  assert.deepEqual([...new Set(sets.map((c) => c.cwd))], [path.join(production.root, "apps", "mobile"), path.join(production.root, "apps", "rider")]);
  assert.deepEqual(sets[1].args, ["env:set", "--environment", "production", "--name", "EXPO_PUBLIC_SUPABASE_ANON_KEY", "--value", KEY, "--type", "string", "--visibility", "plaintext", "--non-interactive"]);
  assert.deepEqual(easSetArgs("preview", "A", "b"), ["env:set", "--environment", "preview", "--name", "A", "--value", "b", "--type", "string", "--visibility", "plaintext", "--non-interactive"]);
  assert.ok(!out.includes(KEY), "what it set is shown, never the key itself");
  assert.match(out, /✓.* EXPO_PUBLIC_SUPABASE_ANON_KEY/);
  assert.match(out, /eyJhbGci\.\.\./);
  assert.match(out, /logged in as owner-account/);
});

test("app-keys refuses a value outside printable ASCII (a masked copy) and stores nothing", () => {
  for (const bad of ["eyJhbGci••••", "eyJ abc", "eyJ\nabc", 'a"b', ""]) {
    const { calls, eas } = fakeEas();
    const { error } = captured(() => appKeys(keySys(), { ANON_KEY: bad }, { eas, hasEas: () => true }));
    assert.match(String(error?.message), /Nothing was stored in Expo: EXPO_PUBLIC_SUPABASE_ANON_KEY/, JSON.stringify(bad));
    assert.equal(calls.length, 0, "Expo is not even asked");
  }
  assert.equal(badValue(KEY), null);
  assert.equal(badValue("https://ration-prod.tail1234.ts.net:10000"), null);
  assert.match(badValue("eyJhbGci••••"), /printable ASCII/);
});

test("app-keys: Expo's tool missing, not logged in, or refusing a setting: a plain message, the key hidden", () => {
  assert.match(String(captured(() => appKeys(keySys(), stKey, { eas: fakeEas().eas, hasEas: () => false })).error?.message), /npm install -g eas-cli, then eas login/);
  const notLoggedIn = (args) => ({ status: 1, stdout: "", stderr: "Not logged in" });
  const r1 = captured(() => appKeys(keySys(), stKey, { eas: notLoggedIn, hasEas: () => true }));
  assert.match(String(r1.error?.message), /not logged in on this computer: run eas login/);
  const { calls, eas } = fakeEas((args) => (args.includes("EXPO_PUBLIC_SUPABASE_ANON_KEY") ? { status: 1, stdout: "", stderr: `Could not set ${KEY}\n` } : { status: 0, stdout: "" }));
  const r2 = captured(() => appKeys(keySys(), stKey, { eas, hasEas: () => true }));
  assert.match(String(r2.error?.message), /Expo did not store EXPO_PUBLIC_SUPABASE_ANON_KEY for .*mobile/);
  assert.ok(!r2.out.includes(KEY), "Expo's message is shown with the key hidden");
  assert.equal(calls.filter((c) => c.args[0] === "env:set").length, 2, "it stops at the first failure");
});

test("app-keys for a profile with its own EAS environment and build profile; the key from the system's secrets file", () => {
  const p = fakeProfile({ eas: { environment: "preview", buildProfile: "demo" } });
  const sys = { profile: p, settings: {}, features: features({}), urls: () => funnelUrls("ration-pc.tail1234.ts.net") };
  fs.mkdirSync(path.dirname(p.files.secrets), { recursive: true });
  fs.writeFileSync(p.files.secrets, JSON.stringify({ anonKey: "eyJfromSecretsFile.a.b" }));
  assert.equal(appKeyValues(sys, st).EXPO_PUBLIC_SUPABASE_ANON_KEY, "eyJfromSecretsFile.a.b");
  const text = appKeysText(sys, st);
  assert.match(text, /In Expo's "preview" environment/);
  assert.match(text, /EXPO_PUBLIC_SUPABASE_URL\s+https:\/\/ration-pc\.tail1234\.ts\.net:10000/);
  assert.match(text, /eas build --profile demo --platform android/);
  assert.doesNotMatch(text, /ONLINE_PAYMENTS/);
  const { calls, eas } = fakeEas();
  assert.equal(captured(() => appKeys(sys, st, { eas, hasEas: () => true })).error, null);
  assert.ok(calls.filter((c) => c.args[0] === "env:set").every((c) => c.args[2] === "preview"));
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
  const values = appKeyValues(prodSys(), st);
  assert.equal(values.EXPO_PUBLIC_SITE_URL, "https://ration-prod.tail1234.ts.net");
  assert.equal(values.APP_LINK_HOST, "ration-prod.tail1234.ts.net");
});

// apps build: publish-app records which build the APK is (the apps' "A new version is available"
// compares its version code) and checks it for 16 KB pages.
test("publish-app: the APK's package and version code beside it; the wrong app or a non-APK is refused", async () => {
  const profile = fakeProfile();
  const sys = { profile, urls: () => ({ web: "https://unit.example" }) };
  const dir = tmpDir();
  const apk = (pkg, code, libs = []) => {
    const file = path.join(dir, `${pkg}-${code}.apk`);
    fs.writeFileSync(file, makeZip([{ name: "AndroidManifest.xml", data: makeManifest({ pkg, code, name: "0.1.0" }) }, ...libs]));
    return file;
  };
  const say = async (fn) => {
    const lines = [];
    const log = console.log;
    console.log = (...a) => lines.push(a.join(" "));
    try {
      await fn();
      return { out: lines.join("\n"), error: null };
    } catch (e) {
      return { out: lines.join("\n"), error: e };
    } finally {
      console.log = log;
    }
  };
  const target = path.join(profile.dirs.apps, profile.appFiles.customer);
  const first = await say(() => publishApp(sys, "customer", apk("com.zrainbowpride.ration", 5, [{ name: "lib/arm64-v8a/liba.so", data: makeElf(64, [16384]) }])));
  assert.equal(first.error, null, first.out);
  const info = readBuildInfo(target);
  assert.equal(info.package, "com.zrainbowpride.ration");
  assert.equal(info.version_code, 5);
  assert.equal(info.version_name, "0.1.0");
  assert.equal(info.size, fs.statSync(target).size);
  assert.match(first.out, /version code 5 \(version 0\.1\.0\)/);
  assert.doesNotMatch(first.out, /16 KB/, "an aligned app says nothing about it");
  // A lower version code is published, with a note; a 4 KB library is reported.
  const older = await say(() => publishApp(sys, "customer", apk("com.zrainbowpride.ration", 4, [{ name: "lib/arm64-v8a/liba.so", data: makeElf(64, [4096]) }])));
  assert.equal(older.error, null);
  assert.match(older.out, /higher version code \(5\)/);
  assert.match(older.out, /Not ready/);
  // The delivery app as the customer app, and a file that is a zip but not an APK: nothing changes.
  const wrong = await say(() => publishApp(sys, "customer", apk("com.zrainbowpride.ration.delivery.test", 9)));
  assert.match(String(wrong.error?.message), /delivery app, not the customer app/);
  const notApk = path.join(dir, "page.zip");
  fs.writeFileSync(notApk, makeZip([{ name: "index.html", data: Buffer.from("<p>build</p>") }]));
  assert.match(String((await say(() => publishApp(sys, "customer", notApk))).error?.message), /not an APK.*Nothing was published/s);
  assert.equal(readBuildInfo(target).version_code, 4);
  assert.deepEqual(fs.readdirSync(profile.dirs.apps).sort(), [profile.appFiles.customer, path.basename(buildInfoFile(target))].sort(), "no part files left behind");
  const delivery = await say(() => publishApp(sys, "delivery", apk("com.zrainbowpride.ration.delivery", 3)));
  assert.equal(delivery.error, null, delivery.out);
  assert.equal(readBuildInfo(path.join(profile.dirs.apps, profile.appFiles.delivery)).package, "com.zrainbowpride.ration.delivery");
});

// runner build (R74): on the server the website and Console 1 answered plain http to every Tailscale device.
test("production's website and Console 1 listen on 127.0.0.1, except for its own Tailscale container; other systems as before", () => {
  const sysWith = (kind, profile = production) => ({ profile, tunnel: { kind } });
  for (const kind of ["cloudflare", "tailscale-private", "tailscale-host", "none"]) assert.equal(appHost(sysWith(kind)), "127.0.0.1", kind);
  assert.equal(appHost(sysWith("tailscale-container")), null, "the container reaches them through Docker's bridge");
  assert.equal(appHost(sysWith("cloudflare", fakeProfile())), null);
  const [web] = appTargets(production);
  assert.deepEqual(startArgs("next", web, "127.0.0.1"), ["next", "start", ".", "--port", "3300", "--hostname", "127.0.0.1"]);
  assert.deepEqual(startArgs("next", web, null), ["next", "start", ".", "--port", "3300"]);
  assert.deepEqual(startArgs("next", { port: 3500, host: "127.0.0.1" }, null), ["next", "start", ".", "--port", "3500", "--hostname", "127.0.0.1"]);
});
