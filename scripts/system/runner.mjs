// The generic runner: one system (a profile from profile.mjs) with its settings, tunnel and
// commands. scripts/prod.mjs (production) and a part's own run script use it:
//
//   const sys = openSystem(profile);
//   await runCommand(sys, "start", ["--build"]);   // false when the command is not a generic one
//
// Generic commands: start [--build], stop, status, backup, restore [name], watch, owner <phone>, app-keys, app-env,
// publish-app customer|delivery <link or file>, refresh-extension, ai-export [--since DATE] [--feature X]
// [--all] | keep [<feature> on|off] (aiexport.mjs), road-map prepare | refresh | start | stop | status (osrm.mjs),
// map-tiles prepare | refresh | start | stop | status (maptiles.mjs: our own map pictures, livemap),
// vision prepare | start | stop | status | index [--all] (vision.mjs), ai-check (laptopai.mjs: whether the
// owner's laptop's AI answers, for the cloud server's fixed rule that hides the customers' AI buttons).
//
// A console extension attached to the main project (extension.mjs) runs with every system:
//   start   ... the database is up (its service stopped first when the database restarts) ->
//           edge functions -> the extension asked how this system's Console is built with it ->
//           builds (with it inline, or its own Console separately) -> its service starts ->
//           the website and Consoles start (its own on this computer only) -> tunnel -> ready
//   stop    the Consoles and website -> edge functions, tunnel -> its service -> the database
//   refresh-extension   after the extension was attached or taken out, without restarting the
//           system: running, only the Consoles that change are built again and restarted (with
//           it, or without it), and its service starts; stopped, the builds that hold the code of
//           an extension no longer attached are removed (the next start builds what is needed)
import fs from "node:fs";
import path from "node:path";

import { appKeys, appLabels, buildApps, extensionBuilds, publishApp, removeExtensionBuilds, startApps, stopApps, writeAppEnv } from "./apps.mjs";
import { aiExportCommand } from "./aiexport.mjs";
import { backup, restore, watch } from "./backup.mjs";
import { aiCheckCommand } from "./laptopai.mjs";
import {
  EXTENSION_PROCESS,
  clearRecord,
  extensionLabel,
  extensionStatus,
  extensionSummary,
  findExtension,
  prepareExtension,
  readRecord,
  startExtensionService,
  stopExtensionServices,
  waitForExtensionConsole,
  openPrivateExtension,
  closePrivateExtension,
} from "./extension.mjs";
import { check, dockerUp, ensureDocker, fail, isWindows, logFile, say, startProcess, stopProcess, waitFor, windowTitle, withBusy } from "./procs.mjs";
import { roadMapCommand, roadMapSettings, startRoadMap, stopRoadMap } from "./osrm.mjs";
import { STYLE_ID, mapTilesCommand, mapTilesSettings, startMapTiles, stopMapTiles } from "./maptiles.mjs";
import { startVision, stopVision, visionCommand, visionSettings } from "./vision.mjs";
import { features, loadSettings, normalisePhone, showPhone, shown } from "./profile.mjs";
import { dbRunning, ensurePackages, psql, sqlText, startStack, stackStatus, stopStack, writeWorkdir } from "./stack.mjs";
import { createTunnel, isPublic } from "./tunnel.mjs";
import { visitorStatus } from "./visitor.mjs";

/** A system ready to run: its profile, settings, what they switch on, and its tunnel. */
export const openSystem = (profile) => {
  const settings = loadSettings(profile);
  const sys = { profile, settings, features: features(settings) };
  sys.tunnel = createTunnel(sys);
  sys.urls = () => sys.tunnel.urls();
  return sys;
};

const pad = (label) => label.padEnd(18);

