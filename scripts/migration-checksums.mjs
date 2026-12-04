// release build (R32): committed migrations never change. A system applies each migration once, by
// its number (the runner and the Supabase CLI compare version numbers only), so a migration edited
// after it was committed leaves every system that ran the first text different from CI's database,
// and nothing says so. supabase/migration-checksums.json records each committed migration's
// checksum; CI fails when one of them changes or goes, and allows new files.
//
//   node scripts/migration-checksums.mjs           check (CI): changed or removed migrations fail
//   node scripts/migration-checksums.mjs record    add the new migrations' checksums (never changes
//                                                  one already recorded); commit the list with them
//
// The edits made before this check existed are kept under "accepted_edits": for each such file, the
// earlier texts' checksums and the commit that brought each one, so a system that applied an earlier
// text can be recognised. They are accepted as they are today; nothing is re-applied.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const MIGRATIONS_DIR = path.join(ROOT, "supabase", "migrations");
export const RECORD_FILE = path.join(ROOT, "supabase", "migration-checksums.json");

const MIGRATION = /^\d+_.*\.sql$/;

/** The checksum of a migration's text; Windows line endings count as Unix ones (a checkout on the PC). */
export const checksum = (text) => crypto.createHash("sha256").update(String(text).replace(/\r\n/g, "\n")).digest("hex");

/** { file name: checksum } for every migration in the folder. */
export const folderChecksums = (dir) =>
  Object.fromEntries(
    fs
      .readdirSync(dir)
      .filter((f) => MIGRATION.test(f))
      .sort()
      .map((f) => [f, checksum(fs.readFileSync(path.join(dir, f), "utf8"))]),
  );

export const readRecord = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** What differs between the folder and the record: changed and removed (refused), new (allowed). */
export const compare = (current, recorded) => ({
  changed: Object.keys(recorded).filter((f) => f in current && current[f] !== recorded[f]),
  removed: Object.keys(recorded).filter((f) => !(f in current)),
  added: Object.keys(current).filter((f) => !(f in recorded)),
});

/** The record with the new migrations added; recorded ones are never changed. */
export const withNew = (record, current) => {
  const files = { ...record.files };
  for (const f of compare(current, record.files).added) files[f] = current[f];
  return { ...record, files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) };
};

/** The check's lines and whether it passed. */
export const checkReport = (current, record) => {
  const { changed, removed, added } = compare(current, record.files);
  const lines = [];
  for (const f of changed)
    lines.push(`::error::${f} was changed after it was committed. A system that applied it keeps the old text, so put the file back (git checkout -- supabase/migrations/${f}) and make the change in a new migration.`);
  for (const f of removed) lines.push(`::error::${f} was removed after it was committed. Systems have applied it: put it back.`);
  if (added.length) lines.push(`New migrations (allowed; record them with node scripts/migration-checksums.mjs record): ${added.join(", ")}`);
  if (!changed.length && !removed.length) lines.push(`The ${Object.keys(record.files).length} recorded migrations are unchanged.`);
  return { ok: !changed.length && !removed.length, lines };
};

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const record = readRecord(RECORD_FILE);
  const current = folderChecksums(MIGRATIONS_DIR);
  if (process.argv[2] === "record") {
    const before = compare(current, record.files);
    if (before.changed.length || before.removed.length) {
      for (const l of checkReport(current, record).lines) console.log(l);
      console.log("Nothing was recorded: changed or removed migrations are never recorded over.");
      process.exit(1);
    }
    fs.writeFileSync(RECORD_FILE, `${JSON.stringify(withNew(record, current), null, 2)}\n`);
    console.log(before.added.length ? `Recorded ${before.added.join(", ")}.` : "No new migrations to record.");
  } else {
    const { ok, lines } = checkReport(current, record);
    for (const l of lines) console.log(l);
    process.exit(ok ? 0 : 1);
  }
}
