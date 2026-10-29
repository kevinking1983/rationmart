// RATION test environment: the real platform on your computer, reachable by your testers'
// phones and laptops over the internet through Tailscale Funnel (free, no domain or card needed;
// a Cloudflare Tunnel also works, see TUNNEL in test-env.env). Nothing is simulated (no mock
// gateway, no virtual stores) except the ride simulations an admin starts from the Business
// Console, played by scripts/simulator/worker.mjs. See infra/test-env/README.md.
//
//   npm run test-env -- start        start (or restart) everything; builds the website and console when needed
//   npm run test-env -- start --build   rebuild the website and console first
//   npm run test-env -- testers      create or update tester accounts from infra/test-env/testers.csv
//   npm run test-env -- status       check every service, locally and through the tunnel
//   npm run test-env -- backup       save the database and uploaded photos to infra/test-env/backups/ (and BACKUP_COPY_DIR)
//   npm run test-env -- restore NAME put a backup back (asks first; saves the current data before)
//   npm run test-env -- watch        restart what is down unless stopped on purpose (for the server's scheduled check)
//   npm run test-env -- publish-app customer|delivery URL-or-file   put a built APK on the website's /download page
//   npm run test-env -- photos       give products without a photo their approved catalogue photo (also done by start)
//   npm run test-env -- own-photos FOLDER   upload your own chosen photos (supabase/catalog/own-photos.json) from FOLDER
//   npm run test-env -- reset        wipe all test data and start fresh (asks first)
//   npm run test-env -- stop         stop everything (data is kept)
//   npm run test-env -- app-keys     print the settings for building the Android test apps
//   npm run test-env -- app-env      write apps/mobile/.env and apps/rider/.env to run the apps on this computer (emulator)
//   npm run test-env -- prepare      only write the generated Supabase project folder (to inspect it)
//
// It runs beside the developer stack (npm run oss:start) on its own ports (55xxx, 3100, 3200).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";

import { ROOT, check, die, freePort, has, isWindows, run, say, startDetached, waitFor } from "./oss-lib.mjs";

process.chdir(ROOT);
const [command = "start", ...flags] = process.argv.slice(2);

const DIR = "infra/test-env";
const WORK = `${DIR}/.workdir`;
const LOGS = path.join(ROOT, DIR, ".logs");
const PROJECT = "ration-test";
const API_PORT = 55321;
const DB_PORT = 55322;
const WEB_PORT = 3100;
const CONSOLE_PORT = 3200;
const LOCAL_API = `http://127.0.0.1:${API_PORT}`;
const DB_CONTAINER = `supabase_db_${PROJECT}`;

// ---------------------------------------------------------------------------
// Settings: infra/test-env/test-env.env (private, never committed)
// ---------------------------------------------------------------------------
const readEnvFile = (file) =>
  fs.existsSync(file)
    ? Object.fromEntries(
        fs.readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#") && l.includes("="))
          .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
      )
    : {};

const settingsFile = path.join(ROOT, DIR, "test-env.env");
if (!fs.existsSync(settingsFile)) {
  fs.copyFileSync(path.join(ROOT, DIR, "test-env.example.env"), settingsFile);
  console.log(`Created ${DIR}/test-env.env from the example (optional settings; the defaults work).`);
}
const S = readEnvFile(settingsFile);

// Public addresses. Tailscale Funnel (default): this computer's https://<name>.<tailnet>.ts.net
// address, on the three ports Funnel allows. Cloudflare: the TEST_*_URL settings. Without a
// tunnel everything works on this computer only.
const TUNNEL = (S.TUNNEL || (S.CLOUDFLARE_TUNNEL_TOKEN ? "cloudflare" : "tailscale")).toLowerCase();
const FUNNEL_PORTS = { web: 443, console: 8443, api: 10000 };
const LOCAL_PORTS = { web: WEB_PORT, console: CONSOLE_PORT, api: API_PORT };
// The CLI is on PATH after installing; on Windows also look in the default install folder.
const WIN_TAILSCALE = "C:\\Program Files\\Tailscale\\tailscale.exe";
const TAILSCALE = has("tailscale") ? "tailscale" : isWindows && fs.existsSync(WIN_TAILSCALE) ? `"${WIN_TAILSCALE}"` : null;
let TS_PROBLEM = null;
const tailscaleName = () => {
  if (!TAILSCALE) return void (TS_PROBLEM = "Tailscale is not installed (README, step 1).");
  let out = "";
  try {
    out = run(TAILSCALE, ["status", "--json"], { quiet: true, check: false });
    const st = JSON.parse(out.slice(out.indexOf("{")));
    if (st.BackendState !== "Running") return void (TS_PROBLEM = `Tailscale is ${st.BackendState || "not connected"}: open Tailscale and log in.`);
    const name = st.Self?.DNSName?.replace(/\.$/, "");
    if (!name) return void (TS_PROBLEM = "Tailscale gave no address for this computer: turn on MagicDNS at login.tailscale.com > DNS.");
    return name;
  } catch {
    TS_PROBLEM = `Could not read \`tailscale status --json\`: ${out.trim().split(/\r?\n/)[0] || "no output"}`;
  }
};
const TS_NAME = TUNNEL === "tailscale" ? tailscaleName() || null : null;
const publicUrl = (part, setting) => {
  if (TUNNEL === "cloudflare" && S[setting]) return S[setting].replace(/\/$/, "");
  if (TS_NAME) return `https://${TS_NAME}${FUNNEL_PORTS[part] === 443 ? "" : `:${FUNNEL_PORTS[part]}`}`;
  return `http://localhost:${LOCAL_PORTS[part]}`;
};
const WEB_URL = publicUrl("web", "TEST_WEB_URL");
const CONSOLE_URL = publicUrl("console", "TEST_CONSOLE_URL");
const API_URL = publicUrl("api", "TEST_API_URL");
const isPublic = !API_URL.startsWith("http://localhost");
const smsOn = !!(S.MSG91_AUTH_KEY && S.MSG91_OTP_TEMPLATE_ID);
const onlinePayments = !!(S.RAZORPAY_KEY_ID && S.RAZORPAY_KEY_SECRET);
// AI providers (all optional): the local model through Ollama on this computer, Google Gemini, Claude.
const ollamaUrl = S.OLLAMA_URL || (S.LOCAL_AI === "on" ? "http://host.docker.internal:11434" : "");
const aiProviders = [ollamaUrl && "local model", S.GEMINI_API_KEY && "Gemini", S.ANTHROPIC_API_KEY && "Claude"].filter(Boolean);