export const printSummary = (sys) => {
  const { profile, features: f } = sys;
  const urls = sys.urls();
  const extra = [...(profile.hooks.summary?.(sys) ?? []), ...extensionSummary(sys)];
  console.log(`
${profile.title} is running.

  ${pad("Website")}${urls.web}            (local: http://localhost:${profile.ports.web})
  ${pad("App downloads")}${urls.web}/download   (publish-app puts the built apps there)
  ${pad(profile.labels.console)}${urls.console}    (local: http://localhost:${profile.ports.console})
  ${pad("API")}${urls.api}        (local: ${profile.localApi})
${extra.length ? `\n${extra.map(([label, text]) => `  ${pad(label)}${text}`).join("\n")}\n` : ""}
  ${pad("Online payments")}${f.onlinePayments ? `on (${f.paymentProvider === "cashfree" ? "Cashfree" : "Razorpay"} ${f.liveKeys ? "live" : "test"} keys)` : "off: pay on delivery only"}
  ${pad("SMS")}${f.smsOn ? "on (MSG91)" : profile.testOtp(sys).length ? "off: only the fixed login codes work" : `off: nobody can log in until MSG91 is set up (${profile.readme})`}
  ${pad("Road map")}${f.roadMap ? "on: the 2-day plan uses road travel times (road-map status)" : "off: no 2-day plan is released (the Console alerts the admins)"}
  ${pad("Our own map")}${f.mapTiles ? "on: the maps come from this computer (map-tiles status)" : "off: the maps use OpenFreeMap"}
  ${pad("Reading photos")}${f.vision ? "on: list photos, documents and Lens on this computer (vision status)" : "off: photos are read as before; no Lens"}
  ${pad("AI features")}${f.aiProviders.length ? `${f.aiProviders.join(", ")}; switch features on in ${profile.labels.console} > AI features` : "no provider set up: AI features stay off"}

  ${pad("Logs")}${shown(profile, profile.dirs.logs)}
  ${pad("Check")}${profile.cli} status
  ${pad("Stop")}${profile.cli} stop      (data is kept)

Android apps (built against ${urls.api}): ${profile.cli} app-keys, and ${profile.readme}.`);
};

/** The edge functions (stopping their previous run first). */
export const startFunctions = (profile) =>
  startProcess(profile, "functions", "npx", ["supabase", "functions", "serve", "--workdir", profile.dirs.work, "--env-file", profile.files.functionsEnv, "--no-verify-jwt"]);

/**
 * The scheduled check (runner build, R7): starts again only the parts that are down ("functions",
 * "website", "console"; see backup.mjs ALONE), as the last start ran them, and waits until they
 * answer. The database, the tunnel and everything else keep running. Throws when a part does not
 * come back (the check then starts everything).
 */
export const restartParts = async (sys, parts, { status = stackStatus, startFns = startFunctions, apps = startApps, wait = waitFor, seconds = 120 } = {}) => {
  const { profile } = sys;
  const st = status(sys);
  if (!st?.ANON_KEY) throw new Error("the database stack's keys could not be read");
  if (parts.includes("functions")) startFns(profile);
  const keys = [...(parts.includes("website") ? ["web"] : []), ...(parts.includes("console") ? ["console"] : [])];
  if (keys.length) {
    // The Console as the last start built it (with a console extension inline, when it had one).
    sys.extension = readRecord(profile);
    apps(sys, st, keys);
  }
  const urls = {
    functions: [`${profile.localApi}/functions/v1/place-order`, [200, 401, 405]],
    website: [`http://127.0.0.1:${profile.ports.web}/terms`, [200]],
    console: [`http://127.0.0.1:${profile.ports.console}/login`, [200]],
  };
  const still = [];
  for (const p of parts) if (urls[p] && !(await wait(urls[p][0], urls[p][1], seconds))) still.push(p);
  if (still.length) throw new Error(`${still.join(", ")} did not answer after ${seconds} s`);
};

