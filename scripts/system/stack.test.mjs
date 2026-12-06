// node --test scripts/system/
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import crypto from "node:crypto";

import { production } from "../prod.mjs";
import { fakeProfile, fakeTools, tmpDir, write } from "./fixtures.mjs";
import { isWindows } from "./procs.mjs";
import { features, loadSecrets, newSigningKey, signJwt } from "./profile.mjs";
import { SCHEDULE_JOBS_SQL, SIGNING_KEYS, appliedMigrations, cloudflarePurgeEnv, codeMigrations, configToml, envLines, functionsEnv, keyProblems, numberKeyOf, pendingMigrations, writeWorkdir } from "./stack.mjs";
import { funnelUrls, localUrls } from "./tunnel.mjs";

const secrets = {
  jwtSecret: "jwt-secret-for-tests-0123456789",
  smsHookSecret: "v1,whsec_dGVzdA==",
  publishableKey: "sb_publishable_unitTestPublishableKey0_abcdefgh",
  secretKey: "sb_secret_unitTestSecretKey00000000_abcdefgh",
  signingKey: newSigningKey(),
};
secrets.anonKey = signJwt(secrets.signingKey, { iss: "supabase-demo", role: "anon", exp: 4102444800 });
secrets.serviceRoleKey = signJwt(secrets.signingKey, { iss: "supabase-demo", role: "service_role", exp: 4102444800 });

/** Every line of a generated config.toml is a comment, a [table], or key = value; no table twice; nothing undefined. */
const assertTomlShape = (text) => {
  const tables = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (line.startsWith("[")) {
      assert.match(line, /^\[[a-z0-9_.-]+\]$/, `table header: ${line}`);
      tables.push(line);
      continue;
    }
    assert.match(line, /^[A-Za-z0-9_-]+ = .+$/, `key = value: ${line}`);
  }
  assert.equal(new Set(tables).size, tables.length, "no table twice");
  assert.doesNotMatch(text, /undefined|NaN|\[object/);
};

/** One value from a [table] of a generated config.toml (simple key = value lines only). */
const tomlValue = (text, table, key) => {
  const lines = text.split("\n");
  const start = lines.indexOf(`[${table}]`);
  assert.notEqual(start, -1, `[${table}] is there`);
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("[")) break;
    const m = line.match(/^([A-Za-z0-9_-]+) = (.+)$/);
    if (m && m[1] === key) return m[2];
  }
  return undefined;
};

/** A token like the Supabase CLI makes: HS256 over {iss, role, exp} with a secret. */
const hs256 = (payload, secret, alg = "HS256") => {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = `${part({ alg, typ: "JWT" })}.${part(payload)}`;
  return `${head}.${crypto.createHmac("sha256", secret).update(head).digest("base64url")}`;
};

test("config.toml for production: fixed login codes only for the numbers named in production.env", () => {
  const urls = funnelUrls("ration-prod.tail1234.ts.net");
  const otps = production.testOtp({ settings: { FIXED_LOGIN_CODES: "919876543210:483920" } });
  const text = configToml({ profile: production, urls, secrets, otps, smsOn: false });
  assertTomlShape(text);
  assert.equal(tomlValue(text, "auth.sms.test_otp", "919876543210"), '"483920"');
});

test("config.toml for production: its own project and ports, no seed data, no fixed login codes", () => {
  const urls = funnelUrls("ration-prod.tail1234.ts.net");
  const text = configToml({ profile: production, urls, secrets, otps: production.testOtp({ settings: {} }), smsOn: false });
  assertTomlShape(text);
  assert.match(text, /^project_id = "ration-prod"$/m);
  assert.equal(tomlValue(text, "api", "port"), "56321");
  assert.equal(tomlValue(text, "db", "port"), "56322");
  assert.equal(tomlValue(text, "db", "shadow_port"), "56320");
  assert.equal(tomlValue(text, "edge_runtime", "inspector_port"), "8283");
  assert.equal(tomlValue(text, "db.seed", "enabled"), "false");
  assert.equal(tomlValue(text, "db.seed", "sql_paths"), undefined);
  assert.equal(tomlValue(text, "auth", "site_url"), '"https://ration-prod.tail1234.ts.net"');
  assert.equal(tomlValue(text, "auth", "additional_redirect_urls"), '["https://ration-prod.tail1234.ts.net", "https://ration-prod.tail1234.ts.net:8443", "ration://auth/callback"]');
  assert.equal(tomlValue(text, "auth", "jwt_secret"), `"${secrets.jwtSecret}"`);
  assert.doesNotMatch(text, /\[auth\.sms\.test_otp\]/);
  assert.equal(tomlValue(text, "auth.hook.send_sms", "uri"), '"http://host.docker.internal:56321/functions/v1/send-sms"');
  assert.match(text, /SMS_SENDING=off until MSG91 keys are set in production.env/);
  for (const off of ["studio", "inbucket", "analytics", "db.pooler"]) assert.equal(tomlValue(text, off, "enabled"), "false", `${off} is off`);
  assert.match(configToml({ profile: production, urls, secrets, otps: [], smsOn: true }), /MSG91 is configured/);
  // runner build (R24): the database API only; the unused GraphQL endpoint is not exposed.
  assert.equal(tomlValue(text, "api", "schemas"), '["public"]');
  assert.doesNotMatch(text, /graphql_public/);
});