// Secrets generated once and kept, so keys, logins and app builds stay valid across restarts.
const secretsFile = path.join(ROOT, WORK, "secrets.json");
const secrets = () => {
  if (fs.existsSync(secretsFile)) return JSON.parse(fs.readFileSync(secretsFile, "utf8"));
  const s = {
    jwtSecret: crypto.randomBytes(48).toString("base64url"),
    smsHookSecret: `v1,whsec_${crypto.randomBytes(32).toString("base64")}`,
  };
  fs.mkdirSync(path.dirname(secretsFile), { recursive: true });
  fs.writeFileSync(secretsFile, JSON.stringify(s, null, 2));
  return s;
};

// ---------------------------------------------------------------------------
// Testers: infra/test-env/testers.csv (private, never committed)
//   phone,name,role,otp      role: customer | business | rider | staff | partner | support | admin
// ---------------------------------------------------------------------------
const ROLES = { customer: "customer", business: "customer", rider: "rider", staff: "store_staff", partner: "partner", support: "support", admin: "admin" };

const readTesters = () => {
  const file = path.join(ROOT, DIR, "testers.csv");
  if (!fs.existsSync(file)) return [];
  // Keep each row's line number in the file (comments included) for the error messages.
  const rows = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).map((l, i) => [i + 1, l.trim()]).filter(([, l]) => l && !l.startsWith("#"));
  const out = [];
  for (const [n, [lineNo, line]] of rows.entries()) {
    const [phoneRaw, name, roleRaw, otp] = line.split(",").map((c) => (c ?? "").trim());
    if (n === 0 && /phone/i.test(phoneRaw)) continue; // header
    const digits = phoneRaw.replace(/\D/g, "").replace(/^0+/, "");
    const phone = digits.length === 10 ? `91${digits}` : digits;
    const role = (roleRaw || "customer").toLowerCase();
    if (!/^91[6-9]\d{9}$/.test(phone)) die(`testers.csv line ${lineNo}: "${phoneRaw}" is not a 10-digit Indian mobile number.`);
    if (!ROLES[role]) die(`testers.csv line ${lineNo}: role "${roleRaw}" must be one of ${Object.keys(ROLES).join(", ")}.`);
    if (!/^\d{6}$/.test(otp ?? "")) die(`testers.csv line ${lineNo}: the login code must be 6 digits.`);
    const dup = out.find((t) => t.phone === phone);
    if (dup) die(`testers.csv line ${lineNo}: ${phoneRaw} is already on line ${dup.line} (one line per phone number, with one role; use another phone for a second role).`);
    out.push({ phone, name: name || null, role, otp, line: lineNo });
  }
  return out;
};

// ---------------------------------------------------------------------------
// The Supabase project folder for the test stack, generated from the repository on every start
// ---------------------------------------------------------------------------
const copyDir = (from, to) => {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true, filter: (src) => !/[\\/](\.env|node_modules)$/.test(src) });
};

