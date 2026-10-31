// node --test scripts/system/
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { production } from "../prod.mjs";
import {
  KEEP_COPY,
  KEEP_LOCAL,
  RESTORE_SCHEMAS,
  SKIP_SCHEMAS,
  backup,
  backupName,
  backupPattern,
  copyDirFor,
  dumpCommand,
  dumpMigrations,
  filterRestoreList,
  keptBeforeMigration,
  listBackups,
  migrationMismatch,
  noteTriggersSql,
  pruneBackups,
  putBackTriggersSql,
  resetSequencesSql,
  restoreCommands,
  truncateSql,
  watch,
} from "./backup.mjs";
import { fakeProfile, quietly, tmpDir } from "./fixtures.mjs";
import { Failure } from "./procs.mjs";
import { backupBeforeMigrations } from "./runner.mjs";

test("backup names: <prefix>-<UTC time>, per system", () => {
  const at = new Date("2026-10-30T22:15:03.456Z");
  assert.equal(backupName("ration-prod", at), "ration-prod-2026-10-30T22-15-03");
  assert.equal(backupName("ration-demo", at), "ration-demo-2026-10-30T22-15-03");
  assert.equal(production.backupPrefix, "ration-prod");
  assert.match(`${backupName("ration-prod")}.dump`, backupPattern("ration-prod"));
  // One system's backups never count as another's.
  assert.doesNotMatch("ration-demo-system-2026-10-30T22-15-03.dump", backupPattern("ration-demo"));
  assert.doesNotMatch("ration-prod-2026-10-30T22-15-03.dump", backupPattern("ration-demo"));
  assert.doesNotMatch("ration-prod-before-the-move.dump", backupPattern("ration-prod"));
  // A backup named for what it was made before (new migrations) is never pruned or listed as a timed one.
  assert.equal(backupName("ration-prod", at, "before-0049"), "ration-prod-before-0049-2026-10-30T22-15-03");
  assert.doesNotMatch(`${backupName("ration-prod", at, "before-0049")}.dump`, backupPattern("ration-prod"));
});

test("listing and pruning: newest first; only this system's timed backups; the -files folder goes with its dump", () => {
  const dir = tmpDir();
  const make = (name, files = true) => {
    fs.writeFileSync(path.join(dir, `${name}.dump`), "x");
    if (files) fs.mkdirSync(path.join(dir, `${name}-files`, "stub"), { recursive: true });
  };
  const days = Array.from({ length: 5 }, (_, i) => backupName("ration-prod", new Date(Date.UTC(2026, 9, 20 + i, 3, 30))));
  for (const name of days) make(name);
  make("ration-demo-2026-10-21T03-30-00");
  make("ration-prod-kept-by-hand", false);
  assert.deepEqual(listBackups(dir, "ration-prod"), [...days].reverse());
  pruneBackups(dir, "ration-prod", 2);
  assert.deepEqual(listBackups(dir, "ration-prod"), [days[4], days[3]]);
  assert.ok(!fs.existsSync(path.join(dir, `${days[0]}.dump`)));
  assert.ok(!fs.existsSync(path.join(dir, `${days[0]}-files`)));
  assert.ok(fs.existsSync(path.join(dir, `${days[4]}-files`)));
  assert.ok(fs.existsSync(path.join(dir, "ration-demo-2026-10-21T03-30-00.dump")), "other systems' backups stay");
  assert.ok(fs.existsSync(path.join(dir, "ration-prod-kept-by-hand.dump")), "hand-named backups stay");
  assert.deepEqual(listBackups(path.join(dir, "missing"), "ration-prod"), []);
  assert.deepEqual([KEEP_LOCAL, KEEP_COPY], [14, 30]);
});

test("BACKUP_COPY_DIR gets a folder per system", () => {
  const drive = path.join("G:", "My Drive", "RATION backups");
  assert.equal(copyDirFor({ BACKUP_COPY_DIR: drive }, production), path.join(drive, "production"));
  assert.equal(copyDirFor({ BACKUP_COPY_DIR: drive }, fakeProfile({ name: "demo" })), path.join(drive, "demo"));
  assert.equal(copyDirFor({}, production), null);
});

