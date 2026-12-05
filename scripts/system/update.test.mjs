// node --test scripts/system/  (runner build, 5 Dec 2026: R46, R55, R64, R65; rvops: the before-backup right before the migrations)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { installArgs, migrationsIn, runUpdate } from "../prod.mjs";
import { fakeProfile } from "./fixtures.mjs";
import { Failure } from "./procs.mjs";
import { backupBeforeMigrations } from "./runner.mjs";
import { migrationFailedText } from "./stack.mjs";

const OLD = "a".repeat(40);
const NEW = "b".repeat(40);

/** A fake computer for update: what each step did, in order. */
const fakeUpdate = ({ applied = ["0162", "0163"], code = { [OLD]: ["0162", "0163"], [NEW]: ["0162", "0163", "0164", "0165"] }, installFails = [], startResults = [true], appliedAfter = null, kept = {} } = {}) => {
  const did = [];
  let at = OLD;
  let started = 0;
  const d = {
    branch: () => "production",
    dirty: () => "",
    fetch: () => did.push("fetch"),
    head: () => at,
    release: () => NEW,
    builtHead: () => OLD,
    movesForward: () => true,
    dbRunning: () => true,
    applied: () => (started && appliedAfter ? appliedAfter : applied),
    migrationsAt: (rev) => code[rev] ?? null,
    backup: async (label) => (did.push(`backup ${label ?? "(timed)"}`), label ? `ration-prod-${label}-2026-12-05T10-00-00` : "ration-prod-2026-12-05T10-00-00"),
    // The backups the start made right before migration <version> (newest), as backup.mjs finds them.
    keptBefore: (version) => kept[version] ?? null,
    forward: (rev) => (did.push(`forward ${rev.slice(0, 3)}`), (at = rev)),
    back: (rev) => (did.push(`back ${rev.slice(0, 3)}`), (at = rev)),
    stopServing: () => did.push("stop serving"),
    install: ({ offline = false } = {}) => {
      did.push(`install ${installArgs({ offline }).join(" ")}`);
      if (installFails.includes(at)) throw new Error("npm failed");
    },
    guard: () => null,
    start: (env = {}) => {
      did.push(`start ${at.slice(0, 3)}${Object.keys(env).length ? ` ${JSON.stringify(env)}` : ""}`);
      return startResults[started++] ?? true;
    },
    say: () => {},
    log: () => {},
  };
  return { d, did };
};

test("update: installs with npm ci, as CI does (R46)", () => {
  assert.deepEqual(installArgs(), ["ci"]);
  assert.deepEqual(installArgs({ offline: true }), ["ci", "--prefer-offline"]);
});

test("update with migrations: the start makes the labelled backup again right before them; nothing is passed to it (R64 review)", async () => {
  const { d, did } = fakeUpdate();
  await runUpdate(d);
  // The update's own backup is made while production still serves (its API, tunnel and timed jobs
  // keep writing until the start stops them), so the start backs up again just before the migrations.
  assert.deepEqual(did, ["fetch", "backup (timed)", "forward bbb", "stop serving", "install ci", "start bbb"]);
  // Without new migrations: the same.
  const plain = fakeUpdate({ code: { [OLD]: ["0163"], [NEW]: ["0163"] }, applied: ["0163"] });
  await runUpdate(plain.d);
  assert.deepEqual(plain.did.filter((x) => /backup|start/.test(x)), ["backup (timed)", "start bbb"]);
});

test("the start always saves the data itself right before new migrations, even when an older update passes its own backup (R64 review)", async () => {
  const p = fakeProfile({ failOnMigrationError: true, backupPrefix: "ration-prod" });
  fs.mkdirSync(p.dirs.backups, { recursive: true });
  const made = "ration-prod-before-0164-2026-12-05T10-00-00";
  fs.writeFileSync(path.join(p.dirs.backups, `${made}.dump`), "x");
  const env = process.env.RATION_UPDATE_BACKUP;
  process.env.RATION_UPDATE_BACKUP = made;
  const log = console.log;
  console.log = () => {};
  try {
    // This system is not running, so its own backup fails: it did not take the update's.
    await assert.rejects(() => backupBeforeMigrations({ profile: p, settings: {} }, ["0164", "0165"]), /The backup before the new migrations failed/);
  } finally {
    console.log = log;
    if (env === undefined) delete process.env.RATION_UPDATE_BACKUP;
    else process.env.RATION_UPDATE_BACKUP = env;
  }
});

