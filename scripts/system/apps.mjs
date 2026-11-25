// The website and the Business Console of one system: production builds of the system's own code,
// pointing at that system's API, each in the system's own build folder (NEXT_DIST_DIR), started
// with Next.js on the system's ports. With a console extension (extension.mjs) the Console is built
// with it ("inline"), or the extension gets a Console of its own beside it ("separate": its own
// build folder, served on this computer only). Also the Android apps' settings (EAS) and the
// /download page.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { EXTENSION_DIST_DIR, EXTENSION_PROCESS, abandonExtension, extensionConsoleLog, extensionLabel, readRecord } from "./extension.mjs";
import { shown, turnstileKeys } from "./profile.mjs";
import { fail, freePort, run, say, startProcess, stopProcess } from "./procs.mjs";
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

/** Starts the website and Consoles (only those named in `only`, when given). */
export const startApps = (sys, st, only = null) => {
  const { profile } = sys;
  // Next.js directly with node: npm and PowerShell can swallow "--" and take -p as their own flag.
  const nextBin = path.join(profile.root, "node_modules", "next", "dist", "bin", "next");
  for (const t of appTargets(profile, sys.extension).filter((x) => !only || only.includes(x.key))) {
    // Also clears a server left over from an earlier start that could not be closed.
    freePort(t.port);
    // A console extension's own Console listens on this computer only (--hostname).
    // Started in the app's own folder: Next.js loads next.config.ts's own imports (../../packages/...,
    // ./src/...) from the folder it was started in, not from the config's folder. Started from the code
    // folder, the website could not start (Cannot find module './src/lib/privatePaths', 25 Nov 2026).
    const args = [nextBin, "start", ".", "--port", String(t.port), ...(t.host ? ["--hostname", t.host] : [])];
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

/** The EAS commands that point the Android apps at this system (its public API and its public app key). */
export const appKeysText = (sys, st) => {
  const { profile } = sys;
  const urls = sys.urls();
  const values = { EXPO_PUBLIC_SUPABASE_URL: urls.api, EXPO_PUBLIC_SUPABASE_ANON_KEY: st.ANON_KEY, ...appLinkEnv(sys), ...appCheckEnv(sys), ...(profile.eas.buildEnv?.(sys) ?? {}) };
  const lines = Object.entries(values).map(([k, v]) => `  eas env:create --environment ${profile.eas.environment} --name ${k} --value ${v} --visibility plaintext --force`);
  const [mobile, rider] = appDirs(profile);
  return `Run these once in ${mobile} and again in ${rider} (after eas init):\n
${lines.join("\n")}
  eas build --profile ${profile.eas.buildProfile} --platform android\n
The apps will reach ${profile.title} at ${urls.api}. If this address ever changes (renamed
machine or tailnet), run these again and rebuild the apps.${profile.eas.note ? `\n\n${profile.eas.note(sys)}` : ""}`;
};

export const appKeys = (sys, st) => {
  if (!isPublic(sys.urls())) fail(`There is no public address yet, so phones could not reach the API. ${sys.tunnel.problem() ?? ""}\nStart again once that is fixed, then run app-keys.`);
  console.log(appKeysText(sys, st));
};

/** apps/mobile/.env and apps/rider/.env (git-ignored) for running the apps on this computer (emulator) against this system. */
export const writeAppEnv = (sys, st) => {
  const { profile } = sys;
  const urls = sys.urls();
  if (!isPublic(urls)) fail(`There is no public address yet. ${sys.tunnel.problem() ?? ""}\nStart again once that is fixed, then run app-env.`);
  const values = { EXPO_PUBLIC_SUPABASE_URL: urls.api, EXPO_PUBLIC_SUPABASE_ANON_KEY: st.ANON_KEY, ...appLinkEnv(sys), ...appCheckEnv(sys), ...(profile.eas.localEnv?.(sys) ?? {}) };
  const body = [`# Written by ${profile.cli} app-env: the apps talk to ${profile.title}. Not committed.`, ...Object.entries(values).map(([k, v]) => `${k}=${v}`), ""].join("\n");
  for (const app of ["mobile", "rider"]) fs.writeFileSync(path.join(profile.root, "apps", app, ".env"), body);
  const [mobile, rider] = appDirs(profile);
  console.log(`Wrote ${path.join(mobile, ".env")} and ${path.join(rider, ".env")} (API ${urls.api}).
Run an app in the Android emulator: cd ${mobile} (or ${rider}), then npx expo run:android
(${profile.readme}).`);
};

/**
 * Puts a built Android app on the website's /download page: from the build's download link (EAS
 * prints it at the end of a build) or from a file already on this computer.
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
  fs.renameSync(temp, target);
  console.log(`Published ${file} in ${shown(profile, profile.dirs.apps)} (${(fs.statSync(target).size / 1024 / 1024).toFixed(0)} MB). People download it at ${sys.urls().web}/download`);
};
