// The website and the Business Console of one system: production builds of the system's own code,
// pointing at that system's API, each in the system's own build folder (NEXT_DIST_DIR), started
// with Next.js on the system's ports. With a console extension (extension.mjs) the Console is built
// with it ("inline"), or the extension gets a Console of its own beside it ("separate": its own
// build folder, served on this computer only). Also the Android apps' settings (EAS) and the
// /download page.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { ApkError, apkVersion, check16k, check16kText, fileSource } from "./apk.mjs";
import { EXTENSION_DIST_DIR, EXTENSION_PROCESS, abandonExtension, extensionConsoleLog, extensionLabel, readRecord } from "./extension.mjs";
import { shown, turnstileKeys } from "./profile.mjs";
import { fail, freePort, green, has, hideSecrets, run, runStatus, say, startProcess, stopProcess } from "./procs.mjs";
import { mapStyleAppEnv, mapStyleUrl, mapTilesInternalUrl } from "./maptiles.mjs";
import { isPublic } from "./tunnel.mjs";

/** What the website and console are built and started with. */
export const appEnv = (sys, st) => {
  const { profile, settings: S, features: f } = sys;
  const urls = sys.urls();
  return {
    NEXT_PUBLIC_SUPABASE_URL: urls.api,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: st.ANON_KEY,
    NEXT_PUBLIC_SITE_URL: urls.web,
    NEXT_PUBLIC_PAYMENT_PROVIDER: "razorpay",
    NEXT_PUBLIC_MAPS_PROVIDER: f.olaMaps ? "ola" : "osm",
    NEXT_PUBLIC_OLA_MAPS_API_KEY: S.OLA_MAPS_API_KEY ?? "",
    // Our own map (maptiles.mjs, livemap), once on and prepared: the style's address for the maps, and
    // where the website's server passes /map-tiles/... (this computer). Empty: OpenFreeMap as before.
    NEXT_PUBLIC_MAP_STYLE_URL: mapStyleUrl(sys) ?? "",
    RATION_MAP_TILES_URL: mapTilesInternalUrl(sys) ?? "",
    // "Are you human?" before a login code (Cloudflare Turnstile): the public site key, empty when off.
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: turnstileKeys(S)?.site ?? "",
    // The test system only: its test sets' fake numbers (5-series) can log in.
    NEXT_PUBLIC_TEST_NUMBERS: profile.testNumbers ? "on" : "off",
    NEXT_DIST_DIR: profile.distDir,
    // The website's /download page serves the APKs from here, under the system's own names (publish-app puts them there).
    RATION_APPS_DIR: profile.dirs.apps,
    RATION_APP_CUSTOMER_FILE: profile.appFiles.customer,
    RATION_APP_DELIVERY_FILE: profile.appFiles.delivery,
    // Android app links (/.well-known/assetlinks.json, read when the website runs): the customer
    // app's package and its signing certificate's SHA-256 fingerprint (Play Console > App integrity,
    // or eas credentials). Empty fingerprint: no app links yet, the website serves an empty list.
    RATION_ANDROID_APP_ID: S.ANDROID_APP_ID || "com.zrainbowpride.ration",
    RATION_ANDROID_CERT_SHA256: S.ANDROID_CERT_SHA256 ?? "",
    NEXT_TELEMETRY_DISABLED: "1",
  };
};

/**
 * The Next.js apps a system runs: the website and its Console (built with the console extension when
 * it is "inline"), and the extension's own Console when it is "separate" (`ext`: extension.mjs).
 */
export const appTargets = (profile, ext = null) => {
  const extension = ext && { folder: ext.folder, api: ext.api, version: ext.version ?? null };
  const targets = [
    { key: "web", name: "web", workspace: "@ration/web", dir: path.join("apps", "web"), port: profile.ports.web, ready: "/terms", label: "website", distDir: profile.distDir },
    { key: "console", name: "console", workspace: "@ration/admin", dir: path.join("apps", "admin"), port: profile.ports.console, ready: "/login", label: profile.labels.console, distDir: profile.distDir, extension: ext?.mode === "inline" ? extension : null },
  ];
  if (ext?.mode === "separate") {
    // The same Console with the extension, in a build folder of its own, on this computer only; its
    // log stays with the part.
    targets.push({ key: EXTENSION_PROCESS, name: EXTENSION_PROCESS, workspace: "@ration/admin", dir: path.join("apps", "admin"), port: ext.port, host: ext.host, ready: "/login", label: extensionLabel(ext), window: ext.title, log: extensionConsoleLog(profile, ext), distDir: EXTENSION_DIST_DIR, extension, separate: true });
  }
  return targets;
};

