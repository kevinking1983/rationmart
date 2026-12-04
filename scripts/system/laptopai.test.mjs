// node --test scripts/system/  The laptop rule's check (laptopai.mjs) and the backup records and copies
// elsewhere (backup.mjs, 0115), with the laptop, the database and rclone faked.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { copyToRemotes, rcloneCommands, rcloneTargets, recordBackup } from "./backup.mjs";
import { fakeProfile, quietly, tmpDir, write } from "./fixtures.mjs";
import { aiCheck, otherProviders, probeOllama, recordSql } from "./laptopai.mjs";

const ollama = (status = 200, body = { models: [{ name: "qwen3.5:4b" }] }) => async (url) => {
  if (!String(url).endsWith("/api/tags")) return new Response("", { status: 404 });
  if (status === "down") throw new TypeError("fetch failed");
  return new Response(JSON.stringify(body), { status });
};

/** A fake database for the rule: two failed checks in a row count as down (as core.server_local_ai). */
const fakeDb = ({ hasRule = true } = {}) => {
  const state = { up: true, fails: 0, writes: [] };
  const psqlFn = (_profile, sql) => {
    if (sql.includes("to_regprocedure")) return hasRule ? "t\n" : "f\n";
    if (sql.startsWith("select local_ai_up")) return state.up ? "t\n" : "f\n";
    const m = /core\.server_local_ai\((true|false), array\[(.*)\]::text\[\]\)/.exec(sql);
    if (m) {
      state.writes.push(sql);
      state.fails = m[1] === "true" ? 0 : state.fails + 1;
      state.up = m[1] === "true" || state.fails < 2;
      return state.up ? "t\n" : "f\n";
    }
    throw new Error(`unexpected SQL ${sql}`);
  };
  return { state, psqlFn };
};

test("the probe: Ollama's model list within the time, in plain words when not", async () => {
  assert.deepEqual(await probeOllama("http://100.64.0.5:11434/", { fetchFn: ollama() }), { up: true, why: null, models: 1 });
  assert.match((await probeOllama("http://100.64.0.5:11434", { fetchFn: ollama("down") })).why, /unreachable \(is the laptop on, with Tailscale and Ollama running\?\)/);
  assert.match((await probeOllama("http://x:11434", { fetchFn: ollama(500) })).why, /answered 500/);
  assert.match((await probeOllama("http://x:11434", { fetchFn: ollama(200, { hello: 1 }) })).why, /did not answer like Ollama/);
  assert.match((await probeOllama("", {})).why, /no local model is set up/);
  // On the laptop itself (LOCAL_AI=on) the edge functions' address is this computer for the runner.
  const asked = [];
  await probeOllama("http://host.docker.internal:11434", { fetchFn: async (u) => (asked.push(u), new Response('{"models":[]}')) });
  assert.deepEqual(asked, ["http://127.0.0.1:11434/api/tags"]);
});

test("the check records each answer; the buttons hide after two misses and show at the first answer, logged only on change", async () => {
  const profile = fakeProfile();
  const sys = { profile, settings: { OLLAMA_URL: "http://100.64.0.5:11434", GEMINI_API_KEY: "k" } };
  const db = fakeDb();
  const run = (fetchFn) => aiCheck(sys, { fetchFn, psqlFn: db.psqlFn, running: () => true });
  assert.deepEqual(await run(ollama()), { up: true, counted: true, changed: false, why: null });
  const miss = await run(ollama("down"));
  assert.equal(miss.counted, true);
  assert.equal(miss.changed, false);
  const second = await run(ollama("down"));
  assert.equal(second.counted, false);
  assert.equal(second.changed, true);
  const back = await run(ollama());
  assert.equal(back.changed, true);
  assert.equal(back.counted, true);
  // Gemini is set up on the server: the database is told, so a card routing to it stays.
  assert.match(db.state.writes[0], /array\['gemini'\]/);
  const log = fs.readFileSync(path.join(profile.dirs.logs, "ai-check.log"), "utf8").trim().split("\n");
  assert.equal(log.length, 3);
  assert.match(log[0], /one check without an answer/);
  assert.match(log[1], /does not answer .*hidden/);
  assert.match(log[2], /answers again/);

  // Not running, or a database without the rule: nothing is written.
  assert.match((await aiCheck(sys, { fetchFn: ollama(), psqlFn: db.psqlFn, running: () => false })).skipped, /not running/);
  const old = fakeDb({ hasRule: false });
  assert.match((await aiCheck(sys, { fetchFn: ollama(), psqlFn: old.psqlFn, running: () => true })).skipped, /no laptop rule yet/);
  assert.deepEqual(old.state.writes, []);
  assert.deepEqual(otherProviders({ ANTHROPIC_API_KEY: "a" }), ["anthropic"]);
  assert.equal(recordSql(false, []), "select core.server_local_ai(false, array[]::text[]);");
});

