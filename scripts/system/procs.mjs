// Processes for the RATION systems runner: running commands, long-running parts (edge functions,
// website, console, a console extension's own Console, tunnel) with their logs and pid files,
// ports, health checks and Docker. Plain Node, cross-platform: PowerShell, Command Prompt, macOS
// and Linux.
//
// On Windows, commands run through cmd.exe (npm and npx are .cmd files), so every argument is
// quoted here: folders with spaces in their names (C:\Users\Ravi Kumar\...) work everywhere.
// Secrets never go into a command line (it is shown in errors and logs): pass them in `env`.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";

export const isWindows = process.platform === "win32";
const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The code root this runner belongs to (the folder that holds scripts/). */
export const CODE_ROOT = path.resolve(HERE, "..", "..");
/** Keeps a part's window output in its log file on Windows (see run-logged.mjs). */
export const RUN_LOGGED = path.join(HERE, "run-logged.mjs");

export const green = (s) => `\x1b[1;32m${s}\x1b[0m`;
export const red = (s) => `\x1b[1;31m${s}\x1b[0m`;
export const say = (s) => console.log(`\n${green("==> " + s)}`);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A problem to tell the person in plain words. main() prints it in red and exits with code 1. */
export class Failure extends Error {}
export const fail = (message) => {
  throw new Failure(message);
};

/** Runs a script's work: failures are printed in red and the script exits with code 1. */
export const main = async (fn) => {
  try {
    await fn();
  } catch (e) {
    const message = e instanceof Failure ? e.message : `Stopped by an unexpected error: ${e instanceof Error ? e.message : e}`;
    console.error(`\n${red(message)}`);
    process.exit(1);
  }
};