const writeWorkdir = (testers) => {
  const sec = secrets();
  const sb = path.join(ROOT, WORK, "supabase");
  fs.mkdirSync(path.join(sb, "seeds"), { recursive: true });
  copyDir(path.join(ROOT, "supabase/migrations"), path.join(sb, "migrations"));
  copyDir(path.join(ROOT, "supabase/functions"), path.join(sb, "functions"));
  fs.copyFileSync(path.join(ROOT, "supabase/seeds/catalog.sql"), path.join(sb, "seeds/catalog.sql"));
  fs.copyFileSync(path.join(ROOT, "supabase/seeds/test-env.sql"), path.join(sb, "seeds/test-env.sql"));
  const otps = testers.map((t) => `${t.phone} = "${t.otp}"`).join("\n");
  fs.writeFileSync(
    path.join(sb, "config.toml"),
    `# Generated by scripts/test-env.mjs on every start. Do not edit; change the script instead.
project_id = "${PROJECT}"

[api]
enabled = true
port = ${API_PORT}
schemas = ["public", "graphql_public"]
extra_search_path = ["public", "extensions"]
max_rows = 1000

[db]
port = ${DB_PORT}
shadow_port = 55320
major_version = 17

# Only the product catalogue: stores, stock, staff and orders are created by your testers.
[db.seed]
enabled = true
sql_paths = ["./seeds/catalog.sql", "./seeds/test-env.sql"]

[db.pooler]
enabled = false

# Off: Studio and the mail catcher give full access without a login.
[studio]
enabled = false

[inbucket]
enabled = false

[analytics]
enabled = false

[auth]
enabled = true
site_url = "${WEB_URL}"
additional_redirect_urls = ["${WEB_URL}", "${CONSOLE_URL}", "ration://auth/callback"]
# Unique to this computer (infra/test-env/.workdir/secrets.json), so nobody can forge keys.
jwt_secret = "${sec.jwtSecret}"
jwt_expiry = 3600
enable_refresh_token_rotation = true
refresh_token_reuse_interval = 10
enable_signup = true

[auth.sms]
enable_signup = true
enable_confirmations = true
template = "Your RATION OTP is {{ .Code }}. Do not share it."
max_frequency = "60s"

# Testers' fixed login codes (infra/test-env/testers.csv). Auth never sends these.
[auth.sms.test_otp]
${otps}

# Switches phone login on; numbers outside the list above go through the hook below instead.
[auth.sms.twilio]
enabled = true
account_sid = "unused"
message_service_sid = "unused"
auth_token = "unused"

# The real send-sms edge function. ${smsOn ? "MSG91 is configured, so real SMS are sent." : "SMS_SENDING=off until MSG91 keys are set in test-env.env."}
[auth.hook.send_sms]
enabled = true
# Auth accepts plain http only for local hosts; host.docker.internal reaches this computer's API port.
uri = "http://host.docker.internal:${API_PORT}/functions/v1/send-sms"
secrets = "${sec.smsHookSecret}"

[storage]
enabled = true
file_size_limit = "10MiB"

[storage.buckets.product-images]
public = true
file_size_limit = "5MiB"
allowed_mime_types = ["image/png", "image/jpeg", "image/webp"]

[storage.buckets.banners]
public = true
file_size_limit = "5MiB"
allowed_mime_types = ["image/png", "image/jpeg", "image/webp"]

[realtime]
enabled = true

[edge_runtime]
enabled = true
policy = "per_worker"
inspector_port = 8183
`,
  );
  const fnEnv = {
    SEND_SMS_HOOK_SECRET: sec.smsHookSecret,
    SMS_SENDING: smsOn ? "on" : "off",
    MSG91_AUTH_KEY: S.MSG91_AUTH_KEY ?? "",
    MSG91_OTP_TEMPLATE_ID: S.MSG91_OTP_TEMPLATE_ID ?? "",
    PUSH_PROVIDER: "expo",
    EXPO_ACCESS_TOKEN: S.EXPO_ACCESS_TOKEN ?? "",
    ...(ollamaUrl ? { OLLAMA_URL: ollamaUrl, OLLAMA_IMAGES: S.OLLAMA_IMAGES === "on" ? "on" : "off" } : {}),
    ...(S.GEMINI_API_KEY ? { GEMINI_API_KEY: S.GEMINI_API_KEY } : {}),
    ...(S.GEMINI_PRICES ? { GEMINI_PRICES: S.GEMINI_PRICES } : {}),
    ...(S.ANTHROPIC_API_KEY ? { ANTHROPIC_API_KEY: S.ANTHROPIC_API_KEY } : {}),
    ...(onlinePayments ? { RAZORPAY_KEY_ID: S.RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET: S.RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: S.RAZORPAY_WEBHOOK_SECRET ?? "" } : {}),
  };
  fs.writeFileSync(path.join(ROOT, WORK, "functions.env"), Object.entries(fnEnv).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
};

const supabase = (args, opts) => run("npx", ["supabase", ...args, "--workdir", WORK], opts);

const status = () => {
  try {
    return JSON.parse(supabase(["status", "-o", "json"], { quiet: true }));
  } catch {
    return null;
  }
};

const psql = (sql) => run("docker", ["exec", "-i", DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q"], { quiet: true, input: sql });

// ---------------------------------------------------------------------------
// People added or removed in the Business Console (People) are queued in public.tester_codes:
// written into testers.csv here, so every login code lives in that one private file. Codes are
// never printed. Needs the test database running; does nothing otherwise.
// ---------------------------------------------------------------------------
const syncConsoleTesters = () => {
  let out;
  try {
    out = run("docker", ["exec", DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-At", "-F", "\t", "-c", "select phone, role, coalesce(name, ''), code, removed from public.tester_codes order by created_at"], { quiet: true });
  } catch {
    return; // not running yet, or the queue table is not there yet
  }
  const rows = out.split(/\r?\n/).filter(Boolean).map((l) => {
    const [phone, role, name, code, removed] = l.split("\t");
    return { phone, role, name: name.replace(/,/g, " ").replace(/\s+/g, " ").trim(), code, removed: removed === "t" };
  });
  if (!rows.length) return;
  const file = path.join(ROOT, DIR, "testers.csv");
  let lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/) : ["phone,name,role,otp"];
  const phoneOf = (line) => {
    if (!line.trim() || line.trim().startsWith("#")) return null;
    const d = line.split(",")[0].replace(/\D/g, "").replace(/^0+/, "");
    return d.length === 10 ? `91${d}` : d;
  };
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const counts = { added: 0, updated: 0, removed: 0 };
  for (const r of rows) {
    const at = lines.findIndex((l) => phoneOf(l) === r.phone);
    if (r.removed) {
      if (at !== -1) counts.removed++;
      lines = lines.filter((l) => phoneOf(l) !== r.phone);
    } else if (at === -1) {
      if (r.code === "000000") continue; // a role change for someone not in the file
      lines.push(`${r.phone.slice(2)},${r.name},${r.role},${r.code}`);
      counts.added++;
    } else {
      // Already listed: keep the code they were given, take the new role (and name, if any).
      const [phone, name, , otp] = lines[at].split(",").map((c) => (c ?? "").trim());
      lines[at] = `${phone},${r.name || name},${r.role},${otp}`;
      counts.updated++;
    }
  }
  fs.writeFileSync(file, lines.join(isWindows ? "\r\n" : "\n") + (isWindows ? "\r\n" : "\n"));
  psql(`delete from public.tester_codes where phone in (${rows.map((r) => `'${r.phone}'`).join(", ")});\n`);
  say(`testers.csv: ${counts.added} added, ${counts.updated} updated, ${counts.removed} removed in the Business Console`);
};

// ---------------------------------------------------------------------------
// Tester accounts: created up front with their roles and invites, so they log in once and work.
// ---------------------------------------------------------------------------
const bootstrapTesters = async (st, testers) => {
  if (!testers.length) {
    console.log(`  No testers yet: copy ${DIR}/testers.example.csv to ${DIR}/testers.csv and add people.`);
    return;
  }
  const key = st.SERVICE_ROLE_KEY;
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  for (const t of testers) {
    const created = await fetch(`${LOCAL_API}/auth/v1/admin/users`, { method: "POST", headers, body: JSON.stringify({ phone: `+${t.phone}`, phone_confirm: true }) });
    if (!created.ok && created.status !== 422) die(`Could not create the account for ${t.phone}: ${await created.text()}`);
    const res = await fetch(`${LOCAL_API}/rest/v1/profiles?phone=eq.${t.phone}`, {
      method: "PATCH",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify({ role: ROLES[t.role], ...(t.name ? { full_name: t.name } : {}) }),
    });
    if (!res.ok) die(`Could not set the role for ${t.phone}: ${await res.text()}`);
    await fetch(`${LOCAL_API}/rest/v1/invites`, {
      method: "POST",
      headers: { ...headers, Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ phone: t.phone, channels: null, note: t.name ? `Tester: ${t.name}` : "Tester" }),
    });
    console.log(`  ${t.phone.slice(0, 2)} ${t.phone.slice(2, 7)} ${t.phone.slice(7)}  ${t.role.padEnd(9)} ${t.name ?? ""}`);
  }
};

// ---------------------------------------------------------------------------
// Website and Business Console: production builds pointing at the test API
// ---------------------------------------------------------------------------
const appEnv = (st) => ({
  NEXT_PUBLIC_SUPABASE_URL: API_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: st.ANON_KEY,
  NEXT_PUBLIC_SITE_URL: WEB_URL,
  NEXT_PUBLIC_PAYMENT_PROVIDER: "razorpay",
  NEXT_PUBLIC_ONLINE_PAYMENTS: onlinePayments ? "on" : "off",
  NEXT_PUBLIC_MAPS_PROVIDER: S.OLA_MAPS_API_KEY ? "ola" : "osm",
  NEXT_PUBLIC_OLA_MAPS_API_KEY: S.OLA_MAPS_API_KEY ?? "",
  NEXT_DIST_DIR: ".next-test",
  // The website's /download page serves the APKs from here (publish-app puts them there).
  RATION_APPS_DIR: path.join(ROOT, DIR, "apps"),
  NEXT_TELEMETRY_DISABLED: "1",
});

const builtFile = path.join(ROOT, WORK, "built.json");
const buildApps = (st, force) => {
  const head = run("git", ["rev-parse", "HEAD"], { quiet: true, check: false }).trim();
  const fingerprint = JSON.stringify({ head, api: API_URL, anon: st.ANON_KEY, onlinePayments, maps: !!S.OLA_MAPS_API_KEY });
  const fresh = fs.existsSync(builtFile) && fs.readFileSync(builtFile, "utf8") === fingerprint
    && fs.existsSync(path.join(ROOT, "apps/web/.next-test")) && fs.existsSync(path.join(ROOT, "apps/admin/.next-test"));
  if (fresh && !force) return;
  say("Building the website and Business Console for the test environment (a few minutes)");
  run("npm", ["run", "build", "-w", "@ration/web"], { env: appEnv(st) });
  run("npm", ["run", "build", "-w", "@ration/admin"], { env: appEnv(st) });
  fs.writeFileSync(builtFile, fingerprint);
};

// ---------------------------------------------------------------------------
// Long-running processes (edge functions, website, console, tunnel)
// ---------------------------------------------------------------------------
const TITLES = { functions: "RATION test - edge functions", web: "RATION test - website", console: "RATION test - console", simulator: "RATION test - ride simulator", tunnel: "RATION test - tunnel" };
const pidFile = (name) => path.join(LOGS, `${name}.pid`);

const startProcess = (name, cmd, args, env = {}) => {
  stopProcess(name);
  Object.assign(process.env, env);
  const pid = startDetached(cmd, args, path.join(LOGS, `${name}.log`), TITLES[name]);
  if (pid) fs.writeFileSync(pidFile(name), String(pid)); // on Windows the window writes it
};

function stopProcess(name) {
  if (isWindows) {
    // Each process runs in its own console window, which recorded its process id; the title is a
    // fallback (it does not match when Windows Terminal hosts the window).
    if (fs.existsSync(pidFile(name))) run("taskkill", ["/PID", fs.readFileSync(pidFile(name), "utf8").trim(), "/T", "/F"], { quiet: true, check: false });
    run("taskkill", ["/FI", `WINDOWTITLE eq ${TITLES[name]}*`, "/T", "/F"], { quiet: true, check: false });
  } else if (fs.existsSync(pidFile(name))) {
    try {
      process.kill(-Number(fs.readFileSync(pidFile(name), "utf8")), "SIGTERM");
    } catch {
      // already stopped
    }
  }
  fs.rmSync(pidFile(name), { force: true });
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------
const requireDocker = () => {
  if (!has("docker")) die("Docker is not installed. Install Docker Desktop and start it.");
  try {
    run("docker", ["info"], { quiet: true });
  } catch {
    die("Docker is installed but not running. Start Docker Desktop, wait for it to say 'running', then retry.");
  }
};

const printSummary = (testers) => {
  console.log(`
The RATION test environment is running.

  Website           ${WEB_URL}            (local: http://localhost:${WEB_PORT})
  App downloads     ${WEB_URL}/download   (publish-app puts the built apps there)
  Business Console  ${CONSOLE_URL}    (local: http://localhost:${CONSOLE_PORT})
  API               ${API_URL}        (local: ${LOCAL_API})

  Testers           ${testers.length} (${DIR}/testers.csv; log in with their phone number and fixed code)
  Online payments   ${onlinePayments ? "on (Razorpay test keys)" : "off: pay on delivery only"}
  SMS               ${smsOn ? "on (MSG91)" : "off: only testers' fixed codes work"}
  AI features       ${aiProviders.length ? `${aiProviders.join(", ")}; switch features on in Business Console > AI features` : "no provider set up: AI features stay off"}

  Logs              ${DIR}/.logs/
  Check             npm run test-env -- status
  Stop              npm run test-env -- stop      (data is kept)

Android test apps (built against ${API_URL}): npm run test-env -- app-keys, and ${DIR}/README.md step 5.`);
};

const start = async () => {
  requireDocker();
  fs.rmSync(STOPPED_FLAG, { force: true });
  fs.mkdirSync(LOGS, { recursive: true });
  syncConsoleTesters();
  const testers = readTesters();
  writeWorkdir(testers);

  // Restart so changed settings (new testers' login codes, keys) take effect; data is kept.
  if (status()) {
    say("Restarting the test stack to apply settings (data is kept)");
    supabase(["stop"], { check: false });
  }
  say("Starting the test database, login, storage and realtime (first run downloads images)");
  supabase(["start"]);
  say("Applying any new migrations");
  supabase(["migration", "up"], { check: false });
  const st = status();
  if (!st?.ANON_KEY || !st?.SERVICE_ROLE_KEY) die("Could not read the test stack's keys. Run: npx supabase status --workdir infra/test-env/.workdir");

  say("Connecting order notifications and background jobs");
  psql(`select public.set_notify_config('http://kong:8000/functions/v1', '${st.SERVICE_ROLE_KEY.replace(/'/g, "''")}');\n`);

  say("Tester accounts");
  await bootstrapTesters(st, testers);

  say("Catalogue photos for products without one");
  console.log(`  ${await syncCatalogPhotos()} product photo(s) added`);

  say("Starting edge functions");
  startProcess("functions", "npx", ["supabase", "functions", "serve", "--workdir", WORK, "--env-file", `${WORK}/functions.env`, "--no-verify-jwt"]);

  buildApps(st, flags.includes("--build"));
  say("Starting the website and Business Console");
  // Next.js directly with node: npm and PowerShell can swallow "--" and take -p as their own flag.
  const nextBin = path.join("node_modules", "next", "dist", "bin", "next");
  // Also clears a server left over from an earlier start that could not be closed.
  freePort(WEB_PORT);
  freePort(CONSOLE_PORT);
  startProcess("web", "node", [nextBin, "start", path.join("apps", "web"), "--port", String(WEB_PORT)], appEnv(st));
  startProcess("console", "node", [nextBin, "start", path.join("apps", "admin"), "--port", String(CONSOLE_PORT)], appEnv(st));
  // Ride simulations for admins (Business Console > Orders > Create order > Simulate). Test only.
  startProcess("simulator", "node", [path.join("scripts", "simulator", "worker.mjs")], { SIM_SUPABASE_URL: `http://127.0.0.1:${API_PORT}`, SIM_SERVICE_ROLE_KEY: st.SERVICE_ROLE_KEY });

  openTunnel();

  process.stdout.write("\n  waiting for the website and console ");
  const webUp = await waitFor(`http://127.0.0.1:${WEB_PORT}/terms`, [200], 120);
  const consoleUp = await waitFor(`http://127.0.0.1:${CONSOLE_PORT}/login`, [200], 60);
  if (!webUp || !consoleUp) {
    const where = (name) => `${DIR}/.logs/${name}.log${isWindows ? ` (or the window titled "${TITLES[name]}")` : ""}`;
    die(`not ready.${webUp ? "" : `\n  The website did not start: see ${where("web")}.`}${consoleUp ? "" : `\n  The Business Console did not start: see ${where("console")}.`}`);
  }
  console.log("ready");
  printSummary(testers);
};

const openTunnel = () => {
  if (TUNNEL === "cloudflare") {
    if (!S.CLOUDFLARE_TUNNEL_TOKEN) die("TUNNEL=cloudflare needs CLOUDFLARE_TUNNEL_TOKEN in test-env.env.");
    if (!has("cloudflared")) die("cloudflared is not installed: winget install --id Cloudflare.cloudflared");
    say("Connecting the Cloudflare Tunnel");
    startProcess("tunnel", "cloudflared", ["tunnel", "--no-autoupdate", "run", "--token", S.CLOUDFLARE_TUNNEL_TOKEN]);
    return;
  }
  if (TUNNEL !== "tailscale") return;
  if (!TS_NAME) {
    console.log(`\n  ${TS_PROBLEM}\n  Until that is fixed everything works on this computer only; then start again.`);
    return;
  }
  say("Opening Tailscale Funnel (the first time it may print a link: open it, approve, and it carries on)");
  for (const part of ["web", "console", "api"]) {
    try {
      run(TAILSCALE, ["funnel", "--bg", `--https=${FUNNEL_PORTS[part]}`, `http://127.0.0.1:${LOCAL_PORTS[part]}`]);
    } catch {
      console.log(`  Could not open Funnel for the ${part} (port ${FUNNEL_PORTS[part]}). See README, step 1, then start again.`);
      return;
    }
  }
};

const closeTunnel = () => {
  stopProcess("tunnel");
  if (TUNNEL === "tailscale" && TAILSCALE)
    for (const port of Object.values(FUNNEL_PORTS)) run(TAILSCALE, ["funnel", `--https=${port}`, "off"], { quiet: true, check: false });
};

const statusCmd = async () => {
  say("This computer");
  await check("API", `${LOCAL_API}/rest/v1/`, [200, 401]);
  await check("Login", `${LOCAL_API}/auth/v1/health`);
  await check("Edge functions", `${LOCAL_API}/functions/v1/place-order`, [200, 401, 405], 30_000);
  await check("Website", `http://127.0.0.1:${WEB_PORT}/terms`);
  await check("Business Console", `http://127.0.0.1:${CONSOLE_PORT}/login`);
  if (!isPublic) {
    console.log(`\n  No public address yet, so testers cannot reach it. ${TS_PROBLEM ?? `TUNNEL is ${TUNNEL} in test-env.env.`}`);
    return;
  }
  say(`Through ${TUNNEL === "cloudflare" ? "the Cloudflare Tunnel" : "Tailscale Funnel"} (what testers reach)`);
  await check("API", `${API_URL}/auth/v1/health`, [200, 401], 15_000);
  await check("Website", `${WEB_URL}/terms`, [200], 15_000);
  await check("Business Console", `${CONSOLE_URL}/login`, [200], 15_000);
};

const BACKUPS = path.join(ROOT, DIR, "backups");
const STORAGE_CONTAINER = `supabase_storage_${PROJECT}`;
const STOPPED_FLAG = path.join(ROOT, WORK, "stopped-on-purpose");
const KEEP_BACKUPS = 14;

/** Newest first: backup names (without .dump) in a folder. */
const listBackups = (dir) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^ration-test-.*\.dump$/.test(f)).map((f) => f.replace(/\.dump$/, "")).sort().reverse() : [];

/** Keeps the newest `keep` backups in a folder (the database file and its photos folder). */
const pruneBackups = (dir, keep) => {
  for (const name of listBackups(dir).slice(keep)) {
    fs.rmSync(path.join(dir, `${name}.dump`), { force: true });
    fs.rmSync(path.join(dir, `${name}-files`), { recursive: true, force: true });
  }
};

// The database (orders, stock, accounts, everything) and the uploaded files (support and photo
// order photos, supplier bills), which live in the storage container, not in the database.
// BACKUP_COPY_DIR (e.g. a Google Drive folder) gets a copy, so a dead computer loses nothing.
const backup = () => {
  requireDocker();
  fs.mkdirSync(BACKUPS, { recursive: true });
  const name = `ration-test-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
  run("docker", ["exec", DB_CONTAINER, "pg_dump", "-U", "postgres", "-Fc", "-f", `/tmp/${name}.dump`, "postgres"]);
  run("docker", ["cp", `${DB_CONTAINER}:/tmp/${name}.dump`, path.join(BACKUPS, `${name}.dump`)]);
  run("docker", ["exec", DB_CONTAINER, "rm", "-f", `/tmp/${name}.dump`], { check: false });
  try {
    run("docker", ["cp", `${STORAGE_CONTAINER}:/mnt`, path.join(BACKUPS, `${name}-files`)], { quiet: true });
  } catch {
    console.log("  (Uploaded photos were not copied: the storage service is not running.)");
  }
  console.log(`Saved ${DIR}/backups/${name}.dump${fs.existsSync(path.join(BACKUPS, `${name}-files`)) ? " and the uploaded photos" : ""}`);
  pruneBackups(BACKUPS, KEEP_BACKUPS);
  const copyDir = S.BACKUP_COPY_DIR;
  if (copyDir) {
    try {
      fs.mkdirSync(copyDir, { recursive: true });
      fs.copyFileSync(path.join(BACKUPS, `${name}.dump`), path.join(copyDir, `${name}.dump`));
      if (fs.existsSync(path.join(BACKUPS, `${name}-files`))) fs.cpSync(path.join(BACKUPS, `${name}-files`), path.join(copyDir, `${name}-files`), { recursive: true });
      pruneBackups(copyDir, 30);
      console.log(`Copied to ${copyDir}`);
    } catch (e) {
      console.error(`Could not copy the backup to BACKUP_COPY_DIR (${copyDir}): ${e instanceof Error ? e.message : e}`);
    }
  }
  return name;
};

// Puts a backup back: the database, and the uploaded photos if the backup has them. The current
// data is saved first. Logins keep working only with the same .workdir/secrets.json as when the
// backup was made (copy it too when moving to another computer).
const restore = async (name) => {
  requireDocker();
  const known = listBackups(BACKUPS);
  if (!name) {
    console.log(known.length ? `Backups in ${DIR}/backups (newest first):\n  ${known.slice(0, 10).join("\n  ")}` : `No backups in ${DIR}/backups.`);
    die("Say which one: npm run test-env -- restore <name>");
  }
  const base = name.replace(/\.dump$/, "");
  const file = path.join(BACKUPS, `${base}.dump`);
  if (!fs.existsSync(file)) die(`No backup ${base} in ${DIR}/backups. Copy the .dump file (and its -files folder) there first.`);
  if (!status()) die("The test environment is not running. Start it first: npm run test-env -- start");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`This replaces all current data with ${base}. The current data is saved first. Type RESTORE to continue: `);
  rl.close();
  if (answer.trim() !== "RESTORE") die("Nothing was changed.");
  say("Saving the current data first");
  const safety = backup();
  say(`Restoring ${base}`);
  run("docker", ["cp", file, `${DB_CONTAINER}:/tmp/restore.dump`]);
  // Data only, into the tables this version's migrations made: empty them, then load the backup's
  // rows (everything in public, auth and storage except the services' own migration lists). Run as
  // supabase_admin, the database's superuser, so triggers can be held while rows load.
  const admin = (sql) => run("docker", ["exec", "-i", DB_CONTAINER, "psql", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q"], { quiet: true, input: sql });
  admin(`do $$ declare t text; begin
    select string_agg(format('%I.%I', schemaname, tablename), ', ') into t from pg_tables
     where schemaname in ('public', 'auth', 'storage') and (schemaname, tablename) not in (('auth', 'schema_migrations'), ('storage', 'migrations'));
    if t is not null then execute 'truncate ' || t || ' cascade'; end if;
  end $$;\n`);
  // The list of what to load, without the services' own migration lists (no shell pipes: Windows).
  const list = run("docker", ["exec", DB_CONTAINER, "pg_restore", "-l", "/tmp/restore.dump"], { quiet: true })
    .split(/\r?\n/).filter((l) => !/TABLE DATA (auth schema_migrations|storage migrations) /.test(l)).join("\n");
  const listFile = path.join(ROOT, WORK, "restore.list");
  fs.writeFileSync(listFile, list);
  run("docker", ["cp", listFile, `${DB_CONTAINER}:/tmp/restore.list`]);
  fs.rmSync(listFile, { force: true });
  const ok = spawnRestore();
  run("docker", ["exec", DB_CONTAINER, "rm", "-f", "/tmp/restore.dump", "/tmp/restore.list"], { check: false });
  if (!ok) {
    die(`The restore reported errors (above). Your data from just before is in backup ${safety}: restore that one with npm run test-env -- restore ${safety}`);
  }
  const files = path.join(BACKUPS, `${base}-files`);
  if (fs.existsSync(files)) {
    run("docker", ["cp", `${files}${path.sep}.`, `${STORAGE_CONTAINER}:/mnt`], { check: false });
    console.log("Uploaded photos restored.");
  }
  say("Restarting so everything picks up the restored data");
  await start();
  console.log(`\nRestored ${base}. If anything looks wrong, the data from just before is in backup ${safety}.`);
};

/** Loads the backup's rows (data only), holding triggers so stock and notification triggers do not run again. */
const spawnRestore = () => {
  try {
    run("docker", ["exec", DB_CONTAINER, "pg_restore", "-U", "supabase_admin", "-d", "postgres", "--data-only", "--disable-triggers",
      "-n", "public", "-n", "auth", "-n", "storage", "-L", "/tmp/restore.list", "/tmp/restore.dump"], { quiet: true });
    return true;
  } catch {
    return false;
  }
};

// Puts a built Android app on the website's /download page: from the build's download link
// (EAS prints it at the end of a build) or from a file already on this computer.
const APP_FILES = { customer: "ration-test.apk", delivery: "ration-delivery-test.apk" };
// Catalogue photos approved on review (visual-audit.json) or chosen by hand (image-overrides.json)
// go to products that have no photo yet in this database. A photo set in the Business Console is
// never replaced.
const catalogPhotoSql = (rows) => `with v(slug, url, credit) as (values ${rows.join(",\n")}),
u as (update public.products p set images = array[v.url], image_credit = v.credit from v
       where p.slug = v.slug and coalesce(cardinality(p.images), 0) = 0 returning 1)
select count(*) from u;`;
const syncCatalogPhotos = async () => {
  const lib = await import("./photos/lib.mjs");
  const audit = lib.readIf(path.join(lib.CAT, "visual-audit.json"), {});
  const overrides = lib.readIf(lib.OVERRIDES, {});
  const rows = [];
  for (const p of lib.loadCatalog()) {
    const img = p.photo;
    if (!img?.url) continue;
    if (!overrides[p.slug]?.url && !(audit[p.slug]?.status === "APPROVED" && audit[p.slug].url === img.url)) continue;
    rows.push(`(${[p.slug, img.url, img.credit ?? null].map((v) => (v === null ? "null" : `'${String(v).replace(/'/g, "''")}'`)).join(", ")})`);
  }
  if (!rows.length) return 0;
  const out = run("docker", ["exec", "-i", DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"], {
    quiet: true,
    input: `${catalogPhotoSql(rows)}\n`,
  });
  return Number(String(out).trim().split(/\r?\n/).pop()) || 0;
};

// Your own photos: supabase/catalog/own-photos.json names a file for each product slug
// ({"slug": {"file": "name.jpg", "credit": optional}}). Each file is looked up by name under FOLDER
// (for example the unzipped photo collection), uploaded to this computer's product-images storage
// and set as the product's photo, unless the product already has one (--replace replaces it).
const ownPhotos = async (folder, replace) => {
  if (!folder || !fs.existsSync(folder)) die("Use: npm run test-env -- own-photos <folder with the photos> [--replace]");
  const st = status();
  if (!st?.SERVICE_ROLE_KEY) die("The test environment is not running. Start it first: npm run test-env -- start");
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, "supabase/catalog/own-photos.json"), "utf8"));
  const files = new Map();
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else files.set(e.name.toLowerCase(), full);
    }
  };
  walk(folder);
  const TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
  let done = 0;
  const missing = [];
  for (const [slug, { file, credit = null }] of Object.entries(list)) {
    const src = files.get(String(file).toLowerCase());
    const ext = path.extname(file).toLowerCase();
    if (!src || !TYPES[ext]) {
      missing.push(file);
      continue;
    }
    const object = `own/${slug}${ext}`;
    const res = await fetch(`${LOCAL_API}/storage/v1/object/product-images/${object}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${st.SERVICE_ROLE_KEY}`, apikey: st.SERVICE_ROLE_KEY, "Content-Type": TYPES[ext], "x-upsert": "true" },
      body: fs.readFileSync(src),
    });
    if (!res.ok) die(`Upload of ${file} failed (${res.status}): ${await res.text()}`);
    const url = `${API_URL}/storage/v1/object/public/product-images/${object}`;
    const q = (v) => (v === null ? "null" : `'${String(v).replace(/'/g, "''")}'`);
    psql(`update public.products set images = array[${q(url)}], image_credit = ${q(credit)} where slug = ${q(slug)}${replace ? "" : " and coalesce(cardinality(images), 0) = 0"};\n`);
    done++;
  }
  console.log(`Uploaded ${done} photo(s)${replace ? "" : " (products that already had a photo kept it)"}.`);
  if (missing.length) console.log(`Not found under ${folder}: ${missing.join(", ")}`);
};

