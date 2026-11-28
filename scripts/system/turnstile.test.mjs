// "Are you human?" (Cloudflare Turnstile) on the login-code request, owner's point 61, on for the
// website and the Console only (decided 28 Nov 2026): the runner reads TURNSTILE_SITE_KEY and
// TURNSTILE_SECRET_KEY from the settings file. With both, the website and Console builds get the
// public site key and the edge functions the secret (the login-code function asks Cloudflare); the
// login service's own check ([auth.captcha]) is never written, as it would refuse the apps too.
// Without them (or with one only) everything is exactly as before. The secret key never goes into a
// build or a printed command.
// node --test scripts/system/turnstile.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { production } from "../prod.mjs";
import { appCheckEnv, appEnv, appKeyValues, appKeysText, fingerprint } from "./apps.mjs";
import { fakeProfile, tmpDir } from "./fixtures.mjs";
import { features, newSigningKey, signJwt, turnstileKeys } from "./profile.mjs";
import { configToml, writeWorkdir } from "./stack.mjs";
import { funnelUrls, localUrls } from "./tunnel.mjs";

const SITE = "0x4AAAAAAAunitTestSiteKey";
const SECRET = "0x4AAAAAAAunitTestSecretKeyNeverInABuild";
const ON = { TURNSTILE_SITE_KEY: SITE, TURNSTILE_SECRET_KEY: SECRET };

const secrets = {
  jwtSecret: "jwt-secret-for-tests-0123456789",
  smsHookSecret: "v1,whsec_dGVzdA==",
  publishableKey: "sb_publishable_unitTestPublishableKey0_abcdefgh",
  secretKey: "sb_secret_unitTestSecretKey00000000_abcdefgh",
  signingKey: newSigningKey(),
};
secrets.anonKey = signJwt(secrets.signingKey, { iss: "supabase-demo", role: "anon", exp: 4102444800 });
secrets.serviceRoleKey = signJwt(secrets.signingKey, { iss: "supabase-demo", role: "service_role", exp: 4102444800 });

const st = { ANON_KEY: "anon-key", SERVICE_ROLE_KEY: "service-role-key" };
const prodSys = (settings = {}) => ({ profile: production, settings, features: features(settings), urls: () => funnelUrls("ration-prod.tail1234.ts.net") });

/** The lines of one [table] of a generated config.toml. */
const table = (text, name) => {
  const lines = text.split("\n");
  const start = lines.indexOf(`[${name}]`);
  if (start === -1) return null;
  const end = lines.findIndex((l, i) => i > start && l.startsWith("["));
  return lines.slice(start + 1, end === -1 ? undefined : end).filter((l) => l.trim() && !l.startsWith("#"));
};

test("the keys: both are needed, blanks and spaces count as missing", () => {
  assert.equal(turnstileKeys({}), null);
  assert.equal(turnstileKeys({ TURNSTILE_SITE_KEY: SITE }), null, "the site key alone is off");
  assert.equal(turnstileKeys({ TURNSTILE_SECRET_KEY: SECRET }), null, "the secret alone is off");
  assert.equal(turnstileKeys({ TURNSTILE_SITE_KEY: "  ", TURNSTILE_SECRET_KEY: SECRET }), null);
  assert.deepEqual(turnstileKeys({ TURNSTILE_SITE_KEY: ` ${SITE} `, TURNSTILE_SECRET_KEY: SECRET }), { site: SITE, secret: SECRET });
  assert.equal(features({}).turnstile, false);
  assert.equal(features({ TURNSTILE_SITE_KEY: SITE }).turnstile, false);
  assert.equal(features(ON).turnstile, true);
});