/** Starts (or restarts) everything. Every start is a full restart, so changed settings take effect; data is kept. */
export const start = async (sys, { build = false } = {}) => {
  const { profile } = sys;
  const why = profile.guard();
  if (why) fail(why);
  // Mistakes in a system's fixed login codes (if it has any) stop the start before anything changes.
  profile.testOtp(sys);
  await ensureDocker();
  ensurePackages(profile);
  fs.rmSync(profile.files.stopped, { force: true });
  fs.mkdirSync(profile.dirs.logs, { recursive: true });
  await profile.hooks.prepare?.(sys);
  // The public addresses go into the login settings and the website build, so they come first.
  await sys.tunnel.prepare();
  writeWorkdir(sys);
  // A console extension's service takes its functions out of the database before it restarts.
  if (dbRunning(profile)) stopExtensionServices(sys);
  const st = await startStack(sys, { beforeMigrations: (pending) => backupBeforeMigrations(sys, pending) });
  await profile.hooks.afterStack?.(sys, st);

  // The road map for the 2-day plan, when it is on (a problem only warns here: no plan is released and the Console alerts the admins).
  if (sys.features.roadMap) {
    say("Starting the road map");
    startRoadMap(sys);
  }
  // Our own map pictures, when on (livemap; a problem only warns: map-tiles status says why).
  if (sys.features.mapTiles) {
    say("Starting our own map");
    startMapTiles(sys);
  }
  // The vision service, when it is on (a problem only warns: photos are read as before).
  if (sys.features.vision) {
    say("Starting the vision service");
    startVision(sys);
  }

  say("Starting edge functions");
  startFunctions(profile);

  // A console extension, when one is attached: how this system's Console is built with it.
  prepareExtension(sys);
  buildApps(sys, st, build);
  // Its service, once the database is up and before the Consoles start.
  startExtensionService(sys, st);
  say(`Starting the ${appLabels(sys)}`);
  startApps(sys, st);
  await profile.hooks.afterApps?.(sys, st);

  // The website, the system's own Console and the API only: a console extension's own Console stays on this computer.
  sys.tunnel.open();

  process.stdout.write(`\n  waiting for the website and ${profile.labels.console} `);
  const webUp = await waitFor(`http://127.0.0.1:${profile.ports.web}/terms`, [200], 120);
  const consoleUp = await waitFor(`http://127.0.0.1:${profile.ports.console}/login`, [200], 60);
  if (!webUp || !consoleUp) {
    const where = (name) => `${shown(profile, logFile(profile, name))}${isWindows ? ` (or the window titled "${windowTitle(profile, name)}")` : ""}`;
    fail(`not ready.${webUp ? "" : `\n  The website did not start: see ${where("web")}.`}${consoleUp ? "" : `\n  The ${profile.labels.console} did not start: see ${where("console")}.`}`);
  }
  console.log("ready");
  // Opt-in: the extension's own Console also on the private Tailscale network (never the internet).
  if (await waitForExtensionConsole(sys)) openPrivateExtension(sys);
  await profile.hooks.started?.(sys);
  printSummary(sys);
};

/**
 * The backup an update made just before it changed the code, while production still served (named
 * for the first new migration): the start it runs finds it here and does not stop production to
 * make the same backup again (runner build, R64).
 */
export const UPDATE_BACKUP_ENV = "RATION_UPDATE_BACKUP";

/**
 * New migrations are about to change a database that holds data: its data is saved first, in a
 * backup named for the first of them that pruning never removes (a backup made before a migration
 * cannot be loaded into the database after it). Without that backup a production start stops.
 * When the update that runs this start saved it already (UPDATE_BACKUP_ENV), that backup is used.
 */
export const backupBeforeMigrations = async (sys, pending, { env = process.env } = {}) => {
  const { profile } = sys;
  const made = String(env[UPDATE_BACKUP_ENV] ?? "");
  if (made.startsWith(`${profile.backupPrefix}-before-${pending[0]}-`) && fs.existsSync(path.join(profile.dirs.backups, `${made}.dump`))) {
    say(`New migrations (${pending.join(", ")}): the data was saved just before the update, in ${made}`);
    return made;
  }
  say(`New migrations (${pending.join(", ")}): saving the data first`);
  try {
    return await backup(sys, { label: `before-${pending[0]}` });
  } catch (e) {
    const why = e instanceof Error ? e.message.split("\n")[0] : String(e);
    if (profile.failOnMigrationError) fail(`The backup before the new migrations failed (${why}), so ${profile.title} was not started on the new version. Its data is as before the update.`);
    console.log(`  (The backup before the new migrations failed: ${why}; carrying on.)`);
    return null;
  }
};

