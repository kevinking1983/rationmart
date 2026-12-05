// RATION production: the real business, run on this computer from this folder (the main project,
// branch production), reachable over the internet on the company domain through a Cloudflare Tunnel
// (TUNNEL=cloudflare, filled in by cloudflare-setup). Without TUNNEL it uses its own Tailscale machine
// (a container named ration-prod-tailscale; TS_AUTHKEY in production.env). The same runner as every
// system on this computer (scripts/system), with its own database, keys, ports, logs and backups.
// No seed data; fixed login codes only for the people named in production.env
// until real SMS works. See infra/production/README.md.
//
//   npm run prod -- start             start (or restart) everything; builds the website and Console 1 when needed
//   npm run prod -- start --build     rebuild the website and Console 1 first
//   npm run prod -- stop              stop everything (data is kept)
//   npm run prod -- status            check every service, on this computer and through the internet address
//   npm run prod -- backup            save the database and uploaded photos to infra/production/backups/
//                                     (and a copy to BACKUP_COPY_DIR\production when that is set,
//                                     encrypted when BACKUP_COPY_PASSWORD is set)
//   npm run prod -- restore           list the backups
//   npm run prod -- restore NAME      put a backup back (asks first; saves the current data before)
//   npm run prod -- watch             restart what is down unless stopped on purpose (the scheduled check)
//   npm run prod -- update            take the newest release of the production branch: save the data, update
//                                     the code, install packages, rebuild and restart (if that fails, the
//                                     previous version is brought back while the database still fits it)
//   npm run prod -- owner PHONE       record the company owner (the account with that mobile number; as the
//                                     database owner on this computer, so no Console can change it)
//   npm run prod -- app-keys          store production's settings for the Android apps in Expo (the EAS
//                                     "production" environment of apps/mobile and apps/rider: API address,
//                                     app key, website, maps) and print the build (profile production-apk)
//   npm run prod -- app-env           write apps/mobile/.env and apps/rider/.env for production (emulator)
//   npm run prod -- publish-app customer|delivery URL-or-file   put a built APK (ration.apk or
//                                     ration-delivery.apk) on the website's /download page
//   npm run prod -- refresh-extension after a console extension was attached or taken out: only the
//                                     Consoles that change are built again (production keeps running);
//                                     a part's attach and detach run it themselves
//   npm run prod -- ai-export [--since DATE] [--feature NAME] [--all]
//                                     decided AI suggestions as training candidates for the fine-tuning kit
//                                     (infra/production/ai-export/<date-time>/, git-ignored; by default since
//                                     the last export); RUNBOOK "Improving the AI from real usage"
//   npm run prod -- cloudflare-setup [--domain rationmart.in] [--name NAME] [--replace-dns] [--public-console]
//                                     put production on the company domain through a Cloudflare Tunnel made on this
//                                     computer: one browser login, then the tunnel, the addresses (domain, www, api),
//                                     its config file and production.env; no Zero Trust pages or token. Console 1 stays
//                                     on your private Tailscale network (https://<PC>.<tailnet>.ts.net:9443) unless
//                                     --public-console
//   npm run prod -- preview on|off|status
//                                     before launch: rationmart.in and www show the TEST system's website (or
//                                     "Opening soon" while it is stopped), console. and api. "not available",
//                                     nothing listed by search engines; production meanwhile private on your
//                                     Tailscale network only. off: rationmart.in is production's again (the
//                                     prime to-do before launch). The mode is remembered (scripts/system/preview.mjs)
//   npm run prod -- road-map prepare|refresh|start|stop|status
//                                     the road map for the 2-day plan (OSRM with Hyderabad's roads, in Docker;
//                                     ROAD_MAP=on in production.env): prepare downloads and prepares it once,
//                                     refresh once a month (scripts/system/osrm.mjs)
//   npm run prod -- map-tiles prepare|refresh|start|stop|status
//                                     our own map pictures for the apps, website and Console (the road map's
//                                     OpenStreetMap data cut to Telangana, in Docker; MAP_TILES=on in
//                                     production.env, then start again and app-keys): prepare once, refresh
//                                     monthly with the road map (scripts/system/maptiles.mjs)
//   npm run prod -- vision prepare|start|stop|status|index [--all]
//                                     reading photos and Lens product search on this computer (open-source models
//                                     on the CPU, in Docker; VISION=on in production.env): prepare builds it once
//                                     (and after an update changed it), index fingerprints the catalogue photos
//                                     (again after photos change) (scripts/system/vision.mjs)
//   npm run prod -- ai-export keep [<feature> on|off]
//                                     which AI features keep real usage as training data (the owner's switch)
//   npm run prod -- review-check      before each application (DLT, Cashfree, Play) and after big updates: is
//                                     production ready for a reviewer? ✓ or ✗ per line with what to fix; changes
//                                     nothing (scripts/system/review.mjs)
//   npm run prod -- ai-check          the cloud server's fixed rule: does the owner's laptop's AI (Ollama over
//                                     Tailscale, OLLAMA_URL) answer? While it does not, the customers' AI buttons
//                                     are hidden (a timer runs it every 3 minutes; scripts/system/laptopai.mjs)
//
// Until market launch only one system runs at a time on this computer: change over with
// npm run switch -- <name> (scripts/systems.mjs), which saves and stops the running system first.
// Production has its own ports (API 56321, database 56322, website 3300, Console 1 3400), apart
// from the developer stack (npm run oss:start) and every other system. A console extension
// attached to this folder (systems.local.json) starts and stops with it (scripts/system/extension.mjs).
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { readBuilt, stopApps } from "./system/apps.mjs";
import { backup, backupTime, keptBeforeMigration } from "./system/backup.mjs";
import { cloudflareSetup } from "./system/cloudflare.mjs";
import { modeLine, previewCommand, previewDeps, previewStatus, readPreview } from "./system/preview.mjs";
import { reviewCommand } from "./system/review.mjs";
import { TAILSCALE_IMAGE, tailscaleDns } from "./system/tunnel.mjs";
import { fail, green, has, isMain, main, red, run, runStatus, say, stopProcess, withBusy } from "./system/procs.mjs";
import { defineProfile, loadSettings, normalisePhone } from "./system/profile.mjs";
import { openSystem, runCommand } from "./system/runner.mjs";
import { appliedMigrations, dbRunning, psql } from "./system/stack.mjs";
import { MAIN, guardFor, recordStarted } from "./system/systems.mjs";