/** True when the module at `url` is the script node was started with (not imported, e.g. by a test). */
export const isMain = (url) => {
  try {
    return !!process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(url));
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------------------
// Command lines
// ---------------------------------------------------------------------------

/**
 * One argument for a Windows command line, read first by cmd.exe and then by the program. Plain
 * words stay as they are; anything with spaces or characters cmd.exe treats specially is put in
 * double quotes (backslashes before the closing quote are doubled, as programs expect).
 */
export const winQuote = (arg) => {
  const s = String(arg);
  // cmd.exe pairs up every double quote it sees, so one inside an argument would expose the rest
  // of the line to it. No path on Windows has one; SQL and secrets never go on a command line.
  if (s.includes('"')) throw new Error(`A double quote cannot be passed safely on a Windows command line: ${s}`);
  if (s === "") return '""';
  if (!/[\s"&|<>^()%!,;=]/.test(s)) return s;
  return `"${s.replace(/(\\+)$/, "$1$1")}"`;
};

/** The command and its arguments as one Windows command line, every part quoted when needed. */
export const commandLine = (cmd, args = []) => [cmd, ...args].map(winQuote).join(" ");

const childEnv = (env = {}) => {
  const out = { ...process.env };
  for (const [k, v] of Object.entries(env)) if (v !== undefined && v !== null) out[k] = String(v);
  return out;
};

/**
 * Runs a command and returns what spawnSync returns ({ status, stdout, stderr, error }). `noInput`
 * keeps the keyboard from it while its output is still shown (a command that must never stop to
 * ask anything, such as a build).
 */
/**
 * Commands that never read the keyboard get none. On Windows, once this script has read an answer
 * (readline: "Type CLEAR", "Type REFRESH"), a child started with the keyboard attached could hang
 * before it ran (27 Nov 2026: docker cp and docker exec pg_dump never started after such a prompt).
 * Docker's commands here take their input from files or a pipe, never from the keyboard.
 */
export const keyboardFree = (cmd) => /^docker(\.exe)?$/i.test(String(cmd));

export const runStatus = (cmd, args = [], { quiet = false, cwd = process.cwd(), env, input, noInput = false } = {}) => {
  const stdin = input === undefined ? (quiet || noInput || keyboardFree(cmd) ? "ignore" : "inherit") : "pipe";
  const options = {
    cwd,
    input,
    stdio: quiet ? [stdin, "pipe", "pipe"] : [stdin, "inherit", "inherit"],
    encoding: "utf8",
    env: childEnv(env),
    maxBuffer: 64 * 1024 * 1024,
  };
  // Windows: through cmd.exe (finds npm.cmd and npx.cmd), with the line quoted here.
  return isWindows ? spawnSync(commandLine(cmd, args), { ...options, shell: true }) : spawnSync(cmd, args, options);
};

/** Runs a command, streaming its output unless quiet; returns stdout. Throws if it fails (unless check is false). */
export const run = (cmd, args = [], { check = true, ...opts } = {}) => {
  const res = runStatus(cmd, args, opts);
  if (check && res.status !== 0) {
    if (opts.quiet) process.stderr.write((res.stdout ?? "") + (res.stderr ?? ""));
    throw new Error(`${[cmd, ...args].join(" ")} ${res.error ? `could not run (${res.error.message})` : `exited with ${res.status}`}`);
  }
  return res.stdout ?? "";
};

export const has = (cmd) => spawnSync(isWindows ? "where" : "which", [cmd], { stdio: "ignore" }).status === 0;

/**
 * Text with every key in it hidden: the values in `secrets`, and anything shaped like a Supabase
 * secret key (sb_secret_...), a signed token (eyJ...) or a 64-character hex key.
 */
export const hideSecrets = (text, secrets = []) => {
  let out = String(text);
  for (const s of secrets) if (s && String(s).length >= 8) out = out.split(String(s)).join("(hidden)");
  return out
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, "sb_secret_(hidden)")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "(hidden token)")
    .replace(/\b[0-9a-f]{64}\b/gi, "(hidden)");
};

/**
 * Runs a command with its output shown as it comes, line by line through hideSecrets (for commands
 * that print keys: supabase start ends with a table of them, and the scheduled tasks keep what
 * they print in a log). Resolves with the exit code; rejects when it fails, unless check is false.
 */
export const runHidingSecrets = (cmd, args = [], { cwd = process.cwd(), env, secrets = [], check = true } = {}) =>
  new Promise((resolve, reject) => {
    const options = { cwd, env: childEnv(env), stdio: ["inherit", "pipe", "pipe"] };
    // Windows: through cmd.exe (finds npx.cmd), with the line quoted here (see runStatus).
    const child = isWindows ? spawn(commandLine(cmd, args), { ...options, shell: true }) : spawn(cmd, args, options);
    const pass = (from, to) => {
      let rest = "";
      from.setEncoding("utf8");
      // Whole lines only (\n, or \r for progress lines), so a key is never split across two writes.
      from.on("data", (chunk) => {
        const parts = (rest + chunk).split(/(\r\n|\n|\r)/);
        rest = parts.pop();
        to.write(hideSecrets(parts.join(""), secrets));
      });
      from.on("end", () => rest && to.write(hideSecrets(rest, secrets)));
    };
    pass(child.stdout, process.stdout);
    pass(child.stderr, process.stderr);
    child.on("error", (err) => reject(new Error(`${cmd} could not run (${err.message})`)));
    child.on("close", (code) => (check && code !== 0 ? reject(new Error(`${[cmd, ...args].join(" ")} exited with ${code}`)) : resolve(code ?? 1)));
  });

// ---------------------------------------------------------------------------
// One command at a time: the busy mark
// ---------------------------------------------------------------------------
// Start, stop, backup, restore, update and the scheduled check each mark the system busy (a small
// file in its work folder) while they run, so the 10-minute check never starts a system that a
// start, an update or a restore is still working on. A mark whose process is gone, or that was made
// before this computer last started, or that is older than six hours, no longer counts.

const BUSY_MAX_MS = 6 * 3600_000;
/** When this computer last started (milliseconds since 1970). */
const bootMs = () => Date.now() - os.uptime() * 1000;

/** True when a process with this id still runs (on Windows: still a node process; ids are reused quickly there). */
const nodeAlive = (pid) => {
  try {
    process.kill(pid, 0);
  } catch (e) {
    if (e?.code !== "EPERM") return false;
  }
  if (!isWindows) return true;
  return run("tasklist", ["/FI", `PID eq ${pid}`, "/FI", "IMAGENAME eq node.exe", "/FO", "CSV", "/NH"], { quiet: true, check: false }).toLowerCase().includes('"node.exe"');
};

const readMark = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

/** True when a mark still counts: its process runs, and it was made since this computer started, less than six hours ago. */
export const markHolds = (mark, { alive = nodeAlive, boot = bootMs(), now = Date.now() } = {}) =>
  !!mark &&
  Number.isInteger(mark.pid) &&
  Math.abs(Number(mark.boot) - boot) < 5 * 60_000 &&
  now - Date.parse(mark.since) < BUSY_MAX_MS &&
  alive(mark.pid);

/** The busy mark in `file` when another command holds it ({ what, since, pid }), or null. */
export const busyNow = (file, envVar = "RATION_BUSY") => {
  const mark = readMark(file);
  if (!markHolds(mark)) return null;
  // Held by this process, or by the command that started this one (an update runs start --build).
  if (mark.pid === process.pid || (mark.token && mark.token === process.env[envVar])) return null;
  return mark;
};

const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** "<who> is busy: <what> (since 21:05, process 1234) is still running." */
export const busyText = (who, mark) => `${who} is busy: ${mark.what} (since ${clock(mark.since)}, process ${mark.pid}) is still running. Try again when it has finished.`;

/**
 * Marks something busy (`file`) for `what` and returns the function that ends the mark. When
 * another command holds it, fails with what that is. Commands this one starts carry the mark on
 * (through the environment variable `envVar`), so an update's own start is not refused.
 */
export const holdBusy = (file, what, { who = "This system", envVar = "RATION_BUSY" } = {}) => {
  const existing = readMark(file);
  if (markHolds(existing) && (existing.pid === process.pid || (existing.token && existing.token === process.env[envVar]))) return () => {};
  for (let attempt = 0; attempt < 3; attempt++) {
    const mark = readMark(file);
    if (markHolds(mark)) fail(busyText(who, mark));
    // A mark that no longer counts (or a damaged file) is removed; then the new one is made only
    // if no other command made one in between ("wx": the file must not exist).
    if (fs.existsSync(file) && JSON.stringify(readMark(file)) === JSON.stringify(mark)) fs.rmSync(file, { force: true });
    const token = crypto.randomBytes(12).toString("hex");
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ what, pid: process.pid, since: new Date().toISOString(), boot: bootMs(), token }, null, 2), { flag: "wx" });
    } catch (e) {
      if (e?.code === "EEXIST") continue;
      throw e;
    }
    const before = process.env[envVar];
    process.env[envVar] = token;
    return () => {
      if (readMark(file)?.token === token) fs.rmSync(file, { force: true });
      if (before === undefined) delete process.env[envVar];
      else process.env[envVar] = before;
    };
  }
  fail(busyText(who, readMark(file) ?? { what: "another command", since: new Date().toISOString(), pid: "?" }));
};