test("a failed install: the previous version's code and packages come back and it starts again (R55)", async () => {
  const { d, did } = fakeUpdate({ installFails: [NEW] });
  await assert.rejects(() => runUpdate(d), (e) => e instanceof Failure && /^Installing the new version's packages failed \(see above\)\. Production runs the previous version \(aaaaaaa\) again; nothing was lost\./.test(e.message));
  assert.deepEqual(did.slice(-4), ["install ci", "back aaa", "install ci --prefer-offline", "start aaa"]);
});

test("a new version that does not start: back to the previous one while no new migration ran; never when one did (R55)", async () => {
  const none = fakeUpdate({ startResults: [false, true], appliedAfter: ["0162", "0163"] });
  await assert.rejects(() => runUpdate(none.d), /The new version did not start \(see above\)\. Production runs the previous version \(aaaaaaa\) again; nothing was lost\./);
  assert.deepEqual(none.did.slice(-3), ["back aaa", "install ci --prefer-offline", "start aaa"]);

  // The backup named is the start's, right before the migrations (rvops, R64 review), not the update's earlier one.
  const ran = fakeUpdate({ startResults: [false], appliedAfter: ["0162", "0163", "0164"], kept: { "0164": "ration-prod-before-0164-2026-12-05T10-07-30" } });
  await assert.rejects(
    () => runUpdate(ran.d),
    (e) => /Production is stopped: the new version's migrations 0164 already changed the database, so the previous version cannot run on it\. The data from just before the new migrations is in backup ration-prod-before-0164-2026-12-05T10-07-30\./.test(e.message),
  );
  assert.ok(!ran.did.some((x) => x.startsWith("back ")), "the code stays");
  // A before-backup older than this update (an earlier attempt) is not named: the update's own is.
  const stale = fakeUpdate({ startResults: [false], appliedAfter: ["0162", "0163", "0164"], kept: { "0164": "ration-prod-before-0164-2026-12-01T09-00-00" } });
  await assert.rejects(() => runUpdate(stale.d), (e) => /The data from before the update is in backup ration-prod-2026-12-05T10-00-00\./.test(e.message) && !/2026-12-01/.test(e.message));

  // The previous version does not start either: said, production stopped.
  const both = fakeUpdate({ startResults: [false, false], appliedAfter: ["0162", "0163"] });
  await assert.rejects(() => runUpdate(both.d), /and the previous version did not start again either/);
});

test("migrationsIn: the versions in git's file list", () => {
  assert.deepEqual(migrationsIn("supabase/migrations/0002_b.sql\nsupabase/migrations/0001_a.sql\nsupabase/migrations/README.md\n"), ["0001", "0002"]);
  assert.equal(migrationsIn(null), null);
});

test("a failed migration says whether earlier new migrations were applied (R65)", () => {
  const base = { title: "RATION production", pending: ["0164", "0165"], saved: "ration-prod-before-0164-2026-12-05T10-00-00" };
  assert.match(migrationFailedText({ ...base, applied: ["0163"] }), /No new migration was applied: its data is as before the update\.$/);
  const t = migrationFailedText({ ...base, applied: ["0163", "0164"] });
  assert.match(t, /Migration 0164 was applied before the failure, so its data is no longer as before the update/);
  assert.match(t, /The data from just before them is in backup ration-prod-before-0164-2026-12-05T10-00-00\./);
  assert.doesNotMatch(t, /as before the update\./);
  assert.match(migrationFailedText({ ...base, applied: null }), /could not be checked, so its data may have changed/);
});
