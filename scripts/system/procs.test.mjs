// node --test scripts/system/
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { production } from "../prod.mjs";
import { cmdSpecialsOutsideQuotes, fakeProfile, parseWindowsArgs, tmpDir } from "./fixtures.mjs";
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";

import {
  Failure,
  PART_LABELS,
  RUN_LOGGED,
  busyNow,
  commandLine,
  hideSecrets,
  holdBusy,
  isMain,
  isWindows,
  keyboardFree,
  markHolds,
  run,
  runHidingSecrets,
  runStatus,
  sleep,
  startDetached,
  startProcess,
  stopProcess,
  winQuote,
  windowStartLine,
  windowTitle,
  withBusy,
} from "./procs.mjs";
import { titlesClash } from "./profile.mjs";

// Arguments that break a Windows command line when they are not quoted.
const TRICKY = [
  "D:\\My Projects\\r\\infra\\production\\.workdir",
  "C:\\Program Files\\Tailscale\\tailscale.exe",
  "C:\\Users\\Ravi Kumar\\",
  "D:\\r\\demo-system\\data\\backups\\ration-demo-2026-10-30T22-15-03-files\\.",
  "",
  "plain",
  "--https=8443",
  "WINDOWTITLE eq RATION production - website*",
  "https://example.com/build.apk?a=1&b=2",
  "a\\\\b c",
  "tab\there",
  "x|y<z>w^v(u)",
  "TS_HOSTNAME=ration-prod",
];

test("Windows quoting: every argument comes through to the program exactly", () => {
  for (const arg of TRICKY) assert.deepEqual(parseWindowsArgs(winQuote(arg)), [arg], `argument ${JSON.stringify(arg)}`);
  const line = commandLine("C:\\Program Files\\nodejs\\node.exe", TRICKY);
  assert.deepEqual(parseWindowsArgs(line), ["C:\\Program Files\\nodejs\\node.exe", ...TRICKY]);
  // cmd.exe sees no & | < > ^ ( ) outside quotes, so it runs exactly one command.
  assert.deepEqual(cmdSpecialsOutsideQuotes(line), []);
  // Plain words stay readable.
  assert.equal(commandLine("npx", ["supabase", "start", "--workdir", "D:\\r\\infra\\production\\.workdir"]), "npx supabase start --workdir D:\\r\\infra\\production\\.workdir");
  assert.equal(winQuote("D:\\My Projects\\r\\"), '"D:\\My Projects\\r\\\\"');
  // A double quote inside an argument would confuse cmd.exe: refused instead of passed on wrongly.
  assert.throws(() => winQuote('say "hi"'), /double quote/);
});

test("Windows windows: start \"<title>\" cmd.exe /k node run-logged.mjs <log> <command>, every path quoted", () => {
  const log = "D:\\My Projects\\r\\infra\\production\\.logs\\web.log";
  const args = ["node_modules\\next\\dist\\bin\\next", "start", "apps\\web", "--port", "3300"];
  const line = windowStartLine({ title: windowTitle(production, "web"), cmd: "node", args, log });
  assert.ok(line.startsWith('start "RATION production - website" cmd.exe /k node '), line);
  const rest = line.slice(line.indexOf("/k ") + 3);
  assert.deepEqual(parseWindowsArgs(rest), ["node", RUN_LOGGED, log, "node", ...args]);
  assert.deepEqual(cmdSpecialsOutsideQuotes(line.slice(line.indexOf(" cmd.exe"))), []);
  assert.equal(path.basename(RUN_LOGGED), "run-logged.mjs");
  assert.ok(fs.existsSync(RUN_LOGGED));
  // A quote in a title would end it early.
  assert.ok(windowStartLine({ title: 'a "b"', cmd: "x", log: "l" }).startsWith('start "a b" '));
});

test("window titles: <system title> - <part>, and no title is the start of another (taskkill matches title*)", () => {
  const part = fakeProfile({ title: "RATION demo system" });
  const titles = [production, part].flatMap((p) => Object.keys(PART_LABELS).map((name) => windowTitle(p, name)));
  assert.ok(titles.includes("RATION production - website"));
  assert.ok(titles.includes("RATION demo system - business console"));
  for (const a of titles) for (const b of titles) if (a !== b) assert.equal(titlesClash(a, b), false, `${a} / ${b}`);
});