/** "919876543210:483920, 9812345678:105277" → [["919876543210", "483920"], ["919812345678", "105277"]]; bad pairs fail. */
export const loginCodes = (text) =>
  String(text ?? "")
    .split(",")
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => {
      const [rawPhone, code] = pair.split(":").map((s) => s.trim());
      const phone = normalisePhone(rawPhone);
      if (!phone || !/^\d{6}$/.test(code ?? "")) fail(`FIXED_LOGIN_CODES in production.env: "${rawPhone}:…" must be a mobile number and a 6-digit code.`);
      return [phone, code];
    });

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.join(ROOT, "infra", "production");
const WORK = path.join(DIR, ".workdir");
const BRANCH = "production";
/** Production's cloudflared metrics port (127.0.0.1 only): its /ready tells the 10-minute check whether it is connected. */
export const PROD_TUNNEL_METRICS_PORT = 3902;

/**
 * Production's tunnel from its settings. While the preview is on (preview.mjs) rationmart.in shows the
 * test shop, so production never takes the domain: it is private, on this PC's Tailscale network only
 * (Serve, never Funnel). Otherwise its own Tailscale machine by default; TUNNEL=cloudflare serves the
 * PROD_*_URL addresses (the company domain) through a Cloudflare Tunnel; TUNNEL=none keeps it on this
 * computer.
 */
export const productionTunnel = (S, { preview = false } = {}) => {
  if (preview) return { kind: "tailscale-private" };
  const kind = (S.TUNNEL || "").toLowerCase();
  if (kind === "none") return { kind: "none" };
  if (kind === "cloudflare")
    return {
      kind,
      config: S.CLOUDFLARE_TUNNEL_CONFIG || null,
      token: S.CLOUDFLARE_TUNNEL_CONFIG ? null : S.CLOUDFLARE_TUNNEL_TOKEN,
      // Console 1 on the private Tailscale network (cloudflare-setup's default), not through the tunnel.
      privateConsole: (S.PROD_CONSOLE_ACCESS || "").toLowerCase() === "tailscale",
      urls: { web: S.PROD_WEB_URL, console: S.PROD_CONSOLE_URL, api: S.PROD_API_URL },
      // cloudflared's readiness for the 10-minute check (R52); the preview's tunnel uses 3901.
      metricsPort: PROD_TUNNEL_METRICS_PORT,
    };
  return { kind: "tailscale-container", hostname: S.TS_HOSTNAME || "ration-prod", image: S.TAILSCALE_IMAGE || TAILSCALE_IMAGE, authKey: S.TS_AUTHKEY || "" };
};

