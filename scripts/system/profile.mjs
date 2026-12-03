// Profiles: every RATION system on this computer (production, and each plug-in part that is a
// system) is described by one profile, and the same runner (scripts/system) starts, stops, backs up
// and restores each of them. This file checks a profile and reads its settings file and its secrets.
//
//   name, title          "production", "RATION production" (window titles "<title> - website";
//                        no system's title may be the start of another's)
//   project              Supabase project id: containers supabase_<service>_<project>, volumes
//   root                 the code that runs (absolute); home: the folder shown in messages
//   main                 the main project folder: its systems.local.json lists the attached parts,
//                        among them a console extension (extension.mjs); null: none is ever used
//   dirs                 absolute folders { work, logs, backups, apps, data } (may be outside root;
//                        data is the system's own data folder, by default the one around work)
//   settings, example    the private settings file and the committed example it starts from
//   ports                { api, db, shadow, inspector, web, console }
//   seeds                seed files (relative to root, or absolute) loaded when the database is created
//   testOtp(sys)         [phone, code] pairs: fixed login codes (Auth never sends an SMS for them);
//                        otpSource names where they come from
//   tunnel(settings)     { kind: "tailscale-container" | "tailscale-host" | "cloudflare" | "none", ... }
//   backupPrefix         backup names: <prefix>-<UTC time>.dump
//   failOnMigrationError stop the start when a migration fails (production) instead of carrying on
//   functionsEnv(settings)   extra variables for the edge functions
//   distDir              Next.js build folder for this system's website and console (.next-<x>; .next
//                        only with ownCode: a system that runs its own copy of the code)
//   appFiles, eas        Android app file names on /download, and the EAS environment and build profile
//   cli, readme          how the person runs it ("npm run prod --") and where its guide is
//   labels               { console: "Console 1" }: how messages name the console
//   guard()              a reason this system must not start now (another system is active), or null
//   hooks                prepare, afterStack, afterApps, started, beforeStop, summary (all optional)
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { fail } from "./procs.mjs";

export const PORT_NAMES = ["api", "db", "shadow", "inspector", "web", "console"];
const DIR_NAMES = ["work", "logs", "backups", "apps"];