/** Stops everything; the data stays in Docker. The scheduled check leaves it stopped until the next start. */
export const stop = async (sys) => {
  const { profile } = sys;
  fs.mkdirSync(path.dirname(profile.files.stopped), { recursive: true });
  fs.writeFileSync(profile.files.stopped, new Date().toISOString());
  await profile.hooks.beforeStop?.(sys);
  sys.tunnel.close();
  closePrivateExtension(sys);
  // The Consoles (a console extension's own too) and the website, then edge functions and tunnel.
  stopApps(sys);
  for (const name of ["functions", "tunnel"]) stopProcess(profile, name);
  // A console extension's service takes its functions out of the database before it stops.
  stopExtensionServices(sys);
  clearRecord(profile);
  if (sys.features.roadMap && dockerUp()) stopRoadMap(sys);
  if (sys.features.mapTiles && dockerUp()) stopMapTiles(sys);
  if (sys.features.vision && dockerUp()) stopVision(sys);
  say(`Stopping ${profile.title} (data is kept)`);
  if (dockerUp()) stopStack(sys);
  else console.log("  (Docker is not running, so the database is already stopped.)");
};

/**
 * status: every service on this computer, then through the public address (what people reach),
 * with a category page and a product photo opened as a visitor would (visitor.mjs). `visitor` is
 * visitorStatus (tests pass a fake).
 */
export const statusCmd = async (sys, { visitor = visitorStatus } = {}) => {
  const { profile } = sys;
  say("This computer");
  await check("API", `${profile.localApi}/rest/v1/`, [200, 401]);
  await check("Login", `${profile.localApi}/auth/v1/health`);
  await check("Edge functions", `${profile.localApi}/functions/v1/place-order`, [200, 401, 405], 30_000);
  await check("Website", `http://127.0.0.1:${profile.ports.web}/terms`);
  await check(profile.labels.console, `http://127.0.0.1:${profile.ports.console}/login`);
  if (sys.features.roadMap) await check("Road map", `http://127.0.0.1:${roadMapSettings(sys.settings).port}/route/v1/driving/78.4867,17.385;78.35,17.44?overview=false`);
  if (sys.features.mapTiles) await check("Our own map", `http://127.0.0.1:${mapTilesSettings(sys.settings).port}/styles/${STYLE_ID}/style.json`);
  if (sys.features.vision) await check("Vision service", `http://127.0.0.1:${visionSettings(sys.settings).port}/health`);
  await extensionStatus(sys);
  const urls = sys.urls();
  if (!isPublic(urls)) {
    console.log(`\n  No public address yet, so nobody outside this computer can reach it.\n  ${(sys.tunnel.problem() ?? "").replace(/\n/g, "\n  ")}`);
    // What a visitor sees, on this computer for now.
    say("What a visitor sees (on this computer)");
    await visitor(sys, { web: `http://127.0.0.1:${profile.ports.web}`, api: profile.localApi }, { timeoutMs: 30_000 });
    return;
  }
  say(`Through ${sys.tunnel.label} (what people reach)`);
  await check("API", `${urls.api}/auth/v1/health`, [200, 401], 15_000);
  await check("Website", `${urls.web}/terms`, [200], 15_000);
  await check(profile.labels.console, `${urls.console}/login`, [200], 15_000);
  // A category page with its products and a product photo, opened through the website as a visitor would.
  await visitor(sys, { web: urls.web, api: urls.api });
  // Built for its usual address while the tunnel is not connected right now: say why.
  const problem = sys.tunnel.problem();
  if (problem) console.log(`\n  ${problem.replace(/\n/g, "\n  ")}`);
};

/** The running stack's keys, or a plain-words failure. */
export const requireRunning = (sys) => {
  const st = stackStatus(sys);
  if (!st?.ANON_KEY) fail(`${sys.profile.title} is not running. Start it first: ${sys.profile.cli} start`);
  return st;
};

/**
 * Stops what serves people (website, Consoles, edge functions) and a console extension's service
 * (its functions leave the database); the database keeps running.
 */
