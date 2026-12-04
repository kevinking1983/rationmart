// release build (R32): committed migrations never change (scripts/migration-checksums.mjs).
// node --test scripts/migration-checksums.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { MIGRATIONS_DIR, RECORD_FILE, checkReport, checksum, compare, folderChecksums, readRecord, withNew } from "./migration-checksums.mjs";

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), "ration migrations "));

test("a changed or removed migration fails; a new one is allowed and recorded without touching the others", () => {
  const dir = scratch();
  try {
    fs.writeFileSync(path.join(dir, "0001_a.sql"), "create table a (x int);\n");
    fs.writeFileSync(path.join(dir, "0002_b.sql"), "create table b (x int);\n");
    fs.writeFileSync(path.join(dir, "README.md"), "not a migration");
    const record = { files: folderChecksums(dir) };
    assert.deepEqual(Object.keys(record.files), ["0001_a.sql", "0002_b.sql"]);
    assert.equal(checkReport(folderChecksums(dir), record).ok, true);

    // The same text with Windows line endings (a checkout on the PC) is the same migration.
    fs.writeFileSync(path.join(dir, "0001_a.sql"), "create table a (x int);\r\n");
    assert.equal(checkReport(folderChecksums(dir), record).ok, true);

    // New: allowed, named, and recorded on request; the recorded ones stay as they were.
    fs.writeFileSync(path.join(dir, "0003_c.sql"), "create table c (x int);\n");
    const withC = checkReport(folderChecksums(dir), record);
    assert.equal(withC.ok, true);
    assert.match(withC.lines.join("\n"), /New migrations \(allowed.*\): 0003_c\.sql/);
    const next = withNew(record, folderChecksums(dir));
    assert.deepEqual(Object.keys(next.files), ["0001_a.sql", "0002_b.sql", "0003_c.sql"]);
    assert.equal(next.files["0001_a.sql"], record.files["0001_a.sql"]);

    // Changed after commit: refused, with what to do.
    fs.writeFileSync(path.join(dir, "0002_b.sql"), "create table b (x bigint);\n");
    const changed = checkReport(folderChecksums(dir), next);
    assert.equal(changed.ok, false);
    assert.match(changed.lines.join("\n"), /::error::0002_b\.sql was changed after it was committed.*new migration/);
    // Recording never writes over a changed one.
    assert.equal(withNew(next, folderChecksums(dir)).files["0002_b.sql"], next.files["0002_b.sql"]);

    // Removed: refused.
    fs.rmSync(path.join(dir, "0002_b.sql"));
    assert.deepEqual(compare(folderChecksums(dir), next.files).removed, ["0002_b.sql"]);
    assert.match(checkReport(folderChecksums(dir), next).lines.join("\n"), /::error::0002_b\.sql was removed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the repository: every recorded migration is unchanged, and the known edits are recorded as accepted", () => {
  const record = readRecord(RECORD_FILE);
  const current = folderChecksums(MIGRATIONS_DIR);
  const report = checkReport(current, record);
  assert.equal(report.ok, true, report.lines.join("\n"));
  // Recorded through 0159 (the state of 5 Dec 2026), oldest first.
  assert.match(record.files["0159_rv_home.sql"], /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(record.files), [...Object.keys(record.files)].sort());
  // The edits the 4 Dec check found (0155 changed a unique key 32 minutes after it was added, 3b283c1),
  // among the rest of history: each earlier text, its commit and the commit that replaced it.
  for (const f of ["0114", "0130", "0133", "0139", "0142", "0143", "0144", "0148", "0151", "0155"]) {
    const name = Object.keys(record.accepted_edits).find((k) => k.startsWith(`${f}_`));
    assert.ok(name, `${f} is recorded as an accepted edit`);
    for (const e of record.accepted_edits[name]) {
      assert.match(e.sha256, /^[0-9a-f]{64}$/);
      assert.notEqual(e.sha256, record.files[name], "an earlier text, not today's");
      assert.match(e.commit, /^[0-9a-f]{7}$/);
      assert.match(e.replaced_by, /^[0-9a-f]{7}$/);
    }
  }
  assert.equal(record.accepted_edits[Object.keys(record.accepted_edits).find((k) => k.startsWith("0142_"))].length, 3);
  assert.equal(record.accepted_edits[Object.keys(record.accepted_edits).find((k) => k.startsWith("0155_"))].at(-1).replaced_by, "3b283c1");
  assert.equal(checksum("a\r\nb\n"), checksum("a\nb\n"));
});

test("CI runs the check in the database job, before the migrations are applied", () => {
  const ci = fs.readFileSync(path.join(path.dirname(RECORD_FILE), "..", ".github", "workflows", "ci.yml"), "utf8");
  const check = ci.indexOf("run: node scripts/migration-checksums.mjs");
  assert.ok(check > ci.indexOf("  database:"), "in the database job");
  assert.ok(check < ci.indexOf("- name: Apply migrations and seed"), "before the migrations are applied");
});