test("backups: the whole database except the schema a console extension's service installs while it runs", () => {
  assert.deepEqual(SKIP_SCHEMAS, ["owner"]);
  const cmd = dumpCommand("supabase_db_ration-prod", "ration-prod-2026-10-30T22-15-03");
  assert.deepEqual(cmd, ["exec", "supabase_db_ration-prod", "pg_dump", "-U", "postgres", "-Fc", "-N", "owner", "-f", "/tmp/ration-prod-2026-10-30T22-15-03.dump", "postgres"]);
  // A restore loads only these schemas, so it never needed them either.
  assert.ok(!RESTORE_SCHEMAS.includes("owner"));
});

test("restore: empties public, core, auth and storage except the migration lists", () => {
  assert.deepEqual(RESTORE_SCHEMAS, ["public", "core", "auth", "storage"]);
  const sql = truncateSql();
  assert.match(sql, /schemaname in \('public', 'core', 'auth', 'storage'\)/);
  assert.match(sql, /not in \(\('auth', 'schema_migrations'\), \('storage', 'migrations'\)\)/);
  assert.match(sql, /'truncate ' \|\| t \|\| ' cascade'/);
});

test("restore: login sessions and tokens and the migration lists are never loaded; everything else is", () => {
  const list = [
    ";",
    "; Archive created at 2026-10-30 22:15:03 UTC",
    "4101; 0 17001 TABLE DATA auth users supabase_auth_admin",
    "4102; 0 17002 TABLE DATA auth identities supabase_auth_admin",
    "4103; 0 17003 TABLE DATA auth sessions supabase_auth_admin",
    "4104; 0 17004 TABLE DATA auth refresh_tokens supabase_auth_admin",
    "4105; 0 17005 TABLE DATA auth one_time_tokens supabase_auth_admin",
    "4106; 0 17006 TABLE DATA auth flow_state supabase_auth_admin",
    "4107; 0 17007 TABLE DATA auth mfa_amr_claims supabase_auth_admin",
    "4108; 0 17008 TABLE DATA auth schema_migrations supabase_auth_admin",
    "4109; 0 17009 TABLE DATA storage migrations supabase_storage_admin",
    "4110; 0 17010 TABLE DATA storage objects supabase_storage_admin",
    "4111; 0 17011 TABLE DATA core brands postgres",
    "4112; 0 17012 TABLE DATA core document_series postgres",
    "4113; 0 17013 TABLE DATA public orders postgres",
    "4114; 0 17014 TABLE DATA public sessions postgres",
    "4115; 0 17015 SEQUENCE SET public order_number_seq postgres",
  ].join("\r\n");
  const kept = filterRestoreList(list).split("\n");
  const has = (what) => kept.some((l) => l.includes(what));
  for (const gone of ["auth sessions", "auth refresh_tokens", "auth one_time_tokens", "auth flow_state", "auth mfa_amr_claims", "auth schema_migrations", "storage migrations"])
    assert.ok(!has(`TABLE DATA ${gone} `), `${gone} is not loaded`);
  for (const stays of ["TABLE DATA auth users", "TABLE DATA auth identities", "TABLE DATA storage objects", "TABLE DATA core brands", "TABLE DATA core document_series", "TABLE DATA public orders", "TABLE DATA public sessions", "SEQUENCE SET public order_number_seq"])
    assert.ok(has(stays), `${stays} is loaded`);
});