export const stopServing = (sys) => {
  stopApps(sys);
  stopProcess(sys.profile, "functions");
  stopExtensionServices(sys);
};

/**
 * After the database was replaced underneath a running system (a part's reset): a console
 * extension's service starts again as the last start ran it. False when there is none.
 */
export const restartExtensionService = (sys, st) => {
  const rec = readRecord(sys.profile);
  if (!rec) return false;
  sys.extension = rec;
  return startExtensionService(sys, st);
};

/**
 * refresh-extension: brings the system in line with the console extension attached now (one was
 * attached, or taken out), without restarting the website, the API or the database. Running: the
 * extension is asked again (what the last start ran of one no longer attached stops), only the
 * Consoles whose build changes are built again and restarted, its service starts, and its own
 * Console (separate) starts. Not running: nothing is built; the builds holding the code of an
 * extension that is no longer attached are removed, so nothing of it is left on this computer.
 */
export const refreshExtension = async (sys, { waitSeconds = 60 } = {}) => {
  const { profile } = sys;
  let part = null;
  try {
    part = findExtension(profile.main);
  } catch (e) {
    fail(e.message);
  }
  const st = dockerUp() && dbRunning(profile) ? stackStatus(sys) : null;
  if (!st?.ANON_KEY) {
    if (!part) {
      // Its service cannot be running without the database; what the last start ran is forgotten.
      clearRecord(profile);
      const gone = removeExtensionBuilds(profile);
      console.log(gone.length ? `${profile.title} is not running: the builds that held the console extension were removed (${gone.map((d) => shown(profile, d)).join(", ")}); its next start builds the ${profile.labels.console} without it.` : `${profile.title} is not running, and no build holds a console extension.`);
    } else console.log(`${profile.title} is not running: its next start builds the console extension ${part.name} in.`);
    return;
  }
  const ext = prepareExtension(sys);
  const keys = ["console", EXTENSION_PROCESS];
  const rebuilt = buildApps(sys, st, false, keys);
  if (!part) removeExtensionBuilds(profile);
  if (ext) startExtensionService(sys, st);
  // The Consoles built again, and an extension's own Console (asking the extension stopped it).
  const restart = [...new Set([...rebuilt, ...(sys.extension?.mode === "separate" ? [EXTENSION_PROCESS] : [])])];
  if (restart.length) {
    say(`Starting the ${restart.map((k) => (k === "console" ? profile.labels.console : extensionLabel(sys.extension))).join(" and ")} again`);
    startApps(sys, st, restart);
  }
  if (restart.includes("console") && waitSeconds) {
    process.stdout.write(`  waiting for the ${profile.labels.console} `);
    console.log((await waitFor(`http://127.0.0.1:${profile.ports.console}/login`, [200], waitSeconds)) ? "ready" : `not ready (see ${shown(profile, logFile(profile, "console"))})`);
  }
  if (waitSeconds) await waitForExtensionConsole(sys);
  console.log(sys.extension ? `${profile.title} now runs with the console extension ${sys.extension.name}.` : `${profile.title} now runs without a console extension${extensionBuilds(profile).length ? "" : "; no build holds one"}.`);
};

/**
 * owner <phone>: records the company owner (public.owners, one person), the account with that mobile
 * number, in place of the one recorded before. As the database owner, on this computer only: no
 * Console can change it.
 */