/** Runs fn while holding the busy mark (see holdBusy). */
export const withBusy = async (file, what, fn, opts) => {
  const release = holdBusy(file, what, opts);
  try {
    return await fn();
  } finally {
    release();
  }
};

// ---------------------------------------------------------------------------
// Long-running parts
// ---------------------------------------------------------------------------

/** What Windows runs to open a part's own window: `start "<title>" cmd.exe /k node run-logged.mjs <log> <command>`. */
export const windowStartLine = ({ title, cmd, args = [], log }) =>
  `start "${String(title).replace(/"/g, "")}" cmd.exe /k ${commandLine("node", [RUN_LOGGED, log, cmd, ...args])}`;

/**
 * Starts a long-running process that outlives this script, with its output in a log file. On
 * Windows it opens its own console window (so it survives this script exiting); the window
 * records its process id in name.pid next to the log, and this returns null. Elsewhere it runs
 * in its own process group and this returns its process id.
 */
export const startDetached = ({ cmd, args = [], cwd = process.cwd(), env, log, title = "RATION" }) => {
  fs.mkdirSync(path.dirname(log), { recursive: true });
  if (isWindows) {
    // The line is built by hand: Node's own quoting of a quoted title confuses `start`.
    const child = spawn("cmd.exe", ["/d", "/c", windowStartLine({ title, cmd, args, log })], {
      cwd,
      env: childEnv(env),
      detached: true,
      stdio: "ignore",
      windowsHide: false,
      windowsVerbatimArguments: true,
    });
    child.unref();
    return null;
  }
  fs.appendFileSync(log, `\n--- ${new Date().toISOString()} ${[cmd, ...args].join(" ")}\n`);
  const out = fs.openSync(log, "a");
  const child = spawn(cmd, args, { cwd, env: childEnv(env), detached: true, stdio: ["ignore", out, out] });
  child.unref();
  fs.closeSync(out);
  return child.pid;
};

// Window titles are "<system title> - <part>". taskkill matches "<title>*", so no part name may
// be the start of another one (and no system title the start of another system's).
export const PART_LABELS = { functions: "edge functions", web: "website", console: "business console", tunnel: "tunnel" };
/** A part's window title; `label` names a part that is not one of the above (a console extension's own Console). */
export const windowTitle = (profile, name, label) => `${profile.title} - ${label ?? PART_LABELS[name] ?? name}`;
export const logFile = (profile, name) => path.join(profile.dirs.logs, `${name}.log`);
/** The process id file beside a part's log (on Windows run-logged.mjs writes it there). */
const pidFile = (log) => `${log.replace(/\.log$/, "")}.pid`;