test("restore: emptied, loaded and counters moved in one transaction that stops at the first error", () => {
  const cmd = restoreCommands("supabase_db_ration-demo");
  assert.deepEqual(cmd.script.slice(0, 3), ["exec", "supabase_db_ration-demo", "pg_restore"]);
  for (const flag of ["--data-only", "--disable-triggers", "-L", "-f"]) assert.ok(cmd.script.includes(flag), flag);
  assert.deepEqual(cmd.script.filter((a, i) => cmd.script[i - 1] === "-n"), RESTORE_SCHEMAS);
  assert.equal(cmd.script[cmd.script.indexOf("-f") + 1], "/tmp/restore.sql");
  assert.ok(!cmd.script.includes("-d"), "pg_restore only writes the SQL; it changes nothing itself");
  const load = cmd.load.join(" ");
  assert.match(load, /^exec supabase_db_ration-demo psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 --single-transaction /);
  assert.deepEqual(cmd.load.filter((a, i) => cmd.load[i - 1] === "-f"), ["/tmp/restore-empty.sql", "/tmp/restore.sql", "/tmp/restore-counters.sql"]);
  for (const f of ["/tmp/restore.dump", "/tmp/restore.list", "/tmp/restore.sql", "/tmp/restore-empty.sql", "/tmp/restore-counters.sql"]) assert.ok(cmd.cleanup.includes(f), f);
});

test("restore: a backup made with other migrations is refused before anything changes, saying why and where the data from before an update is", () => {
  const cmd = restoreCommands("supabase_db_ration-demo");
  // Only the versions: the rows also hold every migration's statements.
  assert.deepEqual(cmd.migrations, ["exec", "supabase_db_ration-demo", "sh", "-c", "pg_restore --data-only -n supabase_migrations -t schema_migrations -f - /tmp/restore.dump | cut -f1"]);
  const dumped = ["--", "-- PostgreSQL database dump", "SET statement_timeout = 0;", "", "COPY supabase_migrations.schema_migrations (version, statements, name) FROM stdin;", "0002", "0001", "0048", "\\.", "", "-- done"].join("\r\n");
  assert.deepEqual(dumpMigrations(dumped), ["0001", "0002", "0048"]);
  assert.equal(dumpMigrations("-- a dump without the migration list\n"), null);
  assert.equal(migrationMismatch(["0001", "0048"], ["0001", "0048"]), null);
  assert.equal(migrationMismatch(null, ["0001"]), null, "unknown: the load itself still undoes everything on an error");
  assert.equal(migrationMismatch(["0001"], null), null);
  assert.match(migrationMismatch(["0001", "0048", "0049"], ["0001", "0048"]), /made with a newer version of the code \(migrations 0049 are not applied here\): update first/);
  const older = migrationMismatch(["0001", "0048"], ["0001", "0048", "0049", "0050"], (v) => (v === "0049" ? "ration-demo-before-0049-2026-10-31T10-00-00" : null));
  assert.match(older, /made before migrations 0049, 0050 changed this database, so its data no longer fits it\. Choose a backup made since, or restore it with the version of the code it was made with \(the data from just before 0049 was applied is in ration-demo-before-0049-2026-10-31T10-00-00\)\./);
  assert.doesNotMatch(migrationMismatch(["0001"], ["0001", "0049"]), /the data from just before/);
  const dir = tmpDir();
  for (const f of ["ration-demo-before-0049-2026-10-31T10-00-00.dump", "ration-demo-before-0049-2026-11-02T09-00-00.dump", "ration-demo-before-0050-2026-11-05T09-00-00.dump", "ration-demo-2026-10-31T10-00-00.dump", "ration-demo-system-before-0049-2026-10-31T10-00-00.dump"]) fs.writeFileSync(path.join(dir, f), "x");
  assert.equal(keptBeforeMigration(dir, "ration-demo", "0049"), "ration-demo-before-0049-2026-11-02T09-00-00");
  assert.equal(keptBeforeMigration(dir, "ration-demo", "0051"), null);
  assert.equal(keptBeforeMigration(path.join(dir, "missing"), "ration-demo", "0049"), null);
});

test("restore: triggers that were off (or replica-only) on purpose are set back after the load", () => {
  const note = noteTriggersSql();
  assert.match(note, /create temp table restore_trigger_states on commit drop/);
  assert.match(note, /tgenabled <> 'O'/);
  assert.match(note, /n\.nspname in \('public', 'core', 'auth', 'storage'\)/);
  // Schema and table both named: the loaded SQL empties the search path.
  assert.match(note, /format\('%I\.%I', n\.nspname, c\.relname\)/);
  const back = putBackTriggersSql();
  assert.match(back, /when 'D' then 'disable' when 'R' then 'enable replica' else 'enable always'/);
});