export const recordOwner = (sys, phoneArg) => {
  const { profile } = sys;
  const phone = normalisePhone(phoneArg);
  if (!phone) fail(`Use: ${profile.cli} owner <mobile number> (the 10-digit number the owner logs in with).`);
  if (!dbRunning(profile)) fail(`${profile.title} is not running. Start it first: ${profile.cli} start`);
  const ready = psql(profile, "select to_regclass('public.owners') is not null;", { rows: true }).trim();
  if (ready !== "t") {
    console.log("Recording the company owner is available after the next update.");
    return;
  }
  const id = psql(profile, `select id from public.profiles where phone = ${sqlText(phone)};`, { rows: true }).trim().split(/\r?\n/)[0] ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) fail(`No account with the number ${showPhone(phone)} in ${profile.title} yet. Log in once with it (website or app), then run this again.`);
  const before = psql(profile, `select coalesce(p.phone, o.user_id::text) from public.owners o left join public.profiles p on p.id = o.user_id where o.user_id <> ${sqlText(id)};`, { rows: true })
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  // One owner: the one before goes in the same transaction.
  psql(
    profile,
    `begin;
delete from public.owners where user_id <> ${sqlText(id)};
insert into public.owners (user_id) select ${sqlText(id)} where not exists (select 1 from public.owners where user_id = ${sqlText(id)});
commit;`,
  );
  const shownBefore = before.map((p) => (/^\d{12}$/.test(p) ? showPhone(p) : p)).join(", ");
  console.log(`Recorded ${showPhone(phone)} as the company owner${before.length ? ` in place of ${shownBefore}` : ""}.`);
};

/**
 * Runs a generic command; returns false when `command` is not one of them. Commands that change
 * the system hold its busy mark (procs.mjs), so the scheduled check never acts in the middle of one.
 */
export const runCommand = async (sys, command, flags = []) => {
  const busy = (what, fn) => withBusy(sys.profile.files.busy, what, fn, { who: sys.profile.title });
  switch (command) {
    case "start":
      await busy("start", () => start(sys, { build: flags.includes("--build") }));
      return true;
    case "stop":
      await busy("stop", () => stop(sys));
      return true;
    case "status":
      await statusCmd(sys);
      return true;
    case "backup":
      await busy("backup", () => backup(sys));
      return true;
    case "restore":
      await busy("restore", () => restore(sys, flags.find((f) => !f.startsWith("--")), { start: () => start(sys), stopServing: () => stopServing(sys), yes: flags.includes("--yes") }));
      return true;
    case "watch":
      // It takes the busy mark itself, and leaves the system alone while another command holds it.
      await watch(sys, { start: () => start(sys), restartParts: (parts) => restartParts(sys, parts) });
      return true;
    case "owner":
      // "owner 98765 43210" arrives as two words.
      recordOwner(sys, flags.filter((f) => !f.startsWith("--")).join(" "));
      return true;
    case "app-keys":
      appKeys(sys, requireRunning(sys));
      return true;
    case "app-env":
      writeAppEnv(sys, requireRunning(sys));
      return true;
    case "publish-app":
      await publishApp(sys, flags[0], flags[1]);
      return true;
    case "refresh-extension":
      await busy("refresh-extension", () => refreshExtension(sys));
      return true;
    case "road-map":
      // The road map for the 2-day plan (osrm.mjs): prepare and refresh hold the busy mark.
      if (["prepare", "refresh"].includes(flags[0])) await busy(`road-map ${flags[0]}`, () => roadMapCommand(sys, flags));
      else await roadMapCommand(sys, flags);
      return true;
    case "map-tiles":
      // Our own map pictures (maptiles.mjs, livemap): prepare and refresh hold the busy mark.
      if (["prepare", "refresh"].includes(flags[0])) await busy(`map-tiles ${flags[0]}`, () => mapTilesCommand(sys, flags));
      else await mapTilesCommand(sys, flags);
      return true;
    case "vision":
      // Reading photos and Lens (vision.mjs): prepare and index hold the busy mark; status and index read the database as its owner.
      if (["prepare", "index"].includes(flags[0])) await busy(`vision ${flags[0]}`, () => visionCommand(sys, flags, { psqlFn: psql }));
      else await visionCommand(sys, flags, { psqlFn: psql });
      return true;
    case "ai-check":
      // The fixed laptop rule (laptopai.mjs, 0115): does the owner's laptop's AI answer? A timer on the cloud server runs it.
      await aiCheckCommand(sys);
      return true;
    case "ai-export":
      // Decided AI suggestions as training candidates (aiexport.mjs); as the database owner on this computer.
      aiExportCommand(sys, flags);
      return true;
    default:
      return false;
  }
};

export { buildApps, startApps, stopApps, stopExtensionServices };