/**
 * What one app is built and started with: the system's settings (the same public addresses for every
 * Console, so what one saves, such as a photo's link, works for everyone), its build folder, and the
 * extension when it carries one. Never from this computer's own environment: only a build asked for
 * one carries an extension.
 */
export const targetEnv = (sys, st, t) => ({
  ...appEnv(sys, st),
  NEXT_DIST_DIR: t.distDir,
  CONSOLE_EXTENSION: t.extension?.folder ?? "",
  CONSOLE_EXTENSION_API: t.extension?.api ?? "",
  CONSOLE_STANDALONE: "",
  // A Console of its own beside the system's on this computer keeps its own sign-in (browsers share cookies across ports).
  NEXT_PUBLIC_AUTH_COOKIE: t.separate ? `sb-${sys.profile.project}-${t.key}-auth-token` : "",
});

/**
 * What a build depends on: the code's commit, everything baked into the pages and the extension it
 * carries (never stored in plain text). Without an extension it is what it always was.
 */
export const fingerprint = (head, env, version = null) =>
  crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        head,
        env: Object.fromEntries(Object.entries(env).filter(([k, v]) => k.startsWith("NEXT_PUBLIC_") || k === "NEXT_DIST_DIR" || (k.startsWith("CONSOLE_EXTENSION") && v)).sort()),
        ...(version ? { extension: version } : {}),
      }),
    )
    .digest("hex")
    .slice(0, 16);

const targetPrint = (sys, st, t, head) => fingerprint(head, targetEnv(sys, st, t), t.extension?.version);

/** "a", "a and b", "a, b and c". */
const andList = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** The names of the apps a system starts, for messages. */
export const appLabels = (sys) => andList(appTargets(sys.profile, sys.extension).map((t) => t.label));

/**
 * Next.js checks a build against the type files every build folder of the app holds (tsconfig names
 * them all). Once the code changed, another build's no longer match it (a page that was removed) and
 * the build fails, so before a build they go from the app's other build folders. They are only used
 * for type checks: the other builds run as before, and Next.js writes them again with its next build.
 */
export const clearOtherTypes = (profile, t) => {
  for (const distDir of new Set([".next", profile.distDir, EXTENSION_DIST_DIR])) {
    if (distDir === t.distDir) continue;
    for (const types of [["types"], ["dev", "types"]]) fs.rmSync(path.join(profile.root, t.dir, distDir, ...types), { recursive: true, force: true });
  }
};

export const readBuilt = (profile) => {
  try {
    return JSON.parse(fs.readFileSync(profile.files.built, "utf8"));
  } catch {
    return {};
  }
};

export const codeHead = (profile) => run("git", ["rev-parse", "HEAD"], { quiet: true, check: false, cwd: profile.root }).trim();

/** The id Next.js gives a finished build (BUILD_ID in its build folder), or null. */
const buildId = (profile, t) => {
  try {
    return fs.readFileSync(path.join(profile.root, t.dir, t.distDir, "BUILD_ID"), "utf8").trim() || null;
  } catch {
    return null;
  }
};

/**
 * The apps whose build is missing or out of date: another commit, address, key, setting or
 * extension, or a build folder that something else built into since (its BUILD_ID changed).
 */
export const staleTargets = (sys, st, force = false) => {
  const { profile } = sys;
  const built = readBuilt(profile);
  const head = codeHead(profile);
  return appTargets(profile, sys.extension).filter(
    (t) => force || built[t.key] !== targetPrint(sys, st, t, head) || !fs.existsSync(path.join(profile.root, t.dir, t.distDir)) || (built.ids?.[t.key] ?? null) !== buildId(profile, t),
  );
};