// ---------------------------------------------------------------------------
// Settings files: plain KEY=VALUE lines, # comments. Quotes around a value are optional.
// ---------------------------------------------------------------------------
export const parseEnv = (text) => {
  const out = {};
  for (const raw of String(text).replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const key = line.slice(0, line.indexOf("=")).trim();
    let value = line.slice(line.indexOf("=") + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
};

export const readEnvFile = (file) => (fs.existsSync(file) ? parseEnv(fs.readFileSync(file, "utf8")) : {});

/** A 10-digit Indian mobile number (with or without 91, +91 or a leading 0) as "91XXXXXXXXXX", or null. */
export const normalisePhone = (raw) => {
  const digits = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  const phone = digits.length === 10 ? `91${digits}` : digits;
  return /^91[6-9]\d{9}$/.test(phone) ? phone : null;
};

/** "91 98765 43210" */
export const showPhone = (phone) => `${phone.slice(0, 2)} ${phone.slice(2, 7)} ${phone.slice(7)}`;

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

/** True when one window title is the start of the other (taskkill would close both systems' windows). */
export const titlesClash = (a, b) => a.toLowerCase().startsWith(b.toLowerCase()) || b.toLowerCase().startsWith(a.toLowerCase());

/** Checks a profile and fills in what it may leave out. Throws on a mistake in the profile itself. */
export const defineProfile = (spec) => {
  const need = (ok, what) => {
    if (!ok) throw new Error(`Profile ${spec?.name ?? "?"}: ${what}`);
  };
  need(/^[a-z][a-z0-9-]*$/.test(spec?.name ?? ""), "name must be lowercase letters, digits and dashes");
  need(typeof spec.title === "string" && spec.title.trim(), "title is required");
  need(/^[a-z0-9][a-z0-9_-]*$/.test(spec.project ?? "") && spec.project !== "ration", 'project must be a lowercase id, not the developer stack\'s "ration"');
  need(path.isAbsolute(spec.root ?? ""), "root must be an absolute folder");
  need(!spec.main || path.isAbsolute(spec.main), "main must be an absolute folder");
  for (const d of DIR_NAMES) need(path.isAbsolute(spec.dirs?.[d] ?? ""), `dirs.${d} must be an absolute folder`);
  need(spec.dirs.data === undefined || path.isAbsolute(spec.dirs.data), "dirs.data must be an absolute folder");
  need(path.isAbsolute(spec.settings ?? "") && path.isAbsolute(spec.example ?? ""), "settings and example must be absolute file paths");
  for (const p of PORT_NAMES) need(Number.isInteger(spec.ports?.[p]) && spec.ports[p] > 0 && spec.ports[p] < 65536, `ports.${p} must be a port number`);
  need(new Set(PORT_NAMES.map((p) => spec.ports[p])).size === PORT_NAMES.length, "every port must be different");
  need(/^[a-z0-9][a-z0-9-]*$/.test(spec.backupPrefix ?? ""), "backupPrefix must be lowercase letters, digits and dashes");
  need(typeof spec.cli === "string" && spec.cli.trim(), 'cli is required (how the person runs it, e.g. "npm run prod --")');
  const distDir = spec.distDir ?? `.next-${spec.name}`;
  // .next is the developer's build: only a system with its own copy of the code (nobody develops in it) may use it.
  need(/^\.next-[a-z0-9-]+$/.test(distDir) || (distDir === ".next" && spec.ownCode === true), "distDir must be .next-<name> (.next only for a system with its own copy of the code)");
  const tunnel = typeof spec.tunnel === "function" ? spec.tunnel : () => spec.tunnel ?? { kind: "none" };
  const work = path.resolve(spec.dirs.work);
  return {
    seeds: [],
    testOtp: () => [],
    otpSource: "the profile",
    failOnMigrationError: false,
    functionsEnv: () => ({}),
    appFiles: { customer: `ration-${spec.name}.apk`, delivery: `ration-delivery-${spec.name}.apk` },
    eas: { environment: "preview", buildProfile: "preview" },
    readme: "README.md",
    guard: () => null,
    hooks: {},
    home: spec.root,
    ...spec,
    labels: { console: "Business Console", ...spec.labels },
    distDir,
    tunnel,
    root: path.resolve(spec.root),
    main: spec.main ? path.resolve(spec.main) : null,
    dirs: { ...Object.fromEntries(DIR_NAMES.map((d) => [d, path.resolve(spec.dirs[d])])), data: path.resolve(spec.dirs.data ?? path.dirname(work)) },
    ports: { ...spec.ports },
    containers: { db: `supabase_db_${spec.project}`, storage: `supabase_storage_${spec.project}` },
    files: {
      secrets: path.join(work, "secrets.json"),
      stopped: path.join(work, "stopped-on-purpose"),
      built: path.join(work, "built.json"),
      functionsEnv: path.join(work, "functions.env"),
      busy: path.join(work, "busy.json"),
      // What the last start ran of a console extension (extension.mjs).
      extension: path.join(work, "console-extension.json"),
    },
    localApi: `http://127.0.0.1:${spec.ports.api}`,
  };
};

/** A path as the person sees it: relative to the system's home folder when inside it. */
export const shown = (profile, p) => {
  const rel = path.relative(profile.home ?? profile.root, p);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : p;
};

/** The system's private settings, created from the committed example the first time. */
export const loadSettings = (profile) => {
  if (!fs.existsSync(profile.settings)) {
    if (!fs.existsSync(profile.example)) fail(`The settings example ${profile.example} is missing.`);
    fs.mkdirSync(path.dirname(profile.settings), { recursive: true });
    fs.copyFileSync(profile.example, profile.settings);
    console.log(`Created ${shown(profile, profile.settings)} from the example (every setting is explained in it).`);
  }
  return readEnvFile(profile.settings);
};

/** A new API key in the shape the Supabase CLI uses: sb_<kind>_<22 characters>_<8 characters>. */
export const newApiKey = (kind) => `sb_${kind}_${crypto.randomBytes(16).toString("base64url")}_${crypto.randomBytes(6).toString("base64url")}`;

/** A new ES256 signing key (a private JWK) in the shape the Supabase CLI reads from its signing keys file. */
export const newSigningKey = () => {
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const { kty, crv, x, y, d } = privateKey.export({ format: "jwk" });
  return { kty, kid: crypto.randomUUID(), use: "sig", key_ops: ["sign", "verify"], alg: "ES256", ext: true, crv, x, y, d };
};

/** A JWT signed (ES256) with a signing key from newSigningKey. */
export const signJwt = (jwk, claims) => {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const data = `${part({ alg: "ES256", kid: jwk.kid, typ: "JWT" })}.${part(claims)}`;
  const key = crypto.createPrivateKey({ key: jwk, format: "jwk" });
  return `${data}.${crypto.sign("sha256", Buffer.from(data), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
};

// The app keys never expire on their own (1 Jan 2100): installed apps and builds carry them.
const APP_KEY_EXPIRY = 4102444800;
const appKey = (s, role) => signJwt(s.signingKey, { iss: "supabase-demo", role, exp: APP_KEY_EXPIRY });

/**
 * Each secret of a system, and how it is made the first time (in this order: a maker sees the
 * secrets made before it).
 */
const SECRET_MAKERS = {
  // Login tokens the login service accepts besides those signed with signingKey (stack.mjs).
  jwtSecret: () => crypto.randomBytes(48).toString("base64url"),
  smsHookSecret: () => `v1,whsec_${crypto.randomBytes(32).toString("base64")}`,
  // The API keys of this system only. Without them every Supabase CLI uses the same built-in keys.
  publishableKey: () => newApiKey("publishable"),
  secretKey: () => newApiKey("secret"),
  // Signs every login token and the app keys. Without it the Supabase CLI signs with a built-in key
  // whose private half ships with it, so anyone could make tokens.
  signingKey: () => newSigningKey(),
  // The app keys (anon: in the apps, the website and the Consoles; service role: full access).
  anonKey: (s) => appKey(s, "anon"),
  serviceRoleKey: (s) => appKey(s, "service_role"),
};

/**
 * Secrets generated once per system and kept in its work folder, so keys, logins and app builds
 * stay valid across restarts, and one system's keys never work on another. A secret added in a
 * later version is made the first time it is missing; a secret already there never changes.
 */
export const loadSecrets = (profile) => {
  const file = profile.files.secrets;
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const missing = Object.keys(SECRET_MAKERS).filter((k) => !saved[k]);
  if (!missing.length) return saved;
  const s = { ...saved };
  for (const k of missing) s[k] = SECRET_MAKERS[k](s);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Through a temporary file, so the keys are never left half-written.
  const temp = `${file}.new`;
  fs.writeFileSync(temp, JSON.stringify(s, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
  return s;
};

/** The payment gateway the settings choose (as supabase/functions/_shared/gateway.ts): PAYMENT_PROVIDER, else Cashfree when its keys are set, else Razorpay. */
export const gatewayFor = (S) => {
  const cashfree = !!(S.CASHFREE_APP_ID && S.CASHFREE_SECRET_KEY);
  const razorpay = !!(S.RAZORPAY_KEY_ID && S.RAZORPAY_KEY_SECRET);
  const wanted = (S.PAYMENT_PROVIDER ?? "").trim().toLowerCase();
  if (wanted === "razorpay") return razorpay ? "razorpay" : null;
  if (wanted === "cashfree") return cashfree ? "cashfree" : null;
  return cashfree ? "cashfree" : razorpay ? "razorpay" : null;
};

/** Both Cloudflare Turnstile keys, or null: "are you human?" on login-code requests stays off without them. */
export const turnstileKeys = (S) => {
  const site = String(S.TURNSTILE_SITE_KEY ?? "").trim();
  const secret = String(S.TURNSTILE_SECRET_KEY ?? "").trim();
  return site && secret ? { site, secret } : null;
};

/** What the settings switch on: SMS, online payments, AI providers, Ola Maps, the road map, the vision service, the login check. */
export const features = (S) => {
  // AI providers (all optional): the local model through Ollama on this computer, Google Gemini, Claude.
  const ollamaUrl = S.OLLAMA_URL || (S.LOCAL_AI === "on" ? "http://host.docker.internal:11434" : "");
  return {
    // SMS (0111): the key here; the texts, their DLT template IDs and the sender ID are in Console > Settings > SMS messages.
    smsOn: !!S.MSG91_AUTH_KEY,
    // Online payments: Cashfree, with Razorpay as a switchable backup (PAYMENT_PROVIDER). The server
    // tells the website and the apps whether to offer them (payment-options).
    cashfree: !!(S.CASHFREE_APP_ID && S.CASHFREE_SECRET_KEY),
    razorpay: !!(S.RAZORPAY_KEY_ID && S.RAZORPAY_KEY_SECRET),
    paymentProvider: gatewayFor(S),
    onlinePayments: gatewayFor(S) !== null,
    liveKeys: gatewayFor(S) === "cashfree" ? S.CASHFREE_ENV === "production" : /^rzp_live_/.test(S.RAZORPAY_KEY_ID ?? ""),
    ollamaUrl,
    aiProviders: [ollamaUrl && "local model", S.GEMINI_API_KEY && "Gemini", S.ANTHROPIC_API_KEY && "Claude"].filter(Boolean),
    olaMaps: !!S.OLA_MAPS_API_KEY,
    // The road map for the 2-day plan's travel times (osrm.mjs).
    roadMap: String(S.ROAD_MAP ?? "").toLowerCase() === "on",
    // Our own map pictures for the apps, website and Console (maptiles.mjs, livemap).
    mapTiles: String(S.MAP_TILES ?? "").toLowerCase() === "on",
    // Reading photos and Lens product search on this computer (vision.mjs).
    vision: String(S.VISION ?? "").toLowerCase() === "on",
    // "Are you human?" (Cloudflare Turnstile) on login-code requests: only with both keys.
    turnstile: turnstileKeys(S) !== null,
  };
};
