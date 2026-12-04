// node --test scripts/system/
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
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
  backupFit,
  backupTime,
  copyDirFor,
  copyWithProgress,
  dumpCommand,
  dumpMigrations,
  filterRestoreList,
  keptBeforeMigration,
  listBackups,
  migrationArrivals,
  migrationMismatch,
  noteTriggersSql,
  progressLine,
  readSidecar,
  pruneBackups,
  putBackTriggersSql,
  resetSequencesSql,
  restoreCommands,
  sidecarFile,
  truncateSql,
  copyEncrypted,
  copyPassword,
  databaseAnswers,
  keepBookWithBackup,
  linkUnchanged,
  listBeforeBackups,
  pruneBeforeBackups,
  watch,
  writeSidecar,
} from "./backup.mjs";
import { folderKey, openBackup } from "./backuppull.mjs";
import { fakeProfile, quietly, tmpDir, write } from "./fixtures.mjs";

const isWindowsHost = process.platform === "win32";
import { Failure } from "./procs.mjs";
import { backupBeforeMigrations, restartParts } from "./runner.mjs";

/** Runs fn with console.log muted (the checks' lines); stdout itself stays, it carries the test results. */
const muted = async (fn) => {
  const log = console.log;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
  }
};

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

// runner build (R62): the backups made before new migrations were never pruned, each with every photo.
test("backups made before new migrations: older than 30 days go, the newest always stays; other systems' and timed ones are left", () => {
  const dir = tmpDir();
  const names = ["ration-prod-before-0100-2026-09-01T10-00-00", "ration-prod-before-0110-2026-10-01T10-00-00", "ration-prod-before-0120-2026-11-20T10-00-00", "ration-prod-2026-09-01T10-00-00", "ration-demo-before-0100-2026-09-01T10-00-00"];
  for (const n of names) {
    fs.writeFileSync(path.join(dir, `${n}.dump`), "x");
    fs.mkdirSync(path.join(dir, `${n}-files`), { recursive: true });
    fs.mkdirSync(path.join(dir, `${n}-book`), { recursive: true });
  }
  assert.deepEqual(listBeforeBackups(dir, "ration-prod"), names.slice(0, 3).reverse());
  const now = new Date("2026-12-05T00:00:00Z");
  assert.deepEqual(pruneBeforeBackups(dir, "ration-prod", { now }), [names[1], names[0]]);
  assert.deepEqual(listBeforeBackups(dir, "ration-prod"), [names[2]]);
  for (const gone of names.slice(0, 2)) for (const f of [".dump", "-files", "-book"]) assert.ok(!fs.existsSync(path.join(dir, `${gone}${f}`)));
  assert.ok(fs.existsSync(path.join(dir, `${names[3]}.dump`)) && fs.existsSync(path.join(dir, `${names[4]}.dump`)));
  // Only one, however old: it stays.
  assert.deepEqual(pruneBeforeBackups(dir, "ration-prod", { now: new Date("2027-06-01T00:00:00Z") }), []);
  // Timed pruning takes a backup's console extension records with it.
  const t = backupName("ration-prod", new Date(Date.UTC(2026, 9, 1)));
  fs.writeFileSync(path.join(dir, `${t}.dump`), "x");
  fs.mkdirSync(path.join(dir, `${t}-book`));
  pruneBackups(dir, "ration-prod", 0);
  assert.ok(!fs.existsSync(path.join(dir, `${t}-book`)));
});