test("restore: identity and serial counters move past the restored ids, never backwards", () => {
  const sql = resetSequencesSql();
  assert.match(sql, /tn\.nspname in \('public', 'core', 'auth', 'storage'\)/);
  assert.match(sql, /d\.deptype in \('a', 'i'\)/);
  assert.match(sql, /setval\(r\.seq::regclass, hi\)/);
  assert.match(sql, /if hi is not null and hi >= nxt/);
});

test("backup of a system that is not running: fine when stopped on purpose, an error otherwise", async () => {
  const p = fakeProfile();
  const sys = { profile: p, settings: {} };
  await assert.rejects(() => backup(sys), (e) => e instanceof Failure && /is not running, so no backup was made/.test(e.message));
  fs.mkdirSync(p.dirs.work, { recursive: true });
  fs.writeFileSync(p.files.stopped, "2026-10-30T22:15:03Z");
  assert.equal(await backup(sys), null);
  assert.ok(!fs.existsSync(p.dirs.backups));
});

test("watch: leaves a system stopped on purpose, and one that is not the active system, alone", async () => {
  const p = fakeProfile();
  let starts = 0;
  const start = async () => starts++;
  fs.mkdirSync(p.dirs.work, { recursive: true });
  fs.writeFileSync(p.files.stopped, "x");
  await watch({ profile: p, settings: {} }, { start });
  const guarded = fakeProfile({ guard: () => "The demo system is the active system on this computer." });
  await watch({ profile: guarded, settings: {} }, { start });
  assert.equal(starts, 0);
  assert.match(fs.readFileSync(path.join(p.dirs.logs, "watch.log"), "utf8"), /stopped on purpose; not starting/);
  assert.match(fs.readFileSync(path.join(guarded.dirs.logs, "watch.log"), "utf8"), /not started: The demo system is the active system/);
});

test("watch: starts a system that is down and records it; a failed start is logged and reported", async () => {
  const p = fakeProfile(); // its ports are not in use: everything reads as down
  let starts = 0;
  const sys = { profile: p, settings: {}, tunnel: { healthy: () => true } };
  await watch(sys, { start: async () => starts++ });
  assert.equal(starts, 1);
  const log = fs.readFileSync(path.join(p.dirs.logs, "watch.log"), "utf8");
  assert.match(log, /down: API, functions, website, console; starting/);
  assert.match(log, /started/);
  await assert.rejects(() => watch(sys, { start: async () => { throw new Failure("Docker is not running."); } }), /Docker is not running/);
  assert.match(fs.readFileSync(path.join(p.dirs.logs, "watch.log"), "utf8"), /start failed: Docker is not running\./);
  assert.ok(!fs.existsSync(p.files.busy), "the check's busy mark ends with it");
});

test("watch: while another command (a start, an update, a restore) is busy with the system, it does nothing", async () => {
  const p = fakeProfile();
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  try {
    fs.mkdirSync(p.dirs.work, { recursive: true });
    fs.writeFileSync(p.files.busy, JSON.stringify({ what: "update", pid: other.pid, since: new Date().toISOString(), boot: Date.now() - os.uptime() * 1000, token: "x" }));
    let starts = 0;
    await watch({ profile: p, settings: {}, tunnel: { healthy: () => true } }, { start: async () => starts++ });
    assert.equal(starts, 0, "everything is down (an update is running), yet nothing was started");
    assert.match(fs.readFileSync(path.join(p.dirs.logs, "watch.log"), "utf8"), /busy: update since .* \(process \d+\); not checking/);
    assert.equal(JSON.parse(fs.readFileSync(p.files.busy, "utf8")).what, "update", "the other command's mark is left alone");
  } finally {
    other.kill();
  }
});