test("each backup is recorded for the Console, waiting for the PC's copy only on the Linux server", () => {
  const sqls = [];
  const psqlFn = (_p, sql) => {
    sqls.push(sql);
    return sql.includes("to_regprocedure") ? "t\n" : "";
  };
  assert.equal(recordBackup({ profile: fakeProfile({ pcCopies: () => true }), settings: {} }, "ration-unit-2026-11-26T22-00-00", 1234, { psqlFn }), true);
  assert.equal(sqls[1], "select core.backup_made('ration-unit-2026-11-26T22-00-00', 1234, true);");
  recordBackup({ profile: fakeProfile(), settings: {} }, "ration-unit-2026-11-26T22-00-00", 5, { psqlFn });
  assert.match(sqls[3], /, 5, false\);$/);
  // A failure never stops the backup.
  assert.equal(recordBackup({ profile: fakeProfile(), settings: {} }, "x", 1, { psqlFn: () => { throw new Error("down"); } }), false);
});

test("Google Drive and cloud storage in India: one line each, through rclone, 30 days kept", async () => {
  const profile = fakeProfile();
  assert.deepEqual(rcloneTargets({}, profile), []);
  assert.deepEqual(rcloneTargets({ BACKUP_GOOGLE_DRIVE: "gdrive:RATION backups/", BACKUP_CLOUD_INDIA: "not a remote" }, profile), [{ label: "Google Drive", dest: "gdrive:RATION backups/unit" }]);
  assert.deepEqual(rcloneCommands("gd:b/unit", "/x/n.dump", "/x/n-files", "n"), [
    ["copyto", "/x/n.dump", "gd:b/unit/n.dump"],
    ["copy", "/x/n-files", "gd:b/unit/n-files"],
    ["delete", "--min-age", "31d", "--exclude", "*-before-*", "--exclude", "*-before-*/**", "gd:b/unit"],
    ["rmdirs", "--leave-root", "gd:b/unit"],
  ]);
  // b3 (runner build): the backup made before new migrations stays in the cloud; Console 2's records go too (R53).
  assert.deepEqual(rcloneCommands("gd:b/unit", "/x/n.dump", null, "n", "/x/n-book")[1], ["copy", "/x/n-book", "gd:b/unit/n-book"]);
  const dir = tmpDir();
  const dump = write(path.join(dir, "n.dump"), "db");
  const calls = [];
  const sys = { profile, settings: { BACKUP_GOOGLE_DRIVE: "gd:b", BACKUP_CLOUD_INDIA: "s3in:ration" } };
  const done = await quietly(() => copyToRemotes(sys, dump, path.join(dir, "n-files"), "n", { exec: (a) => (calls.push(a), { status: a[0] === "copyto" && a[2].startsWith("s3in") ? 1 : 0 }), hasRclone: () => true }));
  assert.deepEqual(done, ["Google Drive"]);
  // No photos folder: no photo copy; the failing destination stopped at its first command.
  assert.deepEqual(calls.map((c) => c[0]), ["copyto", "delete", "rmdirs", "copyto"]);
});