test("photos the same as in the previous backup become hard links to it: one copy on the disk", { skip: isWindowsHost && "hard links checked on Linux" }, () => {
  const dir = tmpDir();
  const prev = path.join(dir, "a-files");
  const next = path.join(dir, "b-files");
  write(path.join(prev, "p", "same.jpg"), "same photo");
  write(path.join(prev, "p", "changed.jpg"), "old photo!");
  write(path.join(next, "p", "same.jpg"), "same photo");
  write(path.join(next, "p", "changed.jpg"), "new photo!");
  write(path.join(next, "p", "new.jpg"), "a new one");
  assert.equal(linkUnchanged(prev, next), 1);
  assert.equal(fs.statSync(path.join(next, "p", "same.jpg")).ino, fs.statSync(path.join(prev, "p", "same.jpg")).ino);
  assert.notEqual(fs.statSync(path.join(next, "p", "changed.jpg")).ino, fs.statSync(path.join(prev, "p", "changed.jpg")).ino);
  assert.equal(fs.readFileSync(path.join(next, "p", "changed.jpg"), "utf8"), "new photo!");
  // Pruning the older backup leaves the newer one's photo whole.
  fs.rmSync(prev, { recursive: true });
  assert.equal(fs.readFileSync(path.join(next, "p", "same.jpg"), "utf8"), "same photo");
  assert.equal(linkUnchanged(null, next), 0);
  assert.equal(linkUnchanged(prev, next), 0);
});

// b3 and R21 (runner build): the copy in BACKUP_COPY_DIR was the plain database.
test("BACKUP_COPY_PASSWORD: the copy folder gets the backup encrypted in the PC's format, opened only with the password; old plain copies go after 30 days", async () => {
  const dir = tmpDir();
  const copyDir = path.join(tmpDir(), "Drive", "unit");
  const name = "ration-unit-2026-12-05T22-00-00";
  write(path.join(dir, `${name}.dump`), "customers 98765 43210");
  write(path.join(dir, `${name}-files`, "p", "a.jpg"), "photo a");
  write(path.join(dir, `${name}-book`, "console2", name, "book.sqlite"), "record book");
  const oldPlain = "ration-unit-2026-10-01T22-00-00";
  const newPlain = "ration-unit-2026-11-30T22-00-00";
  for (const n of [oldPlain, newPlain]) write(path.join(copyDir, `${n}.dump`), "plain");
  assert.equal(copyPassword({ BACKUP_COPY_PASSWORD: "  " }), null);
  const sys = { profile: fakeProfile(), settings: { BACKUP_COPY_PASSWORD: "a long password" } };
  assert.equal(await muted(() => copyEncrypted(sys, { copyDir, password: copyPassword(sys.settings), dir, name, now: new Date("2026-12-06T00:00:00Z") })), true);
  const seen = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : seen.push(path.join(d, e.name))));
  walk(path.join(copyDir, "backups"));
  walk(path.join(copyDir, "photos"));
  for (const f of seen) assert.doesNotMatch(fs.readFileSync(f).toString("latin1"), /98765|photo a|record book/, `${f} is encrypted`);
  assert.ok(!fs.existsSync(path.join(copyDir, `${oldPlain}.dump`)), "an old plain copy goes");
  assert.ok(fs.existsSync(path.join(copyDir, `${newPlain}.dump`)), "a recent plain copy ages out later");
  const to = tmpDir();
  const key = folderKey(copyDir, "a long password");
  await openBackup({ folder: copyDir, key, name, to });
  assert.equal(fs.readFileSync(path.join(to, `${name}.dump`), "utf8"), "customers 98765 43210");
  assert.equal(fs.readFileSync(path.join(to, `${name}-files`, "p", "a.jpg"), "utf8"), "photo a");
  assert.equal(fs.readFileSync(path.join(to, `${name}-book`, "console2", name, "book.sqlite"), "utf8"), "record book");
  // Another password for the same folder: refused and said, never a second key.
  const errors = [];
  const err = console.error;
  console.error = (l) => errors.push(String(l));
  try {
    assert.equal(await copyEncrypted(sys, { copyDir, password: "another password", dir, name }), false);
  } finally {
    console.error = err;
  }
  assert.match(errors.join("\n"), /Could not copy the backup to BACKUP_COPY_DIR .*not the one this folder was made with/);
});