/** The build folder of one of the apps. */
const buildDir = (profile, t) => path.join(profile.root, t.dir, t.distDir);

// ---------------------------------------------------------------------------
// release build (R69): the previous website build's script files stay one release
// ---------------------------------------------------------------------------
// Cloudflare keeps catalogue pages up to about 6 minutes (lib/described.ts), and a build empties
// the build folder, so a page saved before a release would ask for script files that are gone. The
// previous build's own files under static/ (their names carry a content hash, so they never clash)
// are put aside before the build and put back beside the new ones after it; only one release back,
// so the folder does not grow.

/** The list of the files a build made itself, kept in its build folder. */
const OWN_STATIC = "static-own.json";
const staticFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(dir, f)).isFile()) : []);
const asideDir = (profile, t) => path.join(profile.root, t.dir, `${t.distDir}-previous-static`);

/** Before a website build: its current build's own static files go aside (unless a failed build left them there). */
export const keepPreviousScripts = (profile, t) => {
  if (t.key !== "web") return;
  const aside = asideDir(profile, t);
  if (fs.existsSync(aside)) return; // a build that failed left the last good build's files there
  const dir = path.join(buildDir(profile, t), "static");
  let own;
  try {
    own = JSON.parse(fs.readFileSync(path.join(buildDir(profile, t), OWN_STATIC), "utf8"));
  } catch {
    own = staticFiles(dir);
  }
  for (const f of own) {
    const from = path.join(dir, f);
    if (!fs.existsSync(from)) continue;
    fs.mkdirSync(path.dirname(path.join(aside, f)), { recursive: true });
    fs.copyFileSync(from, path.join(aside, f));
  }
};