test("config.toml: no anonymous sign-ins (the event code was removed in 0132)", () => {
  const text = configToml({ profile: production, urls: localUrls(production.ports), secrets, otps: [] });
  assertTomlShape(text);
  assert.equal(tomlValue(text, "auth", "enable_anonymous_sign_ins"), "false");
  assert.equal(tomlValue(text, "auth.rate_limit", "anonymous_users"), undefined);
});

test("config.toml: only the system's own keys; no built-in signing key, no S3 access", () => {
  const text = configToml({ profile: production, urls: localUrls(production.ports), secrets, otps: [] });
  assertTomlShape(text);
  // Without these the Supabase CLI falls back to keys that are the same in every copy of it.
  assert.equal(tomlValue(text, "auth", "publishable_key"), `"${secrets.publishableKey}"`);
  assert.equal(tomlValue(text, "auth", "secret_key"), `"${secrets.secretKey}"`);
  assert.equal(tomlValue(text, "auth", "signing_keys_path"), `"./${SIGNING_KEYS}"`);
  // The app keys signed once with that key (the CLI would sign new ones at every start).
  assert.equal(tomlValue(text, "auth", "anon_key"), `"${secrets.anonKey}"`);
  assert.equal(tomlValue(text, "auth", "service_role_key"), `"${secrets.serviceRoleKey}"`);
  assert.equal(tomlValue(text, "storage.s3_protocol", "enabled"), "false");
  assert.equal(tomlValue(text, "auth", "site_url"), '"http://localhost:3300"');
});

test("config.toml for a plug-in system: its own project and ports, the catalogue and a seed of its own, its fixed codes", () => {
  // A part keeps a seed of its own outside the code.
  const part = fakeProfile({
    name: "demo",
    title: "RATION demo system",
    project: "ration-demo",
    ports: { api: 58321, db: 58322, shadow: 58320, inspector: 8483, web: 3900, console: 4000 },
    seeds: ["supabase/seeds/catalog.sql", path.join(tmpDir(), "infra", "seeds", "demo.sql")],
    otpSource: "data/people.csv",
  });
  const text = configToml({ profile: part, urls: funnelUrls("ration-pc.tail1234.ts.net."), secrets, otps: [["919800000001", "000000"]] });
  assertTomlShape(text);
  assert.match(text, /^project_id = "ration-demo"$/m);
  assert.equal(tomlValue(text, "api", "port"), "58321");
  assert.equal(tomlValue(text, "db", "port"), "58322");
  assert.equal(tomlValue(text, "db", "shadow_port"), "58320");
  assert.equal(tomlValue(text, "edge_runtime", "inspector_port"), "8483");
  assert.equal(tomlValue(text, "db.seed", "enabled"), "true");
  assert.equal(tomlValue(text, "db.seed", "sql_paths"), '["./seeds/catalog.sql", "./seeds/demo.sql"]');
  assert.equal(tomlValue(text, "auth", "site_url"), '"https://ration-pc.tail1234.ts.net"');
  assert.equal(tomlValue(text, "auth.sms.test_otp", "919800000001"), '"000000"');
  assert.match(text, /Fixed login codes \(data\/people\.csv\)/);
  assert.equal(tomlValue(text, "auth", "secret_key"), `"${secrets.secretKey}"`);
});