test("Console 2's records made in a plain copy folder are kept with the backup too (R53)", () => {
  const copyDir = tmpDir();
  const book = path.join(tmpDir(), "n-book");
  assert.equal(keepBookWithBackup(copyDir, book, "n"), false, "no console extension: nothing");
  write(path.join(copyDir, "console2", "n", "book.sqlite"), "record book");
  assert.equal(keepBookWithBackup(copyDir, book, "n"), true);
  assert.equal(fs.readFileSync(path.join(book, "console2", "n", "book.sqlite"), "utf8"), "record book");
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
  await muted(() => watch(sys, { start: async () => starts++, dbCheck: () => false }));
  assert.equal(starts, 1);
  const log = fs.readFileSync(path.join(p.dirs.logs, "watch.log"), "utf8");
  assert.match(log, /down: database, API, functions, website, console; starting/);
  assert.match(log, /started/);
  await assert.rejects(() => muted(() => watch(sys, { start: async () => { throw new Failure("Docker is not running."); }, dbCheck: () => false })), /Docker is not running/);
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
      await muted(() => watch({ profile: p, settings: {}, tunnel: { healthy: () => true, prepare: async () => {}, open: () => {}, ...tunnel } }, { start: async () => starts++, dbCheck: () => true }));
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
    // A tunnel whose check answers later (cloudflared's readiness) is awaited.
    reconnected = 0;
    assert.equal(await run({ healthy: async () => false, prepare: async () => reconnected++, liveUrls: () => live }), 0);
    assert.equal(reconnected, 1);
    // A build record from before the address was kept: nothing to compare, nothing done.
    fs.writeFileSync(p.files.built, JSON.stringify({ web: "f", console: "f" }));
    assert.equal(await run({ liveUrls: () => live }), 0);
  } finally {
    up.close();
  }
});

// runner build (R51): the API's gateway and the functions answer without the database, so a stopped
// database once read as "all up".
test("watch: a database that does not answer is down, though the API, functions, website and Console answer", async () => {
  const up = await upServers();
  try {
    const p = fakeProfile({ ports: up.ports });
    let starts = 0;
    const sys = { profile: p, settings: {}, tunnel: { healthy: () => true, liveUrls: () => null } };
    await muted(() => watch(sys, { start: async () => starts++, restartParts: async () => assert.fail("never part by part"), dbCheck: () => false }));
    assert.equal(starts, 1, "the database down: a full start");
    assert.match(fs.readFileSync(path.join(p.dirs.logs, "watch.log"), "utf8"), /down: database; starting/);
    assert.equal(databaseAnswers(p, { psqlFn: () => "1\n" }), false, "its container is not running");
  } finally {
    up.close();
  }
});

// runner build (R7): one part down restarts only that part, never the database.
test("watch: only the website, a Console or the functions down: only those start again; the database or the API down, or a part that does not come back: everything", async () => {
  const up = await upServers();
  const p = fakeProfile({ ports: { ...up.ports, web: up.ports.web + 7 } }); // nothing on the website's port
  const lines = () => fs.readFileSync(path.join(p.dirs.logs, "watch.log"), "utf8");
  try {
    const sys = { profile: p, settings: {}, tunnel: { healthy: () => true, liveUrls: () => null } };
    let starts = 0;
    const asked = [];
    await muted(() => watch(sys, { start: async () => starts++, restartParts: async (parts) => asked.push(parts), dbCheck: () => true }));
    assert.equal(starts, 0, "the database and the rest keep running");
    assert.deepEqual(asked, [["website"]]);
    assert.match(lines(), /down: website; starting only that part again/);
    assert.match(lines(), /started again: website/);
    // The part does not come back: everything starts.
    await muted(() => watch(sys, { start: async () => starts++, restartParts: async () => { throw new Error("website did not answer after 120 s"); }, dbCheck: () => true }));
    assert.equal(starts, 1);
    assert.match(lines(), /starting website again failed \(website did not answer after 120 s\); starting/);
    // With the database down too: everything, never part by part.
    await muted(() => watch(sys, { start: async () => starts++, restartParts: async () => assert.fail("never part by part"), dbCheck: () => false }));
    assert.equal(starts, 2);
    assert.match(lines().trim().split("\n").at(-2), /down: database, website; starting/);
  } finally {
    up.close();
  }
});

