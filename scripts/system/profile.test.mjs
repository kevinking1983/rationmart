// node --test scripts/system/
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { production } from "../prod.mjs";
import { fakeProfile } from "./fixtures.mjs";
import { Failure, isWindows } from "./procs.mjs";
import { features, loadSecrets, loadSettings, newApiKey, normalisePhone, parseEnv, shown, titlesClash } from "./profile.mjs";


test("settings files: KEY=VALUE lines, comments, Windows line ends, optional quotes", () => {
  const text = "\uFEFF# a comment\r\nTS_AUTHKEY=tskey-auth-abc\r\n\r\n  BACKUP_COPY_DIR = G:\\My Drive\\RATION backups  \r\nQUOTED=\"G:\\My Drive\"\nSINGLE='x y'\nURL=https://a.b/c?d=e\nnot a setting\nEMPTY=\n";
  assert.deepEqual(parseEnv(text), {
    TS_AUTHKEY: "tskey-auth-abc",
    BACKUP_COPY_DIR: "G:\\My Drive\\RATION backups",
    QUOTED: "G:\\My Drive",
    SINGLE: "x y",
    URL: "https://a.b/c?d=e",
    EMPTY: "",
  });
});

test("phone numbers: 10 digits, with or without 91, +91 or 0", () => {
  assert.equal(normalisePhone("9876543210"), "919876543210");
  assert.equal(normalisePhone("+91 98765 43210"), "919876543210");
  assert.equal(normalisePhone("09876543210"), "919876543210");
  assert.equal(normalisePhone("919876543210"), "919876543210");
  assert.equal(normalisePhone("5876543210"), null); // Indian mobiles start with 6 to 9
  assert.equal(normalisePhone("12345"), null);
  assert.equal(normalisePhone(undefined), null);
});

test("profiles: production's own project, ports, folders, build folder and apps", () => {
  assert.equal(production.name, "production");
  assert.equal(production.title, "RATION production");
  assert.equal(production.project, "ration-prod");
  assert.deepEqual(production.ports, { api: 56321, db: 56322, shadow: 56320, inspector: 8283, web: 3300, console: 3400 });
  const dir = path.join(production.root, "infra", "production");
  assert.deepEqual(production.dirs, { work: path.join(dir, ".workdir"), logs: path.join(dir, ".logs"), backups: path.join(dir, "backups"), apps: path.join(dir, "apps"), data: dir });
  // The parts attached to production's own folder (a console extension among them).
  assert.equal(production.main, production.root);
  assert.equal(production.files.extension, path.join(dir, ".workdir", "console-extension.json"));
  assert.equal(production.settings, path.join(dir, "production.env"));
  assert.equal(production.example, path.join(dir, "production.example.env"));
  assert.ok(fs.existsSync(production.example), "production.example.env is committed");
  assert.deepEqual(production.seeds, []);
  assert.equal(production.distDir, ".next-prod");
  assert.equal(production.backupPrefix, "ration-prod");
  assert.deepEqual(production.appFiles, { customer: "ration.apk", delivery: "ration-delivery.apk" });
  assert.equal(production.eas.environment, "production");
  // publish-app's APKs: the apps' signed APK profile, in the production environment.
  assert.equal(production.eas.buildProfile, "production-apk");
  for (const app of ["mobile", "rider"]) {
    const eas = JSON.parse(fs.readFileSync(path.join(production.root, "apps", app, "eas.json"), "utf8"));
    // The website's APK and the Play Store build (an app bundle on its own update channel), both
    // counting their version codes up (the apps' "A new version is available" compares them).
    assert.deepEqual(Object.keys(eas.build).sort(), ["play", "production-apk"], app);
    assert.equal(eas.build["production-apk"].environment, "production", app);
    assert.equal(eas.build["production-apk"].android.buildType, "apk", app);
    assert.equal(eas.build["production-apk"].autoIncrement, true, app);
    assert.equal(eas.build.play.environment, "production", app);
    assert.equal(eas.build.play.android.buildType, "app-bundle", app);
    assert.equal(eas.build.play.channel, "play", app);
    assert.equal(eas.build.play.autoIncrement, true, app);
    assert.deepEqual(Object.keys(eas.submit), ["play"], app);
  }
  assert.deepEqual(production.containers, { db: "supabase_db_ration-prod", storage: "supabase_storage_ration-prod" });
  assert.equal(production.files.secrets, path.join(dir, ".workdir", "secrets.json"));
  assert.equal(production.localApi, "http://127.0.0.1:56321");
  // Fixed login codes only for the numbers named in production.env (until real SMS works).
  assert.deepEqual(production.testOtp({ settings: { FIXED_LOGIN_CODES: "919876543210:483920, 9812345678:105277" } }), [
    ["919876543210", "483920"],
    ["919812345678", "105277"],
  ]);
  assert.deepEqual(production.testOtp({ settings: {} }), []);
  // Reviewer logins (0116) work on production (each still switched on in the Console); build pay:
  // add-person queues no fixed codes there (TESTER_CODES=off), since nothing on production takes them up.
  assert.deepEqual(production.functionsEnv({}), { REVIEWER_LOGINS: "on", TESTER_CODES: "off" });
  assert.equal(production.files.busy, path.join(dir, ".workdir", "busy.json"));
});