test("the running stack's keys: its own API and app keys, its own signing key published alone, accepted by the database API", () => {
  const { d: _private, ...published } = secrets.signingKey;
  const st = { ANON_KEY: secrets.anonKey, SERVICE_ROLE_KEY: secrets.serviceRoleKey, PUBLISHABLE_KEY: secrets.publishableKey, SECRET_KEY: secrets.secretKey };
  const own = { status: 200, keys: [published] };
  assert.deepEqual(keyProblems(st, secrets, own, 200), []);
  assert.deepEqual(keyProblems(st, secrets, own, 404), [], "any answer but a refused key");
  // The CLI's own keys in effect: each is reported (without ever naming a key).
  const builtIn = { ...st, SECRET_KEY: "sb_secret_the-cli-default", PUBLISHABLE_KEY: "sb_publishable_the-cli-default" };
  const problems = keyProblems(builtIn, secrets, { status: 200, keys: [published, { kty: "EC", kid: "built-in", x: "a", y: "b" }] }, 200);
  assert.equal(problems.length, 3);
  assert.match(problems.join("; "), /secret API key is not this system's own; its public API key .*; the login service signs logins with a key that is not this system's own/);
  assert.ok(!problems.join(" ").includes("sb_"));
  // App keys the CLI made (or signed with the shared secret) are not this system's own.
  const other = signJwt(newSigningKey(), { role: "anon" });
  assert.deepEqual(keyProblems({ ...st, ANON_KEY: other }, secrets, own, 200), ["its app keys are not this system's own"]);
  // No published key (the login service signs with the shared secret), or the private half published.
  assert.deepEqual(keyProblems(st, secrets, { status: 200, keys: [] }, 200), ["the login service signs logins with a key that is not this system's own"]);
  assert.deepEqual(keyProblems(st, secrets, { status: 200, keys: [secrets.signingKey] }, 200), ["the login service signs logins with a key that is not this system's own"]);
  assert.deepEqual(keyProblems(st, secrets, null, 200), ["the login service could not be asked which key signs logins"]);
  // The database API cannot check the keys (an empty key list: every request refused).
  assert.deepEqual(keyProblems(st, secrets, own, 401), ["the database API refuses this system's own keys (401)"]);
  assert.deepEqual(keyProblems(st, secrets, own, null), ["the database API does not answer"]);
});

test("app keys: ES256, signed with the system's own key, verifiable with its public half", () => {
  const [head, body, sig] = secrets.anonKey.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(head, "base64url").toString("utf8")), { alg: "ES256", kid: secrets.signingKey.kid, typ: "JWT" });
  assert.equal(JSON.parse(Buffer.from(body, "base64url").toString("utf8")).role, "anon");
  const { d: _private, ...pub } = secrets.signingKey;
  const key = crypto.createPublicKey({ key: pub, format: "jwk" });
  assert.equal(crypto.verify("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")), true);
});