export const production = defineProfile({
  name: MAIN,
  title: "RATION production",
  project: "ration-prod",
  root: ROOT,
  // The parts attached to this folder (systems.local.json), among them a console extension.
  main: ROOT,
  dirs: { work: path.join(DIR, ".workdir"), logs: path.join(DIR, ".logs"), backups: path.join(DIR, "backups"), apps: path.join(DIR, "apps") },
  settings: path.join(DIR, "production.env"),
  example: path.join(DIR, "production.example.env"),
  ports: { api: 56321, db: 56322, shadow: 56320, inspector: 8283, web: 3300, console: 3400 },
  // Order numbers (0090): the secret key must be in production.env; a start without it stops.
  numberKey: "required",
  // No seed data: production starts empty and is filled by the first push (push #0).
  seeds: [],
  // Until real SMS (MSG91) works, fixed login codes for named people only (for example the owner):
  // FIXED_LOGIN_CODES=919876543210:483920 (comma-separated pairs) in production.env.
  testOtp: (sys) => loginCodes(sys.settings.FIXED_LOGIN_CODES),
  // Reviewer logins (0116; Console > Settings > Reviewer logins, off until switched on there): the
  // fixed numbers and codes for the app and payment reviewers work on production.
  // TESTER_CODES=off (build pay): add-person queues no fixed codes here (only the test system takes
  // them up; production's are FIXED_LOGIN_CODES above), so the Console does not promise one.
  functionsEnv: () => ({ REVIEWER_LOGINS: "on", TESTER_CODES: "off" }),
  // The mode is read at every start: a start while the preview is on is private (productionTunnel).
  tunnel: (S) => productionTunnel(S, { preview: readPreview(WORK).on }),
  backupPrefix: "ration-prod",
  // The website and Console 1 on 127.0.0.1 only, unless its own Tailscale container must reach them (R74, apps.mjs appHost).
  localOnlyApps: true,
  // On the Linux cloud server every backup waits for the owner's PC to copy it (backup-pull.mjs); the
  // Console warns when none was copied for days (0115). On the laptop, production's PC is itself.
  pcCopies: () => process.platform === "linux",
  // A failed migration stops the start: production never runs new code on an old database.
  failOnMigrationError: true,
  distDir: ".next-prod",
  appFiles: { customer: "ration.apk", delivery: "ration-delivery.apk" },
  eas: {
    environment: "production",
    // The signed APK for the /download page (publish-app); the Play Store build is profile "play".
    buildProfile: "production-apk",
    // app-keys stores these too (with the API address and app key), from production.env.
    buildEnv: (sys) => ({
      EXPO_PUBLIC_MAPS_PROVIDER: sys.features.olaMaps ? "ola" : "osm",
      ...(sys.features.olaMaps ? { EXPO_PUBLIC_OLA_MAPS_API_KEY: sys.settings.OLA_MAPS_API_KEY } : {}),
    }),
    localEnv: (sys) => ({
      EXPO_PUBLIC_MAPS_PROVIDER: sys.features.olaMaps ? "ola" : "osm",
      ...(sys.features.olaMaps ? { EXPO_PUBLIC_OLA_MAPS_API_KEY: sys.settings.OLA_MAPS_API_KEY } : {}),
    }),
    note: () => "Production's app key comes from infra/production/.workdir/secrets.json: keep that file (and a private copy of it) safe, or every installed app stops working.",
  },
  cli: "npm run prod --",
  readme: "infra/production/README.md",
  labels: { console: "Console 1" },
  // One system at a time: refuse to start while another system is the active one.
  guard: () => guardFor(ROOT, MAIN),
  hooks: {
    started: () => recordStarted(ROOT, MAIN),
  },
});

