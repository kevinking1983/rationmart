// The systems on this computer: production (the main project) and the plug-in parts registered in
// systems.local.json, and which of them runs. Until market launch only one system runs at a time
// (the PC has 16 GB): a switch saves and stops the running system, then starts the other one, and
// remembers the choice in .active-system. "Production stays on" (switch --keep, from market
// launch) keeps production running beside whichever system is active. The scheduled tasks
// (start, watch, backup) act only on the systems that should be running.
//
//   systems.local.json  { "parts": { "<name>": { "kind": "system" | "console-extension", "dir": "<folder>",
//                       "run": "<script>", "log": "<file>" } } } (dir relative to the main project folder
//                       or absolute; log relative to dir, default .logs/server.log; written by a part's
//                       setup or attach: addPart; detaching takes it out again: removePart)
//   .active-system      { "system": "<name>", "keepProduction": false, "since": "<time>" } (a plain name also works)
//   .switching          while a switch runs (its busy mark, procs.mjs): the scheduled tasks wait, and no
//                       system starts by hand meanwhile
//
// These files are local to this computer and never committed. A part is driven only through its
// run script: node <dir>/<run> <start|stop|backup|watch>, which exits with 0 when it worked (a
// console extension is not switched to: every system's runner asks it, extension.mjs). When no
// person watches (the scheduled tasks), a part's output goes to its own log, never into the main
// project's logs: everything about a part stays with the part.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { busyNow, busyText, fail, holdBusy } from "./procs.mjs";

export const MAIN = "production";
export const PARTS_FILE = "systems.local.json";
export const STATE_FILE = ".active-system";
export const SWITCH_FILE = ".switching";
/** Carries a switch's mark on to the commands it runs (their start is not refused as "a switch is in progress"). */
const SWITCH_ENV = "RATION_SWITCH";
/** Words the switch command uses itself; no part may be called that. */
const RESERVED = new Set([MAIN, "switch", "active", "list", "start", "stop", "watch", "backup", "status"]);
const NAME = /^[a-z][a-z0-9-]*$/;

/** The attached parts: { name: { kind, dir (absolute), run } }. */
export const readParts = (root) => {
  const file = path.join(root, PARTS_FILE);
  if (!fs.existsSync(file)) return {};
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    fail(`${PARTS_FILE} is not valid JSON (${e instanceof Error ? e.message : e}). Fix it, or attach the parts again.`);
  }
  const parts = {};
  for (const [name, p] of Object.entries(data?.parts ?? {})) {
    if (!NAME.test(name) || RESERVED.has(name)) fail(`"${name}" in ${PARTS_FILE} cannot be a part's name (lowercase letters, digits and dashes; not ${[...RESERVED].join(", ")}).`);
    const dir = path.resolve(root, p?.dir ?? name);
    parts[name] = { kind: p?.kind ?? "system", dir, run: p?.run ?? "run.mjs", log: path.resolve(dir, p?.log ?? path.join(".logs", "server.log")) };
  }
  return parts;
};

/** A part's entry as it is written: kind, dir (relative to the main project when inside it), run, log. */
const partEntry = (root, entry) => {
  const rel = path.relative(root, path.resolve(root, entry.dir));
  const dir = rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel.split(path.sep).join("/") : path.resolve(root, entry.dir);
  return { kind: entry.kind ?? "system", dir, run: entry.run ?? "run.mjs", ...(entry.log ? { log: entry.log } : {}) };
};

const readPartsFile = (root) => {
  const file = path.join(root, PARTS_FILE);
  if (!fs.existsSync(file)) return { file, data: { parts: {} } };
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return { file, data: { ...data, parts: { ...(data?.parts ?? {}) } } };
  } catch (e) {
    fail(`${PARTS_FILE} is not valid JSON (${e instanceof Error ? e.message : e}). Fix it first; nothing was changed.`);
  }
};