test("functions.env: the hook secret, SMS and push settings; optional keys only when set; profile extras", () => {
  const p = fakeProfile({ functionsEnv: (S) => ({ RATION_SYSTEM: S.SYSTEM_NAME ?? "unit" }) });
  const plain = functionsEnv({ profile: p, settings: {}, secrets, features: features({}) });
  assert.deepEqual(plain, {
    SEND_SMS_HOOK_SECRET: secrets.smsHookSecret,
    SMS_SENDING: "off",
    MSG91_AUTH_KEY: "",
    PUSH_PROVIDER: "expo",
    EXPO_ACCESS_TOKEN: "",
    RATION_SYSTEM: "unit",
  });
  const S = { MSG91_AUTH_KEY: "m", RAZORPAY_KEY_ID: "rzp_test_1", RAZORPAY_KEY_SECRET: "s", GEMINI_API_KEY: "g", LOCAL_AI: "on", DATA_GOV_IN_API_KEY: "dg" };
  const full = functionsEnv({ profile: p, settings: S, secrets, features: features(S) });
  assert.equal(full.SMS_SENDING, "on");
  assert.equal(full.RAZORPAY_KEY_ID, "rzp_test_1");
  assert.equal(full.RAZORPAY_WEBHOOK_SECRET, "");
  assert.equal(full.GEMINI_API_KEY, "g");
  assert.equal(full.DATA_GOV_IN_API_KEY, "dg");
  assert.equal(full.OLLAMA_URL, "http://host.docker.internal:11434");
  assert.equal(full.OLLAMA_IMAGES, "off");
  assert.equal(full.PAYMENT_PROVIDER, "razorpay");
  assert.equal(full.CASHFREE_APP_ID, undefined);
  // Cashfree: its keys, sandbox unless production, and the addresses its pages and webhook need.
  const C = { CASHFREE_APP_ID: "TEST123", CASHFREE_SECRET_KEY: "cfsk_test" };
  const cf = functionsEnv({ profile: p, settings: C, secrets, features: features(C), urls: { web: "https://w.example", api: "https://api.example" } });
  assert.equal(cf.PAYMENT_PROVIDER, "cashfree");
  assert.equal(cf.CASHFREE_ENV, "sandbox");
  assert.equal(cf.SITE_URL, "https://w.example");
  assert.equal(cf.CASHFREE_NOTIFY_URL, "https://api.example/functions/v1/cashfree-webhook");
  assert.equal(cf.RAZORPAY_KEY_ID, undefined);
  assert.equal(cf.CASHFREE_TEST_APP_ID, undefined);
  // The demo store's test keys (0116) go beside live keys.
  const T = { ...C, CASHFREE_ENV: "production", CASHFREE_TEST_APP_ID: "TESTAPP", CASHFREE_TEST_SECRET_KEY: "cfsk_sandbox" };
  const both = functionsEnv({ profile: p, settings: T, secrets, features: features(T), urls: { web: "https://w.example", api: "https://api.example" } });
  assert.equal(both.CASHFREE_ENV, "production");
  assert.equal(both.CASHFREE_TEST_APP_ID, "TESTAPP");
  assert.equal(both.CASHFREE_TEST_SECRET_KEY, "cfsk_sandbox");
  assert.equal(envLines({ A: "1", B: "x=y" }), "A=1\nB=x=y\n");
});

test("the generated project folder: migrations and functions copied without .env and node_modules, only this system's seeds", () => {
  const root = tmpDir();
  const write = (rel, text = "x") => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  write("supabase/migrations/0001_init.sql", "create table t();");
  write("supabase/functions/place-order/index.ts");
  write("supabase/functions/.env", "SECRET=1");
  write("supabase/functions/node_modules/x/index.js");
  write("supabase/seeds/catalog.sql");
  // A seed kept outside the code (as a part keeps its own) is named by its full path.
  write("part/seeds/demo.sql");
  const p = fakeProfile({ seeds: ["supabase/seeds/catalog.sql", path.join(root, "part", "seeds", "demo.sql")], testOtp: () => [["919876543210", "483920"]] }, root);
  // A seed left over from an earlier profile version must go.
  write("data/.workdir/supabase/seeds/old.sql");
  const sys = { profile: p, settings: {}, features: features({}), urls: () => localUrls(p.ports) };
  writeWorkdir(sys);
  const sb = path.join(p.dirs.work, "supabase");
  assert.ok(fs.existsSync(path.join(sb, "migrations", "0001_init.sql")));
  assert.ok(fs.existsSync(path.join(sb, "functions", "place-order", "index.ts")));
  assert.ok(!fs.existsSync(path.join(sb, "functions", ".env")));
  assert.ok(!fs.existsSync(path.join(sb, "functions", "node_modules")));
  assert.deepEqual(fs.readdirSync(path.join(sb, "seeds")).sort(), ["catalog.sql", "demo.sql"]);
  assert.match(fs.readFileSync(path.join(sb, "config.toml"), "utf8"), /^sql_paths = \["\.\/seeds\/catalog\.sql", "\.\/seeds\/demo\.sql"\]$/m);
  // The signing keys file beside config.toml holds the system's own key only (readable by its owner).
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(sb, SIGNING_KEYS), "utf8")), [loadSecrets(p).signingKey]);
  if (!isWindows) assert.equal(fs.statSync(path.join(sb, SIGNING_KEYS)).mode & 0o777, 0o600);
  const toml = fs.readFileSync(path.join(sb, "config.toml"), "utf8");
  assert.match(toml, /^project_id = "ration-unit-test"$/m);
  assert.match(toml, /^919876543210 = "483920"$/m);
  const env = fs.readFileSync(p.files.functionsEnv, "utf8");
  assert.match(env, /^SEND_SMS_HOOK_SECRET=v1,whsec_/m);
  // The secrets used are the system's own, kept in its work folder.
  const kept = JSON.parse(fs.readFileSync(p.files.secrets, "utf8"));
  assert.deepEqual(kept, loadSecrets(p));
  assert.ok(toml.includes(`jwt_secret = "${kept.jwtSecret}"`));
  assert.ok(toml.includes(`secret_key = "${kept.secretKey}"`));
  assert.ok(toml.includes(`publishable_key = "${kept.publishableKey}"`));
});