test("run: arguments with spaces and special characters reach the program unchanged; exit codes", () => {
  const args = ["C:\\Program Files\\x", "a&b", "", "two words", "--https=443"];
  const out = run(process.execPath, ["-e", "process.stdout.write(JSON.stringify(process.argv.slice(1)))", ...args], { quiet: true });
  assert.deepEqual(JSON.parse(out), args);
  assert.equal(runStatus(process.execPath, ["-e", "process.exit(3)"], { quiet: true }).status, 3);
  assert.throws(() => run(process.execPath, ["-e", "process.exit(2)"], { quiet: true }), /exited with 2/);
  assert.equal(run(process.execPath, ["-e", "process.exit(2)"], { quiet: true, check: false }), "");
  // Input goes in on stdin; secrets passed in env never appear on the command line.
  assert.equal(run(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], { quiet: true, input: "select 1;\n" }), "select 1;\n");
  assert.equal(run(process.execPath, ["-e", "process.stdout.write(process.env.TS_AUTHKEY)"], { quiet: true, env: { TS_AUTHKEY: "tskey-auth-secret" } }), "tskey-auth-secret");
});

test("long-running parts: started in their own process group with output in the log", { skip: isWindows && "opens a console window on Windows" }, async () => {
  const dir = tmpDir();
  const log = path.join(dir, "logs", "part.log");
  const pid = startDetached({ cmd: process.execPath, args: ["-e", "console.log('hello from ' + process.env.PART_NAME)"], env: { PART_NAME: "the part" }, cwd: dir, log, title: "RATION unit test - part" });
  assert.ok(Number.isInteger(pid));
  for (let i = 0; i < 50 && !fs.readFileSync(log, "utf8").includes("hello from the part"); i++) await sleep(100);
  const text = fs.readFileSync(log, "utf8");
  assert.match(text, /^\n--- \d{4}-\d{2}-\d{2}T/);
  assert.match(text, /hello from the part/);
});

test("a part with a log of its own elsewhere (a console extension's own Console): its process id file beside that log, its own window title", { skip: isWindows && "opens a console window on Windows" }, async () => {
  const p = fakeProfile();
  const log = path.join(tmpDir(), "part data", "logs", "unit-console.log");
  startProcess(p, "console-extension", process.execPath, ["-e", "console.log('own console up'); setTimeout(() => {}, 30000)"], {}, { log, label: "panel" });
  for (let i = 0; i < 50 && !(fs.existsSync(log) && fs.readFileSync(log, "utf8").includes("own console up")); i++) await sleep(100);
  assert.match(fs.readFileSync(log, "utf8"), /own console up/);
  const pidFile = log.replace(/\.log$/, ".pid");
  const pid = Number(fs.readFileSync(pidFile, "utf8"));
  assert.ok(Number.isInteger(pid));
  assert.ok(!fs.existsSync(path.join(p.dirs.logs, "console-extension.log")), "nothing in the system's own logs");
  assert.equal(windowTitle(p, "console-extension", "panel"), "RATION unit test - panel");
  stopProcess(p, "console-extension", { log, label: "panel" });
  assert.ok(!fs.existsSync(pidFile));
  let alive = true;
  for (let i = 0; i < 50 && alive; i++) {
    try {
      process.kill(pid, 0);
      await sleep(100);
    } catch {
      alive = false;
    }
  }
  assert.equal(alive, false, "stopped");
});

test("scripts imported by the tests do not run their commands", () => {
  assert.equal(isMain(new URL("../prod.mjs", import.meta.url).href), false);
  assert.equal(isMain(import.meta.url), true);
});

test("keys are hidden in what a command prints: the system's own, Supabase secret keys, tokens, hex keys", () => {
  const own = "jwt-secret-for-tests-0123456789";
  const table = [
    "│ Publishable │ sb_publishable_abc │",
    "│ Secret      │ sb_secret_N7UND0Ugj-Uodkm0Hg_xSvEMPvz │",
    `│ JWT secret  │ ${own} │`,
    "│ Anon key    │ eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.c2lnbmF0dXJl │",
    `│ Secret Key  │ ${"850181e4".repeat(8)} │`,
    "Pulling image public.ecr.aws/supabase/postgres:17 ... done",
  ].join("\n");
  const shown = hideSecrets(table, [own, ""]);
  for (const key of ["sb_secret_N7UND", own, "eyJhbGci", "850181e4"]) assert.ok(!shown.includes(key), key);
  assert.match(shown, /sb_secret_\(hidden\)/);
  assert.match(shown, /Pulling image public\.ecr\.aws\/supabase\/postgres:17 \.\.\. done/);
  assert.match(shown, /sb_publishable_abc/, "a public key may show");
});

test("a command that prints keys: its output shows as it comes, with every key hidden", async () => {
  const own = "own-secret-for-tests-0123456789";
  const script = `process.stdout.write("starting\\r50%\\r100%\\n"); console.log("Secret │ sb_secret_abcdefghijklmnop_12345678"); console.error("jwt ${own}"); process.exit(3)`;
  const shown = spawnSync(process.execPath, ["--input-type=module", "-e", `import { runHidingSecrets } from ${JSON.stringify(new URL("./procs.mjs", import.meta.url).href)};
    const code = await runHidingSecrets(process.execPath, ["-e", ${JSON.stringify(script)}], { secrets: [${JSON.stringify(own)}], check: false });
    console.log("exit " + code);`], { encoding: "utf8" });
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /starting\r50%\r100%\n/);
  assert.match(shown.stdout, /Secret │ sb_secret_\(hidden\)/);
  assert.match(shown.stdout, /exit 3/);
  assert.match(shown.stderr, /jwt \(hidden\)/);
  assert.ok(!(shown.stdout + shown.stderr).includes(own));
  assert.ok(!(shown.stdout + shown.stderr).includes("abcdefghijklmnop"));
  await assert.rejects(() => runHidingSecrets(process.execPath, ["-e", "process.exit(2)"]), /exited with 2/);
});