/** Attaching: adds (or corrects) a part's entry in systems.local.json, keeping every other part. True when it changed. */
export const addPart = (root, name, entry) => {
  if (!NAME.test(name) || RESERVED.has(name)) fail(`"${name}" cannot be a part's name.`);
  const { file, data } = readPartsFile(root);
  const next = partEntry(root, entry);
  if (JSON.stringify(data.parts[name]) === JSON.stringify(next)) return false;
  data.parts[name] = next;
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  return true;
};

/**
 * Detaching: takes a part's entry out of systems.local.json (the file goes when no part is left)
 * and, when it was the active system, records production in its place, so nothing names the part
 * any more. Returns { removed, active } (active: the recorded choice was changed).
 */
export const removePart = (root, name) => {
  const { file, data } = readPartsFile(root);
  const removed = name in data.parts;
  if (removed) {
    delete data.parts[name];
    const rest = Object.keys(data).filter((k) => k !== "parts");
    if (!Object.keys(data.parts).length && !rest.length) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  }
  const state = readState(root);
  const active = state?.system === name;
  if (active) writeState(root, { system: MAIN, keepProduction: state.keepProduction });
  return { removed, active };
};

/** The main project's local exclude list (.git/info/exclude; never committed), also for a worktree's .git file. */
export const excludeFile = (root) => {
  const dotGit = path.join(root, ".git");
  let gitDir = dotGit;
  if (fs.existsSync(dotGit) && fs.statSync(dotGit).isFile()) {
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, "utf8"));
    if (m) gitDir = path.resolve(root, m[1]);
  }
  return path.join(gitDir, "info", "exclude");
};