test("migrations: the code's versions, those applied, and those a start is about to apply to a database that holds data", { skip: isWindows && "the fake docker is a shell script" }, () => {
  const p = fakeProfile();
  for (const f of ["0001_init.sql", "0048_more.sql", "0049_owner_split.sql", "0050_function_grants.sql", "README.md"]) write(path.join(p.root, "supabase", "migrations", f), "-- sql");
  assert.deepEqual(codeMigrations(p), ["0001", "0048", "0049", "0050"]);
  const tools = fakeTools({ docker: String.raw`cat > /dev/null; printf '%s\n' "$FAKE_APPLIED"` });
  try {
    process.env.FAKE_APPLIED = "0001,0048";
    assert.deepEqual(appliedMigrations(p), ["0001", "0048"]);
    assert.deepEqual(pendingMigrations(p), ["0049", "0050"]);
    process.env.FAKE_APPLIED = "0001,0048,0049,0050";
    assert.deepEqual(pendingMigrations(p), []);
    // A new database (nothing applied yet) has no data to save; no migration list: cannot tell.
    process.env.FAKE_APPLIED = "";
    assert.deepEqual(appliedMigrations(p), []);
    assert.deepEqual(pendingMigrations(p), []);
    process.env.FAKE_APPLIED = "-";
    assert.equal(appliedMigrations(p), null);
    assert.deepEqual(pendingMigrations(p), []);
  } finally {
    delete process.env.FAKE_APPLIED;
    tools.restore();
  }
});

test("config.toml: Auth's login-code limit is a wide safety net (the Console sets the working ceiling), wide per-address limits for shared mobile networks", () => {
  const urls = funnelUrls("ration-prod.tail1234.ts.net");
  const text = configToml({ profile: production, urls, secrets, otps: [], smsOn: true });
  assertTomlShape(text);
  assert.equal(tomlValue(text, "auth.rate_limit", "sms_sent"), "3000");
  assert.equal(tomlValue(text, "auth.rate_limit", "token_verifications"), "300");
  assert.equal(tomlValue(text, "auth.rate_limit", "sign_in_sign_ups"), "300");
  assert.equal(functionsEnv({ profile: production, settings: { SMS_PER_HOUR: "120" }, secrets, features: { smsOn: true } }).SMS_PER_HOUR, undefined, "the ceiling moved to Console settings (0087)");
});

test("every start switches on the database's timetable: refunds, unpaid-order sweeps, the nightly estimates and the weekly shelf guide", () => {
  assert.match(SCHEDULE_JOBS_SQL, /create extension if not exists pg_cron;/);
  assert.match(SCHEDULE_JOBS_SQL, /create extension if not exists pg_net with schema extensions;/);
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_background_jobs\(\);/);
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_analytics_jobs\(\);/);
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_shelf_guide_job\(\);/);
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_order_wait_job\(\);/);
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_store_ops_job\(\);/);
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_account_deletion_job\(\);/);
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_discover_job\(\);/);
  // notify build (0143): the reminders every 10 minutes.
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_notifier_job\(\);/);
  // home build (0148): the stores' Home packages, every minute.
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_home_packages_job\(\);/);
  // speed build (0152): the catalogue purge every minute and the weekly slow-question list.
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_speed_jobs\(\);/);
  // checkout build (0156): the riders for waiting orders, every minute (the retry and the no-rider alert).
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_rider_assign_job\(\);/);
  // b2bprice build (0174): the automatic B2B prices, hourly (it does nothing while the owner's switch is Off).
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_b2b_prices_job\(\);/);
  // cash build (0171): the cash alerts, every 10 minutes.
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_cash_checks_job\(\);/);
  // closeday build (0187): the quiet alert for a store not closed for the day, every 10 minutes.
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_close_day_job\(\);/);
  // search build (0191): the AI's customer-word suggestions, nightly once every N days (nothing while Off).
  assert.match(SCHEDULE_JOBS_SQL, /select public\.schedule_search_words_job\(\);/);
});

