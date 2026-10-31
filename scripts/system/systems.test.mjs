// node --test scripts/system/
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { spawn, spawnSync } from "node:child_process";
import os from "node:os";

import { tmpDir } from "./fixtures.mjs";
import { Failure } from "./procs.mjs";
import {
  MAIN,
  STATE_FILE,
  SWITCH_FILE,
  activeState,
  activeText,
  addExclude,
  addPart,
  excludeFile,
  forRunning,
  guardFor,
  listText,
  planSwitch,
  readParts,
  readState,
  recordStarted,
  removeExclude,
  removePart,
  runningSystems,
  switchInProgress,
  switchSystems,
  systemRunner,
  writeState,
} from "./systems.mjs";

/** A main project folder with a system attached (its run script present) and a console extension. */
const project = ({ state, parts = true } = {}) => {
  const root = tmpDir();
  if (parts) {
    fs.mkdirSync(path.join(root, "demo-system"), { recursive: true });
    fs.writeFileSync(path.join(root, "demo-system", "run.mjs"), "");
    fs.writeFileSync(
      path.join(root, "systems.local.json"),
      JSON.stringify({ parts: { demo: { kind: "system", dir: "demo-system", run: "run.mjs", log: "data/.logs/server.log" }, panel: { kind: "console-extension", dir: "panel" } } }),
    );
  }
  if (state) writeState(root, state);
  return root;
};

/** Pretends to be the systems: records each command, and fails the ones listed. */
const fakeSystems = (failing = []) => {
  const calls = [];
  return { calls, exec: (name, command) => (calls.push(`${name} ${command}`), failing.includes(`${name} ${command}`) ? 1 : 0) };
};

const quiet = () => {};
const state = (root) => {
  const s = readState(root);
  return s && { system: s.system, keepProduction: s.keepProduction };
};

