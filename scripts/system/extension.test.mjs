// node --test scripts/system/
// The runner's side of the Console extension contract (extension.mjs), with fake parts.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";

import { appTargets, buildApps, clearOtherTypes, extensionBuilds, readBuilt, removeExtensionBuilds, staleTargets, startApps, stopApps, targetEnv } from "./apps.mjs";
import {
  EXTENSION_DIST_DIR,
  askConsoleEnv,
  PRIVATE_EXTENSION_PORT,
  backupExtension,
  closePrivateExtension,
  extensionStatus,
  extensionSummary,
  findExtension,
  openPrivateExtension,
  partCommand,
  prepareExtension,
  readConsoleEnv,
  readRecord,
  serviceEnv,
  startExtensionService,
  stopExtensionServices,
  wantsPrivateExtension,
} from "./extension.mjs";
import { fakeExtensionPart, fakeProfile, fakeTools, quietly, tmpDir, write } from "./fixtures.mjs";
import { Failure, PART_LABELS, isWindows, sleep, windowTitle } from "./procs.mjs";
import { features, titlesClash } from "./profile.mjs";
import { recordOwner, refreshExtension, restartExtensionService, stop, stopServing } from "./runner.mjs";
import { funnelUrls } from "./tunnel.mjs";

const st = { ANON_KEY: "anon-key", SERVICE_ROLE_KEY: "service-role-key-never-passed" };
const urls = funnelUrls("ration-unit.tail1234.ts.net");
const SEPARATE = { mode: "separate", folder: "panel ext/console", api: "http://127.0.0.1:3901", port: 3900, host: "127.0.0.1", title: "panel", version: "v1" };
const INLINE = { mode: "inline", folder: "panel/console", api: "http://127.0.0.1:3911", host: "127.0.0.1", title: "panel", version: "v1" };
/** The part's commands in the tests: its messages go to its own log (nobody watching), no notes printed. */
const opts = { watched: false, log: () => {} };
const noShell = isWindows && "the fake commands are shell scripts";
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

/** A system whose code folder is the main project itself (as production): the part sits inside the code. */
const mainSystem = (answers = { default: SEPARATE }, extra = {}) => {
  const f = fakeExtensionPart({ answers, ...extra });
  const profile = fakeProfile({ main: f.main }, f.main);
  return { ...f, profile, sys: { profile, settings: {}, features: features({}), urls: () => urls } };
};

/** A system with its own copy of the code (as a plug-in system): the extension is built into its Console. */
const partSystem = (answers = { default: INLINE }) => {
  const f = fakeExtensionPart({ answers });
  const home = path.join(f.main, "demo system");
  const data = path.join(home, "data");
  const profile = fakeProfile({ main: f.main, dirs: { work: path.join(data, ".workdir"), logs: path.join(data, ".logs"), backups: path.join(data, "backups"), apps: path.join(data, "apps"), data } }, path.join(home, "code"));
  fs.mkdirSync(profile.root, { recursive: true });
  return { ...f, profile, data, sys: { profile, settings: {}, features: features({}), urls: () => urls } };
};

/** npm run build -w <workspace>: one "build" line with what the build was given, and the build folder Next.js would make. */
const NPM = String.raw`case "$4" in @ration/web) app=web ;; @ration/admin) app=admin ;; esac
echo "build $app dist=$NEXT_DIST_DIR ext=$CONSOLE_EXTENSION api=$CONSOLE_EXTENSION_API url=$NEXT_PUBLIC_SUPABASE_URL standalone=$CONSOLE_STANDALONE" >> "$FAKE_LOG"
if [ -n "$FAKE_FAIL_EXTENSION_BUILD" ] && [ -n "$CONSOLE_EXTENSION" ]; then exit 1; fi
mkdir -p "apps/$app/$NEXT_DIST_DIR"
echo "build-$$" > "apps/$app/$NEXT_DIST_DIR/BUILD_ID"`;
const builds = (tools) => tools.lines().filter((l) => l.startsWith("build "));

/** next start, as startApps runs it: records the folder it runs in (the app's), its arguments and settings, prints a line into its log. */
const FAKE_NEXT = `const fs = require("node:fs");
const path = require("node:path");
const app = path.join(path.basename(path.dirname(process.cwd())), path.basename(process.cwd()));
fs.appendFileSync(process.env.FAKE_NEXT_LOG, JSON.stringify({ app, args: process.argv.slice(2), dist: process.env.NEXT_DIST_DIR, ext: process.env.CONSOLE_EXTENSION, api: process.env.CONSOLE_EXTENSION_API }) + "\\n");
console.log("next started on " + process.argv[5]);
`;
const jsonLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

test("the console extension is the part of kind console-extension in systems.local.json: none, one, or more (refused)", () => {
  const main = tmpDir();
  assert.equal(findExtension(main), null);
  assert.equal(findExtension(null), null, "a profile without a main project never has one");
  write(path.join(main, "systems.local.json"), JSON.stringify({ parts: { demo: { kind: "system", dir: "demo-system" }, panel: { kind: "console-extension", dir: "panel ext", run: "run.mjs", log: "data/logs/run.log" } } }));
  assert.deepEqual(findExtension(main), { name: "panel", kind: "console-extension", dir: path.join(main, "panel ext"), run: "run.mjs", log: path.join(main, "panel ext", "data", "logs", "run.log") });
  write(path.join(main, "systems.local.json"), JSON.stringify({ parts: { a: { kind: "console-extension" }, b: { kind: "console-extension" } } }));
  assert.throws(() => findExtension(main), (e) => e instanceof Failure && /lists 2 console extensions \(a, b\), but a Console takes one/.test(e.message));
});