/**
 * Starts one part of a system (stopping its previous run first), in the system's code folder (or in
 * `cwd`). Its log (and process id file) is <logs>/<name>.log unless `log` names another file, and
 * `label` names its window when it is not one of PART_LABELS.
 */
export const startProcess = (profile, name, cmd, args, env = {}, { log = logFile(profile, name), label, cwd = profile.root } = {}) => {
  stopProcess(profile, name, { log, label });
  const pid = startDetached({ cmd, args, env, cwd, log, title: windowTitle(profile, name, label) });
  if (pid) fs.writeFileSync(pidFile(log), String(pid)); // on Windows the window writes it
};

/** True when a Windows process id still belongs to a console window (cmd.exe), not to something that reused the id. */
const isConsoleWindow = (pid) =>
  run("tasklist", ["/FI", `PID eq ${pid}`, "/FI", "IMAGENAME eq cmd.exe", "/FO", "CSV", "/NH"], { quiet: true, check: false }).toLowerCase().includes('"cmd.exe"');

/** Stops one part of a system (its log and label as it was started with; see startProcess). */
export function stopProcess(profile, name, { log = logFile(profile, name), label } = {}) {
  const file = pidFile(log);
  const pid = fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : "";
  if (isWindows) {
    // Each part runs in its own console window, which recorded its process id; the title is a
    // fallback (it does not match when Windows Terminal hosts the window).
    if (/^\d+$/.test(pid) && isConsoleWindow(pid)) run("taskkill", ["/PID", pid, "/T", "/F"], { quiet: true, check: false });
    run("taskkill", ["/FI", `WINDOWTITLE eq ${windowTitle(profile, name, label)}*`, "/T", "/F"], { quiet: true, check: false });
  } else if (/^\d+$/.test(pid)) {
    try {
      process.kill(-Number(pid), "SIGTERM");
    } catch {
      // already stopped
    }
  }
  fs.rmSync(file, { force: true });
}

/** Stops whatever is listening on a TCP port (Windows; elsewhere the pid files are enough). */
export const freePort = (port) => {
  if (!isWindows) return;
  const out = run("netstat", ["-ano"], { quiet: true, check: false });
  const pids = new Set();
  for (const line of out.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (cols[0] === "TCP" && cols[3] === "LISTENING" && cols[1].endsWith(`:${port}`) && cols[4] !== "0") pids.add(cols[4]);
  }
  for (const pid of pids) run("taskkill", ["/PID", pid, "/T", "/F"], { quiet: true, check: false });
};

// ---------------------------------------------------------------------------
// Health checks
// ---------------------------------------------------------------------------

/** Polls a URL until it returns one of the statuses or the time runs out. */
export const waitFor = async (url, okStatuses, seconds) => {
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (okStatuses.includes(res.status)) return true;
    } catch {
      // not up yet
    }
    await sleep(2000);
  }
  return false;
};

export const check = async (label, url, okStatuses = [200], timeoutMs = 5000) => {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    const ok = okStatuses.includes(res.status);
    console.log(`  ${ok ? green("✓") : red("✗")} ${label}${ok ? "" : `  (${url} -> ${res.status})`}`);
    return ok;
  } catch {
    console.log(`  ${red("✗")} ${label}  (${url} unreachable)`);
    return false;
  }
};

// ---------------------------------------------------------------------------
// Docker and questions
// ---------------------------------------------------------------------------

export const dockerUp = () => runStatus("docker", ["info"], { quiet: true }).status === 0;

/** Makes sure Docker runs. On Windows it starts Docker Desktop when needed and waits up to 5 minutes. */
export const ensureDocker = async () => {
  if (!has("docker")) fail("Docker is not installed. Install Docker Desktop and start it.");
  if (dockerUp()) return;
  const desktop = isWindows ? path.join(process.env.ProgramFiles || "C:\\Program Files", "Docker", "Docker", "Docker Desktop.exe") : null;
  if (!desktop || !fs.existsSync(desktop)) fail("Docker is installed but not running. Start Docker Desktop, wait for it to say 'running', then retry.");
  say("Starting Docker Desktop (this can take a few minutes)");
  spawn(desktop, [], { detached: true, stdio: "ignore" }).unref();
  for (let i = 0; i < 60; i++) {
    await sleep(5000);
    if (dockerUp()) return;
  }
  fail("Docker Desktop did not start within 5 minutes. Open it, wait for it to say 'running', then retry.");
};

/** Asks a question in the terminal and returns the trimmed answer. */
export const ask = async (question) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
};
