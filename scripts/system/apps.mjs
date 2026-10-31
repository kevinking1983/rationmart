// The website and the Business Console of one system: production builds of the system's own code,
// pointing at that system's API, each in the system's own build folder (NEXT_DIST_DIR), started
// with Next.js on the system's ports. Also the Android apps' settings (EAS) and the /download page.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { shown } from "./profile.mjs";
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
    NEXT_PUBLIC_ONLINE_PAYMENTS: f.onlinePayments ? "on" : "off",
    NEXT_PUBLIC_MAPS_PROVIDER: f.olaMaps ? "ola" : "osm",
    NEXT_PUBLIC_OLA_MAPS_API_KEY: S.OLA_MAPS_API_KEY ?? "",
    NEXT_DIST_DIR: profile.distDir,
    // The website's /download page serves the APKs from here (publish-app puts them there).
    RATION_APPS_DIR: profile.dirs.apps,
    NEXT_TELEMETRY_DISABLED: "1",
  };
};

/** The two Next.js apps every system runs. A later Console variant adds its own entry (own key and dist folder). */
export const appTargets = (profile) => [
  { key: "web", name: "web", workspace: "@ration/web", dir: path.join("apps", "web"), port: profile.ports.web, ready: "/terms", label: "website" },
  { key: "console", name: "console", workspace: "@ration/admin", dir: path.join("apps", "admin"), port: profile.ports.console, ready: "/login", label: profile.labels.console },
];

/** What a build depends on: the code's commit and everything baked into the pages (never stored in plain text). */
export const fingerprint = (head, env) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify({ head, env: Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith("NEXT_PUBLIC_") || k === "NEXT_DIST_DIR").sort()) }))
    .digest("hex")
    .slice(0, 16);

export const readBuilt = (profile) => {
  try {
    return JSON.parse(fs.readFileSync(profile.files.built, "utf8"));
  } catch {
    return {};
  }
};

export const codeHead = (profile) => run("git", ["rev-parse", "HEAD"], { quiet: true, check: false, cwd: profile.root }).trim();

/** The apps whose build is missing or out of date (another commit, address, key or setting). */
export const staleTargets = (sys, st, force = false) => {
  const { profile } = sys;
  const built = readBuilt(profile);
  const fp = fingerprint(codeHead(profile), appEnv(sys, st));
  return appTargets(profile).filter((t) => force || built[t.key] !== fp || !fs.existsSync(path.join(profile.root, t.dir, profile.distDir)));
};

/** Builds what is stale. The running website and console are stopped first (a build replaces their files). */
export const buildApps = (sys, st, force = false) => {
  const { profile } = sys;
  const stale = staleTargets(sys, st, force);
  if (!stale.length) return;
  stopApps(sys);
  say(`Building the ${stale.map((t) => t.label).join(" and ")} for ${profile.title} (a few minutes)`);
  const env = appEnv(sys, st);
  const head = codeHead(profile);
  const built = readBuilt(profile);
  const save = () => {
    fs.mkdirSync(path.dirname(profile.files.built), { recursive: true });
    fs.writeFileSync(profile.files.built, JSON.stringify(built, null, 2));
  };
  for (const t of stale) {
    run("npm", ["run", "build", "-w", t.workspace], { cwd: profile.root, env });
    built[t.key] = fingerprint(head, env); // a later start rebuilds only what did not finish
    save();
  }
  // The commit of the last complete build (update uses it to tell whether anything is left to do),
  // and the public address it is built for (the scheduled check rebuilds when the address changed).
  built.head = head;
  built.urls = { web: env.NEXT_PUBLIC_SITE_URL, api: env.NEXT_PUBLIC_SUPABASE_URL };
  save();
};

/** The public address the website and console were last built for ({ web, api }), or null. */
export const builtUrls = (profile) => {
  const u = readBuilt(profile).urls;
  return u?.web && u?.api ? u : null;
};

export const startApps = (sys, st) => {
  const { profile } = sys;
  // Next.js directly with node: npm and PowerShell can swallow "--" and take -p as their own flag.
  const nextBin = path.join("node_modules", "next", "dist", "bin", "next");
  const env = appEnv(sys, st);
  for (const t of appTargets(profile)) {
    // Also clears a server left over from an earlier start that could not be closed.
    freePort(t.port);
    startProcess(profile, t.name, "node", [nextBin, "start", t.dir, "--port", String(t.port)], env);
  }
};

export function stopApps(sys) {
  for (const t of appTargets(sys.profile)) {
    stopProcess(sys.profile, t.name);
    freePort(t.port);
  }
}

// ---------------------------------------------------------------------------
// Android apps
// ---------------------------------------------------------------------------

/** The Android apps' folders in the system's code, as the person finds them (a system with its own code copy has them there). */
const appDirs = (profile) => ["mobile", "rider"].map((app) => shown(profile, path.join(profile.root, "apps", app)));

/** The EAS commands that point the Android apps at this system (its public API and its public app key). */
export const appKeysText = (sys, st) => {
  const { profile } = sys;
  const urls = sys.urls();
  const values = { EXPO_PUBLIC_SUPABASE_URL: urls.api, EXPO_PUBLIC_SUPABASE_ANON_KEY: st.ANON_KEY, ...(profile.eas.buildEnv?.(sys) ?? {}) };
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
  const values = { EXPO_PUBLIC_SUPABASE_URL: urls.api, EXPO_PUBLIC_SUPABASE_ANON_KEY: st.ANON_KEY, ...(profile.eas.localEnv?.(sys) ?? {}) };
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