// ---------------------------------------------------------------------------
// update: the newest release of the production branch
// ---------------------------------------------------------------------------
const git = (args, opts = {}) => run("git", args, { cwd: ROOT, ...opts });
const head = () => git(["rev-parse", "HEAD"], { quiet: true }).trim();

/** The migration versions in a commit of the code (its supabase/migrations files), oldest first; null when git cannot tell. */
export const migrationsIn = (listing) =>
  listing == null
    ? null
    : String(listing)
        .split(/\r?\n/)
        .map((l) => /(?:^|\/)(\d+)_[^/]*\.sql$/.exec(l.trim())?.[1])
        .filter(Boolean)
        .sort();

/** npm's arguments for update's install (R46: `npm ci`, as CI; going back, npm's cache first). */
export const installArgs = ({ offline = false } = {}) => ["ci", ...(offline ? ["--prefer-offline"] : [])];

/** What update does to this computer (tests pass fakes). */
export const updateDeps = (sys) => ({
  branch: () => git(["rev-parse", "--abbrev-ref", "HEAD"], { quiet: true }).trim(),
  dirty: () => git(["status", "--porcelain", "--untracked-files=no"], { quiet: true }).trim(),
  fetch: () => git(["fetch", "origin", BRANCH]),
  head,
  release: () => git(["rev-parse", `origin/${BRANCH}`], { quiet: true }).trim(),
  builtHead: () => readBuilt(production).head,
  movesForward: () => runStatus("git", ["merge-base", "--is-ancestor", "HEAD", `origin/${BRANCH}`], { quiet: true, cwd: ROOT }).status === 0,
  dbRunning: () => dbRunning(production),
  applied: () => appliedMigrations(production),
  migrationsAt: (rev) => {
    const res = runStatus("git", ["ls-tree", "--name-only", rev, "supabase/migrations/"], { quiet: true, cwd: ROOT });
    return res.status === 0 ? migrationsIn(res.stdout) : null;
  },
  backup: (label) => backup(sys, { label }),
  // rvops (R64 review): the backup the start made right before the new migration `version` ran.
  keptBefore: (version) => keptBeforeMigration(production.dirs.backups, production.backupPrefix, version),
  forward: (rev) => git(["merge", "--ff-only", rev]),
  // Back to the commit production ran before: only files of the code (node_modules and data are not in git).
  back: (rev) => git(["reset", "--hard", rev]),
  stopServing: () => {
    stopApps(sys);
    stopProcess(production, "functions");
  },
  // R46: exactly the packages the lock file names, as CI installs them (npm install could pick other
  // versions, and rewrite the lock file so the next update refuses). Going back, npm's own cache
  // first: the previous version's packages were installed before, so a lost connection is not the end.
  install: ({ offline = false } = {}) => run("npm", installArgs({ offline }), { cwd: ROOT }),
  guard: () => production.guard(),
  // A fresh node, so the start runs this commit's scripts too.
  start: () => spawnSync(process.execPath, [path.join(ROOT, "scripts", "prod.mjs"), "start", "--build"], { cwd: ROOT, stdio: "inherit" }).status === 0,
  say,
  log: (line) => console.log(line),
});

/**
 * update: the newest release of the production branch. The data is saved first, while production
 * still serves. When the release brings migrations, the start makes the labelled "before" backup
 * again right before they run (rvops, R64 review: the API, the tunnel and the timed jobs keep
 * writing while the update fetches and installs, so this first backup misses those minutes). If
 * installing or starting the new version fails, the previous version is brought back and started
 * (R55), unless the new version's migrations already changed the database (the previous version
 * cannot run on it): then it says which and where the data from just before them is.
 */