/** A node process that waits (to hold a busy mark as another command would), and stops it. */
const otherProcess = () => {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  return { pid: child.pid, stop: () => child.kill() };
};
const mark = (extra = {}) => ({ what: "start", pid: process.pid, since: new Date().toISOString(), boot: Date.now() - os.uptime() * 1000, token: "t", ...extra });

test("busy marks: they count while their process runs, since this computer started, for six hours at most", () => {
  const alive = () => true;
  const dead = () => false;
  const boot = Date.now() - os.uptime() * 1000;
  assert.equal(markHolds(mark(), { alive, boot }), true);
  assert.equal(markHolds(mark(), { alive: dead, boot }), false, "its process is gone");
  assert.equal(markHolds(mark({ boot: boot - 3600_000 }), { alive, boot }), false, "made before the computer last started");
  assert.equal(markHolds(mark({ since: new Date(Date.now() - 7 * 3600_000).toISOString() }), { alive, boot }), false, "older than six hours");
  assert.equal(markHolds(null, { alive, boot }), false);
  assert.equal(markHolds({ what: "x" }, { alive, boot }), false, "a damaged mark");
});

test("busy marks: a second command on the same system is refused and told what runs; the mark ends with the command", async () => {
  const file = path.join(tmpDir(), "work", "busy.json");
  const other = otherProcess();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(mark({ what: "update", pid: other.pid, token: "someone-else" })));
    assert.equal(busyNow(file).what, "update");
    assert.throws(
      () => holdBusy(file, "start", { who: "RATION demo system" }),
      (e) => e instanceof Failure && /^RATION demo system is busy: update \(since \d{2}.\d{2}.*, process \d+\) is still running\. Try again when it has finished\.$/.test(e.message),
    );
  } finally {
    other.stop();
  }
  // Its process ended: the mark no longer counts, and a new command takes over.
  for (let i = 0; i < 50 && busyNow(file); i++) await sleep(100);
  assert.equal(busyNow(file), null);
  const order = [];
  await withBusy(file, "restore", async () => {
    order.push(JSON.parse(fs.readFileSync(file, "utf8")).what);
    // The same process (restore starts the system itself) carries on inside its own mark.
    await withBusy(file, "start", async () => order.push("inner"));
    assert.ok(fs.existsSync(file), "the inner command left the outer mark alone");
  });
  assert.deepEqual(order, ["restore", "inner"]);
  assert.ok(!fs.existsSync(file), "the mark ends with the command");
  assert.equal(process.env.RATION_BUSY, undefined);
  // A failing command ends its mark too.
  await assert.rejects(() => withBusy(file, "backup", async () => { throw new Failure("disk full"); }), /disk full/);
  assert.ok(!fs.existsSync(file));
});

test("busy marks: a command started by the holder (an update's own start --build) carries the mark on", () => {
  const file = path.join(tmpDir(), "busy.json");
  const release = holdBusy(file, "update");
  try {
    const procsUrl = JSON.stringify(new URL("./procs.mjs", import.meta.url).href);
    const child = (env) =>
      spawnSync(process.execPath, ["--input-type=module", "-e", `import { holdBusy } from ${procsUrl}; try { holdBusy(${JSON.stringify(file)}, "start")(); console.log("went ahead"); } catch (e) { console.log(e.message); }`], {
        encoding: "utf8",
        env,
      }).stdout;
    assert.match(child(process.env), /went ahead/);
    assert.ok(fs.existsSync(file), "the child did not end its parent's mark");
    const { RATION_BUSY, ...without } = process.env;
    assert.ok(RATION_BUSY);
    assert.match(child(without), /is busy: update/);
  } finally {
    release();
  }
});

test("Docker never gets the keyboard (a prompt's answer read before could hang it on Windows)", () => {
  assert.equal(keyboardFree("docker"), true);
  assert.equal(keyboardFree("docker.exe"), true);
  assert.equal(keyboardFree("npm"), false);
  assert.equal(keyboardFree("cloudflared"), false);
  // A child that would wait for the keyboard finishes at once: its input is closed.
  const res = runStatus(process.execPath, ["-e", "process.stdin.resume(); process.stdin.on('end', () => process.exit(0));"], { noInput: true });
  assert.equal(res.status, 0);
});
