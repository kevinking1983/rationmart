// A Console extension: a plug-in part (kind "console-extension" in systems.local.json) that adds its
// own pages to a system's Console and runs a small service of its own beside the system. The runner
// knows it only through this contract (docs/production/DESIGN.md), so a system without one runs
// exactly as before (one Console, no service), and taking the part out leaves nothing behind.
//
//   node <dir>/<run> console-env --system <name> --code-root <code folder>
//       One JSON line: how this system's Console is built with the extension.
//         mode      "separate": a Console of its own, built into .next-console2 with the extension
//                   and served on host:port, on this computer only (never through the tunnel); the
//                   system's own Console stays without it. "inline": the system's own Console is
//                   built with it (its own build folder and port).
//         folder    the extension's console folder, relative to the code folder and inside it (the
//                   build reads nothing outside)
//         api       its service on this computer; a Console built with it passes /x-api/... on to it
//         port, host   where its own Console answers (separate)
//         title     its own Console's window: "<system title> - <title>"
//         version   changes when the extension does, so a Console with it is built again
//   node <dir>/<run> service start|stop|status --system <name>
//       Its service: started once the database is up and before the Consoles start, stopped before
//       the database stops (also before a start restarts the database). The environment tells it
//       where the system is: RATION_DB_PORT, RATION_DB_CONTAINER, RATION_API_URL (the local API),
//       RATION_ANON_KEY, RATION_SYSTEM_DATA (the system's data folder), RATION_LOGS. Nothing secret
//       goes on a command line.
//   node <dir>/<run> backup --system <name>
//       After each backup of the system: the extension saves what it keeps of its own for the
//       system (its records are not in the database), with the same environment plus
//       RATION_BACKUP_NAME (the system's backup) and RATION_BACKUP_COPY_DIR (the system's folder in
//       BACKUP_COPY_DIR, when copies are made there). It failing never fails the system's backup.
//
// What a start ran is kept in <work>/console-extension.json, so stop, status and restore act on it
// even after the part was taken out, and the next start stops what is no longer wanted. An
// extension that cannot be used never stops a system: it starts without it, saying why. When nobody
// watches (the scheduled tasks), the part's own output goes to its own log, as for parts that are
// systems (systems.mjs).
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { Failure, PART_LABELS, check, fail, freePort, green, isWindows, red, runStatus, say, stopProcess, waitFor, windowTitle } from "./procs.mjs";
import { titlesClash } from "./profile.mjs";
import { PARTS_FILE, readParts } from "./systems.mjs";
import { tailscaleCli, tailscaleDns } from "./tunnel.mjs";

export const EXTENSION_KIND = "console-extension";
/** The build folder of a Console built separately with the extension (beside the system's own build). */
export const EXTENSION_DIST_DIR = ".next-console2";
/** The extension's own Console as one of the system's processes (separate). */
export const EXTENSION_PROCESS = "console-extension";
const DEFAULT_TITLE = "console extension";
/** This computer only. */
const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

/** "my panel" -> "My panel": how messages name the extension's Console. */
export const extensionLabel = (ext) => ext.title.charAt(0).toUpperCase() + ext.title.slice(1);

const sameFolder = (a, b) => (isWindows ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b));
/** The same part (its folder and run script)? */
export const samePart = (a, b) => !!a && !!b && sameFolder(a.dir, b.dir) && a.run === b.run;

/**
 * The console extension attached to the main project ({ name, dir, run, log }, absolute paths),
 * or null. A Console takes only one.
 */
export const findExtension = (main) => {
  if (!main) return null;
  const found = Object.entries(readParts(main)).filter(([, p]) => p.kind === EXTENSION_KIND);
  if (found.length > 1) fail(`${PARTS_FILE} lists ${found.length} console extensions (${found.map(([name]) => name).join(", ")}), but a Console takes one. Take out the others.`);
  return found.length ? { name: found[0][0], ...found[0][1] } : null;
};

/** A problem with the extension that does not stop the system: shown now, and again in the summary. */
const problem = (sys, text) => {
  sys.extensionProblem = text;
  console.log(`\n  ${red(text)}`);
};