test("config.toml: the login service's own check is never on (it would refuse the apps), with or without the keys", () => {
  const urls = funnelUrls("ration-prod.tail1234.ts.net");
  const off = configToml({ profile: production, urls, secrets, otps: [] });
  assert.equal(table(off, "auth.captcha"), null);
  assert.match(off, /Cloudflare Turnstile\) is off: TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY in\n# production\.env switch it on/);
  const on = configToml({ profile: production, urls, secrets, otps: [], captchaSecret: SECRET });
  assert.equal(table(on, "auth.captcha"), null);
  assert.match(on, /on for the website and the Console only/);
  assert.ok(!on.includes(SECRET) && !on.includes(SITE), "neither key goes into the login service's settings");
  // Still a valid file: every table once.
  const tables = on.split("\n").filter((l) => l.startsWith("["));
  assert.equal(new Set(tables).size, tables.length);
});

test("writeWorkdir gives the edge functions the secret only with both keys, and never writes [auth.captcha]", () => {
  const root = tmpDir();
  fs.mkdirSync(path.join(root, "supabase", "migrations"), { recursive: true });
  fs.mkdirSync(path.join(root, "supabase", "functions"), { recursive: true });
  for (const [settings, expected] of [[{}, null], [{ TURNSTILE_SITE_KEY: SITE }, null], [ON, "on"]]) {
    const p = fakeProfile({}, root);
    writeWorkdir({ profile: p, settings, features: features(settings), urls: () => localUrls(p.ports) });
    const toml = fs.readFileSync(path.join(p.dirs.work, "supabase", "config.toml"), "utf8");
    assert.equal(table(toml, "auth.captcha"), null, `no login-service check for ${JSON.stringify(Object.keys(settings))}`);
    const env = fs.readFileSync(p.files.functionsEnv, "utf8");
    if (expected === null) assert.ok(!env.includes("TURNSTILE_SECRET_KEY"), `off for ${JSON.stringify(Object.keys(settings))}`);
    else assert.match(env, new RegExp(`^TURNSTILE_SECRET_KEY=${SECRET}$`, "m"));
  }
});

test("the website and Console builds get the site key only when on, never the secret; a new key rebuilds them", () => {
  const off = appEnv(prodSys(), st);
  assert.equal(off.NEXT_PUBLIC_TURNSTILE_SITE_KEY, "");
  assert.equal(appEnv(prodSys({ TURNSTILE_SITE_KEY: SITE }), st).NEXT_PUBLIC_TURNSTILE_SITE_KEY, "", "one key only stays off");
  const on = appEnv(prodSys(ON), st);
  assert.equal(on.NEXT_PUBLIC_TURNSTILE_SITE_KEY, SITE);
  assert.ok(!Object.values(on).includes(SECRET));
  assert.notEqual(fingerprint("abc123", on), fingerprint("abc123", off));
});

test("the apps: the site key and the website address in the EAS commands only when on; never the secret", () => {
  assert.deepEqual(appCheckEnv(prodSys()), {});
  assert.deepEqual(appCheckEnv(prodSys(ON)), { EXPO_PUBLIC_TURNSTILE_SITE_KEY: SITE, EXPO_PUBLIC_SITE_URL: "https://ration-prod.tail1234.ts.net" });
  assert.doesNotMatch(appKeysText(prodSys(), st), /TURNSTILE/);
  assert.equal(appKeyValues(prodSys(ON), st).EXPO_PUBLIC_TURNSTILE_SITE_KEY, SITE);
  const text = appKeysText(prodSys(ON), st);
  assert.match(text, new RegExp(`EXPO_PUBLIC_TURNSTILE_SITE_KEY\\s+${SITE}`));
  assert.ok(!text.includes(SECRET));
  assert.ok(!Object.values(appKeyValues(prodSys(ON), st)).includes(SECRET));
});

test("the production settings example names both keys, empty", () => {
  const example = fs.readFileSync(new URL("../../infra/production/production.example.env", import.meta.url), "utf8");
  assert.match(example, /^TURNSTILE_SITE_KEY=$/m);
  assert.match(example, /^TURNSTILE_SECRET_KEY=$/m);
});