/** Adds a line to the local exclude list once (a part's folder while it is attached). True when it was added. */
export const addExclude = (root, line) => {
  if (!fs.existsSync(path.join(root, ".git"))) return false;
  const file = excludeFile(root);
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  if (text.split(/\r?\n/).some((l) => l.trim() === line)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${text}${text && !text.endsWith("\n") ? "\n" : ""}${line}\n`);
  return true;
};

/** Takes lines out of the local exclude list; returns how many went. */
export const removeExclude = (root, lines) => {
  const file = excludeFile(root);
  if (!fs.existsSync(file)) return 0;
  const drop = new Set(lines.map((l) => l.trim()));
  const all = fs.readFileSync(file, "utf8").split(/\r?\n/);
  const kept = all.filter((l) => !drop.has(l.trim()));
  if (kept.length !== all.length) fs.writeFileSync(file, kept.join("\n"));
  return all.length - kept.length;
};

/** The recorded choice, or null when nothing was recorded yet. */
export const readState = (root) => {
  const file = path.join(root, STATE_FILE);
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : "";
  if (!text) return null;
  try {
    const s = JSON.parse(text);
    if (s && typeof s.system === "string" && NAME.test(s.system)) return { system: s.system, keepProduction: !!s.keepProduction, since: s.since ?? null };
  } catch {
    // a plain name
  }
  return NAME.test(text) ? { system: text, keepProduction: false, since: null } : null;
};

export const writeState = (root, state, now = new Date()) =>
  fs.writeFileSync(path.join(root, STATE_FILE), JSON.stringify({ system: state.system, keepProduction: !!state.keepProduction, since: now.toISOString() }, null, 2) + "\n");

/**
 * The choice in effect: production when nothing was recorded, or when the recorded part is no
 * longer attached (its folder left with it).
 */
export const activeState = (root, parts = readParts(root)) => {
  const state = readState(root);
  if (!state) return { system: MAIN, keepProduction: false, since: null, recorded: false };
  if (state.system !== MAIN && !parts[state.system]) return { system: MAIN, keepProduction: state.keepProduction, since: null, recorded: false, gone: state.system };
  return { ...state, recorded: true };
};

/** The systems that should be running for a choice, production first. */
export const runningSystems = (state) => [...(state.keepProduction || state.system === MAIN ? [MAIN] : []), ...(state.system === MAIN ? [] : [state.system])];

/** What a switch does: which systems to save and stop, which to start, and the new choice. */
export const planSwitch = (state, target, { keep = false, noKeep = false } = {}) => {
  const next = { system: target, keepProduction: keep ? true : noKeep ? false : !!state.keepProduction };
  const before = runningSystems(state);
  const after = runningSystems(next);
  return {
    next,
    stop: before.filter((s) => !after.includes(s)),
    start: after.filter((s) => !before.includes(s)),
    unchanged: state.system === next.system && !!state.keepProduction === next.keepProduction,
  };
};

const label = (name) => (name === MAIN ? "production" : `the ${name} system`);
const Label = (name) => (name === MAIN ? "Production" : `The ${name} system`);

/** The switch running now ({ what, since, pid }), unless it is the one that started this command; or null. */
export const switchInProgress = (root) => busyNow(path.join(root, SWITCH_FILE), SWITCH_ENV);

/**
 * Switches to `target`: saves (backup) and stops every system that should no longer run, records
 * the new choice, then starts what should now run. `exec(name, command)` runs one system's command
 * and returns its exit code. If saving or stopping fails, nothing else is changed.
 */
export const switchSystems = ({ root, target, keep = false, noKeep = false, exec, log = console.log }) => {
  if (keep && noKeep) fail("Use either --keep or --no-keep, not both.");
  const parts = readParts(root);
  if (!target || !NAME.test(target)) fail("Say which system: npm run switch -- production (or the name of an attached part).");
  if (target !== MAIN) {
    const part = parts[target];
    if (!part) fail(`${target} is not attached.`);
    if (part.kind !== "system") fail(`${target} is a ${part.kind}, not a system: it runs with a system and cannot be switched to.`);
    if (!fs.existsSync(path.join(part.dir, part.run))) fail(`${target} is not attached: ${path.join(part.dir, part.run)} is missing.`);
  }
  const state = activeState(root, parts);
  const plan = planSwitch(state, target, { keep, noKeep });
  if (plan.unchanged) {
    log(`${Label(target)} is already the active system. To (re)start it: node scripts/systems.mjs start`);
    return plan;
  }
  // One switch at a time; meanwhile the scheduled tasks wait and nothing starts by hand.
  const release = holdBusy(path.join(root, SWITCH_FILE), `the switch to ${label(target)}`, { who: "This computer", envVar: SWITCH_ENV });
  try {
    runSwitch({ root, target, parts, plan, exec, log });
  } finally {
    release();
  }
  return plan;
};

const runSwitch = ({ root, target, parts, plan, exec, log }) => {
  const attached = (name) => name === MAIN || !!parts[name];
  const stopCommand = (name) => (name === MAIN ? "npm run prod -- stop" : `node "${path.join(parts[name].dir, parts[name].run)}" stop`);
  // 1. Save the data of each system that stops. If that fails, nothing is stopped or switched.
  for (const name of plan.stop.filter(attached)) {
    log(`\n==> Saving the data of ${label(name)}`);
    if (exec(name, "backup") !== 0)
      fail(`Could not save the data of ${label(name)} (see above), so nothing was switched. Start it so its data can be saved, or stop it on purpose first (${stopCommand(name)}), then switch again.`);
  }
  // 2. Stop them (their data stays in Docker for their next start).
  for (const name of plan.stop.filter(attached)) {
    log(`\n==> Stopping ${label(name)} (data is kept)`);
    if (exec(name, "stop") !== 0) fail(`Could not stop ${label(name)} (see above). Nothing else was changed; stop it by hand and switch again.`);
  }
  // 3. Record the choice before starting, so the scheduled tasks look after the new system even if its first start fails.
  writeState(root, plan.next);
  // 4. Start what should now run.
  for (const name of plan.start) {
    log(`\n==> Starting ${label(name)}`);
    if (exec(name, "start") !== 0)
      fail(
        `${Label(target)} is now the active system, but ${name === target ? "it" : label(name)} did not start (see above). The scheduled check tries again every 10 minutes, or run: node scripts/systems.mjs start`,
      );
  }
  log(`\n${Label(target)} is now the active system.${plan.next.keepProduction && target !== MAIN ? " Production stays on as well." : ""}${plan.next.keepProduction && target === MAIN ? " Production stays on from now on, whichever system is active." : ""}`);
};

/** Runs one command (start, watch or backup) on every system that should be running; returns how many failed. */
export const forRunning = ({ root, command, exec, log = console.log }) => {
  const switching = switchInProgress(root);
  if (switching) {
    log(`Not this time: ${switching.what} is running (since ${switching.since}, process ${switching.pid}), so ${command} waits for the next run.`);
    return 0;
  }
  const parts = readParts(root);
  const state = activeState(root, parts);
  if (state.gone) log(`The recorded active system "${state.gone}" is not attached any more; acting on production.`);
  let failed = 0;
  for (const name of runningSystems(state)) if (exec(name, command) !== 0) failed++;
  return failed;
};

/**
 * How systems.mjs runs a system's command: production through scripts/prod.mjs, a part through its
 * run script. With a person watching (a terminal), everything shows on the screen. Otherwise (the
 * scheduled tasks, whose output the main project keeps in its log) a part's output goes to the
 * part's own log, and only "<name> <command>: exit <code>" is printed here.
 */
export const systemRunner = (root, parts = readParts(root), { watched = !!process.stdout.isTTY, log = console.log } = {}) => (name, command, flags = []) => {
  const script = name === MAIN ? path.join(root, "scripts", "prod.mjs") : path.join(parts[name].dir, parts[name].run);
  const cwd = name === MAIN ? root : parts[name].dir;
  // node itself, not through a shell: folders with spaces need no quoting here.
  const args = [script, command, ...flags];
  if (name === MAIN || watched) return spawnSync(process.execPath, args, { cwd, stdio: "inherit" }).status ?? 1;
  const file = parts[name].log;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const out = fs.openSync(file, "a");
  let status;
  try {
    fs.writeSync(out, `\n--- ${new Date().toISOString()} ${[command, ...flags].join(" ")}\n`);
    status = spawnSync(process.execPath, args, { cwd, stdio: ["ignore", out, out] }).status ?? 1;
  } finally {
    fs.closeSync(out);
  }
  log(`${name} ${command}: exit ${status} (its output is in its own log)`);
  return status;
};

/**
 * Why `name` must not start now (another system is the active one), or null. Used by a system's
 * own start and watch, so starting one by hand cannot run two systems at once by mistake.
 */
export const guardFor = (root, name) => {
  // A switch decides what runs; the commands it runs itself carry its mark and are not refused.
  const switching = switchInProgress(root);
  if (switching) return busyText("This computer", switching);
  let state;
  try {
    state = activeState(root);
  } catch {
    return null; // an unreadable systems.local.json is reported by the switch itself
  }
  if (!state.recorded || runningSystems(state).includes(name)) return null;
  return `${Label(state.system)} is the active system on this computer (one system at a time until market launch). To change over: npm run switch -- ${name}`;
};

/** After a system started by hand: record it as the active one when nothing (or a part no longer attached) was recorded. */
export const recordStarted = (root, name) => {
  let state;
  try {
    state = activeState(root);
  } catch {
    return;
  }
  if (!state.recorded) writeState(root, { system: name, keepProduction: state.keepProduction });
};

export const activeText = (root) => {
  const state = activeState(root);
  const also = state.keepProduction && state.system !== MAIN ? " (production stays on as well)" : state.keepProduction ? " (production stays on, whichever system is active)" : "";
  return `Active system: ${state.system}${also}.${state.recorded ? "" : " (Nothing recorded yet: production is the default.)"}`;
};

export const listText = (root) => {
  const parts = readParts(root);
  const state = activeState(root, parts);
  const running = runningSystems(state);
  const rows = [[MAIN, "main project (this folder)"], ...Object.entries(parts).map(([name, p]) => [name, `${p.kind}, ${p.dir}${fs.existsSync(path.join(p.dir, p.run)) ? "" : " (missing)"}`])];
  return [
    "Systems on this computer:",
    ...rows.map(([name, what]) => `  ${name.padEnd(12)} ${what}${running.includes(name) ? (name === state.system ? "  <- active" : "  <- stays on") : ""}`),
  ].join("\n");
};