test("restartParts: the functions and the apps as the last start ran them, waiting until they answer; the database untouched", async () => {
  const p = fakeProfile();
  const calls = [];
  const deps = {
    status: () => ({ ANON_KEY: "a" }),
    startFns: () => calls.push("functions"),
    apps: (_sys, st, keys) => calls.push(`apps ${keys.join(",")} ${st.ANON_KEY}`),
    wait: async (url) => (calls.push(`wait ${new URL(url).pathname}`), true),
  };
  await restartParts({ profile: p, settings: {} }, ["functions", "console"], deps);
  assert.deepEqual(calls, ["functions", "apps console a", "wait /functions/v1/place-order", "wait /login"]);
  await assert.rejects(() => restartParts({ profile: p, settings: {} }, ["website"], { ...deps, wait: async () => false, seconds: 1 }), /website did not answer after 1 s/);
  await assert.rejects(() => restartParts({ profile: p, settings: {} }, ["website"], { ...deps, status: () => null }), /keys could not be read/);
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

// testsetfix (27 Nov 2026): whether a backup fits is known before the file is copied anywhere.
test("a backup's sidecar: the migrations it was made with, written beside it and pruned with it", () => {
  const dir = tmpDir();
  const name = backupName("ration-test", new Date("2026-11-20T10:00:00Z"));
  writeSidecar(dir, name, { migrations: ["0001", "0002"], at: new Date("2026-11-20T10:00:00Z") });
  assert.deepEqual(readSidecar(dir, name).migrations, ["0001", "0002"]);
  assert.equal(readSidecar(dir, "ration-test-2026-11-21T10-00-00"), null, "none");
  writeSidecar(dir, "ration-test-2026-11-22T10-00-00", { migrations: null });
  assert.equal(readSidecar(dir, "ration-test-2026-11-22T10-00-00"), null, "a sidecar without the list tells nothing");
  fs.writeFileSync(path.join(dir, `${name}.dump`), "x");
  for (const d of [21, 22, 23]) fs.writeFileSync(path.join(dir, `ration-test-2026-11-${d}T10-00-00.dump`), "x");
  pruneBackups(dir, "ration-test", 2);
  assert.ok(!fs.existsSync(sidecarFile(dir, name)), "pruned with its backup");
  assert.equal(backupTime("ration-test-before-testset-1-2026-11-02T14-36-30").toISOString(), "2026-11-02T14:36:30.000Z");
  assert.equal(backupTime("whatever"), null);
});

test("backupFit: from the sidecar; for an older backup, from the updates' own backups or the migrations' dates in git; else unknown", () => {
  const dir = tmpDir();
  const applied = ["0070", "0071", "0072", "0073", "0110", "0111"];
  // With a sidecar: the same check as the restore's, without copying the file.
  writeSidecar(dir, "ration-test-2026-11-25T10-00-00", { migrations: applied });
  assert.deepEqual(backupFit({ dir, prefix: "ration-test", name: "ration-test-2026-11-25T10-00-00", applied }), { fits: true, why: null, since: [] });
  const short = backupFit({ dir, prefix: "ration-test", name: "ration-test-2026-11-25T10-00-00", applied: [...applied, "0112"] });
  assert.equal(short.fits, false);
  assert.match(short.why, /made before migrations 0112 changed this database/);
  // No sidecar (made before them): the backup saved just before an update's migrations, made after it.
  const old = "ration-test-before-testset-1-2026-11-02T14-36-30";
  fs.writeFileSync(path.join(dir, `${old}.dump`), "x");
  assert.deepEqual(backupFit({ dir, prefix: "ration-test", name: old, applied }), { fits: null, why: null, since: [] }, "nothing tells");
  fs.writeFileSync(path.join(dir, "ration-test-before-0072-2026-11-10T08-00-00.dump"), "x");
  fs.writeFileSync(path.join(dir, "ration-test-before-0070-2026-10-28T08-00-00.dump"), "x");
  const fit = backupFit({ dir, prefix: "ration-test", name: old, applied });
  assert.equal(fit.fits, false);
  assert.deepEqual(fit.since, ["0072", "0073", "0110", "0111"]);
  assert.equal(fit.why, "It was made on 2 Nov 2026, before 4 migrations (0072 to 0111) changed this database, so its data no longer fits it.");
  // Or git: a migration first written after the backup cannot be in it.
  const dir2 = tmpDir();
  const byGit = backupFit({ dir: dir2, prefix: "ration-test", name: old, applied, arrived: (v) => (v >= "0110" ? new Date("2026-11-26T00:00:00Z") : new Date("2026-10-01T00:00:00Z")) });
  assert.deepEqual(byGit.since, ["0110", "0111"]);
  assert.match(byGit.why, /before 2 migrations \(0110 to 0111\)/);
  assert.equal(backupFit({ dir: dir2, prefix: "ration-test", name: old, applied, arrived: () => new Date("2026-10-01T00:00:00Z") }).fits, null);
  assert.equal(backupFit({ dir: dir2, prefix: "ration-test", name: old, applied: null }).fits, null, "the database cannot say");
});

test("migrationArrivals: the first time git saw each migration file (newest first in the log)", () => {
  const stdout = ["@2026-11-26T10:00:00+05:30", "", "supabase/migrations/0111_numbers.sql", "@2026-11-10T09:00:00+05:30", "", "supabase/migrations/0072_sizes.sql", "supabase/migrations/0071_x.sql", "@2026-11-01T09:00:00+05:30", "", "supabase/migrations/0071_x.sql"].join("\n");
  const got = migrationArrivals("/x", { exec: (args) => (assert.ok(args.includes("--diff-filter=A")), { status: 0, stdout }) });
  assert.equal(got["0111"].toISOString(), "2026-11-26T04:30:00.000Z");
  assert.equal(got["0072"].toISOString(), "2026-11-10T03:30:00.000Z");
  assert.equal(got["0071"].toISOString(), "2026-11-01T03:30:00.000Z", "the oldest add counts");
  assert.deepEqual(migrationArrivals("/x", { exec: () => ({ status: 128, stdout: "" }) }), {});
});

test("copyWithProgress: a line every few seconds while docker copies, a plain word when nothing arrives, and the failure said", async () => {
  const fake = (code, after) => () => {
    const c = new EventEmitter();
    c.stderr = new EventEmitter();
    setTimeout(() => {
      if (code) c.stderr.emit("data", "Error: no space left\n");
      c.emit("close", code);
    }, after);
    return c;
  };
  const lines = [];
  let size = null;
  setTimeout(() => (size = 5 * 1048576), 120);
  await copyWithProgress(["cp", "a", "b:/tmp/x"], { label: "copying the backup in", total: 10 * 1048576, sizeNow: () => size, every: 30, stall: 60, log: (l) => lines.push(l), spawnFn: fake(0, 250) });
  assert.ok(lines.some((l) => l === "  copying the backup in: nothing yet (0 s)"), lines.join("|"));
  assert.ok(lines.some((l) => /Nothing has arrived yet/.test(l)), "says so when nothing comes");
  assert.equal(lines.filter((l) => /Nothing has arrived yet/.test(l)).length, 1, "once");
  assert.ok(lines.some((l) => l === "  copying the backup in: 5.0 of 10 MB (0 s)"));
  assert.match(lines.at(-1), /copying the backup in: done/);
  await assert.rejects(() => copyWithProgress(["cp", "a", "b"], { label: "x", spawnFn: fake(1, 5), log: () => {} }), /exited with 1: Error: no space left/);
  assert.equal(progressLine("copying the backup out", 806354944, 806354944, 200_000), "  copying the backup out: 769 of 769 MB (3 min)");
});