export const runUpdate = async (d) => {
  const branch = d.branch();
  if (branch !== BRANCH) fail(`Production runs the "${BRANCH}" branch, but this folder is on "${branch}". Nothing was changed.`);
  if (d.dirty()) fail("Files of the code were changed in this folder (see git status). Production runs exactly what is released: put them back (git restore .), then update again. Nothing was changed.");
  d.say("Fetching the newest release");
  try {
    d.fetch();
  } catch {
    fail("Could not fetch the release from GitHub (see above): check the internet connection and try again. Nothing was changed.");
  }
  const before = d.head();
  const release = d.release();
  if (release === before && d.builtHead() === before) {
    d.log("Already up to date: production runs the newest release.");
    return;
  }
  // A release only moves forward; commits made here would be lost, so they stop it.
  if (!d.movesForward()) fail(`This folder's ${BRANCH} branch has commits that are not in the release, so it cannot simply move forward. Nothing was changed; ask the developer.`);

  // The new version may change the database: save the data first (when production runs).
  let saved = null;
  let pending = [];
  if (d.dbRunning()) {
    const applied = d.applied();
    const coming = d.migrationsAt(release);
    pending = applied?.length && coming ? coming.filter((v) => !applied.includes(v)) : [];
    d.say(pending.length ? `Saving production's data before the update (new migrations ${pending.join(", ")})` : "Saving production's data before the update");
    saved = await d.backup(null);
  }
  d.say("Updating the code");
  d.forward(release);
  d.log(release === before ? "  (No new release; the last build did not finish, so it is built again.)" : `  ${before.slice(0, 7)} -> ${release.slice(0, 7)}`);

  // Running parts hold files that npm replaces (on Windows a file in use cannot be replaced).
  d.say("Stopping the website, Console 1 and edge functions while packages are installed");
  d.stopServing();
  d.say("Installing packages");
  let failed = null;
  try {
    d.install();
  } catch {
    failed = "Installing the new version's packages failed (see above)";
  }
  if (!failed) {
    const why = d.guard();
    if (why) {
      d.log(`\nUpdated. Production is not the active system now, so it was not started: it starts on the new version when you switch to it.\n(${why})`);
      return;
    }
    d.say("Rebuilding and restarting production on the new version");
    // The start saves the data again right before new migrations run (named before-<first one>).
    if (d.start()) return;
    failed = "The new version did not start (see above)";
  }
  await stepBack(d, { failed, before, release, saved });
};

/** After a failed update: the previous version back and started, when the database still fits it (R55). */
const stepBack = async (d, { failed, before, release, saved }) => {
  const keptIn = saved ? ` The data from before the update is in backup ${saved}.` : "";
  const oldMigrations = d.migrationsAt(before);
  const applied = d.dbRunning() ? d.applied() : null;
  const extra = applied && oldMigrations ? applied.filter((v) => !oldMigrations.includes(v)) : null;
  // rvops (R64 review): once new migrations may have run, the backup to restore is the one the start
  // made right before them (made during this update, so not older than the update's own backup);
  // the update's own backup misses what production wrote while the update fetched and installed.
  const coming = (d.migrationsAt(release) ?? []).filter((v) => !(oldMigrations ?? []).includes(v));
  const startBackup = (version) => {
    const name = version ? d.keptBefore(version) : null;
    return name && (!saved || backupTime(name) >= backupTime(saved)) ? name : null;
  };
  const keptBefore = (version) => {
    const name = startBackup(version);
    return name ? ` The data from just before the new migrations is in backup ${name}.` : keptIn;
  };
  if (extra === null && coming.length)
    fail(`${failed}. Production is stopped on the new version: the database could not be asked whether its new migrations ran, so the previous version was not brought back.${keptBefore(coming[0])} Ask the developer.`);
  if (extra?.length) {
    fail(
      `${failed}. Production is stopped: the new version's migrations ${extra.join(", ")} already changed the database, so the previous version cannot run on it.${keptBefore(extra[0])} ` +
        `Ask the developer: either fix the new version and run update again, or put the previous code back (git reset --hard ${before.slice(0, 7)}, npm ci) and restore that backup (npm run prod -- restore <its name>).`,
    );
  }
  d.say(`${failed}: bringing back the version production ran before (${before.slice(0, 7)})`);
  try {
    d.back(before);
    d.install({ offline: true });
  } catch {
    fail(`${failed}, and bringing back the previous version's code and packages failed too (see above). Production is stopped.${keptIn} Check the internet connection, then: npm run prod -- start --build`);
  }
  if (!d.start()) fail(`${failed}, and the previous version did not start again either (see above). Production is stopped.${keptIn} Ask the developer.`);
  fail(`${failed}. Production runs the previous version (${before.slice(0, 7)}) again; nothing was lost. Run update again once the problem is fixed.`);
};