test("parts: read from systems.local.json with absolute folders; mistakes are reported", () => {
  const root = project();
  const parts = readParts(root);
  assert.deepEqual(parts.demo, { kind: "system", dir: path.join(root, "demo-system"), run: "run.mjs", log: path.join(root, "demo-system", "data", ".logs", "server.log") });
  assert.equal(parts.panel.kind, "console-extension");
  // Without its own log named, a part's output goes to .logs/server.log in its folder.
  assert.equal(parts.panel.log, path.join(root, "panel", ".logs", "server.log"));
  assert.deepEqual(readParts(project({ parts: false })), {});
  const bad = project({ parts: false });
  fs.writeFileSync(path.join(bad, "systems.local.json"), "{ not json");
  assert.throws(() => readParts(bad), (e) => e instanceof Failure && /not valid JSON/.test(e.message));
  fs.writeFileSync(path.join(bad, "systems.local.json"), JSON.stringify({ parts: { list: { dir: "x" } } }));
  assert.throws(() => readParts(bad), /cannot be a part's name/);
});

test("the recorded choice: JSON or a plain name; production when nothing (or a detached part) is recorded", () => {
  const root = project();
  assert.equal(readState(root), null);
  assert.equal(activeState(root).system, MAIN);
  fs.writeFileSync(path.join(root, STATE_FILE), "demo\n");
  assert.deepEqual(state(root), { system: "demo", keepProduction: false });
  writeState(root, { system: "demo", keepProduction: true });
  assert.deepEqual(state(root), { system: "demo", keepProduction: true });
  assert.match(fs.readFileSync(path.join(root, STATE_FILE), "utf8"), /"since": "\d{4}-/);
  fs.writeFileSync(path.join(root, STATE_FILE), "{ garbage");
  assert.equal(readState(root), null);
  const gone = project({ parts: false, state: { system: "demo" } });
  assert.deepEqual([activeState(gone).system, activeState(gone).gone], [MAIN, "demo"]);
});

test("what should run: the active system, and production first when it stays on", () => {
  assert.deepEqual(runningSystems({ system: MAIN, keepProduction: false }), [MAIN]);
  assert.deepEqual(runningSystems({ system: MAIN, keepProduction: true }), [MAIN]);
  assert.deepEqual(runningSystems({ system: "demo", keepProduction: false }), ["demo"]);
  assert.deepEqual(runningSystems({ system: "demo", keepProduction: true }), [MAIN, "demo"]);
});

test("switch plans", () => {
  const plan = (from, keepProduction, to, opts) => {
    const p = planSwitch({ system: from, keepProduction }, to, opts);
    return { stop: p.stop, start: p.start, next: p.next, unchanged: p.unchanged };
  };
  assert.deepEqual(plan(MAIN, false, "demo"), { stop: [MAIN], start: ["demo"], next: { system: "demo", keepProduction: false }, unchanged: false });
  assert.deepEqual(plan("demo", false, MAIN), { stop: ["demo"], start: [MAIN], next: { system: MAIN, keepProduction: false }, unchanged: false });
  assert.deepEqual(plan(MAIN, false, "demo", { keep: true }), { stop: [], start: ["demo"], next: { system: "demo", keepProduction: true }, unchanged: false });
  assert.deepEqual(plan("demo", true, MAIN), { stop: ["demo"], start: [], next: { system: MAIN, keepProduction: true }, unchanged: false });
  assert.deepEqual(plan(MAIN, true, "demo"), { stop: [], start: ["demo"], next: { system: "demo", keepProduction: true }, unchanged: false });
  assert.deepEqual(plan("demo", true, "demo", { noKeep: true }), { stop: [MAIN], start: [], next: { system: "demo", keepProduction: false }, unchanged: false });
  assert.deepEqual(plan(MAIN, false, MAIN, { keep: true }), { stop: [], start: [], next: { system: MAIN, keepProduction: true }, unchanged: false });
  assert.equal(plan("demo", false, "demo").unchanged, true);
});

test("switch production -> demo: save production, stop it, record, start the demo system", () => {
  const root = project();
  const { calls, exec } = fakeSystems();
  switchSystems({ root, target: "demo", exec, log: quiet });
  assert.deepEqual(calls, ["production backup", "production stop", "demo start"]);
  assert.deepEqual(state(root), { system: "demo", keepProduction: false });
});

test("switch demo -> production: save and stop the demo system, start production", () => {
  const root = project({ state: { system: "demo" } });
  const { calls, exec } = fakeSystems();
  switchSystems({ root, target: MAIN, exec, log: quiet });
  assert.deepEqual(calls, ["demo backup", "demo stop", "production start"]);
  assert.deepEqual(state(root), { system: MAIN, keepProduction: false });
});

test("--keep: production stays on, from now on", () => {
  const root = project();
  const sys = fakeSystems();
  switchSystems({ root, target: "demo", keep: true, exec: sys.exec, log: quiet });
  assert.deepEqual(sys.calls, ["demo start"]);
  assert.deepEqual(state(root), { system: "demo", keepProduction: true });
  // Back to production: only the demo system stops; production is already running.
  const back = fakeSystems();
  switchSystems({ root, target: MAIN, exec: back.exec, log: quiet });
  assert.deepEqual(back.calls, ["demo backup", "demo stop"]);
  assert.deepEqual(state(root), { system: MAIN, keepProduction: true });
  // And to the demo system again without --keep: production still stays on.
  const again = fakeSystems();
  switchSystems({ root, target: "demo", exec: again.exec, log: quiet });
  assert.deepEqual(again.calls, ["demo start"]);
  // --no-keep goes back to one system at a time.
  const one = fakeSystems();
  switchSystems({ root, target: "demo", noKeep: true, exec: one.exec, log: quiet });
  assert.deepEqual(one.calls, ["production backup", "production stop"]);
  assert.deepEqual(state(root), { system: "demo", keepProduction: false });
});

test("market launch: switch production --keep records it without stopping or starting anything", () => {
  const root = project();
  const sys = fakeSystems();
  switchSystems({ root, target: MAIN, keep: true, exec: sys.exec, log: quiet });
  assert.deepEqual(sys.calls, []);
  assert.deepEqual(state(root), { system: MAIN, keepProduction: true });
});

test("switching to the system that is already active does nothing", () => {
  const root = project({ state: { system: "demo" } });
  const sys = fakeSystems();
  const lines = [];
  switchSystems({ root, target: "demo", exec: sys.exec, log: (l) => lines.push(l) });
  assert.deepEqual(sys.calls, []);
  assert.match(lines.join("\n"), /already the active system/);
});

test("a part that is not attached, not a system, or missing its folder cannot be switched to", () => {
  const root = project();
  const sys = fakeSystems();
  assert.throws(() => switchSystems({ root, target: "nope", exec: sys.exec, log: quiet }), (e) => e instanceof Failure && e.message === "nope is not attached.");
  assert.throws(() => switchSystems({ root, target: "panel", exec: sys.exec, log: quiet }), /console-extension, not a system/);
  fs.rmSync(path.join(root, "demo-system", "run.mjs"));
  assert.throws(() => switchSystems({ root, target: "demo", exec: sys.exec, log: quiet }), /demo is not attached/);
  assert.throws(() => switchSystems({ root, target: "demo", keep: true, noKeep: true, exec: sys.exec, log: quiet }), /either --keep or --no-keep/);
  assert.deepEqual(sys.calls, []);
  assert.equal(readState(root), null);
});

test("if the data cannot be saved, nothing is stopped or switched", () => {
  const root = project();
  const sys = fakeSystems(["production backup"]);
  assert.throws(() => switchSystems({ root, target: "demo", exec: sys.exec, log: quiet }), /Could not save the data of production/);
  assert.deepEqual(sys.calls, ["production backup"]);
  assert.equal(readState(root), null);
});

test("if the running system cannot be stopped, the choice is not changed", () => {
  const root = project({ state: { system: MAIN } });
  const sys = fakeSystems(["production stop"]);
  assert.throws(() => switchSystems({ root, target: "demo", exec: sys.exec, log: quiet }), /Could not stop production/);
  assert.deepEqual(sys.calls, ["production backup", "production stop"]);
  assert.deepEqual(state(root), { system: MAIN, keepProduction: false });
});

test("if the new system does not start, it stays the active one so the scheduled check retries", () => {
  const root = project();
  const sys = fakeSystems(["demo start"]);
  assert.throws(() => switchSystems({ root, target: "demo", exec: sys.exec, log: quiet }), /did not start/);
  assert.deepEqual(state(root), { system: "demo", keepProduction: false });
});

test("scheduled tasks act on what should be running, production first", () => {
  const root = project({ state: { system: "demo", keepProduction: true } });
  const sys = fakeSystems(["demo backup"]);
  assert.equal(forRunning({ root, command: "start", exec: sys.exec, log: quiet }), 0);
  assert.equal(forRunning({ root, command: "backup", exec: sys.exec, log: quiet }), 1);
  assert.deepEqual(sys.calls, ["production start", "demo start", "production backup", "demo backup"]);
  // Nothing recorded: production. A recorded part that left: production, with a note.
  const fresh = fakeSystems();
  forRunning({ root: project(), command: "watch", exec: fresh.exec, log: quiet });
  assert.deepEqual(fresh.calls, ["production watch"]);
  const gone = fakeSystems();
  const lines = [];
  forRunning({ root: project({ parts: false, state: { system: "demo" } }), command: "watch", exec: gone.exec, log: (l) => lines.push(l) });
  assert.deepEqual(gone.calls, ["production watch"]);
  assert.match(lines.join("\n"), /"demo" is not attached any more/);
});

test("a system started by hand while another is active is refused; the first start is recorded", () => {
  const root = project();
  assert.equal(guardFor(root, MAIN), null);
  recordStarted(root, MAIN);
  assert.deepEqual(state(root), { system: MAIN, keepProduction: false });
  writeState(root, { system: "demo" });
  assert.match(guardFor(root, MAIN), /The demo system is the active system .* npm run switch -- production/);
  assert.equal(guardFor(root, "demo"), null);
  recordStarted(root, MAIN); // does not overwrite a recorded choice
  assert.deepEqual(state(root), { system: "demo", keepProduction: false });
  writeState(root, { system: "demo", keepProduction: true });
  assert.equal(guardFor(root, MAIN), null);
  // The recorded part was detached: production may start, and becomes the recorded one.
  const gone = project({ parts: false, state: { system: "demo" } });
  assert.equal(guardFor(gone, MAIN), null);
  recordStarted(gone, MAIN);
  assert.deepEqual(state(gone), { system: MAIN, keepProduction: false });
});

test("active and list texts", () => {
  const root = project({ state: { system: "demo", keepProduction: true } });
  assert.equal(activeText(root), "Active system: demo (production stays on as well).");
  const list = listText(root);
  assert.match(list, /production\s+main project \(this folder\)\s+<- stays on/);
  assert.match(list, /demo\s+system, .*demo-system\s+<- active/);
  assert.match(list, /panel\s+console-extension, .*panel \(missing\)/);
  assert.match(activeText(project()), /Nothing recorded yet: production is the default/);
});

test("systems are run with node itself: production through scripts/prod.mjs, a part through its run script (folders with spaces)", () => {
  const root = project();
  const record = (file) => `require("node:fs").writeFileSync(${JSON.stringify(file)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() })); process.exit(process.argv[2] === "backup" ? 4 : 0);`;
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  const prodOut = path.join(root, "prod-call.json");
  const partOut = path.join(root, "part-call.json");
  fs.writeFileSync(path.join(root, "scripts", "prod.mjs"), `import { createRequire } from "node:module"; const require = createRequire(import.meta.url); ${record(prodOut)}`);
  fs.writeFileSync(path.join(root, "demo-system", "run.mjs"), `import { createRequire } from "node:module"; const require = createRequire(import.meta.url); ${record(partOut)}`);
  const exec = systemRunner(root, undefined, { watched: true });
  // Real paths on both sides: Windows may name the temporary folder in its short 8.3 form.
  const call = (file) => {
    const c = JSON.parse(fs.readFileSync(file, "utf8"));
    return { args: c.args, cwd: fs.realpathSync(c.cwd) };
  };
  assert.equal(exec(MAIN, "start", ["--build"]), 0);
  assert.deepEqual(call(prodOut), { args: ["start", "--build"], cwd: fs.realpathSync(root) });
  assert.equal(exec("demo", "backup"), 4);
  assert.deepEqual(call(partOut), { args: ["backup"], cwd: fs.realpathSync(path.join(root, "demo-system")) });
});

/** A switch's busy mark as another running switch leaves it (held by a live node process). */
const otherSwitch = (root) => {
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  fs.writeFileSync(path.join(root, SWITCH_FILE), JSON.stringify({ what: "the switch to the demo system", pid: other.pid, since: new Date().toISOString(), boot: Date.now() - os.uptime() * 1000, token: "another-switch" }));
  return () => other.kill();
};

test("a switch holds its mark while it runs; the systems it starts are not refused, nothing else starts meanwhile", () => {
  const root = project();
  const seen = [];
  const exec = (name, command) => {
    // What a system's own start sees during the switch: the switch is running, but this is its own command.
    seen.push(`${name} ${command}: ${fs.existsSync(path.join(root, SWITCH_FILE)) ? "marked" : "not marked"}, guard ${guardFor(root, name) ?? "ok"}`);
    return 0;
  };
  switchSystems({ root, target: "demo", exec, log: quiet });
  assert.deepEqual(seen, ["production backup: marked, guard ok", "production stop: marked, guard ok", "demo start: marked, guard ok"]);
  assert.ok(!fs.existsSync(path.join(root, SWITCH_FILE)), "the mark ends with the switch");
  assert.equal(process.env.RATION_SWITCH, undefined);
  // It ends when the switch fails too.
  assert.throws(() => switchSystems({ root, target: MAIN, exec: () => 1, log: quiet }), /Could not save the data/);
  assert.ok(!fs.existsSync(path.join(root, SWITCH_FILE)));
});

test("while another switch runs: a second switch, a start by hand and the scheduled tasks wait", () => {
  const root = project();
  const stop = otherSwitch(root);
  try {
    assert.equal(switchInProgress(root).what, "the switch to the demo system");
    const sys = fakeSystems();
    assert.throws(() => switchSystems({ root, target: "demo", exec: sys.exec, log: quiet }), (e) => e instanceof Failure && /^This computer is busy: the switch to the demo system/.test(e.message));
    assert.match(guardFor(root, MAIN), /^This computer is busy: the switch to the demo system .* is still running/);
    const lines = [];
    assert.equal(forRunning({ root, command: "watch", exec: sys.exec, log: (l) => lines.push(l) }), 0);
    assert.deepEqual(sys.calls, []);
    assert.match(lines.join("\n"), /Not this time: the switch to the demo system is running .*, so watch waits for the next run\./);
    // A command the running switch started itself carries its mark on.
    process.env.RATION_SWITCH = "another-switch";
    try {
      assert.equal(guardFor(root, MAIN), null);
    } finally {
      delete process.env.RATION_SWITCH;
    }
  } finally {
    stop();
  }
});

test("scheduled tasks (nobody watching): a part's output goes to its own log, never into the main project's", () => {
  const root = project();
  const say = 'console.log("Tester 91 98000 00001 admin Ravi"); console.error("a warning"); process.exit(process.argv[2] === "backup" ? 4 : 0);';
  fs.writeFileSync(path.join(root, "demo-system", "run.mjs"), say);
  const lines = [];
  const exec = systemRunner(root, undefined, { watched: false, log: (l) => lines.push(l) });
  assert.equal(exec("demo", "start"), 0);
  assert.equal(exec("demo", "backup"), 4);
  assert.deepEqual(lines, ["demo start: exit 0 (its output is in its own log)", "demo backup: exit 4 (its output is in its own log)"]);
  const log = fs.readFileSync(path.join(root, "demo-system", "data", ".logs", "server.log"), "utf8");
  assert.match(log, /--- \d{4}-.* start\nTester 91 98000 00001 admin Ravi\na warning\n/);
  assert.match(log, /--- \d{4}-.* backup\n/);
  // Run as systems.mjs runs it under a scheduled task (its output piped into the main project's log).
  fs.mkdirSync(path.join(root, "scripts", "system"), { recursive: true });
  for (const f of ["systems.mjs", "procs.mjs"]) fs.copyFileSync(new URL(`./${f}`, import.meta.url), path.join(root, "scripts", "system", f));
  fs.copyFileSync(new URL("../systems.mjs", import.meta.url), path.join(root, "scripts", "systems.mjs"));
  writeState(root, { system: "demo" });
  const res = spawnSync(process.execPath, [path.join(root, "scripts", "systems.mjs"), "start"], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), "demo start: exit 0 (its output is in its own log)");
  assert.ok(!res.stdout.includes("98000") && !res.stderr.includes("98000"));
});

test("attaching and detaching a part: its entry and its line in .git/info/exclude come and go; nothing names it afterwards", () => {
  const root = project({ state: { system: "demo", keepProduction: true } });
  fs.mkdirSync(path.join(root, ".git", "info"), { recursive: true });
  fs.writeFileSync(path.join(root, ".git", "info", "exclude"), "# local\n");
  assert.equal(addPart(root, "other", { kind: "system", dir: path.join(root, "other part"), log: "data/.logs/server.log" }), true);
  assert.equal(addPart(root, "other", { kind: "system", dir: path.join(root, "other part"), log: "data/.logs/server.log" }), false, "the same entry again changes nothing");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "systems.local.json"), "utf8")).parts.other, { kind: "system", dir: "other part", run: "run.mjs", log: "data/.logs/server.log" });
  assert.equal(addExclude(root, "other part/"), true);
  assert.equal(addExclude(root, "other part/"), false);
  assert.equal(excludeFile(root), path.join(root, ".git", "info", "exclude"));
  assert.throws(() => addPart(root, "switch", { dir: "x" }), Failure);

  // The active part leaves: production is recorded in its place, keeping "production stays on".
  assert.deepEqual(removePart(root, "demo"), { removed: true, active: true });
  assert.deepEqual(state(root), { system: MAIN, keepProduction: true });
  assert.deepEqual(Object.keys(readParts(root)).sort(), ["other", "panel"]);
  assert.deepEqual(removePart(root, "demo"), { removed: false, active: false }, "again: nothing to do");
  assert.equal(removeExclude(root, ["other part/", "never there/"]), 1);
  assert.equal(fs.readFileSync(path.join(root, ".git", "info", "exclude"), "utf8"), "# local\n");
  // The last part gone: the file goes too.
  removePart(root, "other");
  removePart(root, "panel");
  assert.equal(fs.existsSync(path.join(root, "systems.local.json")), false);
  assert.ok(!fs.readFileSync(path.join(root, STATE_FILE), "utf8").includes("demo"));
});