// runner build (0164): the two-day plan, the morning jobs and the B2B jobs were scheduled only by their
// migrations; the timed jobs' run history was never cleared (P4).
test("every timed job a migration schedules is scheduled again at every start, by the latest definition of a function the start calls", () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "supabase", "migrations");
  const files = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  const jobs = new Set();
  const latest = {};
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    for (const m of text.matchAll(/cron\.schedule\(\s*'([^']+)'/g)) jobs.add(m[1]);
    // (b2bprice, 0174: names may hold digits, schedule_b2b_prices_job.)
    for (const m of text.matchAll(/create or replace function public\.(schedule_[a-z0-9_]+)\(\)[\s\S]*?\n\$\$;/g)) latest[m[1]] = m[0];
  }
  const called = [...SCHEDULE_JOBS_SQL.matchAll(/select public\.(schedule_[a-z0-9_]+)\(\);/g)].map((m) => m[1]);
  for (const fn of called) assert.ok(latest[fn], `${fn} is defined in a migration`);
  const atStart = new Set(called.flatMap((fn) => [...latest[fn].matchAll(/cron\.schedule\(\s*'([^']+)'/g)].map((m) => m[1])));
  const missing = [...jobs].filter((j) => !atStart.has(j));
  assert.deepEqual(missing, [], "jobs scheduled only by a migration");
  // customer build (0166, R36): "We're now open" by SMS, every minute.
  for (const j of ["ration-two-day-plan", "ration-morning-jobs", "ration-b2b-jobs", "ration-cron-history", "ration-waitlist-sms"]) assert.ok(atStart.has(j), j);
});

test("config.toml: authenticator apps on for the admins' two-step login, no SMS second step", () => {
  const text = configToml({ profile: production, urls: localUrls(production.ports), secrets, otps: [] });
  assertTomlShape(text);
  assert.equal(tomlValue(text, "auth.mfa.totp", "enroll_enabled"), "true");
  assert.equal(tomlValue(text, "auth.mfa.totp", "verify_enabled"), "true");
  assert.equal(tomlValue(text, "auth.mfa", "max_enrolled_factors"), "10");
  assert.doesNotMatch(text, /\[auth\.mfa\.phone\]/);
});

test("the order-number key: production refuses to start without it, other systems make and keep their own", () => {
  const dir = tmpDir();
  const settings = path.join(dir, "system.env");
  fs.writeFileSync(settings, "TUNNEL=none\n");
  assert.equal(production.numberKey, "required");
  const prod = { profile: { title: "RATION production", numberKey: "required", settings, home: dir, root: dir }, settings: {} };
  assert.throws(() => numberKeyOf(prod), /ORDER_NUMBER_KEY is missing/);
  assert.throws(() => numberKeyOf({ ...prod, settings: { ORDER_NUMBER_KEY: "not-hex" } }), /must be 64 characters/);
  const key = "ab".repeat(32);
  assert.equal(numberKeyOf({ ...prod, settings: { ORDER_NUMBER_KEY: key } }), key);
  // The test system (or a development one): its own key, made once and kept in its settings file.
  const other = { profile: { title: "RATION test", settings, home: dir, root: dir }, settings: {} };
  const made = numberKeyOf(other);
  assert.match(made, /^[0-9a-f]{64}$/);
  assert.match(fs.readFileSync(settings, "utf8"), new RegExp(`\nORDER_NUMBER_KEY=${made}\n`));
  assert.equal(numberKeyOf({ ...other, settings: { ORDER_NUMBER_KEY: made } }), made, "kept, not made again");
  assert.notEqual(numberKeyOf({ profile: other.profile, settings: {} }), made, "every system gets a key of its own");
});

// speed build (0152): the purge function gets the owner's Cloudflare token only when there is one (never in the code).
test("the catalogue purge reaches Cloudflare only with the owner's API token", () => {
  assert.deepEqual(cloudflarePurgeEnv({}, { web: "https://rationmart.in" }), {});
  assert.deepEqual(cloudflarePurgeEnv({ CLOUDFLARE_API_TOKEN: "  " }, { web: "https://rationmart.in" }), {});
  assert.deepEqual(cloudflarePurgeEnv({ CLOUDFLARE_API_TOKEN: "tok" }, { web: "https://rationmart.in" }), { CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_PURGE_SITE: "https://rationmart.in" });
  assert.deepEqual(cloudflarePurgeEnv({ CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "z1" }, null), { CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ZONE_ID: "z1", CLOUDFLARE_PURGE_SITE: "" });
});
