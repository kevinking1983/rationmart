// node --test scripts/system/  The restore's safety copy and order numbers (runner build, 5 Dec 2026: R59, R60).
// The SQL part runs against a real PostgreSQL when one answers (RATION_RUNNER_PG, default the CI-like
// database on 127.0.0.1:54398 with user postgres); without one it is skipped.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { test } from "node:test";

import { WITHOUT_COPY, moveCounterSql, noteCounterSql, noteOrderCounter, orderCounterFile, orderHighWater, safetyBackup, truncateSql } from "./backup.mjs";
import { fakeProfile } from "./fixtures.mjs";

test("restore: the current data saved first; when it cannot be, only a typed RESTORE WITHOUT A COPY goes on, never --yes (R59)", async () => {
  const quiet = () => {};
  const ok = await safetyBackup({ backupFn: async () => "ration-unit-2026-12-05T10-00-00", askFn: async () => assert.fail("not asked"), log: quiet });
  assert.deepEqual(ok, { go: true, safety: "ration-unit-2026-12-05T10-00-00", why: null });
  const broken = async () => {
    throw new Error("docker cp: no space left on device\nmore");
  };
  let asked = "";
  const typed = await safetyBackup({ backupFn: broken, askFn: async (q) => ((asked = q), WITHOUT_COPY), log: quiet });
  assert.deepEqual(typed, { go: true, safety: null, why: "docker cp: no space left on device" });
  assert.match(asked, /Type RESTORE WITHOUT A COPY to restore anyway/);
  assert.equal((await safetyBackup({ backupFn: broken, askFn: async () => "RESTORE", log: quiet })).go, false, "the first word is not enough");
  assert.equal((await safetyBackup({ backupFn: broken, askFn: async () => assert.fail("not asked"), yes: true, log: quiet })).go, false);
});

test("the 10-minute check keeps the highest order count outside the database, never lowering it (R60)", () => {
  const p = fakeProfile();
  assert.equal(orderHighWater(p), 0);
  assert.equal(noteOrderCounter(p, { psqlFn: () => "41\n" }), 41);
  assert.equal(noteOrderCounter(p, { psqlFn: () => "12\n" }), 41, "a restored, lower count never lowers it");
  assert.equal(noteOrderCounter(p, { psqlFn: () => "-\n" }), 41, "a database without order numbers yet");
  assert.equal(noteOrderCounter(p, { psqlFn: () => { throw new Error("down"); } }), 41);
  assert.equal(noteOrderCounter(p, { psqlFn: () => "57\n" }), 57);
  assert.equal(JSON.parse(fs.readFileSync(orderCounterFile(p), "utf8")).high, 57);
  assert.match(noteCounterSql(57), /select 57::bigint as v/);
  assert.match(noteCounterSql(Number.NaN), /select 0::bigint as v/);
});

const PG = process.env.RATION_RUNNER_PG ?? "postgres://postgres:postgres@127.0.0.1:54398/postgres";
const psql = (url, sql) => spawnSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-qAt", "--single-transaction"], { input: sql, encoding: "utf8" });
const pgUp = (() => {
  try {
    return psql(PG, "select 1;").stdout?.trim() === "1";
  } catch {
    return false;
  }
})();

test("restore: the order count moves past every count handed out, in the restore's own transaction (R60)", { skip: !pgUp && "no PostgreSQL answers" }, () => {
  const db = `ration_runner_restore_${process.pid}`;
  const url = PG.replace(/\/[^/]*$/, `/${db}`);
  assert.equal(psql(PG, "select 1;").status, 0);
  spawnSync("psql", [PG, "-qc", `drop database if exists ${db}`]);
  assert.equal(spawnSync("psql", [PG, "-qc", `create database ${db}`]).status, 0);
  try {
    const schema = `create schema core; create table public.orders (id int primary key);
      create table core.order_counts (order_id int primary key, order_count bigint not null);
      create table core.order_counter (id boolean primary key default true check (id), last_value bigint not null default 0);`;
    // A backup made at count 40 (orders 1..40); since then orders up to 55 were placed and lost.
    const load = (high) =>
      psql(url, `${noteCounterSql(high)}${truncateSql(["public", "core"])}
        insert into public.orders select g from generate_series(1, 40) g;
        insert into core.order_counts select g, g from generate_series(1, 40) g;
        insert into core.order_counter values (true, 40);
        ${moveCounterSql()}
        select last_value from core.order_counter;`);
    let res = psql(url, `${schema} insert into core.order_counter values (true, 55);`);
    assert.equal(res.status, 0, res.stderr);
    res = load(0);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout.trim(), "55", "the database's own count before the load");
    // The database was rebuilt empty first: the count kept by the 10-minute check.
    assert.equal(psql(url, "truncate core.order_counter;").status, 0);
    assert.equal(load(61).stdout.trim(), "61");
    // Nothing higher known: the backup's own count, never lower than its orders.
    assert.equal(psql(url, "truncate core.order_counter;").status, 0);
    assert.equal(load(0).stdout.trim(), "40");
    // A database from before order numbers (0090): nothing to move.
    const old = `ration_runner_restore_old_${process.pid}`;
    spawnSync("psql", [PG, "-qc", `create database ${old}`]);
    try {
      res = psql(PG.replace(/\/[^/]*$/, `/${old}`), `${noteCounterSql(9)}${moveCounterSql()} select 'fine';`);
      assert.equal(res.stdout.trim(), "fine", res.stderr);
    } finally {
      spawnSync("psql", [PG, "-qc", `drop database if exists ${old}`]);
    }
  } finally {
    spawnSync("psql", [PG, "-qc", `drop database if exists ${db}`]);
  }
});