/** After a website build: it records its own files, and the previous build's come back beside them. */
export const restorePreviousScripts = (profile, t) => {
  if (t.key !== "web") return;
  const dir = path.join(buildDir(profile, t), "static");
  fs.writeFileSync(path.join(buildDir(profile, t), OWN_STATIC), JSON.stringify(staticFiles(dir)));
  const aside = asideDir(profile, t);
  for (const f of staticFiles(aside)) {
    const to = path.join(dir, f);
    if (fs.existsSync(to)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(aside, f), to);
  }
  fs.rmSync(aside, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
};

/**
 * The build folders on this computer that hold a console extension's code: its own Console's
 * (separate) and the system's Console when it was built with one (inline). Taking the extension
 * out removes them (removeExtensionBuilds), or builds them again without it (refresh-extension).
 */
export const extensionBuilds = (profile) => {
  const built = readBuilt(profile);
  const keys = new Set(Object.keys(built.extensions ?? {}));
  // A Console built with an extension inline before the build record said so (the record of the last start does).
  if (readRecord(profile)?.mode === "inline") keys.add("console");
  const targets = appTargets(profile, { mode: "separate", folder: "-", api: "-", port: 0, title: "-", log: path.join(profile.dirs.logs, "-") });
  const dirs = [...keys].map((k) => targets.find((t) => t.key === k)).filter(Boolean).map((t) => buildDir(profile, t));
  const separate = buildDir(profile, targets.find((t) => t.separate));
  return [...new Set([...dirs, separate])].filter((d) => fs.existsSync(d));
};

/** Removes every build that holds a console extension's code, and its entries in the build record. Returns the folders removed. */
export const removeExtensionBuilds = (profile) => {
  const dirs = extensionBuilds(profile);
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  const built = readBuilt(profile);
  const keys = new Set([EXTENSION_PROCESS, ...Object.keys(built.extensions ?? {}), ...(readRecord(profile)?.mode === "inline" ? ["console"] : [])]);
  let changed = false;
  for (const k of keys) {
    if (k in built || built.ids?.[k] !== undefined) changed = true;
    delete built[k];
    if (built.ids) delete built.ids[k];
  }
  if (built.extensions) {
    delete built.extensions;
    changed = true;
  }
  if (changed && fs.existsSync(profile.files.built)) fs.writeFileSync(profile.files.built, JSON.stringify(built, null, 2));
  return dirs;
};

/**
 * Builds what is stale (only the apps named in `only`, when given). The running apps being built
 * again are stopped first (a build replaces their files): all of them, or with `only` just those.
 * A Console that does not build with the console extension never stops the system: the extension
 * is given up for this start (an inline Console is built again without it). Returns the keys built.
 */
export const buildApps = (sys, st, force = false, only = null) => {
  const { profile } = sys;
  const built = readBuilt(profile);
  const save = () => {
    fs.mkdirSync(path.dirname(profile.files.built), { recursive: true });
    fs.writeFileSync(profile.files.built, JSON.stringify(built, null, 2));
  };
  // The own Console of a console extension that is no longer used is no longer recorded, and its
  // build (which holds the extension's code) goes.
  if (sys.extension?.mode !== "separate") {
    if (EXTENSION_PROCESS in built || built.extensions?.[EXTENSION_PROCESS]) {
      delete built[EXTENSION_PROCESS];
      if (built.ids) delete built.ids[EXTENSION_PROCESS];
      if (built.extensions) delete built.extensions[EXTENSION_PROCESS];
      save();
    }
    fs.rmSync(path.join(profile.root, "apps", "admin", EXTENSION_DIST_DIR), { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
  const stale = staleTargets(sys, st, force).filter((t) => !only || only.includes(t.key));
  if (!stale.length) return [];
  if (only) for (const t of stale) stopTarget(profile, t);
  else stopApps(sys);
  say(`Building the ${andList(stale.map((t) => t.label))} for ${profile.title} (a few minutes)`);
  const env = appEnv(sys, st);
  const head = codeHead(profile);
  const done = [];
  // Next.js 16.4 stops a build that runs in a window someone can type in to ask about upgrading it,
  // and answering ends the build early with no build made yet "succeeded" (the test system's Business
  // Console could not start, 25 Nov 2026). So a build never gets the keyboard, and a build that left
  // no build behind is a failed build.
  const build = (target) => {
    run("npm", ["run", "build", "-w", target.workspace], { cwd: profile.root, env: targetEnv(sys, st, target), noInput: true });
    if (!buildId(profile, target)) throw new Error(`npm run build -w ${target.workspace} ended without a build in ${path.join(target.dir, target.distDir)} (no BUILD_ID)`);
  };
  for (const t of stale) {
    clearOtherTypes(profile, t);
    keepPreviousScripts(profile, t);
    let made = t;
    try {
      build(t);
    } catch (e) {
      if (!t.extension) throw e;
      // Not recorded: the next start tries again.
      delete built[t.key];
      save();
      abandonExtension(sys, `${t.label} could not be built with the console extension (see above)`);
      if (t.separate) continue;
      made = { ...t, extension: null };
      say(`Building the ${t.label} again, without the console extension`);
      build(made);
    }
    restorePreviousScripts(profile, made);
    built[t.key] = targetPrint(sys, st, made, head); // a later start rebuilds only what did not finish
    built.ids = { ...built.ids, [t.key]: buildId(profile, t) };
    // Which builds hold an extension's code (so taking it out finds them).
    const extensions = { ...built.extensions };
    if (made.extension) extensions[t.key] = made.extension.folder;
    else delete extensions[t.key];
    if (Object.keys(extensions).length) built.extensions = extensions;
    else delete built.extensions;
    save();
    done.push(t.key);
  }
  // The commit of the last complete build (update uses it to tell whether anything is left to do),
  // and the public address it is built for (the scheduled check rebuilds when the address changed).
  if (!only) {
    built.head = head;
    built.urls = { web: env.NEXT_PUBLIC_SITE_URL, api: env.NEXT_PUBLIC_SUPABASE_URL };
    save();
  }
  return done;
};

/** The public address the website and console were last built for ({ web, api }), or null. */
export const builtUrls = (profile) => {
  const u = readBuilt(profile).urls;
  return u?.web && u?.api ? u : null;
};

/**
 * Next.js's own start script for an app, run directly with node (npm and PowerShell can swallow "--" and
 * take -p as their own flag). The app's own node_modules first, then the code folder's: npm keeps a copy
 * inside the app when it cannot share one (seen 26 Nov 2026 after the move to 16.4.6), and Node itself
 * looks there first too.
 */
export const nextBinFor = (profile, dir) => {
  const own = path.join(profile.root, dir, "node_modules", "next", "dist", "bin", "next");
  return fs.existsSync(own) ? own : path.join(profile.root, "node_modules", "next", "dist", "bin", "next");
};

/**
 * runner build (R74): where the website and the system's own Console listen. A profile with
 * localOnlyApps (production) keeps them on 127.0.0.1, as the database's ports are published, so on
 * the server they do not answer plain http to every Tailscale device: its tunnel (cloudflared,
 * Tailscale Serve or Funnel on this computer) reaches them there. A Tailscale container reaches this
 * computer through Docker's bridge instead, so with it they keep every address. Null: every address.
 */
export const appHost = (sys) => (sys.profile.localOnlyApps && sys.tunnel?.kind !== "tailscale-container" ? "127.0.0.1" : null);

/** The arguments of Next.js's start for one app (its own host, a console extension's own Console's, or appHost). */
export const startArgs = (nextBin, t, host = null) => [nextBin, "start", ".", "--port", String(t.port), ...((t.host ?? host) ? ["--hostname", t.host ?? host] : [])];

/** Starts the website and Consoles (only those named in `only`, when given). */
export const startApps = (sys, st, only = null) => {
  const { profile } = sys;
  const host = appHost(sys);
  for (const t of appTargets(profile, sys.extension).filter((x) => !only || only.includes(x.key))) {
    const nextBin = nextBinFor(profile, t.dir);
    // Also clears a server left over from an earlier start that could not be closed.
    freePort(t.port);
    // A console extension's own Console listens on this computer only (--hostname).
    // Started in the app's own folder: Next.js loads next.config.ts's own imports (../../packages/...,
    // ./src/...) from the folder it was started in, not from the config's folder. Started from the code
    // folder, the website could not start (Cannot find module './src/lib/privatePaths', 25 Nov 2026).
    const args = startArgs(nextBin, t, host);
    startProcess(profile, t.name, "node", args, targetEnv(sys, st, t), { log: t.log, label: t.window, cwd: path.join(profile.root, t.dir) });
  }
};

/** Stops one of the apps (its process and its port). */
const stopTarget = (profile, t) => {
  stopProcess(profile, t.name, { log: t.log, label: t.window });
  freePort(t.port);
};

/** Stops the website and Consoles: those of this start, and a console extension's own Console the last start ran. */
export function stopApps(sys) {
  const { profile } = sys;
  const rec = readRecord(profile);
  const targets = [...appTargets(profile, sys.extension ?? null), ...(rec ? appTargets(profile, rec).filter((t) => t.separate) : [])];
  const done = new Set();
  for (const t of targets) {
    const id = `${t.name} ${t.log ?? ""} ${t.port}`;
    if (done.has(id)) continue;
    done.add(id);
    stopTarget(profile, t);
  }
}

// ---------------------------------------------------------------------------
// Android apps
// ---------------------------------------------------------------------------

/** The Android apps' folders in the system's code, as the person finds them (a system with its own code copy has them there). */
const appDirs = (profile) => ["mobile", "rider"].map((app) => shown(profile, path.join(profile.root, "apps", app)));

/**
 * "Are you human?" for the apps, only when it is on: the public site key and the website whose
 * /human-check page the apps' web view opens (the secret key never leaves the server).
 */
export const appCheckEnv = (sys) => {
  const keys = turnstileKeys(sys.settings ?? {});
  return keys ? { EXPO_PUBLIC_TURNSTILE_SITE_KEY: keys.site, EXPO_PUBLIC_SITE_URL: sys.urls().web } : {};
};

/**
 * The website the apps share links to, and its host for the customer app's link filters (website
 * product and order links open in the app): only for a public https address.
 */
export const appLinkEnv = (sys) => {
  const web = sys.urls().web ?? "";
  return /^https:\/\//.test(web) ? { EXPO_PUBLIC_SITE_URL: web, APP_LINK_HOST: new URL(web).host } : {};
};

/**
 * The settings the Android apps are built with, from the system's own files: its public API
 * address, its public app key (.workdir/secrets.json, the key the running system checks), the
 * website and its host for app links, "Are you human?" when on, and the profile's own (production's
 * maps provider and Ola Maps key).
 */
export const appKeyValues = (sys, st) => {
  const { profile } = sys;
  return {
    EXPO_PUBLIC_SUPABASE_URL: sys.urls().api,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: ownAnonKey(profile) ?? st.ANON_KEY,
    ...appLinkEnv(sys),
    ...appCheckEnv(sys),
    // Our own map's style (livemap), once on and prepared, through the public https address.
    ...mapStyleAppEnv(sys),
    ...(profile.eas.buildEnv?.(sys) ?? {}),
  };
};

/** The app key in the system's secrets file (what its API accepts), or null before the first start. */
const ownAnonKey = (profile) => {
  try {
    return JSON.parse(fs.readFileSync(profile.files.secrets, "utf8")).anonKey || null;
  } catch {
    return null;
  }
};

/** Keys: never printed in full, only their first 8 characters. */
export const KEY_NAMES = new Set(["EXPO_PUBLIC_SUPABASE_ANON_KEY", "EXPO_PUBLIC_OLA_MAPS_API_KEY"]);

/** A value as app-keys shows it: a key only by its first 8 characters. */
export const shownValue = (name, value) => (KEY_NAMES.has(name) ? `${String(value).slice(0, 8)}... (only its first 8 characters shown)` : String(value));

/**
 * Why a value cannot be stored for the apps, or null. Only printable ASCII without spaces: a masked
 * copy ("eyJhbGci••••", found 25 Nov 2026), a space or a line break would break every request the
 * apps make. A double quote or % cannot be passed safely on a Windows command line either.
 */
export const badValue = (value) => {
  const s = String(value ?? "");
  if (!s) return "it is empty";
  if (!/^[\x21-\x7e]+$/.test(s)) return "it has characters outside plain printable ASCII (a masked copy such as \"eyJhbGci•••\", a space or a line break)";
  if (/["%]/.test(s)) return "it has a double quote or %, which a Windows command line cannot carry";
  return null;
};

/**
 * Expo's command that stores one setting in an EAS environment (eas env:set, which replaces
 * env:create): it creates the setting or replaces its value, and with --non-interactive it never
 * asks anything (env:create --force still asked before overwriting).
 */
export const easSetArgs = (environment, name, value) => ["env:set", "--environment", environment, "--name", name, "--value", value, "--type", "string", "--visibility", "plaintext", "--non-interactive"];

/** The Android apps' folders in the system's code, as full paths. */
const appFolders = (profile) => ["mobile", "rider"].map((app) => path.join(profile.root, "apps", app));

/** What app-keys stores in Expo and what comes next, never with a key in full. */
export const appKeysText = (sys, st) => {
  const { profile } = sys;
  const values = appKeyValues(sys, st);
  const width = Math.max(...Object.keys(values).map((k) => k.length));
  const [mobile, rider] = appDirs(profile);
  return `In Expo's "${profile.eas.environment}" environment of both apps (${mobile} and ${rider}):\n
${Object.entries(values)
  .map(([k, v]) => `  ${k.padEnd(width)}  ${shownValue(k, v)}`)
  .join("\n")}

Build the apps (in each of those folders): eas build --profile ${profile.eas.buildProfile} --platform android

The apps will reach ${profile.title} at ${sys.urls().api}. If this address ever changes (renamed
machine or tailnet), run app-keys again and rebuild the apps.${profile.eas.note ? `\n\n${profile.eas.note(sys)}` : ""}`;
};

/** Runs Expo's command line tool (eas) in a folder; returns spawnSync's result. */
const runEas = (args, cwd) => runStatus("eas", args, { quiet: true, cwd });

/**
 * app-keys: stores the apps' settings in Expo by itself (eas env:set in apps/mobile and apps/rider of
 * the system's code), so nobody copies a key by hand, then shows what it stored. Every value is
 * checked first: nothing is stored when one is wrong. `eas` runs Expo's tool (tests pass a fake).
 */
export const appKeys = (sys, st, { eas = runEas, hasEas = () => has("eas") } = {}) => {
  const { profile } = sys;
  if (!isPublic(sys.urls())) fail(`There is no public address yet, so phones could not reach the API. ${sys.tunnel?.problem?.() ?? ""}\nStart again once that is fixed, then run app-keys.`);
  const values = appKeyValues(sys, st);
  const keys = Object.entries(values).filter(([k]) => KEY_NAMES.has(k)).map(([, v]) => v);
  const wrong = Object.entries(values).map(([k, v]) => [k, badValue(v)]).filter(([, why]) => why);
  if (wrong.length) fail(`Nothing was stored in Expo: ${wrong.map(([k, why]) => `${k} (${why})`).join("; ")}. ${profile.readme} says where each comes from.`);
  if (!hasEas()) fail(`Expo's tool is not installed on this computer. Install it and log in once (PowerShell): npm install -g eas-cli, then eas login. Then run ${profile.cli} app-keys again.`);
  const folders = appFolders(profile);
  const who = eas(["whoami"], folders[0]);
  if (who.status !== 0) fail(`Expo's tool is not logged in on this computer: run eas login, then ${profile.cli} app-keys again. Nothing was stored.`);
  say(`Storing the apps' settings in Expo ("${profile.eas.environment}" environment, logged in as ${(who.stdout ?? "").trim().split(/\r?\n/)[0] || "you"})`);
  for (const folder of folders) {
    console.log(`  ${shown(profile, folder)}`);
    for (const [name, value] of Object.entries(values)) {
      const res = eas(easSetArgs(profile.eas.environment, name, value), folder);
      if (res.status !== 0) {
        // Expo's own words, with every key hidden.
        process.stderr.write(hideSecrets(`${res.stdout ?? ""}${res.stderr ?? ""}${res.error ? res.error.message : ""}`, keys));
        fail(`Expo did not store ${name} for ${shown(profile, folder)} (see above). If it says the command is unknown, update Expo's tool: npm install -g eas-cli. Then run app-keys again.`);
      }
      console.log(`    ${green("✓")} ${name}`);
    }
  }
  console.log(`\n${appKeysText(sys, st)}`);
};

/** apps/mobile/.env and apps/rider/.env (git-ignored) for running the apps on this computer (emulator) against this system. */
export const writeAppEnv = (sys, st) => {
  const { profile } = sys;
  const urls = sys.urls();
  if (!isPublic(urls)) fail(`There is no public address yet. ${sys.tunnel.problem() ?? ""}\nStart again once that is fixed, then run app-env.`);
  const values = { EXPO_PUBLIC_SUPABASE_URL: urls.api, EXPO_PUBLIC_SUPABASE_ANON_KEY: st.ANON_KEY, ...appLinkEnv(sys), ...appCheckEnv(sys), ...mapStyleAppEnv(sys), ...(profile.eas.localEnv?.(sys) ?? {}) };
  const body = [`# Written by ${profile.cli} app-env: the apps talk to ${profile.title}. Not committed.`, ...Object.entries(values).map(([k, v]) => `${k}=${v}`), ""].join("\n");
  for (const app of ["mobile", "rider"]) fs.writeFileSync(path.join(profile.root, "apps", app, ".env"), body);
  const [mobile, rider] = appDirs(profile);
  console.log(`Wrote ${path.join(mobile, ".env")} and ${path.join(rider, ".env")} (API ${urls.api}).
Run an app in the Android emulator: cd ${mobile} (or ${rider}), then npx expo run:android
(${profile.readme}).`);
};

/** The file beside a published APK that says which build it is (the website reads it: lib/apps.ts). */
export const buildInfoFile = (apk) => `${apk}.json`;

/** True when the package is the delivery app's (com.zrainbowpride.ration.delivery, or a system's ".test" copy of it). */
const isDeliveryPackage = (pkg) => /\.delivery(\.|$)/.test(pkg);

/**
 * What publish-app writes beside the APK: the package and version code the apps compare with their
 * own (the "A new version is available" notice), and the APK's size, so a file copied over by hand
 * without publish-app is never taken for the build described here.
 */
export const buildInfo = (apk, which, now = new Date()) => {
  const src = fileSource(apk);
  try {
    const v = apkVersion(src);
    if ((which === "delivery") !== isDeliveryPackage(v.package)) fail(`That APK is ${v.package}, which is the ${isDeliveryPackage(v.package) ? "delivery" : "customer"} app, not the ${which} app. Nothing was published.`);
    return { info: { package: v.package, version_code: v.versionCode, version_name: v.versionName, size: src.size, published_at: now.toISOString() }, pageSize: check16k(src) };
  } catch (e) {
    if (e instanceof ApkError) fail(`${e.message} Nothing was published.`);
    throw e;
  }
};

/** The build info of the APK published now, or null. */
export const readBuildInfo = (apk) => {
  try {
    return JSON.parse(fs.readFileSync(buildInfoFile(apk), "utf8"));
  } catch {
    return null;
  }
};

/**
 * Puts a built Android app on the website's /download page: from the build's download link (EAS
 * prints it at the end of a build) or from a file already on this computer. Its version goes beside
 * it (buildInfo), so the installed apps offer the new one, and it is checked for 16 KB pages.
 */
export const publishApp = async (sys, which, source) => {
  const { profile } = sys;
  const file = profile.appFiles[which];
  if (!file || !source) fail(`Use: ${profile.cli} publish-app ${Object.keys(profile.appFiles).join("|")} <download link or .apk file>`);
  fs.mkdirSync(profile.dirs.apps, { recursive: true });
  const target = path.join(profile.dirs.apps, file);
  const temp = `${target}.part`;
  if (/^https:\/\//.test(source)) {
    say(`Downloading the ${which} app`);
    const res = await fetch(source, { redirect: "follow" });
    if (!res.ok || !res.body) fail(`Could not download it (${res.status}). Use the .apk link from the build page ("Install" / "Download build").`);
    const { Readable } = await import("node:stream");
    const { pipeline } = await import("node:stream/promises");
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(temp));
  } else {
    if (!fs.existsSync(source)) fail(`No file at ${source}`);
    fs.copyFileSync(source, temp);
  }
  // An APK is a zip file: it starts with "PK".
  const head = Buffer.alloc(2);
  const fd = fs.openSync(temp, "r");
  fs.readSync(fd, head, 0, 2, 0);
  fs.closeSync(fd);
  if (head.toString() !== "PK") {
    fs.rmSync(temp, { force: true });
    fail("That is not an .apk file. Use the build's .apk download link, not the build page's address.");
  }
  let read;
  try {
    read = buildInfo(temp, which);
  } catch (e) {
    fs.rmSync(temp, { force: true });
    throw e;
  }
  const { info, pageSize } = read;
  const before = readBuildInfo(target);
  // The APK first, then what describes it: the website only trusts the description while the sizes match.
  fs.rmSync(buildInfoFile(target), { force: true });
  fs.renameSync(temp, target);
  fs.writeFileSync(buildInfoFile(target), `${JSON.stringify(info, null, 2)}\n`);
  console.log(`Published ${file} in ${shown(profile, profile.dirs.apps)} (${(info.size / 1024 / 1024).toFixed(0)} MB): ${info.package}, version code ${info.version_code}${info.version_name ? ` (version ${info.version_name})` : ""}. People download it at ${sys.urls().web}/download`);
  if (before?.version_code && before.version_code > info.version_code) console.log(`Note: the APK it replaced had a higher version code (${before.version_code}). Phones with that one are not offered this one, and Android will not install it over theirs.`);
  else if (before?.version_code === info.version_code) console.log(`Note: the same version code as before (${info.version_code}): installed apps see no new version. Builds count up by themselves (eas.json autoIncrement).`);
  else console.log("Installed apps with an older build now show \"A new version is available\" when they open.");
  if (!pageSize.ok) console.log(`\n${check16kText(file, pageSize)}`);
};