const update = (sys) => runUpdate(updateDeps(sys));

/** npm run prod -- cloudflare-setup [--domain rationmart.in] [--name NAME] [--replace-dns] */
const setupCloudflare = async (flags) => {
  // It writes production's config file, which the preview has rewritten: one change at a time.
  if (readPreview(production.dirs.work).on)
    fail("The preview is on: rationmart.in shows the test shop through this tunnel. Turn it off first (npm run prod -- preview off), run cloudflare-setup, then preview on again if you still want it. Nothing was changed.");
  loadSettings(production); // makes production.env from the example the first time
  const res = await cloudflareSetup({
    profile: production,
    flags,
    deps: {
      exec: (args, { interactive = false } = {}) =>
        interactive ? spawnSync("cloudflared", args, { stdio: "inherit", shell: process.platform === "win32" }) : runStatus("cloudflared", args, { quiet: true }),
      say,
      fail,
      has,
      tailscaleDns,
    },
  });
  console.log(`
The tunnel ${res.name} is ready, and production.env now uses it:
${res.routes.map((r) => `  https://${r.host.padEnd(28)} -> ${r.part} (port ${r.port})`).join("\n")}
${res.publicConsole ? "" : `  Console 1, private: ${res.consoleUrl}  (only devices on your Tailscale network)
  If an earlier setup made console.${res.domain}: delete that record in dash.cloudflare.com > ${res.domain} > DNS > Records.
`}
Next:
  1. Start production: npm run prod -- start  (the addresses work once it is running)
  2. A few clicks in dash.cloudflare.com > ${res.domain} (free, no card): the www redirect, the padlock,
     the login-code rate limit and the photo cache. infra/production/README.md, "Cloudflare settings".
  3. Build the production apps only now: they remember https://api.${res.domain}.`);
};

const USAGE = `Use: npm run prod -- <command>
  start [--build]   stop   status   backup   restore [name]   watch   update
  owner <phone>
  app-keys   app-env   publish-app customer|delivery <link or .apk file>   refresh-extension
  ai-export [--since <date>] [--feature <name>] [--all] | keep [<feature> on|off]   ai-check   review-check
  preview on | off | status
  road-map prepare | refresh | start | stop | status
  map-tiles prepare | refresh | start | stop | status
  vision prepare | start | stop | status | index [--all]
  cloudflare-setup [--domain rationmart.in] [--name <tunnel>] [--replace-dns] [--public-console]
See the list at the top of scripts/prod.mjs and infra/production/README.md.`;

if (isMain(import.meta.url)) {
  await main(async () => {
    const [command, ...flags] = process.argv.slice(2);
    if (!command) return console.log(USAGE);
    if (!["start", "stop", "status", "backup", "restore", "watch", "update", "owner", "app-keys", "app-env", "publish-app", "refresh-extension", "ai-export", "road-map", "map-tiles", "vision", "cloudflare-setup", "preview", "ai-check", "review-check"].includes(command))
      fail(`Unknown command "${command}".\n${USAGE}`);
    if (command === "cloudflare-setup") return setupCloudflare(flags);
    // The preview switch needs no Docker: it rewrites the tunnel's config and runs the gate and the tunnel.
    if (command === "preview") {
      loadSettings(production);
      const deps = previewDeps(production, ROOT);
      return flags[0] === "on" || flags[0] === "off" ? withBusy(production.files.busy, `preview ${flags[0]}`, () => previewCommand(deps, flags), { who: production.title }) : previewCommand(deps, flags);
    }
    const sys = openSystem(production);
    if (command === "review-check") return reviewCommand(sys, { psqlFn: psql, readPreview, green, red, fail });
    if (command === "status") {
      console.log(modeLine(production.dirs.work));
      await runCommand(sys, command, flags);
      await previewStatus(previewDeps(production, ROOT));
      return;
    }
    // Everything but update is the shared runner's (owner too: every system has it).
    if (await runCommand(sys, command, flags)) return;
    // The whole update holds production's busy mark; its own start --build carries it on.
    if (command === "update") return withBusy(production.files.busy, "update", () => update(sys), { who: production.title });
  });
}