const publishApp = async (which, source) => {
  const file = APP_FILES[which];
  if (!file || !source) die("Use: npm run test-env -- publish-app customer|delivery <download link or .apk file>");
  const dir = path.join(ROOT, DIR, "apps");
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, file);
  const temp = `${target}.part`;
  if (/^https:\/\//.test(source)) {
    say(`Downloading the ${which} app`);
    const res = await fetch(source, { redirect: "follow" });
    if (!res.ok || !res.body) die(`Could not download it (${res.status}). Use the .apk link from the build page ("Install" / "Download build").`);
    const { Readable } = await import("node:stream");
    const { pipeline } = await import("node:stream/promises");
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(temp));
  } else {
    if (!fs.existsSync(source)) die(`No file at ${source}`);
    fs.copyFileSync(source, temp);
  }
  // An APK is a zip file: it starts with "PK".
  const head = Buffer.alloc(2);
  const fd = fs.openSync(temp, "r");
  fs.readSync(fd, head, 0, 2, 0);
  fs.closeSync(fd);
  if (head.toString() !== "PK") {
    fs.rmSync(temp, { force: true });
    die("That is not an .apk file. Use the build's .apk download link, not the build page's address.");
  }
  fs.renameSync(temp, target);
  console.log(`Published ${file} (${(fs.statSync(target).size / 1024 / 1024).toFixed(0)} MB). Testers download it at ${WEB_URL}/download`);
};