test("console-env: node <dir>/<run> console-env --system <name> --code-root <code folder>, in the part's folder; its one JSON line is the answer", async () => {
  const s = mainSystem({ unit: SEPARATE, default: INLINE });
  const ext = askConsoleEnv(s.sys, findExtension(s.main), opts);
  const [call] = s.calls();
  assert.deepEqual(call.args, ["console-env", "--system", "unit", "--code-root", s.main]);
  assert.equal(fs.realpathSync(call.cwd), fs.realpathSync(s.part));
  assert.deepEqual(pick(ext, ["name", "dir", "run", "mode", "folder", "api", "port", "host", "title", "version"]), { name: "panel", dir: s.part, run: "run.mjs", ...SEPARATE });
  assert.equal(ext.log, path.join(s.part, "data", "logs", "run.log"));

  // Another system with its own code copy: the part copies its console folder in, and the answer names it there.
  const p = partSystem();
  const inline = askConsoleEnv(p.sys, findExtension(p.main), opts);
  assert.deepEqual(p.calls()[0].args, ["console-env", "--system", "unit", "--code-root", p.profile.root]);
  assert.deepEqual(pick(inline, ["mode", "folder", "api", "port"]), { mode: "inline", folder: "panel/console", api: "http://127.0.0.1:3911", port: undefined });
  assert.ok(fs.existsSync(path.join(p.profile.root, "panel", "console", "src", "index.tsx")));

  // It failed, or it is missing: a plain-words reason (the start goes on without it).
  s.configure({ failConsoleEnv: true });
  assert.throws(() => askConsoleEnv(s.sys, findExtension(s.main), opts), (e) => e instanceof Failure && /stopped with exit code 3 when asked how to build the Console \(see its log, .*run\.log\)/.test(e.message));
  fs.rmSync(path.join(s.part, "run.mjs"));
  assert.throws(() => askConsoleEnv(s.sys, findExtension(s.main), opts), /its run script .*run\.mjs is missing/);
});