/** Servers answering 200 on the system's API, website and console ports (everything is up). */
const upServers = async () => {
  const servers = await Promise.all(
    [0, 1, 2].map(
      () =>
        new Promise((resolve) => {
          const server = http.createServer((req, res) => res.end("ok"));
          server.listen(0, "127.0.0.1", () => resolve(server));
        }),
    ),
  );
  const [api, web, console] = servers.map((s) => s.address().port);
  return { ports: { api, db: api + 1, shadow: api + 2, inspector: api + 3, web, console }, close: () => servers.forEach((s) => s.close()) };
};

test("watch: all up; a build made for another public address (Tailscale was not connected) is rebuilt, never one for this computer only", async () => {
  const up = await upServers();
  try {
    const p = fakeProfile({ ports: up.ports });
    const live = { web: "https://ration-prod.tail1234.ts.net", console: "https://ration-prod.tail1234.ts.net:8443", api: "https://ration-prod.tail1234.ts.net:10000" };
    const local = { web: `http://localhost:${up.ports.web}`, console: `http://localhost:${up.ports.console}`, api: `http://localhost:${up.ports.api}` };
    const built = (urls) => {
      fs.mkdirSync(p.dirs.work, { recursive: true });
      fs.writeFileSync(p.files.built, JSON.stringify({ web: "f", console: "f", head: "abc", urls: { web: urls.web, api: urls.api } }));
    };
    const run = async (tunnel) => {
      let starts = 0;
      await watch({ profile: p, settings: {}, tunnel: { healthy: () => true, prepare: async () => {}, open: () => {}, ...tunnel } }, { start: async () => starts++ });
      return starts;
    };
    const lastLine = () => fs.readFileSync(path.join(p.dirs.logs, "watch.log"), "utf8").trim().split("\n").at(-1);
    built(live);
    assert.equal(await run({ liveUrls: () => live }), 0);
    assert.match(lastLine(), /all up$/);
    // Built while Tailscale was not connected: rebuilt once the address is there.
    built(local);
    assert.equal(await run({ liveUrls: () => live }), 1);
    assert.match(fs.readFileSync(path.join(p.dirs.logs, "watch.log"), "utf8"), /built for http:\/\/localhost:\d+, but the public address is https:\/\/ration-prod\.tail1234\.ts\.net; starting/);
    // Tailscale not connected right now: the public build stays as it is (never rebuilt for localhost).
    built(live);
    assert.equal(await run({ liveUrls: () => null }), 0);
    assert.equal(await run({ liveUrls: () => local }), 0);
    // A tunnel that is down is reconnected first.
    let reconnected = 0;
    assert.equal(await run({ healthy: () => false, prepare: async () => reconnected++, liveUrls: () => live }), 0);
    assert.equal(reconnected, 1);
    assert.match(fs.readFileSync(path.join(p.dirs.logs, "watch.log"), "utf8"), /tunnel down; reconnecting/);
    // A build record from before the address was kept: nothing to compare, nothing done.
    fs.writeFileSync(p.files.built, JSON.stringify({ web: "f", console: "f" }));
    assert.equal(await run({ liveUrls: () => live }), 0);
  } finally {
    up.close();
  }
});

test("before new migrations change a database: its data is saved in a backup named for them; without it production does not start on the new version, another system carries on", async () => {
  const sysOf = (extra) => ({ profile: fakeProfile(extra), settings: {} });
  await assert.rejects(
    () => quietly(() => backupBeforeMigrations(sysOf({ failOnMigrationError: true }), ["0049", "0050"])),
    (e) => e instanceof Failure && /^The backup before the new migrations failed \(RATION unit test is not running, so no backup was made\..*\), so RATION unit test was not started on the new version\. Its data is as before the update\.$/.test(e.message),
  );
  const said = [];
  const log = console.log;
  console.log = (l) => said.push(String(l));
  try {
    assert.equal(await backupBeforeMigrations(sysOf({}), ["0049"]), null);
  } finally {
    console.log = log;
  }
  assert.match(said.join("\n"), /\(The backup before the new migrations failed: RATION unit test is not running, so no backup was made\..*; carrying on\.\)/);
});