// For the server's scheduled check (server-setup.ps1): if a part is down and nobody stopped the
// environment on purpose, start it again. Every check is written to .logs/watch.log.
const watch = async () => {
  const log = (line) => {
    fs.mkdirSync(LOGS, { recursive: true });
    fs.appendFileSync(path.join(LOGS, "watch.log"), `${new Date().toISOString()} ${line}\n`);
  };
  if (fs.existsSync(STOPPED_FLAG)) return log("stopped on purpose; not starting");
  const ok = [
    await check("API", `${LOCAL_API}/rest/v1/`, [200, 401]),
    await check("Edge functions", `${LOCAL_API}/functions/v1/place-order`, [200, 401, 405], 30_000),
    await check("Website", `http://127.0.0.1:${WEB_PORT}/terms`),
    await check("Business Console", `http://127.0.0.1:${CONSOLE_PORT}/login`),
  ];
  if (ok.every(Boolean)) return log("all up");
  log(`down: ${["API", "functions", "website", "console"].filter((_, i) => !ok[i]).join(", ")}; starting`);
  try {
    await start();
    log("started");
  } catch (e) {
    log(`start failed: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
};

const reset = async () => {
  requireDocker();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("This deletes every test order, store, stock entry and account. Type RESET to continue: ");
  rl.close();
  if (answer.trim() !== "RESET") die("Nothing was changed.");
  backup();
  syncConsoleTesters();
  const testers = readTesters();
  writeWorkdir(testers);
  supabase(["db", "reset"]);
  const st = status();
  psql(`select public.set_notify_config('http://kong:8000/functions/v1', '${st.SERVICE_ROLE_KEY.replace(/'/g, "''")}');\n`);
  say("Tester accounts");
  await bootstrapTesters(st, testers);
  console.log("Test data reset. A backup of the old data is in infra/test-env/backups/.");
};

const stop = () => {
  // The server's scheduled check leaves a stopped environment alone until the next start.
  fs.mkdirSync(path.dirname(STOPPED_FLAG), { recursive: true });
  fs.writeFileSync(STOPPED_FLAG, new Date().toISOString());
  syncConsoleTesters();
  closeTunnel();
  for (const name of ["simulator", "console", "web", "functions"]) stopProcess(name);
  freePort(WEB_PORT);
  freePort(CONSOLE_PORT);
  say("Stopping the test stack (data is kept)");
  supabase(["stop"], { check: false });
};

switch (command) {
  case "start":
    await start();
    break;
  case "testers": {
    requireDocker();
    syncConsoleTesters();
    const testers = readTesters();
    writeWorkdir(testers);
    const st = status();
    if (!st) die("The test environment is not running. Start it first: npm run test-env -- start");
    say("Tester accounts");
    await bootstrapTesters(st, testers);
    console.log("\nNew login codes take effect after a restart: npm run test-env -- start");
    break;
  }
  case "status":
    await statusCmd();
    break;
  case "app-keys": {
    // The public (anon) key the Android test apps need; it is safe to put in an app.
    const st = status();
    if (!st) die("The test environment is not running. Start it first: npm run test-env -- start");
    if (!isPublic) die("There is no public address yet, so phones could not reach the API. Set up Tailscale (README step 1), start again, then run app-keys.");
    console.log(`Run these once in apps/mobile and again in apps/rider (after eas init):\n
  eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_URL --value ${API_URL} --visibility plaintext --force
  eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value ${st.ANON_KEY} --visibility plaintext --force
  eas build --profile test --platform android\n
The apps will reach the test API at ${API_URL}. If this address ever changes (renamed computer
or tailnet), run these again and rebuild the apps.`);
    break;
  }
  case "app-env": {
    // For running the apps on this computer (Android emulator, npx expo run:android) against the
    // test environment: the same public settings the test builds get. The files are git-ignored.
    const st = status();
    if (!st) die("The test environment is not running. Start it first: npm run test-env -- start");
    if (!isPublic) die("There is no public address yet. Set up Tailscale (README step 1), start again, then run app-env.");
    const body = [
      "# Written by npm run test-env -- app-env: the apps talk to your test environment. Not committed.",
      `EXPO_PUBLIC_SUPABASE_URL=${API_URL}`,
      `EXPO_PUBLIC_SUPABASE_ANON_KEY=${st.ANON_KEY}`,
      "EXPO_PUBLIC_MAPS_PROVIDER=osm",
      "EXPO_PUBLIC_ONLINE_PAYMENTS=off",
      "",
    ].join("\n");
    for (const app of ["apps/mobile", "apps/rider"]) fs.writeFileSync(path.join(ROOT, app, ".env"), body);
    console.log(`Wrote apps/mobile/.env and apps/rider/.env (API ${API_URL}).
Run an app in the Android emulator: cd apps/mobile (or apps/rider), then npx expo run:android
(README "Try the apps on this computer").`);
    break;
  }
  case "prepare":
    // Writes the generated project folder only (for checking the generated config).
    writeWorkdir(readTesters());
    console.log(`Wrote ${WORK}`);
    break;
  case "backup":
    backup();
    break;
  case "restore":
    await restore(flags[0]);
    break;
  case "watch":
    await watch();
    break;
  case "publish-app":
    await publishApp(flags[0], flags[1]);
    break;
  case "photos": {
    if (!status()) die("The test environment is not running. Start it first: npm run test-env -- start");
    console.log(`${await syncCatalogPhotos()} product photo(s) added.`);
    break;
  }
  case "own-photos":
    await ownPhotos(flags.find((f) => !f.startsWith("--")), flags.includes("--replace"));
    break;
  case "reset":
    await reset();
    break;
  case "stop":
    stop();
    break;
  default:
    die(`Unknown command "${command}". Use start, testers, status, app-keys, app-env, backup, restore, watch, publish-app, photos, own-photos, reset or stop.`);
}
