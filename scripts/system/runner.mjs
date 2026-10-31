// The generic runner: one system (a profile from profile.mjs) with its settings, tunnel and
// commands. scripts/prod.mjs (production) and a part's own run script use it:
//
//   const sys = openSystem(profile);
//   await runCommand(sys, "start", ["--build"]);   // false when the command is not a generic one
//
// Generic commands: start [--build], stop, status, backup, restore [name], watch, app-keys,
// app-env, publish-app customer|delivery <link or file>.
import fs from "node:fs";
import path from "node:path";

import { appKeys, buildApps, publishApp, startApps, stopApps, writeAppEnv } from "./apps.mjs";
import { backup, restore, watch } from "./backup.mjs";
import { check, dockerUp, ensureDocker, fail, freePort, isWindows, logFile, say, startProcess, stopProcess, waitFor, windowTitle, withBusy } from "./procs.mjs";
import { features, loadSettings, shown } from "./profile.mjs";
import { ensurePackages, startStack, stackStatus, stopStack, writeWorkdir } from "./stack.mjs";
import { createTunnel, isPublic } from "./tunnel.mjs";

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
  const extra = profile.hooks.summary?.(sys) ?? [];
  console.log(`
${profile.title} is running.

  ${pad("Website")}${urls.web}            (local: http://localhost:${profile.ports.web})
  ${pad("App downloads")}${urls.web}/download   (publish-app puts the built apps there)
  ${pad(profile.labels.console)}${urls.console}    (local: http://localhost:${profile.ports.console})
  ${pad("API")}${urls.api}        (local: ${profile.localApi})
${extra.length ? `\n${extra.map(([label, text]) => `  ${pad(label)}${text}`).join("\n")}\n` : ""}
  ${pad("Online payments")}${f.onlinePayments ? `on (Razorpay ${f.liveKeys ? "live" : "test"} keys)` : "off: pay on delivery only"}
  ${pad("SMS")}${f.smsOn ? "on (MSG91)" : profile.testOtp(sys).length ? "off: only the fixed login codes work" : `off: nobody can log in until MSG91 is set up (${profile.readme})`}
  ${pad("AI features")}${f.aiProviders.length ? `${f.aiProviders.join(", ")}; switch features on in ${profile.labels.console} > AI features` : "no provider set up: AI features stay off"}

  ${pad("Logs")}${shown(profile, profile.dirs.logs)}
  ${pad("Check")}${profile.cli} status
  ${pad("Stop")}${profile.cli} stop      (data is kept)

Android apps (built against ${urls.api}): ${profile.cli} app-keys, and ${profile.readme}.`);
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
  const st = await startStack(sys);
  await profile.hooks.afterStack?.(sys, st);

  say("Starting edge functions");
  startProcess(profile, "functions", "npx", ["supabase", "functions", "serve", "--workdir", profile.dirs.work, "--env-file", profile.files.functionsEnv, "--no-verify-jwt"]);

  buildApps(sys, st, build);
  say(`Starting the website and ${profile.labels.console}`);
  startApps(sys, st);
  if (profile.simulator) {
    // Ride simulations, played by the worker in the system's own code.
    startProcess(profile, "simulator", "node", [path.join("scripts", "simulator", "worker.mjs")], { SIM_SUPABASE_URL: profile.localApi, SIM_SERVICE_ROLE_KEY: st.SERVICE_ROLE_KEY });
  }
  await profile.hooks.afterApps?.(sys, st);

  sys.tunnel.open();

  process.stdout.write(`\n  waiting for the website and ${profile.labels.console} `);
  const webUp = await waitFor(`http://127.0.0.1:${profile.ports.web}/terms`, [200], 120);
  const consoleUp = await waitFor(`http://127.0.0.1:${profile.ports.console}/login`, [200], 60);
  if (!webUp || !consoleUp) {
    const where = (name) => `${shown(profile, logFile(profile, name))}${isWindows ? ` (or the window titled "${windowTitle(profile, name)}")` : ""}`;
    fail(`not ready.${webUp ? "" : `\n  The website did not start: see ${where("web")}.`}${consoleUp ? "" : `\n  The ${profile.labels.console} did not start: see ${where("console")}.`}`);
  }
  console.log("ready");
  await profile.hooks.started?.(sys);
  printSummary(sys);
};

/** Stops everything; the data stays in Docker. The scheduled check leaves it stopped until the next start. */
export const stop = async (sys) => {
  const { profile } = sys;
  fs.mkdirSync(path.dirname(profile.files.stopped), { recursive: true });
  fs.writeFileSync(profile.files.stopped, new Date().toISOString());
  await profile.hooks.beforeStop?.(sys);
  sys.tunnel.close();
  for (const name of ["simulator", "console", "web", "functions", "tunnel"]) stopProcess(profile, name);
  freePort(profile.ports.web);
  freePort(profile.ports.console);
  say(`Stopping ${profile.title} (data is kept)`);
  if (dockerUp()) stopStack(sys);
  else console.log("  (Docker is not running, so the database is already stopped.)");
};

export const statusCmd = async (sys) => {
  const { profile } = sys;
  say("This computer");
  await check("API", `${profile.localApi}/rest/v1/`, [200, 401]);
  await check("Login", `${profile.localApi}/auth/v1/health`);
  await check("Edge functions", `${profile.localApi}/functions/v1/place-order`, [200, 401, 405], 30_000);
  await check("Website", `http://127.0.0.1:${profile.ports.web}/terms`);
  await check(profile.labels.console, `http://127.0.0.1:${profile.ports.console}/login`);
  const urls = sys.urls();
  if (!isPublic(urls)) {
    console.log(`\n  No public address yet, so nobody outside this computer can reach it.\n  ${(sys.tunnel.problem() ?? "").replace(/\n/g, "\n  ")}`);
    return;
  }
  say(`Through ${sys.tunnel.label} (what people reach)`);
  await check("API", `${urls.api}/auth/v1/health`, [200, 401], 15_000);
  await check("Website", `${urls.web}/terms`, [200], 15_000);
  await check(profile.labels.console, `${urls.console}/login`, [200], 15_000);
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

/** Stops what serves people (website, console, edge functions, simulator); the database keeps running. */
export const stopServing = (sys) => {
  stopApps(sys);
  for (const name of ["functions", "simulator"]) stopProcess(sys.profile, name);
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
      await busy("restore", () => restore(sys, flags.find((f) => !f.startsWith("--")), { start: () => start(sys), stopServing: () => stopServing(sys) }));
      return true;
    case "watch":
      // It takes the busy mark itself, and leaves the system alone while another command holds it.
      await watch(sys, { start: () => start(sys) });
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
    default:
      return false;
  }
};

export { buildApps, startApps, stopApps };