test("profiles: the production example documents every setting production reads", () => {
  const example = parseEnv(fs.readFileSync(production.example, "utf8"));
  for (const key of ["TS_AUTHKEY", "TS_HOSTNAME", "TAILSCALE_IMAGE", "TUNNEL", "BACKUP_COPY_DIR", "EXPO_ACCESS_TOKEN", "OLA_MAPS_API_KEY", "MSG91_AUTH_KEY", "FIXED_LOGIN_CODES", "RAZORPAY_KEY_ID", "CASHFREE_TEST_APP_ID", "CASHFREE_TEST_SECRET_KEY"])
    assert.ok(key in example, `${key} is in production.example.env`);
  // No secrets in the committed example.
  for (const [key, value] of Object.entries(example)) assert.equal(value, "", `${key} is empty in the example`);
});

test("profiles: mistakes in a profile are refused", () => {
  assert.throws(() => fakeProfile({ project: "ration" }), /developer stack/);
  assert.throws(() => fakeProfile({ ports: { api: 1, db: 1, shadow: 2, inspector: 3, web: 4, console: 5 } }), /every port must be different/);
  assert.throws(() => fakeProfile({ dirs: { work: "relative", logs: "/l", backups: "/b", apps: "/a" } }), /dirs.work must be an absolute folder/);
  assert.throws(() => fakeProfile({ distDir: ".next" }), /distDir/);
  // The developer's build folder only for a system that runs its own copy of the code.
  assert.equal(fakeProfile({ distDir: ".next", ownCode: true }).distDir, ".next");
  assert.throws(() => fakeProfile({ distDir: ".next-" }), /distDir/);
  assert.throws(() => fakeProfile({ cli: "" }), /cli is required/);
  assert.throws(() => fakeProfile({ name: "Production" }), /name must be/);
  assert.throws(() => fakeProfile({ main: "relative" }), /main must be an absolute folder/);
  assert.throws(() => fakeProfile({ dirs: { work: "/w/.workdir", logs: "/l", backups: "/b", apps: "/a", data: "data" } }), /dirs.data must be an absolute folder/);
});

test("profiles: the main project (for attached parts) and the system's data folder", () => {
  const p = fakeProfile();
  assert.equal(p.main, null, "no main project: no console extension is ever used");
  assert.equal(p.dirs.data, path.join(p.root, "data"), "by default the folder around the work folder");
  const data = path.join(p.root, "elsewhere", "data");
  const q = fakeProfile({ main: p.root, dirs: { ...p.dirs, data } });
  assert.equal(q.main, p.root);
  assert.equal(q.dirs.data, data);
});

test("window titles: no system's title is the start of another's", () => {
  assert.equal(titlesClash("RATION production", "RATION demo system"), false);
  assert.equal(titlesClash("RATION demo", "RATION demo system"), true);
  assert.equal(titlesClash("ration production", "RATION production 2"), true);
});

test("settings: created from the example the first time, then read as written", () => {
  const p = fakeProfile();
  fs.writeFileSync(p.example, "# example\nTS_AUTHKEY=\nTUNNEL=none\n");
  assert.deepEqual(loadSettings(p), { TS_AUTHKEY: "", TUNNEL: "none" });
  assert.ok(fs.existsSync(p.settings));
  fs.writeFileSync(p.settings, "TS_AUTHKEY=tskey-auth-1\n");
  assert.deepEqual(loadSettings(p), { TS_AUTHKEY: "tskey-auth-1" });
  const missing = fakeProfile();
  assert.throws(() => loadSettings(missing), Failure);
});