test("console-env answers that cannot be used are refused, saying why", () => {
  const p = fakeProfile();
  write(path.join(p.root, "ext", "console", "src", "index.tsx"), "export default {};\n");
  const ok = { mode: "separate", folder: "ext/console", api: "http://127.0.0.1:3901", port: 3900, host: "127.0.0.1", title: "panel", version: "v1" };
  const read = (answer) => readConsoleEnv(`a note first\n${JSON.stringify(answer)}\n`, { profile: p });
  assert.deepEqual(read(ok), ok);
  assert.deepEqual(read({ ...ok, folder: ".\\ext\\console\\" }).folder, "ext/console", "Windows slashes");
  assert.equal(read({ ...ok, host: undefined }).host, "127.0.0.1");
  assert.equal(read({ ...ok, mode: "inline", port: undefined }).port, undefined);
  const refused = [
    [{ ...ok, mode: "beside" }, /an unknown mode/],
    [{ ...ok, folder: "/abs/console" }, /not inside the code folder/],
    [{ ...ok, folder: "C:/r/ext/console" }, /not inside the code folder/],
    [{ ...ok, folder: "ext/../../console" }, /not inside the code folder/],
    [{ ...ok, folder: "nothing/here" }, /without src\/index\.tsx/],
    [{ ...ok, api: "http://10.0.0.5:3901" }, /a service address that is not on this computer only/],
    [{ ...ok, api: "https://127.0.0.1:3901" }, /not on this computer only/],
    [{ ...ok, api: "http://127.0.0.1" }, /not on this computer only/],
    [{ ...ok, api: "http://127.0.0.1:3901/x" }, /not on this computer only/],
    [{ ...ok, api: `http://127.0.0.1:${p.ports.api}` }, /the system's api port .* for its service/],
    [{ ...ok, port: "x" }, /no port for its own Console/],
    [{ ...ok, port: p.ports.web }, /the system's web port \(3700\) for its own Console/],
    [{ ...ok, port: 3901 }, /one port \(3901\) for both its own Console and its service/],
    [{ ...ok, host: "0.0.0.0" }, /its own Console open beyond this computer/],
  ];
  for (const [answer, why] of refused) assert.throws(() => read(answer), (e) => e instanceof Failure && why.test(e.message), JSON.stringify(answer));
  assert.throws(() => readConsoleEnv("", { profile: p }), /no answer/);
  assert.throws(() => readConsoleEnv("{ not json", { profile: p }), /not JSON/);
  // A window title that is the start of another part's (taskkill closes "<title>*") is replaced.
  for (const title of ["website 2", "edge", "Business console", "has \"quotes\"", "", 7]) assert.equal(read({ ...ok, title }).title, "console extension", String(title));
  for (const label of Object.values(PART_LABELS)) for (const title of ["panel", "console extension"]) assert.equal(titlesClash(label, title), false, `${label} / ${title}`);
  assert.equal(windowTitle(p, "console-extension", "panel"), "RATION unit test - panel");
  // Without a version, one is made from its console folder, so a changed extension is built again.
  const v1 = read({ ...ok, version: undefined }).version;
  assert.match(v1, /^[0-9a-f]{16}$/);
  write(path.join(p.root, "ext", "console", "src", "page.tsx"), "export const x = 1;\n");
  assert.notEqual(read({ ...ok, version: undefined }).version, v1);
});

test("separate (production): its own Console is built into .next-console2 with the extension and the same public addresses, and served on 127.0.0.1 only with its log and process id in the part's folder; the system's own Console stays without it", { skip: noShell }, async () => {
  const s = mainSystem();
  const tools = fakeTools({ npm: NPM });
  const nextLog = path.join(tmpDir(), "next.jsonl");
  process.env.FAKE_NEXT_LOG = nextLog;
  try {
    const ext = await quietly(() => prepareExtension(s.sys, opts));
    assert.equal(ext.mode, "separate");
    assert.deepEqual(appTargets(s.profile, ext).map((t) => [t.key, t.port, t.distDir, t.extension?.folder ?? null]), [
      ["web", 3700, ".next-unit", null],
      ["console", 3800, ".next-unit", null],
      ["console-extension", 3900, EXTENSION_DIST_DIR, "panel ext/console"],
    ]);
    // A stray setting on this computer never builds an extension into the system's own Console.
    process.env.CONSOLE_EXTENSION = "elsewhere";
    try {
      await quietly(() => buildApps(s.sys, st));
    } finally {
      delete process.env.CONSOLE_EXTENSION;
    }
    const api = urls.api;
    assert.deepEqual(builds(tools), [
      `build web dist=.next-unit ext= api= url=${api} standalone=`,
      `build admin dist=.next-unit ext= api= url=${api} standalone=`,
      `build admin dist=.next-console2 ext=panel ext/console api=http://127.0.0.1:3901 url=${api} standalone=`,
    ]);
    assert.ok(!fs.readFileSync(tools.log, "utf8").includes(st.SERVICE_ROLE_KEY));
    assert.deepEqual(Object.keys(readBuilt(s.profile)).sort(), ["console", "console-extension", "extensions", "head", "ids", "urls", "web"]);
    assert.deepEqual(readBuilt(s.profile).extensions, { "console-extension": "panel ext/console" }, "the record says which build holds the extension");
    assert.deepEqual(staleTargets(s.sys, st), [], "nothing to build again");
    // Something else built into its folder since (the part's own build by hand): built again at the next start.
    const id = path.join(s.profile.root, "apps", "admin", EXTENSION_DIST_DIR, "BUILD_ID");
    const ours = fs.readFileSync(id, "utf8");
    fs.writeFileSync(id, "built-by-hand");
    assert.deepEqual(staleTargets(s.sys, st).map((t) => t.key), ["console-extension"]);
    fs.writeFileSync(id, ours);
    // A new version of the extension builds only its own Console again; without it, nothing is built.
    s.sys.extension = { ...ext, version: "v2" };
    assert.deepEqual(staleTargets(s.sys, st).map((t) => t.key), ["console-extension"]);
    s.sys.extension = null;
    assert.deepEqual(staleTargets(s.sys, st), []);
    s.sys.extension = ext;

    // Started: Next.js on 127.0.0.1:3900 from .next-console2, its log and process id beside the part's own log.
    write(path.join(s.profile.root, "node_modules", "next", "dist", "bin", "next"), FAKE_NEXT);
    startApps(s.sys, st);
    for (let i = 0; i < 100 && jsonLines(nextLog).length < 3; i++) await sleep(50);
    const started = jsonLines(nextLog).sort((a, b) => a.args[3].localeCompare(b.args[3]));
    // Each in its own app folder (next.config.ts's imports are found from there).
    assert.deepEqual(started, [
      { app: path.join("apps", "web"), args: ["start", ".", "--port", "3700"], dist: ".next-unit", ext: "", api: "" },
      { app: path.join("apps", "admin"), args: ["start", ".", "--port", "3800"], dist: ".next-unit", ext: "", api: "" },
      { app: path.join("apps", "admin"), args: ["start", ".", "--port", "3900", "--hostname", "127.0.0.1"], dist: ".next-console2", ext: "panel ext/console", api: "http://127.0.0.1:3901" },
    ]);
    const logs = path.join(s.part, "data", "logs");
    for (let i = 0; i < 100 && !fs.readFileSync(path.join(logs, "unit-console.log"), "utf8").includes("next started"); i++) await sleep(50);
    assert.match(fs.readFileSync(path.join(logs, "unit-console.log"), "utf8"), /next started on 3900/);
    assert.ok(fs.existsSync(path.join(logs, "unit-console.pid")));
    assert.ok(!fs.existsSync(path.join(s.profile.dirs.logs, "console-extension.log")), "nothing of it in the system's own logs");
    stopApps(s.sys);
    assert.ok(!fs.existsSync(path.join(logs, "unit-console.pid")));
  } finally {
    delete process.env.FAKE_NEXT_LOG;
    tools.restore();
  }
});

test("inline (a plug-in system): its own Console is built with the extension, in its own build folder and port; the website is not; a new version or its removal builds the Console again", { skip: noShell }, async () => {
  const p = partSystem();
  const tools = fakeTools({ npm: NPM });
  const nextLog = path.join(tmpDir(), "next.jsonl");
  process.env.FAKE_NEXT_LOG = nextLog;
  try {
    const ext = await quietly(() => prepareExtension(p.sys, opts));
    assert.equal(ext.mode, "inline");
    assert.deepEqual(appTargets(p.profile, ext).map((t) => [t.key, t.port, t.distDir, t.extension?.folder ?? null]), [
      ["web", 3700, ".next-unit", null],
      ["console", 3800, ".next-unit", "panel/console"],
    ]);
    assert.equal(targetEnv(p.sys, st, appTargets(p.profile, ext)[1]).CONSOLE_EXTENSION_API, "http://127.0.0.1:3911");
    await quietly(() => buildApps(p.sys, st));
    assert.deepEqual(builds(tools), [`build web dist=.next-unit ext= api= url=${urls.api} standalone=`, `build admin dist=.next-unit ext=panel/console api=http://127.0.0.1:3911 url=${urls.api} standalone=`]);
    assert.deepEqual(staleTargets(p.sys, st), []);
    p.sys.extension = { ...ext, version: "v2" };
    assert.deepEqual(staleTargets(p.sys, st).map((t) => t.key), ["console"]);
    p.sys.extension = null;
    assert.deepEqual(staleTargets(p.sys, st).map((t) => t.key), ["console"], "without it the Console is built again, as Console 1 only");
    p.sys.extension = ext;
    write(path.join(p.profile.root, "node_modules", "next", "dist", "bin", "next"), FAKE_NEXT);
    startApps(p.sys, st);
    for (let i = 0; i < 100 && jsonLines(nextLog).length < 2; i++) await sleep(50);
    assert.deepEqual(jsonLines(nextLog).find((c) => c.app === path.join("apps", "admin")), { app: path.join("apps", "admin"), args: ["start", ".", "--port", "3800"], dist: ".next-unit", ext: "panel/console", api: "http://127.0.0.1:3911" });
    stopApps(p.sys);
  } finally {
    delete process.env.FAKE_NEXT_LOG;
    tools.restore();
  }
});

test("the service: told where the system is through its environment (its data folder for its records), never on a command line, and never the service key", async () => {
  const p = partSystem();
  await quietly(() => prepareExtension(p.sys, opts));
  assert.equal(await quietly(() => startExtensionService(p.sys, st, opts)), true);
  const call = p.calls().find((c) => c.args[0] === "service");
  assert.deepEqual(call.args, ["service", "start", "--system", "unit"]);
  assert.equal(fs.realpathSync(call.cwd), fs.realpathSync(p.part));
  assert.deepEqual(pick(call.env, Object.keys(serviceEnv(p.profile, st))), {
    RATION_DB_PORT: "57322",
    RATION_DB_CONTAINER: "supabase_db_ration-unit-test",
    RATION_API_URL: "http://127.0.0.1:57321",
    RATION_ANON_KEY: "anon-key",
    RATION_SYSTEM_DATA: p.data,
    RATION_LOGS: path.join(p.data, ".logs"),
  });
  assert.ok(!JSON.stringify(p.calls()).includes(st.SERVICE_ROLE_KEY));
  // It did not start: the system runs on, and says so.
  p.configure({ failService: ["start"] });
  assert.equal(await quietly(() => startExtensionService(p.sys, st, opts)), false);
  assert.match(p.sys.extensionProblem, /The service of the console extension panel did not start \(exit code 4; see its log, .*run\.log\)\. RATION unit test runs on/);
  assert.deepEqual(extensionSummary(p.sys), [["Panel", "built into the Business Console; its service did not start (see above)"]]);
  // After a part's reset (the database replaced underneath): started again as the last start ran it.
  p.configure({ failService: [] });
  p.sys.extension = null;
  assert.equal(await quietly(() => restartExtensionService(p.sys, st)), true);
  assert.deepEqual(p.calls().at(-1).args, ["service", "start", "--system", "unit"]);
});

test("what a start ran is recorded; the next start stops what is no longer wanted; an extension that cannot be used never stops the system", async () => {
  const s = mainSystem();
  assert.equal(readRecord(s.profile), null);
  const ext = await quietly(() => prepareExtension(s.sys, opts));
  assert.deepEqual(pick(readRecord(s.profile), ["name", "dir", "run", "mode", "folder", "api", "port", "host", "title", "version"]), { name: "panel", dir: s.part, run: "run.mjs", ...SEPARATE });
  assert.equal(s.sys.extension, ext);
  assert.deepEqual(extensionSummary(s.sys), [["Panel", "http://127.0.0.1:3900    (this computer only)"]]);
  // The same part again: its service is not stopped here (its start replaces it).
  await quietly(() => prepareExtension(s.sys, opts));
  assert.deepEqual(s.calls().map((c) => c.args.slice(0, 2).join(" ")), ["console-env --system", "console-env --system"]);

  // It cannot answer: the system starts without it, and the service the last start ran stops.
  s.configure({ failConsoleEnv: true });
  assert.equal(await quietly(() => prepareExtension(s.sys, opts)), null);
  assert.match(s.sys.extensionProblem, /The console extension panel cannot be used: it stopped with exit code 3 .* RATION unit test starts without it\./);
  assert.deepEqual(s.calls().at(-1).args, ["service", "stop", "--system", "unit"]);
  assert.equal(readRecord(s.profile), null);
  assert.deepEqual(extensionSummary(s.sys), [["Console extension", "not in use this time (see above)"]]);

  // Taken out of systems.local.json after a start: the next start stops its service; nothing is recorded.
  s.configure({ failConsoleEnv: false });
  await quietly(() => prepareExtension(s.sys, opts));
  fs.writeFileSync(path.join(s.main, "systems.local.json"), JSON.stringify({ parts: {} }));
  const before = s.calls().length;
  assert.equal(await quietly(() => prepareExtension(s.sys, opts)), null);
  assert.deepEqual(s.calls().slice(before).map((c) => c.args.join(" ")), ["service stop --system unit"]);
  assert.equal(readRecord(s.profile), null);
  assert.equal(s.sys.extensionProblem, null, "no extension is no problem");
  assert.deepEqual(extensionSummary(s.sys), []);

  // An unreadable systems.local.json, or two extensions: the system starts without one.
  fs.writeFileSync(path.join(s.main, "systems.local.json"), "{ not json");
  assert.equal(await quietly(() => prepareExtension(s.sys, opts)), null);
  assert.match(s.sys.extensionProblem, /systems\.local\.json is not valid JSON .* RATION unit test starts without a console extension\./);
});

test("a Console that does not build with the extension never stops the system: separate, its own Console is left out; inline, the Console is built again without it", { skip: noShell }, async () => {
  const tools = fakeTools({ npm: NPM });
  process.env.FAKE_FAIL_EXTENSION_BUILD = "1";
  try {
    const s = mainSystem();
    await quietly(() => prepareExtension(s.sys, opts));
    await quietly(() => buildApps(s.sys, st));
    assert.equal(s.sys.extension, null);
    assert.match(s.sys.extensionProblem, /^Panel could not be built with the console extension \(see above\)\. RATION unit test runs without the console extension this time\.$/);
    assert.deepEqual(Object.keys(readBuilt(s.profile)).sort(), ["console", "head", "ids", "urls", "web"], "not recorded: the next start tries again");
    assert.equal(readRecord(s.profile), null);
    assert.deepEqual(s.calls().at(-1).args, ["service", "stop", "--system", "unit"]);
    assert.deepEqual(appTargets(s.profile, s.sys.extension).map((t) => t.key), ["web", "console"], "nothing of it is started");

    fs.writeFileSync(tools.log, "");
    const p = partSystem();
    await quietly(() => prepareExtension(p.sys, opts));
    await quietly(() => buildApps(p.sys, st));
    assert.deepEqual(builds(tools), [
      `build web dist=.next-unit ext= api= url=${urls.api} standalone=`,
      `build admin dist=.next-unit ext=panel/console api=http://127.0.0.1:3911 url=${urls.api} standalone=`,
      `build admin dist=.next-unit ext= api= url=${urls.api} standalone=`,
    ]);
    assert.equal(p.sys.extension, null);
    assert.deepEqual(staleTargets(p.sys, st), [], "recorded as built without it");
  } finally {
    delete process.env.FAKE_FAIL_EXTENSION_BUILD;
    tools.restore();
  }
});

test("stop: the Consoles, the extension's service (its functions leave the database), then the database; restore stops the service too", { skip: noShell }, async () => {
  const s = mainSystem();
  const tools = fakeTools({ docker: "exit 0", npx: "exit 0" });
  try {
    await quietly(() => prepareExtension(s.sys, opts));
    write(path.join(s.part, "data", "logs", "unit-console.pid"), "999999");
    fs.writeFileSync(tools.log, "");
    s.sys.tunnel = { close: () => fs.appendFileSync(tools.log, "tunnel close\n") };
    await quietly(() => stop(s.sys));
    assert.deepEqual(tools.lines(), ["tunnel close", "part service stop", "docker info", `npx supabase stop --workdir ${s.profile.dirs.work}`]);
    assert.ok(!fs.existsSync(path.join(s.part, "data", "logs", "unit-console.pid")), "its own Console was stopped");
    assert.equal(readRecord(s.profile), null);

    // Restore (and a part's reset) stop what serves people; the database keeps running.
    await quietly(() => prepareExtension(s.sys, opts));
    fs.writeFileSync(tools.log, "");
    await quietly(() => stopServing(s.sys));
    assert.deepEqual(tools.lines(), ["part service stop"]);
    // The service of the part the last start ran stops too, even when it is no longer attached.
    fs.writeFileSync(path.join(s.main, "systems.local.json"), JSON.stringify({ parts: {} }));
    fs.writeFileSync(tools.log, "");
    assert.equal(await quietly(() => stopExtensionServices(s.sys, opts)), 1);
    assert.deepEqual(tools.lines(), ["part service stop"]);
  } finally {
    tools.restore();
  }
});

test("status: the extension's own Console (this computer only) and its service as the part reports it", async () => {
  const server = http.createServer((req, res) => res.end("ok"));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const s = mainSystem({ default: { ...SEPARATE, port: server.address().port } });
    const lines = [];
    const status = async () => {
      lines.length = 0;
      const log = console.log;
      console.log = (l) => lines.push(String(l).replace(/\x1b\[[0-9;]*m/g, ""));
      try {
        return await extensionStatus(s.sys);
      } finally {
        console.log = log;
      }
    };
    // Attached, but this system was started without it (or is stopped).
    assert.equal(await status(), true);
    assert.deepEqual(lines, ["  - Console extension panel: not running (it runs with the system: node run.mjs start)"]);
    await quietly(() => prepareExtension(s.sys, opts));
    assert.equal(await status(), true);
    assert.deepEqual(lines, ["  ✓ Panel (this computer only)", "  ✓ Panel service", "      the service runs (unit)"]);
    s.configure({ failService: ["status"] });
    assert.equal(await status(), false);
    assert.equal(lines[1], "  ✗ Panel service");
    fs.rmSync(s.profile.files.extension);
    assert.equal(await status(), true);
    assert.deepEqual(lines, ["  - Console extension panel: not running (it runs with the system: node run.mjs start)"]);
  } finally {
    server.close();
  }
});

test("nobody watching (the scheduled tasks): the part's messages go to its own log; only its exit code is noted", () => {
  const s = mainSystem();
  const notes = [];
  const res = partCommand(findExtension(s.main), ["service", "status", "--system", "unit"], { watched: false, capture: true, log: (l) => notes.push(l) });
  assert.equal(res.status, 0);
  assert.equal(res.stdout, "the service runs (unit)\n");
  assert.deepEqual(notes, ["  panel service status: exit 0 (its output is in its own log)"]);
  assert.match(fs.readFileSync(path.join(s.part, "data", "logs", "run.log"), "utf8"), /--- \d{4}-.* service status --system unit\nservice status for unit\n/);
});

test("before a build, the type files in the app's other build folders go (after a page was removed they fail it); the builds themselves stay", () => {
  const p = fakeProfile();
  const admin = path.join(p.root, "apps", "admin");
  for (const dir of [".next", ".next-unit", EXTENSION_DIST_DIR]) {
    write(path.join(admin, dir, "types", "validator.ts"), "// generated");
    write(path.join(admin, dir, "dev", "types", "routes.d.ts"), "// generated");
    write(path.join(admin, dir, "server", "app.js"), "// the build");
  }
  clearOtherTypes(p, appTargets(p).find((t) => t.key === "console"));
  for (const dir of [".next", EXTENSION_DIST_DIR]) {
    assert.ok(!fs.existsSync(path.join(admin, dir, "types")), dir);
    assert.ok(!fs.existsSync(path.join(admin, dir, "dev", "types")), dir);
  }
  assert.ok(fs.existsSync(path.join(admin, ".next-unit", "types", "validator.ts")), "the build's own are left to Next.js");
  for (const dir of [".next", ".next-unit", EXTENSION_DIST_DIR]) assert.ok(fs.existsSync(path.join(admin, dir, "server", "app.js")), dir);
});

test("owner <phone>: every system records its one company owner as the database owner, in place of the one before (the SQL on stdin, never on a command line)", { skip: noShell }, () => {
  const docker = String.raw`case "$1" in
  inspect) if [ -n "$FAKE_DB_RUNNING" ]; then echo "$FAKE_DB_RUNNING"; else echo true; fi ;;
  exec) sql=$(cat); echo "sql: $sql" >> "$FAKE_LOG"
        case "$sql" in
          *to_regclass*) if [ -n "$FAKE_OWNERS" ]; then echo "$FAKE_OWNERS"; else echo t; fi ;;
          *"select id from public.profiles"*) echo "$FAKE_PROFILE_ID" ;;
          *"from public.owners o"*) echo "$FAKE_BEFORE" ;;
        esac ;;
esac`;
  const tools = fakeTools({ docker });
  const id = "6f1c1f9e-2a8a-4f4e-9d55-0d9b6f0a1c2b";
  const sys = { profile: fakeProfile() };
  const said = [];
  const log = console.log;
  console.log = (l) => said.push(l);
  try {
    process.env.FAKE_PROFILE_ID = id;
    recordOwner(sys, "98765 43210");
    assert.deepEqual(said, ["Recorded 91 98765 43210 as the company owner."]);
    const lines = tools.lines();
    assert.ok(lines.some((l) => l.includes("select id from public.profiles where phone = '919876543210';")));
    // One owner: the one before goes in the same transaction as the new one comes.
    const sql = lines.join("\n");
    assert.match(sql, new RegExp(`begin;\\ndelete from public\\.owners where user_id <> '${id}';\\ninsert into public\\.owners \\(user_id\\) select '${id}' where not exists .*;\\ncommit;`));
    for (const l of lines.filter((x) => x.startsWith("docker exec"))) assert.doesNotMatch(l, /select|insert|delete/, "SQL never on the command line");
    process.env.FAKE_BEFORE = "919999900062";
    said.length = 0;
    recordOwner(sys, "9876543210");
    assert.deepEqual(said, ["Recorded 91 98765 43210 as the company owner in place of 91 99999 00062."]);
    process.env.FAKE_BEFORE = "";
    assert.throws(() => recordOwner(sys, "12345"), (e) => e instanceof Failure && e.message === "Use: node run.mjs owner <mobile number> (the 10-digit number the owner logs in with).");
    process.env.FAKE_PROFILE_ID = "";
    assert.throws(() => recordOwner(sys, "9876543210"), /No account with the number 91 98765 43210 in RATION unit test yet/);
    process.env.FAKE_OWNERS = "f";
    said.length = 0;
    recordOwner(sys, "9876543210");
    assert.deepEqual(said, ["Recording the company owner is available after the next update."]);
    process.env.FAKE_DB_RUNNING = "false";
    assert.throws(() => recordOwner(sys, "9876543210"), (e) => e instanceof Failure && e.message === "RATION unit test is not running. Start it first: node run.mjs start");
  } finally {
    console.log = log;
    for (const k of ["FAKE_PROFILE_ID", "FAKE_OWNERS", "FAKE_DB_RUNNING", "FAKE_BEFORE"]) delete process.env[k];
    tools.restore();
  }
});

test("backup: after each backup of the system the extension saves its own records, told the backup's name and copy folder; its failing never fails the backup", () => {
  const s = mainSystem();
  const said = [];
  const log = console.log;
  console.log = (l) => said.push(l);
  try {
    assert.equal(backupExtension(s.sys, "ration-unit-2026-10-31T10-00-00", path.join(s.main, "drive", "unit"), opts), true);
    const call = s.calls().at(-1);
    assert.deepEqual(call.args, ["backup", "--system", s.profile.name]);
    assert.equal(call.cwd, s.part);
    assert.equal(call.env.RATION_BACKUP_NAME, "ration-unit-2026-10-31T10-00-00");
    assert.equal(call.env.RATION_BACKUP_COPY_DIR, path.join(s.main, "drive", "unit"));
    assert.equal(call.env.RATION_SYSTEM_DATA, s.profile.dirs.data);
    assert.equal(call.env.RATION_DB_PORT, String(s.profile.ports.db));
    assert.equal(call.env.RATION_ANON_KEY, undefined, "nothing it does not need");
    backupExtension(s.sys, "ration-unit-2026-10-31T11-00-00", null, opts);
    assert.equal(s.calls().at(-1).env.RATION_BACKUP_COPY_DIR, "", "no copy folder: empty");
    s.configure({ failBackup: true });
    assert.equal(backupExtension(s.sys, "ration-unit-2026-10-31T12-00-00", null, opts), false);
    assert.match(said.join("\n"), /The console extension panel could not back up its own records \(exit code 5; see its log, .*\)\..* The system's backup ration-unit-2026-10-31T12-00-00 is complete\./);
    // No extension attached: nothing to do.
    fs.rmSync(path.join(s.main, "systems.local.json"));
    const calls = s.calls().length;
    assert.equal(backupExtension(s.sys, "ration-unit-2026-10-31T13-00-00", null, opts), true);
    assert.equal(s.calls().length, calls);
  } finally {
    console.log = log;
  }
});

test("a Console of its own (separate) keeps its own sign-in cookie; the system's Console and website keep theirs; the website serves the system's own APK names", () => {
  const s = mainSystem();
  const ext = { ...SEPARATE, name: "panel", dir: s.part, run: "run.mjs", log: path.join(s.part, "data", "logs", "run.log") };
  const targets = appTargets(s.profile, ext);
  const env = (key) => targetEnv(s.sys, st, targets.find((t) => t.key === key));
  assert.equal(env("console-extension").NEXT_PUBLIC_AUTH_COOKIE, `sb-${s.profile.project}-console-extension-auth-token`);
  assert.equal(env("console").NEXT_PUBLIC_AUTH_COOKIE, "");
  assert.equal(env("web").NEXT_PUBLIC_AUTH_COOKIE, "");
  assert.deepEqual([env("web").RATION_APP_CUSTOMER_FILE, env("web").RATION_APP_DELIVERY_FILE], [s.profile.appFiles.customer, s.profile.appFiles.delivery]);
  const inline = partSystem();
  assert.equal(targetEnv(inline.sys, st, appTargets(inline.profile, { ...INLINE, name: "panel", dir: inline.part, run: "run.mjs", log: path.join(inline.part, "data", "logs", "run.log") })[1]).NEXT_PUBLIC_AUTH_COOKIE, "", "a Console built with it inline is the system's own: its usual sign-in");
});

/** docker and npx as a running system answers them (database up, the stack's keys), or as a stopped one. */
const stackTools = (running) => ({
  docker: running ? 'case "$1" in info) exit 0 ;; inspect) echo true ;; *) exit 0 ;; esac' : 'case "$1" in info) exit 0 ;; *) exit 1 ;; esac',
  npx: running ? `echo '{"API_URL":"http://127.0.0.1:57321","ANON_KEY":"anon-key"}'` : "exit 1",
});

test("refresh-extension, running (inline): taken out, only the Console is built again without it and restarted; attached again, with it, and its service starts", { skip: noShell }, async () => {
  const p = partSystem();
  const tools = fakeTools({ npm: NPM, ...stackTools(true) });
  const nextLog = path.join(tmpDir(), "next.jsonl");
  process.env.FAKE_NEXT_LOG = nextLog;
  write(path.join(p.profile.root, "node_modules", "next", "dist", "bin", "next"), FAKE_NEXT);
  try {
    await quietly(() => prepareExtension(p.sys, opts));
    await quietly(() => buildApps(p.sys, st));
    assert.deepEqual(readBuilt(p.profile).extensions, { console: "panel/console" });
    assert.deepEqual(extensionBuilds(p.profile), [path.join(p.profile.root, "apps", "admin", ".next-unit")]);
    const registry = fs.readFileSync(path.join(p.main, "systems.local.json"), "utf8");

    // Taken out (its folder gone with it): the Console only, without it; the website is not touched.
    fs.writeFileSync(path.join(p.main, "systems.local.json"), JSON.stringify({ parts: {} }));
    const before = builds(tools).length;
    await quietly(() => refreshExtension(p.sys, { waitSeconds: 0 }));
    assert.deepEqual(builds(tools).slice(before), [`build admin dist=.next-unit ext= api= url=${urls.api} standalone=`]);
    for (let i = 0; i < 100 && !jsonLines(nextLog).length; i++) await sleep(50);
    assert.deepEqual(jsonLines(nextLog).map((c) => [c.app, c.ext]), [[path.join("apps", "admin"), ""]]);
    assert.equal(readRecord(p.profile), null);
    assert.equal(readBuilt(p.profile).extensions, undefined);
    assert.deepEqual(extensionBuilds(p.profile), [], "no build holds it");
    assert.ok(p.calls().some((c) => c.args.join(" ") === "service stop --system unit"), "its service was stopped");

    // Attached again: the Console with it, its service started.
    fs.writeFileSync(path.join(p.main, "systems.local.json"), registry);
    const n = builds(tools).length;
    await quietly(() => refreshExtension(p.sys, { waitSeconds: 0 }));
    assert.deepEqual(builds(tools).slice(n), [`build admin dist=.next-unit ext=panel/console api=http://127.0.0.1:3911 url=${urls.api} standalone=`]);
    assert.ok(p.calls().some((c) => c.args.join(" ") === "service start --system unit"));
    stopApps(p.sys);
  } finally {
    delete process.env.FAKE_NEXT_LOG;
    tools.restore();
  }
});

test("refresh-extension, not running: every build holding the code of an extension no longer attached is removed; production's own Console 2 folder too", { skip: noShell }, async () => {
  const s = mainSystem();
  const tools = fakeTools({ npm: NPM, ...stackTools(true) });
  try {
    await quietly(() => prepareExtension(s.sys, opts));
    await quietly(() => buildApps(s.sys, st));
  } finally {
    tools.restore();
  }
  const separate = path.join(s.profile.root, "apps", "admin", EXTENSION_DIST_DIR);
  const own = path.join(s.profile.root, "apps", "admin", ".next-unit");
  assert.ok(fs.existsSync(separate));
  assert.deepEqual(extensionBuilds(s.profile), [separate]);
  // Still attached: nothing is removed while the system is stopped (its next start builds it in).
  const stopped = fakeTools(stackTools(false));
  try {
    await quietly(() => refreshExtension(s.sys, { waitSeconds: 0 }));
    assert.ok(fs.existsSync(separate));
    fs.writeFileSync(path.join(s.main, "systems.local.json"), JSON.stringify({ parts: {} }));
    await quietly(() => refreshExtension(s.sys, { waitSeconds: 0 }));
  } finally {
    stopped.restore();
  }
  assert.ok(!fs.existsSync(separate), "Console 2's build is gone");
  assert.ok(fs.existsSync(own), "the system's own Console stays");
  assert.equal(readRecord(s.profile), null);
  assert.ok(!("console-extension" in readBuilt(s.profile)));
  // An inline Console built before the build record said so: the last start's record names it.
  const p = partSystem();
  write(path.join(p.profile.root, "apps", "admin", ".next-unit", "BUILD_ID"), "x");
  write(p.profile.files.extension, JSON.stringify({ name: "panel", dir: p.part, run: "run.mjs", log: "x.log", mode: "inline", title: "panel" }));
  assert.deepEqual(removeExtensionBuilds(p.profile), [path.join(p.profile.root, "apps", "admin", ".next-unit")]);
});

test("the extension's own Console on the private Tailscale network: only when asked, with Serve (never Funnel), and taken off at stop", async () => {
  const calls = [];
  const deps = (cli = "tailscale", dns = "ration-pc.tail1234.ts.net", status = 0) => ({
    cli: () => cli,
    dns: () => dns,
    run: (cmd, args) => {
      calls.push([cmd, ...args]);
      return { status, stdout: "", stderr: status ? "serve failed" : "" };
    },
  });
  const sys = (settings, ext = { ...SEPARATE, name: "panel" }) => ({ settings, extension: ext });
  // Not asked: nothing happens; it stays on this computer.
  assert.equal(wantsPrivateExtension(sys({})), false);
  assert.equal(await quietly(() => openPrivateExtension(sys({}), deps())), null);
  assert.equal(closePrivateExtension(sys({}), deps()), false);
  assert.equal(calls.length, 0);
  // Asked (production's setting): Serve on its own port, to the Console on this computer.
  const asked = sys({ PROD_CONSOLE2_ACCESS: "Tailscale" });
  assert.equal(await quietly(() => openPrivateExtension(asked, deps())), `https://ration-pc.tail1234.ts.net:${PRIVATE_EXTENSION_PORT}`);
  assert.deepEqual(calls.at(-1), ["tailscale", "serve", "--bg", `--https=${PRIVATE_EXTENSION_PORT}`, "http://127.0.0.1:3900"]);
  assert.ok(!calls.some((c) => c.includes("funnel")), "never Funnel (the internet)");
  assert.match(extensionSummary(asked)[0][1], /ration-pc\.tail1234\.ts\.net:9444 on your private Tailscale network/);
  assert.equal(closePrivateExtension(asked, deps()), true);
  assert.deepEqual(calls.at(-1), ["tailscale", "serve", `--https=${PRIVATE_EXTENSION_PORT}`, "off"]);
  // An inline extension, no Tailscale, Tailscale not running, or Serve failing: it stays on this computer, said why, never stops the system.
  assert.equal(await quietly(() => openPrivateExtension(sys({ PROD_CONSOLE2_ACCESS: "tailscale" }, { ...INLINE, name: "panel" }), deps())), null);
  const noCli = sys({ PROD_CONSOLE2_ACCESS: "tailscale" });
  assert.equal(await quietly(() => openPrivateExtension(noCli, deps(null))), null);
  assert.match(noCli.extensionProblem, /not installed/);
  const noDns = sys({ PROD_CONSOLE2_ACCESS: "tailscale" });
  assert.equal(await quietly(() => openPrivateExtension(noDns, deps("tailscale", null))), null);
  assert.match(noDns.extensionProblem, /not running/);
  const failed = sys({ PROD_CONSOLE2_ACCESS: "tailscale" });
  assert.equal(await quietly(() => openPrivateExtension(failed, deps("tailscale", "pc.ts.net", 1))), null);
  assert.match(failed.extensionProblem, /serve failed/);
  assert.match(extensionSummary(failed)[0][1], /this computer only/);
});