// ---------------------------------------------------------------------------
// The part's commands
// ---------------------------------------------------------------------------

/** "service start --system production" -> "service start" (what the scheduled tasks' log notes). */
const commandName = (args) => args.filter((a, i) => !a.startsWith("--") && !(args[i - 1] ?? "").startsWith("--")).join(" ");

/**
 * Runs one of the extension's commands: node <dir>/<run> <args> in its folder, with `env` added
 * (node itself, not through a shell: folders with spaces need no quoting). With `capture` its answer
 * on stdout is returned. With a person watching, its messages show on the screen; otherwise (the
 * scheduled tasks, whose output the main project keeps in its own log) they go to the part's own
 * log and only "<name> <command>: exit <code>" is noted. Returns { status, stdout, missing }.
 */
export const partCommand = (part, args, { env = {}, capture = false, watched = !!process.stdout.isTTY, log = console.log } = {}) => {
  const script = path.join(part.dir, part.run);
  if (!fs.existsSync(script)) return { status: 1, stdout: "", missing: script };
  const options = { cwd: part.dir, env: { ...process.env, ...env }, encoding: "utf8", windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
  if (watched) {
    const res = spawnSync(process.execPath, [script, ...args], { ...options, stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"] });
    return { status: res.status ?? 1, stdout: res.stdout ?? "" };
  }
  fs.mkdirSync(path.dirname(part.log), { recursive: true });
  const out = fs.openSync(part.log, "a");
  let res;
  try {
    fs.writeSync(out, `\n--- ${new Date().toISOString()} ${args.join(" ")}\n`);
    res = spawnSync(process.execPath, [script, ...args], { ...options, stdio: ["ignore", capture ? "pipe" : out, out] });
  } finally {
    fs.closeSync(out);
  }
  const status = res.status ?? 1;
  log(`  ${part.name} ${commandName(args)}: exit ${status} (its output is in its own log)`);
  return { status, stdout: res.stdout ?? "" };
};

/** Where to read what the part printed: on the screen above, or in its own log. */
const seeOutput = (part, watched = !!process.stdout.isTTY) => (watched ? "see above" : `see its log, ${part.log}`);

// ---------------------------------------------------------------------------
// console-env: how this system's Console is built with the extension
// ---------------------------------------------------------------------------

/** "http://127.0.0.1:<port>" for an address on this computer (http, a port, nothing after it), else null. */
const localAddress = (raw) => {
  let u;
  try {
    u = new URL(String(raw ?? ""));
  } catch {
    return null;
  }
  if (u.protocol !== "http:" || !LOCAL_HOSTS.includes(u.hostname) || !u.port || u.pathname !== "/" || u.search || u.hash || u.username || u.password) return null;
  return `http://${u.host}`;
};

/** A short fingerprint of a folder's files (names and contents), for an extension that gives no version. */
export const folderVersion = (dir) => {
  const hash = crypto.createHash("sha256");
  const walk = (d) => {
    for (const name of fs.readdirSync(d).sort()) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const p = path.join(d, name);
      if (fs.statSync(p).isDirectory()) walk(p);
      else hash.update(`${path.relative(dir, p).split(path.sep).join("/")}\0`).update(fs.readFileSync(p)).update("\0");
    }
  };
  walk(dir);
  return hash.digest("hex").slice(0, 16);
};

/**
 * The extension's answer to console-env, checked against this system: { mode, folder, api, title,
 * version, port, host }. Throws a Failure that says what is wrong with it.
 */
export const readConsoleEnv = (text, { profile }) => {
  const line = String(text ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("{"))
    .at(-1);
  if (!line) throw new Failure("it gave no answer (one JSON line was expected)");
  let a;
  try {
    a = JSON.parse(line);
  } catch {
    throw new Failure("its answer is not JSON");
  }
  const wrong = (what) => {
    throw new Failure(`its answer has ${what}`);
  };
  if (!["separate", "inline"].includes(a?.mode)) wrong(`an unknown mode (${JSON.stringify(a?.mode)}; "separate" or "inline")`);
  const folder = String(a.folder ?? "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(\.\/)+|\/+$/g, "");
  if (!folder || /^([a-z]:|\/)/i.test(folder) || folder.split("/").includes("..")) wrong(`a console folder that is not inside the code folder (${JSON.stringify(a.folder)})`);
  const where = path.join(profile.root, ...folder.split("/"));
  if (!fs.existsSync(path.join(where, "src", "index.tsx"))) wrong(`a console folder without src/index.tsx (${where})`);
  const api = localAddress(a.api) ?? wrong(`a service address that is not on this computer only (${JSON.stringify(a.api)})`);
  const servicePort = Number(new URL(api).port);
  const portOf = (port) => Object.entries(profile.ports).find(([, p]) => p === port)?.[0];
  if (portOf(servicePort)) wrong(`the system's ${portOf(servicePort)} port (${servicePort}) for its service`);
  const out = { mode: a.mode, folder, api };
  if (a.mode === "separate") {
    const port = Number(a.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) wrong(`no port for its own Console (${JSON.stringify(a.port)})`);
    if (portOf(port)) wrong(`the system's ${portOf(port)} port (${port}) for its own Console`);
    if (port === servicePort) wrong(`one port (${port}) for both its own Console and its service`);
    const host = a.host === undefined ? "127.0.0.1" : String(a.host);
    if (!LOCAL_HOSTS.includes(host)) wrong(`its own Console open beyond this computer (host ${JSON.stringify(a.host)})`);
    Object.assign(out, { port, host });
  }
  // A window title that is the start of another part's (or the other way round) would close both
  // windows with taskkill (procs.mjs), so such a title is replaced.
  const title = typeof a.title === "string" ? a.title.trim() : "";
  out.title = /^[a-z0-9][a-z0-9 ._-]{0,39}$/i.test(title) && !Object.values(PART_LABELS).some((label) => titlesClash(label, title)) ? title : DEFAULT_TITLE;
  out.version = typeof a.version === "string" && /^[\w.-]{1,100}$/.test(a.version) ? a.version : folderVersion(where);
  return out;
};

/**
 * Asks the extension how this system's Console is built with it (for "inline" it first copies its
 * console folder into the code folder). The answer is checked; a Failure says why it is unusable.
 */
export const askConsoleEnv = (sys, part, opts = {}) => {
  const { profile } = sys;
  const res = partCommand(part, ["console-env", "--system", profile.name, "--code-root", profile.root], { ...opts, capture: true });
  if (res.missing) throw new Failure(`its run script ${res.missing} is missing`);
  if (res.status !== 0) throw new Failure(`it stopped with exit code ${res.status} when asked how to build the Console (${seeOutput(part, opts.watched)})`);
  return { name: part.name, dir: part.dir, run: part.run, log: part.log, ...readConsoleEnv(res.stdout, { profile }) };
};

// ---------------------------------------------------------------------------
// What a start ran: <work>/console-extension.json
// ---------------------------------------------------------------------------
const RECORDED = ["name", "dir", "run", "log", "mode", "folder", "api", "port", "host", "title", "version"];

/** What the last start ran of a console extension, or null. */
export const readRecord = (profile) => {
  try {
    const r = JSON.parse(fs.readFileSync(profile.files.extension, "utf8"));
    return r && typeof r.dir === "string" && typeof r.run === "string" && typeof r.log === "string" && ["separate", "inline"].includes(r.mode) && typeof r.title === "string" ? r : null;
  } catch {
    return null;
  }
};

const writeRecord = (profile, ext) => {
  fs.mkdirSync(path.dirname(profile.files.extension), { recursive: true });
  const kept = Object.fromEntries(RECORDED.filter((k) => ext[k] !== undefined).map((k) => [k, ext[k]]));
  fs.writeFileSync(profile.files.extension, `${JSON.stringify({ ...kept, at: new Date().toISOString() }, null, 2)}\n`);
};

export const clearRecord = (profile) => fs.rmSync(profile.files.extension, { force: true });

// ---------------------------------------------------------------------------
// The extension's own Console (separate) and its service
// ---------------------------------------------------------------------------

/** Its own Console's log (and process id file): beside the part's own log, one per system, so it stays with the part. */
export const extensionConsoleLog = (profile, ext) => path.join(path.dirname(ext.log), `${profile.name}-console.log`);

/** Stops the extension's own Console (separate), as a start ran it. */
export const stopExtensionConsole = (profile, ext) => {
  if (ext?.mode !== "separate") return;
  stopProcess(profile, EXTENSION_PROCESS, { log: extensionConsoleLog(profile, ext), label: ext.title });
  freePort(ext.port);
};

/** The service's environment: where this system's database and API are, and its own folders. Nothing secret. */
export const serviceEnv = (profile, st = null) => ({
  RATION_DB_PORT: String(profile.ports.db),
  RATION_DB_CONTAINER: profile.containers.db,
  RATION_API_URL: profile.localApi,
  ...(st?.ANON_KEY ? { RATION_ANON_KEY: st.ANON_KEY } : {}),
  RATION_SYSTEM_DATA: profile.dirs.data,
  RATION_LOGS: profile.dirs.logs,
});

/** node <dir>/<run> service <start|stop|status> --system <name>, with the service's environment. */
export const serviceCommand = (sys, part, command, st = null, opts = {}) => partCommand(part, ["service", command, "--system", sys.profile.name], { ...opts, env: serviceEnv(sys.profile, st) });

/**
 * The console extension for this start (sys.extension), or null: found in systems.local.json and
 * asked how this system's Console is built with it. One that cannot be used never stops the system:
 * it starts without it, saying why. What the last start ran stops now when it is no longer wanted
 * (its own Console always: this start runs it again; its service when the part is another one or
 * none). The answer is recorded for stop, status and restore.
 */
export const prepareExtension = (sys, opts = {}) => {
  const { profile } = sys;
  const before = readRecord(profile);
  sys.extensionProblem = null;
  let part = null;
  let ext = null;
  try {
    part = findExtension(profile.main);
  } catch (e) {
    problem(sys, `${e.message} ${profile.title} starts without a console extension.`);
  }
  if (part) {
    say(`Console extension: ${part.name}`);
    try {
      ext = askConsoleEnv(sys, part, opts);
      console.log(
        ext.mode === "separate"
          ? `  ${extensionLabel(ext)}: its own Console at http://${ext.host}:${ext.port} (this computer only), service ${ext.api}`
          : `  built into the ${profile.labels.console}, service ${ext.api}`,
      );
    } catch (e) {
      problem(sys, `The console extension ${part.name} cannot be used: ${e instanceof Failure ? e.message : e}. ${profile.title} starts without it.`);
    }
  }
  if (before) {
    stopExtensionConsole(profile, before);
    if (!samePart(before, ext)) serviceCommand(sys, before, "stop", null, opts);
  }
  if (ext) writeRecord(profile, ext);
  else clearRecord(profile);
  sys.extension = ext;
  return ext;
};

/** Gives the extension up for this start (its Console could not be built): the system runs as with one Console. */
export const abandonExtension = (sys, why, opts = {}) => {
  const ext = sys.extension;
  if (!ext) return;
  problem(sys, `${why}. ${sys.profile.title} runs without the console extension this time.`);
  // Its service may still run from an earlier start.
  serviceCommand(sys, ext, "stop", null, opts);
  clearRecord(sys.profile);
  sys.extension = null;
};

/** Starts the extension's service (the database is up, the Consoles not yet). False when it did not start. */
export const startExtensionService = (sys, st, opts = {}) => {
  const ext = sys.extension;
  if (!ext) return false;
  say(`Starting the service of the console extension ${ext.name} (${ext.api}, this computer only)`);
  const res = serviceCommand(sys, ext, "start", st, opts);
  if (res.status === 0) return true;
  ext.serviceDown = true;
  problem(sys, `The service of the console extension ${ext.name} did not start (${res.missing ? `${res.missing} is missing` : `exit code ${res.status}; ${seeOutput(ext, opts.watched)}`}). ${sys.profile.title} runs on; ${extensionLabel(ext)} works once it starts.`);
  return false;
};

/**
 * Stops the extension's service for this system (it takes its functions out of the database): the
 * part the last start ran, and the attached one. Before the database stops, restarts or is replaced.
 */
export const stopExtensionServices = (sys, opts = {}) => {
  const { profile } = sys;
  const parts = [readRecord(profile)];
  try {
    parts.push(findExtension(profile.main));
  } catch {
    // an unreadable systems.local.json is reported by start and status
  }
  const done = [];
  for (const part of parts) {
    if (!part || done.some((d) => samePart(d, part))) continue;
    done.push(part);
    if (!fs.existsSync(path.join(part.dir, part.run))) continue;
    say(`Stopping the service of the console extension ${part.name}`);
    serviceCommand(sys, part, "stop", null, opts);
  }
  return done.length;
};

/**
 * After the system's backup `name`: the attached extension backs up its own records for this system
 * (into its own folder and, with `copyDir`, there too). Its failing is said, never fails the
 * system's backup. True when it backed up or there is no extension.
 */
export const backupExtension = (sys, name, copyDir = null, opts = {}) => {
  let part = null;
  try {
    part = findExtension(sys.profile.main);
  } catch (e) {
    console.log(`  ${red(`${e.message} Its own records were not backed up.`)}`);
    return false;
  }
  if (!part) return true;
  const res = partCommand(part, ["backup", "--system", sys.profile.name], {
    ...opts,
    env: { ...serviceEnv(sys.profile), RATION_BACKUP_NAME: name, RATION_BACKUP_COPY_DIR: copyDir ?? "" },
  });
  if (res.status === 0) return true;
  console.log(`  ${red(`The console extension ${part.name} could not back up its own records (${res.missing ? `${res.missing} is missing` : `exit code ${res.status}; ${seeOutput(part, opts.watched)}`}).`)} The system's backup ${name} is complete.`);
  return false;
};

// ---------------------------------------------------------------------------
// The extension's own Console on the private Tailscale network (opt-in)
// ---------------------------------------------------------------------------
/** Tailscale Serve's port for the extension's own Console (Console 1 uses 9443; Funnel 443, 8443, 10000). */
export const PRIVATE_EXTENSION_PORT = 9444;

/**
 * Whether the system's settings ask for the extension's own Console (separate) on this computer's
 * private Tailscale network too: <PREFIX>_CONSOLE2_ACCESS=tailscale (production: PROD_CONSOLE2_ACCESS).
 * Off by default: it then stays on this computer only. Never on the internet (Serve, not Funnel).
 */
export const wantsPrivateExtension = (sys) => {
  const s = sys.settings ?? {};
  return String(s.PROD_CONSOLE2_ACCESS || s.CONSOLE2_ACCESS || "").trim().toLowerCase() === "tailscale";
};

/** Its private address on this computer's Tailscale name. */
export const privateExtensionUrl = (dns) => `https://${String(dns).replace(/\.$/, "")}:${PRIVATE_EXTENSION_PORT}`;

/**
 * Puts the extension's own Console on the private Tailscale network (Tailscale Serve, never Funnel),
 * when the settings ask for it. Its failing never stops the system: it says why and the Console
 * stays on this computer. Returns the private address, or null.
 */
export const openPrivateExtension = (sys, deps = { cli: tailscaleCli, dns: tailscaleDns, run: runStatus }) => {
  const ext = sys.extension;
  if (ext?.mode !== "separate" || ext.consoleDown || !wantsPrivateExtension(sys)) return null;
  const label = extensionLabel(ext);
  const cli = deps.cli();
  if (!cli) {
    problem(sys, `${label} should also be on your private Tailscale network (PROD_CONSOLE2_ACCESS=tailscale), but Tailscale is not installed on this computer: it stays on this computer only.`);
    return null;
  }
  const dns = deps.dns();
  if (!dns) {
    problem(sys, `${label} should also be on your private Tailscale network, but this computer's Tailscale is not running or has no name: open Tailscale and log in, then start again.`);
    return null;
  }
  const res = deps.run(cli, ["serve", "--bg", `--https=${PRIVATE_EXTENSION_PORT}`, `http://${ext.host}:${ext.port}`], { quiet: true });
  if (res.status !== 0) {
    problem(sys, `Could not put ${label} on Tailscale (port ${PRIVATE_EXTENSION_PORT}): ${String(res.stderr || res.stdout || "").trim().split(/\r?\n/)[0]}. It stays on this computer only.`);
    return null;
  }
  ext.privateUrl = privateExtensionUrl(dns);
  return ext.privateUrl;
};

/** Takes the extension's own Console off the private network again (at stop; harmless when it was never on). */
export const closePrivateExtension = (sys, deps = { cli: tailscaleCli, run: runStatus }) => {
  if (!wantsPrivateExtension(sys)) return false;
  const cli = deps.cli();
  if (!cli) return false;
  deps.run(cli, ["serve", `--https=${PRIVATE_EXTENSION_PORT}`, "off"], { quiet: true });
  return true;
};

/** Waits for the extension's own Console (separate). It not answering never stops the system. */
export const waitForExtensionConsole = async (sys) => {
  const ext = sys.extension;
  if (ext?.mode !== "separate") return true;
  process.stdout.write(`  waiting for ${extensionLabel(ext)} `);
  const up = await waitFor(`http://${ext.host}:${ext.port}/login`, [200], 60);
  console.log(up ? "ready" : "not ready");
  if (!up) {
    ext.consoleDown = true;
    const window = isWindows ? ` (or the window titled "${windowTitle(sys.profile, EXTENSION_PROCESS, ext.title)}")` : "";
    problem(sys, `${extensionLabel(ext)} did not start: see ${extensionConsoleLog(sys.profile, ext)}${window}.`);
  }
  return up;
};

/** The summary's lines about the extension: [label, text]. */
export const extensionSummary = (sys) => {
  const ext = sys.extension;
  if (!ext) return sys.extensionProblem ? [["Console extension", "not in use this time (see above)"]] : [];
  const label = extensionLabel(ext);
  const service = ext.serviceDown ? "; its service did not start (see above)" : "";
  if (ext.mode === "inline") return [[label, `built into the ${sys.profile.labels.console}${service}`]];
  if (ext.privateUrl && !ext.consoleDown) return [[label, `http://${ext.host}:${ext.port}    (this computer; also ${ext.privateUrl} on your private Tailscale network${service})`]];
  return [[label, ext.consoleDown ? "did not start (see above)" : `http://${ext.host}:${ext.port}    (this computer only${service})`]];
};

/** status: the extension's own Console (separate) and its service, as the part reports it. */
export const extensionStatus = async (sys) => {
  const { profile } = sys;
  const rec = readRecord(profile);
  let part = null;
  try {
    part = findExtension(profile.main);
  } catch (e) {
    console.log(`  ${red("✗")} ${e.message}`);
  }
  if (!rec) {
    if (part) console.log(`  - Console extension ${part.name}: not running (it runs with the system: ${profile.cli} start)`);
    return true;
  }
  const label = extensionLabel(rec);
  let ok = true;
  if (rec.mode === "separate") ok = await check(`${label} (this computer only)`, `http://${rec.host}:${rec.port}/login`);
  const res = serviceCommand(sys, rec, "status", null, { capture: true, watched: true });
  const up = res.status === 0;
  console.log(`  ${up ? green("✓") : red("✗")} ${label} service${res.missing ? `  (${res.missing} is missing)` : ""}`);
  for (const line of res.stdout.trim().split(/\r?\n/).filter(Boolean)) console.log(`      ${line}`);
  if (!samePart(part, rec)) console.log(`      (${rec.name} is no longer attached: the next start runs without it)`);
  return ok && up;
};