test("secrets: made once per system and kept; another system gets its own", () => {
  const a = fakeProfile();
  const b = fakeProfile();
  const first = loadSecrets(a);
  assert.match(first.jwtSecret, /^[A-Za-z0-9_-]{64}$/);
  assert.match(first.smsHookSecret, /^v1,whsec_/);
  // The system's own API keys, shaped like the Supabase CLI's.
  assert.match(first.publishableKey, /^sb_publishable_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{8}$/);
  assert.match(first.secretKey, /^sb_secret_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{8}$/);
  // Its own signing key, and app keys signed with it.
  assert.equal(first.signingKey.alg, "ES256");
  assert.ok(first.signingKey.d, "the private half, for the login service");
  assert.match(first.anonKey, /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal(JSON.parse(Buffer.from(first.serviceRoleKey.split(".")[1], "base64url").toString("utf8")).role, "service_role");
  assert.deepEqual(loadSecrets(a), first);
  const other = loadSecrets(b);
  for (const k of ["jwtSecret", "smsHookSecret", "publishableKey", "secretKey", "anonKey", "serviceRoleKey"]) assert.notEqual(other[k], first[k], k);
  assert.notEqual(other.signingKey.d, first.signingKey.d);
  assert.equal(path.dirname(a.files.secrets), a.dirs.work);
  assert.notEqual(newApiKey("secret"), newApiKey("secret"));
  if (!isWindows) assert.equal(fs.statSync(a.files.secrets).mode & 0o777, 0o600, "readable by its owner only");
});

test("secrets of a system made before its own API keys: the keys are added, the old ones never change", () => {
  const p = fakeProfile();
  fs.mkdirSync(p.dirs.work, { recursive: true });
  const old = { jwtSecret: "old-jwt-secret-for-tests", smsHookSecret: "v1,whsec_b2xk" };
  fs.writeFileSync(p.files.secrets, JSON.stringify(old, null, 2));
  const s = loadSecrets(p);
  assert.equal(s.jwtSecret, old.jwtSecret);
  assert.equal(s.smsHookSecret, old.smsHookSecret);
  assert.match(s.secretKey, /^sb_secret_/);
  assert.equal(s.anonKey.split(".")[0], Buffer.from(JSON.stringify({ alg: "ES256", kid: s.signingKey.kid, typ: "JWT" })).toString("base64url"));
  assert.deepEqual(JSON.parse(fs.readFileSync(p.files.secrets, "utf8")), s);
  assert.deepEqual(loadSecrets(p), s, "made once");
  assert.ok(!fs.existsSync(`${p.files.secrets}.new`));
});

test("features: what the settings switch on", () => {
  assert.deepEqual(features({}), {
    smsOn: false, cashfree: false, razorpay: false, paymentProvider: null, onlinePayments: false, liveKeys: false, ollamaUrl: "", aiProviders: [], olaMaps: false, roadMap: false, mapTiles: false, vision: false, turnstile: false,
  });
  const f = features({ MSG91_AUTH_KEY: "k", RAZORPAY_KEY_ID: "rzp_live_x", RAZORPAY_KEY_SECRET: "s", LOCAL_AI: "on", GEMINI_API_KEY: "g", OLA_MAPS_API_KEY: "o" });
  assert.equal(f.smsOn, true);
  assert.equal(f.onlinePayments, true);
  assert.equal(f.liveKeys, true);
  assert.equal(f.ollamaUrl, "http://host.docker.internal:11434");
  assert.deepEqual(f.aiProviders, ["local model", "Gemini"]);
  assert.equal(f.olaMaps, true);
  // Cashfree is the main gateway when its keys are set; Razorpay stays a switchable backup.
  const both = { CASHFREE_APP_ID: "TEST123", CASHFREE_SECRET_KEY: "cfsk_test", RAZORPAY_KEY_ID: "rzp_test_x", RAZORPAY_KEY_SECRET: "s" };
  assert.equal(features(both).paymentProvider, "cashfree");
  assert.equal(features(both).liveKeys, false);
  assert.equal(features({ ...both, CASHFREE_ENV: "production" }).liveKeys, true);
  assert.equal(features({ ...both, PAYMENT_PROVIDER: "razorpay" }).paymentProvider, "razorpay");
  assert.equal(features({ CASHFREE_APP_ID: "TEST123", CASHFREE_SECRET_KEY: "s", PAYMENT_PROVIDER: "razorpay" }).onlinePayments, false);
  assert.equal(features({ ROAD_MAP: "on" }).roadMap, true);
  assert.equal(features({ VISION: "On" }).vision, true);
});

test("paths in messages: relative inside the system's folder, absolute outside it", () => {
  const p = fakeProfile();
  assert.equal(shown(p, p.dirs.logs), path.join("data", ".logs"));
  const outside = path.join(os.tmpdir(), "elsewhere", "x");
  assert.equal(shown(p, outside), outside);
});
