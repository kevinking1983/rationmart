// Backups of one system: the database (orders, stock, accounts, everything but a console
// extension's own functions) and the uploaded files (support and photo order photos, supplier
// bills), which live in the storage container, not in the database. Restore puts one back; watch
// restarts what is down (the scheduled check).
//
// Names: <backupPrefix>-<UTC time>.dump with a <name>-files folder beside it, in the system's
// backups folder (newest 14 kept) and, when BACKUP_COPY_DIR is set (e.g. a Google Drive folder),
// in BACKUP_COPY_DIR/<system name> as well (newest 30 kept), so a dead computer loses nothing. A
// backup made just before new migrations change the database is named for them
// (<backupPrefix>-before-<version>-<UTC time>); those are kept 30 days here, the newest always. A
// console extension backs up its own records after each backup (extension.mjs) into the backup's
// <name>-book folder, so they travel with it to the owner's PC and the cloud copies. With
// BACKUP_COPY_PASSWORD set, the copy in BACKUP_COPY_DIR is encrypted (the owner's PC's format,
// backuppull.mjs).
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { builtUrls } from "./apps.mjs";
import { folderKey, pull } from "./backuppull.mjs";
import { backupExtension } from "./extension.mjs";
import { shown } from "./profile.mjs";
import { ask, busyNow, check, commandLine, dockerUp, ensureDocker, fail, has, holdBusy, isWindows, run, runStatus, say } from "./procs.mjs";
import { appliedMigrations, dbRunning, psql, sqlText, stackStatus } from "./stack.mjs";
import { isPublic } from "./tunnel.mjs";

export const KEEP_LOCAL = 14;
export const KEEP_COPY = 30;

/** <prefix>-2026-10-30T22-15-03 (UTC); with a label, <prefix>-<label>-2026-10-30T22-15-03 (never pruned). */
export const backupName = (prefix, date = new Date(), label = null) => `${prefix}-${label ? `${label}-` : ""}${date.toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Only this system's own timed backups: "ration-demo-..." never matches "ration-demo-system-...". */
export const backupPattern = (prefix) => new RegExp(`^${escapeRe(prefix)}-\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}\\.dump$`);

/**
 * Never in a backup: the schema a console extension's service installs its functions in while it
 * runs (extension.mjs). They are the extension's code, not this system's data, and leave with it.
 */
export const SKIP_SCHEMAS = ["owner"];

/** pg_dump in the database container, the whole database except SKIP_SCHEMAS, to /tmp/<name>.dump there. */
export const dumpCommand = (db, name) => ["exec", db, "pg_dump", "-U", "postgres", "-Fc", ...SKIP_SCHEMAS.flatMap((s) => ["-N", s]), "-f", `/tmp/${name}.dump`, "postgres"];

/** Newest first: the system's backup names (without .dump) in a folder. */
export const listBackups = (dir, prefix) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => backupPattern(prefix).test(f)).map((f) => f.replace(/\.dump$/, "")).sort().reverse() : [];

/** Keeps the newest `keep` backups of the system in a folder (the database file and its photos folder). */
export const pruneBackups = (dir, prefix, keep) => {
  for (const name of listBackups(dir, prefix).slice(keep)) removeBackup(dir, name);
};

/** Removes one backup from a folder: its database file, sidecar, photos and console extension records. */
export const removeBackup = (dir, name) => {
  fs.rmSync(path.join(dir, `${name}.dump`), { force: true });
  fs.rmSync(sidecarFile(dir, name), { force: true });
  fs.rmSync(path.join(dir, `${name}-files`), { recursive: true, force: true });
  fs.rmSync(path.join(dir, `${name}-book`), { recursive: true, force: true });
};

/** Days a backup made just before new migrations is kept on this computer (the newest one always). */
export const KEEP_BEFORE_DAYS = 30;

/** This system's backups made just before new migrations, newest first (names without .dump). */
export const listBeforeBackups = (dir, prefix) => {
  const re = new RegExp(`^${escapeRe(prefix)}-before-\\d+-\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}\\.dump$`);
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => re.test(f)).map((f) => f.replace(/\.dump$/, "")).sort((a, b) => backupTime(b) - backupTime(a)) : [];
};

/**
 * runner build (R62): the backups made just before new migrations were never pruned, each with a
 * full copy of the photos, and there is a migration in almost every update. Those older than
 * `keepDays` go; the newest always stays (the one a failed update needs).
 */
export const pruneBeforeBackups = (dir, prefix, { keepDays = KEEP_BEFORE_DAYS, now = new Date() } = {}) => {
  const removed = [];
  for (const name of listBeforeBackups(dir, prefix).slice(1)) {
    if (now - backupTime(name) <= keepDays * 86_400_000) continue;
    removeBackup(dir, name);
    removed.push(name);
  }
  return removed;
};

const sameContent = (a, b) => {
  const hash = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
  return hash(a) === hash(b);
};

/**
 * runner build (R62): photos rarely change, so every backup's -files folder held the same photos
 * again. Each file the same (size and content) as in the previous backup's folder becomes a hard
 * link to it: one copy on the disk, however many backups list it. Where links are not possible the
 * copy stays. Returns how many files were linked.
 */
export const linkUnchanged = (prevDir, newDir) => {
  if (!prevDir || !fs.existsSync(prevDir) || !fs.existsSync(newDir)) return 0;
  let linked = 0;
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(newDir, rel), { withFileTypes: true })) {
      const r = path.join(rel, e.name);
      if (e.isDirectory()) walk(r);
      else if (e.isFile()) {
        const a = path.join(newDir, r);
        const b = path.join(prevDir, r);
        try {
          const sa = fs.statSync(a);
          const sb = fs.lstatSync(b);
          if (!sb.isFile() || sa.size !== sb.size || (sa.ino === sb.ino && sa.dev === sb.dev) || !sameContent(a, b)) continue;
          const temp = `${a}.link`;
          fs.linkSync(b, temp);
          fs.renameSync(temp, a);
          linked++;
        } catch {
          // no such file before, or no hard links here: the copy stays
        }
      }
    }
  };
  walk("");
  return linked;
};

/** The newest backup folder of photos in `dir` other than `name`'s (timed or before new migrations), or null. */
const previousFiles = (dir, prefix, name) => {
  const all = [...listBackups(dir, prefix), ...listBeforeBackups(dir, prefix)].filter((n) => n !== name && fs.existsSync(path.join(dir, `${n}-files`)));
  all.sort((a, b) => backupTime(b) - backupTime(a));
  return all[0] ? path.join(dir, `${all[0]}-files`) : null;
};

/** The system's own folder inside BACKUP_COPY_DIR, or null when no copy is wanted. */
export const copyDirFor = (settings, profile) => (settings.BACKUP_COPY_DIR ? path.join(settings.BACKUP_COPY_DIR, profile.name) : null);

/**
 * Saves the system's data (with `label`, a backup named for it that pruning keeps). A system stopped
 * on purpose has nothing new to save (its data waits unchanged in Docker), so that is not an error;
 * one that should be running but is not, is. Returns the backup's name, or null when nothing was
 * saved.
 */
export const backup = async (sys, { label = null } = {}) => {
  const { profile } = sys;
  if (!dockerUp() || !dbRunning(profile)) {
    if (fs.existsSync(profile.files.stopped)) {
      console.log(`${profile.title} is stopped (on purpose): nothing new to save, its data waits unchanged until the next start.`);
      return null;
    }
    fail(`${profile.title} is not running, so no backup was made. Start it first: ${profile.cli} start`);
  }
  const { db, storage } = profile.containers;
  const dir = profile.dirs.backups;
  fs.mkdirSync(dir, { recursive: true });
  const name = backupName(profile.backupPrefix, new Date(), label);
  const dump = path.join(dir, `${name}.dump`);
  const files = path.join(dir, `${name}-files`);
  // What it was made with, read before the dump starts: a restore checks it before copying anything (backupFit).
  const migrations = appliedMigrations(profile);
  const started = Date.now();
  console.log(`  Saving the database of ${profile.title} (a large one takes a few minutes)`);
  run("docker", dumpCommand(db, name));
  const bytes = containerFileSize(db, `/tmp/${name}.dump`);
  console.log(`  Saved in the database's container${bytes ? ` (${mb(bytes)} MB)` : ""} after ${seconds(Date.now() - started)}; copying it to ${shown(profile, dir)}`);
  await copyWithProgress(["cp", `${db}:/tmp/${name}.dump`, dump], { label: "copying the backup out", total: bytes, sizeNow: () => localFileSize(dump) });
  run("docker", ["exec", db, "rm", "-f", `/tmp/${name}.dump`], { check: false });
  writeSidecar(dir, name, { migrations });
  try {
    run("docker", ["cp", `${storage}:/mnt`, files], { quiet: true });
    linkUnchanged(previousFiles(dir, profile.backupPrefix, name), files);
  } catch {
    console.log("  (Uploaded photos were not copied: the storage service is not running.)");
  }
  console.log(`Saved ${shown(profile, dump)}${fs.existsSync(files) ? " and the uploaded photos" : ""}`);
  pruneBackups(dir, profile.backupPrefix, KEEP_LOCAL);
  pruneBeforeBackups(dir, profile.backupPrefix);
  const copyDir = copyDirFor(sys.settings, profile);
  const password = copyPassword(sys.settings);
  // A console extension's own records are not in the database: it saves them itself, before the
  // copies so they go with them (runner build, R53: they never left the server). Into the backup's
  // own -book folder; while the copy folder is plain, also into it as before (its console2 folder).
  const book = path.join(dir, `${name}-book`);
  const extensionCopy = copyDir && !password ? copyDir : book;
  backupExtension(sys, name, extensionCopy);
  if (extensionCopy !== book) keepBookWithBackup(extensionCopy, book, name);
  if (copyDir) {
    if (password) await copyEncrypted(sys, { copyDir, password, dir, name });
    else {
      try {
        fs.mkdirSync(copyDir, { recursive: true });
        fs.copyFileSync(dump, path.join(copyDir, `${name}.dump`));
        if (fs.existsSync(sidecarFile(dir, name))) fs.copyFileSync(sidecarFile(dir, name), sidecarFile(copyDir, name));
        if (fs.existsSync(files)) fs.cpSync(files, path.join(copyDir, `${name}-files`), { recursive: true });
        pruneBackups(copyDir, profile.backupPrefix, KEEP_COPY);
        console.log(`Copied to ${copyDir}`);
        console.log(`  (Not encrypted: it holds customers' details. Set BACKUP_COPY_PASSWORD in ${path.basename(profile.settings)} to encrypt the copies.)`);
      } catch (e) {
        console.error(`Could not copy the backup to BACKUP_COPY_DIR (${copyDir}): ${e instanceof Error ? e.message : e}`);
      }
    }
  }
  // Options switched on in the settings, one line each: Google Drive, other cloud storage (rclone).
  copyToRemotes(sys, dump, files, name, { book });
  // Recorded in the database (0115): the Console warns when the owner's PC has not copied one for days.
  recordBackup(sys, name, fs.statSync(dump).size);
  return name;
};

// ---------------------------------------------------------------------------
// Copies elsewhere, and the record of each backup (production on the cloud server)
// ---------------------------------------------------------------------------

/** BACKUP_COPY_PASSWORD: the password the copies in BACKUP_COPY_DIR are encrypted with (at least 8 characters), or null. */
export const copyPassword = (settings) => {
  const p = String(settings?.BACKUP_COPY_PASSWORD ?? "");
  return p.trim() ? p : null;
};

/** A copy of the console extension's records for backup `name` (made in the plain copy folder) kept in the backup's own -book folder too. */
export const keepBookWithBackup = (copyDir, book, name) => {
  const made = path.join(copyDir, "console2", name);
  if (!fs.existsSync(made)) return false;
  try {
    fs.cpSync(made, path.join(book, "console2", name), { recursive: true });
    return true;
  } catch (e) {
    console.error(`  (The console extension's records were copied to ${copyDir}, but not kept with the backup: ${e instanceof Error ? e.message : e})`);
    return false;
  }
};

/** Every file under `root` as forward-slash paths, sorted. */
const filesUnder = (root) => {
  const out = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else if (e.isFile()) out.push(r);
    }
  };
  if (fs.existsSync(root)) walk(root, "");
  return out.sort();
};

const fileHash = (file) => ({ size: fs.statSync(file).size, sha256: crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") });

/**
 * One backup of this computer as the owner's PC's copy reads it (backupserve.mjs's list and get):
 * its database file, photos and console extension records, so the PC's encrypted format is reused.
 */
export const localTransport = (dir, name) => {
  const at = (kind, rel) =>
    kind === "dump" ? path.join(dir, `${name}.dump`) : path.join(dir, `${name}-${kind === "book" ? "book" : "files"}`, ...String(rel).split("/"));
  return {
    list: async () => ({
      backups: [
        {
          name,
          dump: fileHash(at("dump")),
          files: filesUnder(path.join(dir, `${name}-files`)).map((p) => ({ path: p, ...fileHash(at("file", p)) })),
          book: filesUnder(path.join(dir, `${name}-book`)).map((p) => ({ path: p, ...fileHash(at("book", p)) })),
        },
      ],
    }),
    get: (n, kind, rel) => fs.createReadStream(at(kind, rel)),
    done: async () => {},
  };
};

/**
 * b3 and R21 (runner build): the copy in BACKUP_COPY_DIR (a Google Drive folder by the docs) was the
 * plain database, customers' details and the admins' authenticator secrets included. With
 * BACKUP_COPY_PASSWORD it is encrypted as the owner's PC's copies are (AES-256-GCM, a key made from
 * the password; key.json, backups/<name>/, photos/ in the copy folder; node scripts/backup-pull.mjs
 * open <name> --folder <copy folder> opens one). 30 days kept, the newest always, and the backups
 * made before new migrations always. Plain copies left from before are removed once older than 30
 * days. A failure is said and never stops the backup.
 */
export const copyEncrypted = async (sys, { copyDir, password, dir, name, now = new Date() }) => {
  try {
    const key = folderKey(copyDir, password);
    const r = await pull({ folder: copyDir, key, transport: localTransport(dir, name), keepDays: KEEP_COPY, now, keep: (n) => n.includes("-before-") });
    if (r.failed.length) throw new Error("a file did not copy whole");
    for (const old of listBackups(copyDir, sys.profile.backupPrefix)) if (now - backupTime(old) > KEEP_COPY * 86_400_000) removeBackup(copyDir, old);
    console.log(`Copied to ${copyDir} (encrypted)`);
    return true;
  } catch (e) {
    console.error(`Could not copy the backup to BACKUP_COPY_DIR (${copyDir}): ${e instanceof Error ? e.message : e}`);
    return false;
  }
};

/**
 * The rclone destinations switched on in the settings: BACKUP_GOOGLE_DRIVE (Google Drive) and
 * BACKUP_CLOUD_INDIA (another cloud storage, in India), each an rclone remote and folder such as
 * "gdrive:RATION backups", set up once with "rclone config" (an encrypted "crypt" remote: backups
 * hold customers' details). Each gets its own <system> folder, keeping 30 days.
 */
export const rcloneTargets = (settings, profile) =>
  [
    ["Google Drive", settings.BACKUP_GOOGLE_DRIVE],
    ["Cloud storage (India)", settings.BACKUP_CLOUD_INDIA],
  ]
    .filter(([, v]) => v && /^[A-Za-z0-9_. -]+:/.test(String(v).trim()))
    .map(([label, v]) => ({ label, dest: `${String(v).trim().replace(/\/+$/, "")}/${profile.name}` }));

/**
 * The rclone commands that copy one backup (with its photos and a console extension's records) to a
 * destination and drop what is older than 30 days there, except the backups made just before new
 * migrations (b3: the one a failed update needs went after a month).
 */
export const rcloneCommands = (dest, dump, files, name, book = null) => [
  ["copyto", dump, `${dest}/${name}.dump`],
  ...(files ? [["copy", files, `${dest}/${name}-files`]] : []),
  ...(book ? [["copy", book, `${dest}/${name}-book`]] : []),
  ["delete", "--min-age", `${KEEP_COPY + 1}d`, "--exclude", "*-before-*", "--exclude", "*-before-*/**", dest],
  ["rmdirs", "--leave-root", dest],
];

/** Copies the backup to every rclone destination switched on; a failure is said and does not stop the backup. */
export const copyToRemotes = (sys, dump, files, name, { book = null, exec = (args) => runStatus("rclone", args, { quiet: true }), hasRclone = () => has("rclone") } = {}) => {
  const targets = rcloneTargets(sys.settings, sys.profile);
  if (!targets.length) return [];
  if (!hasRclone()) {
    console.error(`Could not copy the backup to ${targets.map((t) => t.label).join(" and ")}: rclone is not installed (the Linux server's setup installs it).`);
    return [];
  }
  const done = [];
  for (const t of targets) {
    const failed = rcloneCommands(t.dest, dump, fs.existsSync(files) ? files : null, name, book && fs.existsSync(book) ? book : null).find((args) => exec(args).status !== 0);
    if (failed) console.error(`Could not copy the backup to ${t.label} (rclone ${failed[0]} failed; check with: rclone lsd ${t.dest.split(":")[0]}:).`);
    else {
      console.log(`Copied to ${t.label}`);
      done.push(t.label);
    }
  }
  return done;
};

/**
 * Records the backup in the database (core.backup_made, 0115), saying whether the owner's PC is
 * expected to copy it (profile.pcCopies: production on the Linux server). Never stops a backup: an
 * older database without the record, or a failure, only skips it.
 */
export const recordBackup = (sys, name, bytes, { psqlFn = psql } = {}) => {
  const { profile } = sys;
  try {
    const ready = psqlFn(profile, "select to_regprocedure('core.backup_made(text, bigint, boolean)') is not null;", { rows: true }).trim() === "t";
    if (!ready) return false;
    const expect = typeof profile.pcCopies === "function" ? !!profile.pcCopies(sys) : false;
    psqlFn(profile, `select core.backup_made(${sqlText(name)}, ${Number.isFinite(bytes) ? Math.round(bytes) : "null"}, ${expect});`);
    return true;
  } catch {
    console.error("  (The backup was made, but could not be recorded in the database for the Console.)");
    return false;
  }
};

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

/** The schemas a restore empties and reloads. */
export const RESTORE_SCHEMAS = ["public", "core", "auth", "storage"];
/** The services' own migration lists: kept as this version's migrations made them. */
export const KEEP_TABLES = [["auth", "schema_migrations"], ["storage", "migrations"]];
/** Never loaded from a backup: login sessions and one-time tokens (everyone logs in again after a restore). */
export const SKIP_DATA = [
  ...KEEP_TABLES,
  ["auth", "sessions"],
  ["auth", "refresh_tokens"],
  ["auth", "mfa_amr_claims"],
  ["auth", "one_time_tokens"],
  ["auth", "flow_state"],
  ["auth", "saml_relay_states"],
];

/** Empties every table of the restored schemas, except the migration lists. */
export const truncateSql = (schemas = RESTORE_SCHEMAS) => `do $$ declare t text; begin
  select string_agg(format('%I.%I', schemaname, tablename), ', ') into t from pg_tables
   where schemaname in (${schemas.map(sqlText).join(", ")})
     and (schemaname, tablename) not in (${KEEP_TABLES.map(([s, t]) => `(${sqlText(s)}, ${sqlText(t)})`).join(", ")});
  if t is not null then execute 'truncate ' || t || ' cascade'; end if;
end $$;
`;

/**
 * Loading with triggers held ends with "enable trigger all" on every table, which would also switch
 * on a trigger that was off on purpose. The triggers that are not simply on are noted before the
 * load and set back after it (same transaction).
 */
export const noteTriggersSql = (schemas = RESTORE_SCHEMAS) => `create temp table restore_trigger_states on commit drop as
  select format('%I.%I', n.nspname, c.relname) as tbl, t.tgname, t.tgenabled from pg_trigger t
    join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
   where not t.tgisinternal and t.tgenabled <> 'O' and n.nspname in (${schemas.map(sqlText).join(", ")});
`;

export const putBackTriggersSql = () => `do $$ declare r record; begin
  for r in select * from restore_trigger_states loop
    execute format('alter table %s %s trigger %I', r.tbl,
      case r.tgenabled when 'D' then 'disable' when 'R' then 'enable replica' else 'enable always' end, r.tgname);
  end loop;
end $$;
`;

/** pg_restore's list of a backup without the rows that are never loaded (see SKIP_DATA). */
export const filterRestoreList = (list) =>
  list
    .split(/\r?\n/)
    .filter((line) => !SKIP_DATA.some(([s, t]) => line.includes(`TABLE DATA ${s} ${t} `)))
    .join("\n");

/**
 * Moves every identity and serial counter of the restored schemas past the highest id in its
 * table (never backwards), so new rows never collide with restored ones.
 */
export const resetSequencesSql = (schemas = RESTORE_SCHEMAS) => `do $$ declare r record; hi bigint; nxt bigint; begin
  for r in
    select format('%I.%I', sn.nspname, s.relname) as seq, format('%I.%I', tn.nspname, t.relname) as tbl, a.attname as col
      from pg_depend d
      join pg_class s on s.oid = d.objid and s.relkind = 'S'
      join pg_namespace sn on sn.oid = s.relnamespace
      join pg_class t on t.oid = d.refobjid
      join pg_namespace tn on tn.oid = t.relnamespace
      join pg_attribute a on a.attrelid = t.oid and a.attnum = d.refobjsubid
     where d.classid = 'pg_class'::regclass and d.refclassid = 'pg_class'::regclass and d.deptype in ('a', 'i')
       and tn.nspname in (${schemas.map(sqlText).join(", ")})
       and a.atttypid in ('int2'::regtype, 'int4'::regtype, 'int8'::regtype)
  loop
    execute format('select max(%I)::bigint from %s', r.col, r.tbl) into hi;
    execute format('select case when is_called then last_value + 1 else last_value end from %s', r.seq) into nxt;
    if hi is not null and hi >= nxt then perform setval(r.seq::regclass, hi); end if;
  end loop;
end $$;
`;

// ---------------------------------------------------------------------------
// Order numbers after a restore (runner build, R60)
// ---------------------------------------------------------------------------
// Order numbers come from a hidden count (core.order_counter, 0090) that is a table, so a restore
// brought it back to the backup's value and the next orders took the numbers of the orders lost
// with the restore (the same day gives the same number). The count now never goes back: before the
// load the database's own count is noted (in the same transaction), and the 10-minute check keeps
// the highest count it saw in <work>/order-counter.json, outside the restored data, for a database
// that could not be read any more. After the load the count moves past the highest of them. A
// server lost with its folder has neither: the count then starts from the backup's (see the report).

/** The file the 10-minute check keeps the highest order count in. */
export const orderCounterFile = (profile) => path.join(profile.dirs.work, "order-counter.json");

/** The highest order count kept for this system (0 when none). */
export const orderHighWater = (profile) => {
  try {
    const n = Number(JSON.parse(fs.readFileSync(orderCounterFile(profile), "utf8")).high);
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
};

/** Keeps the database's order count in the file when it is higher than the one kept; never lowers it. Returns the count kept. */
export const noteOrderCounter = (profile, { psqlFn = psql, now = new Date() } = {}) => {
  try {
    const out = psqlFn(profile, "select case when to_regclass('core.order_counter') is null then '-' else (select coalesce(max(last_value), 0)::text from core.order_counter) end;", { rows: true, secret: true }).trim();
    const n = Number(out);
    if (out === "-" || !Number.isSafeInteger(n)) return orderHighWater(profile);
    const kept = orderHighWater(profile);
    if (n <= kept) return kept;
    fs.mkdirSync(profile.dirs.work, { recursive: true });
    fs.writeFileSync(`${orderCounterFile(profile)}.new`, `${JSON.stringify({ high: n, at: now.toISOString() })}\n`);
    fs.renameSync(`${orderCounterFile(profile)}.new`, orderCounterFile(profile));
    return n;
  } catch {
    return orderHighWater(profile);
  }
};

/** Before the load (same transaction): the order count the database has now, and the one kept outside it. */
export const noteCounterSql = (highWater = 0) => `create temp table restore_order_count on commit drop as select ${Number.isSafeInteger(highWater) && highWater > 0 ? highWater : 0}::bigint as v;
do $$ begin
  if to_regclass('core.order_counter') is not null then
    execute 'update restore_order_count set v = greatest(v, coalesce((select max(last_value) from core.order_counter), 0))';
  end if;
end $$;
`;

/** After the load: the order count moves past every count handed out (the noted ones and the restored orders'), never back. */
export const moveCounterSql = () => `do $$ declare v bigint; begin
  if to_regclass('core.order_counter') is null then return; end if;
  select max(r.v) into v from restore_order_count r;
  if to_regclass('core.order_counts') is not null then
    execute 'select greatest($1, coalesce((select max(order_count) from core.order_counts), 0))' into v using coalesce(v, 0);
  end if;
  execute 'insert into core.order_counter (id, last_value) values (true, $1)
           on conflict (id) do update set last_value = greatest(core.order_counter.last_value, excluded.last_value)' using coalesce(v, 0);
end $$;
`;

/**
 * The migration versions a backup was made with: its supabase_migrations.schema_migrations rows, as
 * pg_restore writes them (first column only, see restore). Null when the backup has none.
 */
export const dumpMigrations = (text) => {
  const lines = String(text ?? "").split(/\r?\n/);
  const at = lines.findIndex((l) => /^COPY supabase_migrations\.schema_migrations \(/.test(l));
  if (at < 0) return null;
  const out = [];
  for (const l of lines.slice(at + 1)) {
    if (l === "\\.") break;
    if (l.trim()) out.push(l.split("\t")[0].trim());
  }
  return out.sort();
};

/**
 * Why a backup cannot be loaded into this database: it was made with other migrations (its tables
 * and columns are not the ones here). Null when they are the same, or when either list is unknown.
 * `keptBefore(version)` names the backup saved just before that migration was applied, if any.
 */
export const migrationMismatch = (made, here, keptBefore = () => null) => {
  if (!made || !here) return null;
  const newer = made.filter((v) => !here.includes(v));
  const since = here.filter((v) => !made.includes(v));
  if (newer.length) return `It was made with a newer version of the code (migrations ${newer.join(", ")} are not applied here): update first, then restore it.`;
  if (!since.length) return null;
  const kept = keptBefore(since[0]);
  return (
    `It was made before migrations ${since.join(", ")} changed this database, so its data no longer fits it. ` +
    `Choose a backup made since, or restore it with the version of the code it was made with${kept ? ` (the data from just before ${since[0]} was applied is in ${kept})` : ""}.`
  );
};

/** The newest backup saved just before migration `version` was applied (see backup's label), or null. */
export const keptBeforeMigration = (dir, prefix, version) => {
  const re = new RegExp(`^${escapeRe(`${prefix}-before-${version}-`)}\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}\\.dump$`);
  return fs.existsSync(dir) ? (fs.readdirSync(dir).filter((f) => re.test(f)).sort().at(-1)?.replace(/\.dump$/, "") ?? null) : null;
};

// ---------------------------------------------------------------------------
// Does a backup fit, before anything is copied (testsetfix, 27 Nov 2026)
// ---------------------------------------------------------------------------
// The migration check above reads the list inside the backup, so the whole file had to be copied
// into the database's container first: on Windows that copy of a large backup can take very long
// (or stall) only to be told it does not fit. Each backup now has a small <name>.json beside it with
// the migrations it was made with; for an older backup without one, the migrations applied since
// are worked out from the backups saved just before each update's migrations, or from when the
// migration files came into the code.

/** The small file beside a backup: { name, made_at, migrations }. */
export const sidecarFile = (dir, name) => path.join(dir, `${name}.json`);

export const writeSidecar = (dir, name, { migrations, at = new Date() }) => {
  try {
    fs.writeFileSync(sidecarFile(dir, name), JSON.stringify({ name, made_at: at.toISOString(), migrations: Array.isArray(migrations) ? migrations : null }, null, 2));
  } catch {
    // Only a convenience: without it a restore checks the backup itself, as before.
  }
};

/** The sidecar of a backup, or null (none, unreadable, or no migration list in it). */
export const readSidecar = (dir, name) => {
  try {
    const j = JSON.parse(fs.readFileSync(sidecarFile(dir, name), "utf8"));
    return Array.isArray(j?.migrations) ? j : null;
  } catch {
    return null;
  }
};

/** The UTC time at the end of a backup's name (…-2026-11-02T14-36-30), or null. */
export const backupTime = (name) => {
  const m = /(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})$/.exec(String(name ?? "").replace(/\.dump$/, ""));
  return m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) : null;
};

/** "2 Nov 2026" */
const dayText = (d) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).replace(/Sept/, "Sep");

/**
 * Whether backup `name` fits this database, without copying it anywhere:
 * { fits: true | false | null, why, since } (null: cannot tell; the restore then checks the file itself).
 * applied: this database's migrations. arrived(version): when that migration's file came into the
 * code (a Date or null): one that came after the backup was made cannot be in it.
 */
export const backupFit = ({ dir, prefix, name, applied, arrived = () => null, keptBefore = () => null }) => {
  const side = readSidecar(dir, name);
  if (side && applied) {
    const why = migrationMismatch(side.migrations, applied, keptBefore);
    return why ? { fits: false, why, since: applied.filter((v) => !side.migrations.includes(v)) } : { fits: true, why: null, since: [] };
  }
  const made = backupTime(name);
  if (!made || !applied?.length) return { fits: null, why: null, since: [] };
  // Each update that brought migrations saved the data first, named for the first of them.
  const re = new RegExp(`^${escapeRe(prefix)}-before-(\\d+)-(\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2})\\.dump$`);
  const firsts = (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .map((f) => re.exec(f))
    .filter((m) => m && backupTime(m[2]) > made)
    .map((m) => m[1]);
  const since = new Set(firsts.length ? applied.filter((v) => v >= firsts.sort()[0]) : []);
  for (const v of applied) {
    const at = arrived(v);
    if (at && at > made) since.add(v);
  }
  if (!since.size) return { fits: null, why: null, since: [] };
  const list = [...since].sort();
  const span = list.length === 1 ? `migration ${list[0]}` : `${list.length} migrations (${list[0]} to ${list.at(-1)})`;
  return {
    fits: false,
    since: list,
    why: `It was made on ${dayText(made)}, before ${span} changed this database, so its data no longer fits it.`,
  };
};

/** When each migration file first came into the code (git, the author's date, which a rebase keeps), as { version: Date }; empty when git cannot tell. */
export const migrationArrivals = (root, { exec = (args) => spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }) } = {}) => {
  const out = {};
  try {
    const res = exec(["log", "--diff-filter=A", "--format=@%aI", "--name-only", "--", "supabase/migrations"]);
    if (res.status !== 0) return out;
    let at = null;
    for (const line of String(res.stdout).split(/\r?\n/)) {
      if (line.startsWith("@")) at = new Date(line.slice(1));
      else {
        const m = /supabase\/migrations\/(\d+)_[^/]*\.sql$/.exec(line.trim());
        // git log is newest first: the last date seen for a file is when it was first added.
        if (m && at) out[m[1]] = at;
      }
    }
  } catch {
    // no git: nothing known
  }
  return out;
};

/** backupFit for a system's own backup (its backups folder, its database's migrations, its code's git). */
export const backupFitFor = (sys, name) => {
  const { profile } = sys;
  const dir = profile.dirs.backups;
  const base = path.basename(String(name)).replace(/\.dump$/, "");
  let arrivals = null;
  return backupFit({
    dir,
    prefix: profile.backupPrefix,
    name: base,
    applied: appliedMigrations(profile),
    arrived: (v) => (arrivals ??= migrationArrivals(profile.root))[v] ?? null,
    keptBefore: (v) => keptBeforeMigration(dir, profile.backupPrefix, v),
  });
};

// ---------------------------------------------------------------------------
// Copies in and out of the database's container, with progress lines
// ---------------------------------------------------------------------------
export const mb = (bytes) => (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0);
export const seconds = (ms) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);
export const localFileSize = (file) => {
  try {
    return fs.statSync(file).size;
  } catch {
    return null;
  }
};
/** A file's size inside a container, or null. */
export const containerFileSize = (container, file) => {
  const res = runStatus("docker", ["exec", container, "stat", "-c", "%s", file], { quiet: true });
  const n = res.status === 0 ? Number(String(res.stdout).trim()) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** The progress line for a copy: "  copying the backup in: 312 of 769 MB (40 s)". */
export const progressLine = (label, done, total, ms) =>
  `  ${label}: ${done == null ? "nothing yet" : `${mb(done)}${total ? ` of ${mb(total)}` : ""} MB`} (${seconds(ms)})`;

/**
 * docker cp (args) with a line every `every` ms saying how far it is (sizeNow: the bytes at the
 * destination so far), and a plain word when nothing has arrived after `stall` ms, so a long copy
 * never sits silent. Rejects when docker cp fails.
 */
export const copyWithProgress = (args, { label, total = null, sizeNow = () => null, every = 15_000, stall = 120_000, log = console.log, spawnFn = null } = {}) =>
  new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawnFn ? spawnFn("docker", args) : isWindows ? spawn(commandLine("docker", args), { shell: true, stdio: ["ignore", "ignore", "pipe"] }) : spawn("docker", args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr?.setEncoding?.("utf8");
    child.stderr?.on("data", (c) => (err += c));
    let warned = false;
    const tick = setInterval(() => {
      const ms = Date.now() - started;
      const done = sizeNow();
      log(progressLine(label, done, total, ms));
      if (!warned && ms >= stall && !done) {
        warned = true;
        log("  Nothing has arrived yet. Docker Desktop's copy is sometimes very slow on Windows: if no line shows progress in the next 10 minutes,");
        log("  press Ctrl+C (nothing has been changed yet), quit and reopen Docker Desktop, and run the command again.");
      }
    }, every);
    tick.unref?.();
    child.on("error", (e) => {
      clearInterval(tick);
      reject(new Error(`docker ${args[0]} could not run (${e.message})`));
    });
    child.on("close", (code) => {
      clearInterval(tick);
      if (code === 0) {
        if (Date.now() - started >= every) log(`  ${label}: done (${seconds(Date.now() - started)})`);
        resolve();
      } else reject(new Error(`docker ${args.join(" ")} exited with ${code}${err.trim() ? `: ${err.trim().split(/\r?\n/)[0]}` : ""}`));
    });
  });

/** The commands that load a backup in the database container, all in one transaction (see restore). */
export const restoreCommands = (db) => ({
  // The rows of the backup as SQL (data only, triggers held while each table loads), without the never-loaded ones.
  script: ["exec", db, "pg_restore", "--data-only", "--disable-triggers", ...RESTORE_SCHEMAS.flatMap((s) => ["-n", s]), "-L", "/tmp/restore.list", "-f", "/tmp/restore.sql", "/tmp/restore.dump"],
  // The migrations the backup was made with (their versions only: the rows also hold every statement).
  migrations: ["exec", db, "sh", "-c", "pg_restore --data-only -n supabase_migrations -t schema_migrations -f - /tmp/restore.dump | cut -f1"],
  // Empty, load and move the counters on in a single transaction: any error undoes all of it.
  load: ["exec", db, "psql", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-q",
    "-f", "/tmp/restore-empty.sql", "-f", "/tmp/restore.sql", "-f", "/tmp/restore-counters.sql"],
  cleanup: ["exec", db, "rm", "-f", "/tmp/restore.dump", "/tmp/restore.list", "/tmp/restore.sql", "/tmp/restore-empty.sql", "/tmp/restore-counters.sql"],
});

/**
 * Puts a backup back: the database (public, core, auth without sessions and tokens, storage) and
 * the uploaded photos if the backup has them. The current data is saved first, and the website,
 * Consoles, edge functions and a console extension's service stop (`stopServing`) so nobody works
 * on data that is being replaced.
 * The database is emptied and loaded in one transaction: if anything fails, it is exactly as
 * before. Logins keep working only with the same .workdir/secrets.json as when the backup was made
 * (copy it too when moving to another computer). `start` restarts the system afterwards.
 */
export const restore = async (sys, nameArg, { start, stopServing = () => {}, yes = false }) => {
  const { profile } = sys;
  const dir = profile.dirs.backups;
  const { db, storage } = profile.containers;
  if (!nameArg) {
    const known = listBackups(dir, profile.backupPrefix);
    console.log(known.length ? `Backups in ${shown(profile, dir)} (newest first):\n  ${known.slice(0, 10).join("\n  ")}` : `No backups in ${shown(profile, dir)}.`);
    fail(`Say which one: ${profile.cli} restore <name>`);
  }
  const base = path.basename(nameArg).replace(/\.dump$/, "");
  const file = path.join(dir, `${base}.dump`);
  if (!fs.existsSync(file)) fail(`No backup ${base} in ${shown(profile, dir)}. Copy the .dump file (and its -files folder) there first.`);
  await ensureDocker();
  if (!stackStatus(sys)) fail(`${profile.title} is not running. Start it first: ${profile.cli} start`);
  const cmd = restoreCommands(db);
  // A backup made with other migrations does not fit this database: said before anything changes,
  // and when its sidecar (or the updates since) tell, before the file is copied anywhere.
  const fit = backupFitFor(sys, base);
  if (fit.fits === false) fail(`${base} cannot be restored here. ${fit.why} Nothing was changed.`);
  const bytes = localFileSize(file);
  say(`Copying ${base} into the database${bytes ? ` (${mb(bytes)} MB)` : ""}`);
  await copyWithProgress(["cp", file, `${db}:/tmp/restore.dump`], { label: "copying the backup in", total: bytes, sizeNow: () => containerFileSize(db, "/tmp/restore.dump") });
  const made = dumpMigrations(runStatus("docker", cmd.migrations, { quiet: true }).stdout);
  const why = migrationMismatch(made, appliedMigrations(profile), (v) => keptBeforeMigration(dir, profile.backupPrefix, v));
  if (why) {
    run("docker", cmd.cleanup, { check: false, quiet: true });
    fail(`${base} cannot be restored here. ${why} Nothing was changed.`);
  }
  // --yes: the caller has asked already (a test set's clear).
  const answer = yes ? "RESTORE" : await ask(`This replaces all current data of ${profile.title} with ${base}. The current data is saved first. Type RESTORE to continue: `);
  if (answer !== "RESTORE") {
    run("docker", cmd.cleanup, { check: false, quiet: true });
    fail("Nothing was changed.");
  }
  say(`Stopping the website, ${profile.labels.console} and edge functions while the data is replaced`);
  stopServing();
  // The list of what to load (no shell pipes: Windows), and the SQL around the load, go into the container as files.
  const toContainer = (name, text) => {
    const local = path.join(profile.dirs.work, name);
    fs.mkdirSync(profile.dirs.work, { recursive: true });
    fs.writeFileSync(local, text);
    try {
      run("docker", ["cp", local, `${db}:/tmp/${name}`]);
    } finally {
      fs.rmSync(local, { force: true });
    }
  };
  let safety = null;
  let error = null;
  say("Saving the current data first");
  const saved = await safetyBackup({ backupFn: () => backup(sys), askFn: ask, yes });
  if (!saved.go) {
    run("docker", cmd.cleanup, { check: false, quiet: true });
    say("Nothing was restored: starting again with the data as it was");
    try {
      await start();
    } catch (e) {
      console.log(`  Starting again failed (${e instanceof Error ? e.message.split("\n")[0] : e}): ${profile.cli} start`);
    }
    fail(`Nothing was changed: the current data could not be saved first (${saved.why}).`);
  }
  safety = saved.safety;
  try {
    say(`Restoring ${base}`);
    toContainer("restore.list", filterRestoreList(run("docker", ["exec", db, "pg_restore", "-l", "/tmp/restore.dump"], { quiet: true })));
    toContainer("restore-empty.sql", noteTriggersSql() + noteCounterSql(orderHighWater(profile)) + truncateSql());
    toContainer("restore-counters.sql", resetSequencesSql() + moveCounterSql() + putBackTriggersSql());
    run("docker", cmd.script, { quiet: true });
    // Only psql's error lines are shown: a failing row is quoted after them, and rows hold customers' details.
    const res = runStatus("docker", cmd.load, { quiet: true });
    if (res.status !== 0) error = `${(res.stderr || res.stdout || "").split(/\r?\n/).filter((l) => /ERROR|FATAL/.test(l)).slice(0, 3).join("\n") || `psql exited with ${res.status}`}`;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  run("docker", cmd.cleanup, { check: false, quiet: true });
  if (error) {
    say("Nothing was restored: starting again with the data as it was");
    try {
      await start();
    } catch (e) {
      error += `\nStarting again failed too (${e instanceof Error ? e.message.split("\n")[0] : e}): ${profile.cli} start`;
    }
    fail(`The restore of ${base} failed and was undone, so the data is as before${safety ? ` (also saved in backup ${safety})` : ""}.\n${error}`);
  }
  const files = path.join(dir, `${base}-files`);
  if (fs.existsSync(files)) {
    run("docker", ["cp", `${files}${path.sep}.`, `${storage}:/mnt`], { check: false });
    console.log("Uploaded photos restored.");
  }
  say("Restarting so everything picks up the restored data");
  await start();
  console.log(`\nRestored ${base}. Everyone logs in again. ${safety ? `If anything looks wrong, the data from just before is in backup ${safety}.` : "The data from before was not saved (as you confirmed)."}`);
};

/** What the person types to restore when the current data cannot be saved first. */
export const WITHOUT_COPY = "RESTORE WITHOUT A COPY";

/**
 * The safety backup before a restore (runner build, R59). A broken or full database cannot be saved,
 * and that once stopped the restore that was meant to save the day. Now it says why and asks for a
 * second, plain confirmation that the current data is replaced with no copy of it; anything else,
 * or a restore that was not asked in person (--yes), changes nothing. Returns { go, safety, why }.
 */
export const safetyBackup = async ({ backupFn, askFn, yes = false, log = console.log }) => {
  try {
    return { go: true, safety: await backupFn(), why: null };
  } catch (e) {
    const why = e instanceof Error ? e.message.split("\n")[0] : String(e);
    if (yes) return { go: false, safety: null, why };
    log(`\n  The current data could not be saved first: ${why}`);
    log("  (A database that is broken or a disk that is full cannot be saved.) You can still restore, but the current data is then replaced for good, with no copy of it.");
    const answer = await askFn(`  Type ${WITHOUT_COPY} to restore anyway, or anything else to stop: `);
    return answer === WITHOUT_COPY ? { go: true, safety: null, why } : { go: false, safety: null, why };
  }
};

// ---------------------------------------------------------------------------
// The scheduled check
// ---------------------------------------------------------------------------

/**
 * Whether the database really answers a query (runner build, R51): the API's gateway answers by
 * itself and the functions' check is refused before any database work, so neither notices a
 * stopped database.
 */
export const databaseAnswers = (profile, { psqlFn = psql } = {}) => {
  try {
    return dbRunning(profile) && psqlFn(profile, "select 1;", { rows: true, secret: true }).trim() === "1";
  } catch {
    return false;
  }
};

/** The parts the check restarts on their own; anything else (the database, the API) needs a full start. */
export const ALONE = ["functions", "website", "console"];

/**
 * For the scheduled check (every 10 minutes): if a part is down and nobody stopped the system on
 * purpose, start it again. Only the website, a Console or the edge functions down: only that part
 * is started again (`restartParts`, runner build R7: a website crash never restarts the database);
 * the database or the API down: everything (a full start). It leaves the system alone while another
 * command (a start, an update, a restore) is busy with it. When everything is up but the website
 * was built for another public address than the tunnel has now (built while Tailscale was not
 * connected, or the machine got a new name), it starts it again so it is rebuilt for the right one.
 * While the database answers it also keeps the highest order count (R60, see noteOrderCounter).
 * Every check is written to .logs/watch.log.
 */
export const watch = async (sys, { start, restartParts = null, dbCheck = () => databaseAnswers(sys.profile), noteCounter = () => noteOrderCounter(sys.profile) }) => {
  const { profile } = sys;
  const log = (line) => {
    fs.mkdirSync(profile.dirs.logs, { recursive: true });
    fs.appendFileSync(path.join(profile.dirs.logs, "watch.log"), `${new Date().toISOString()} ${line}\n`);
  };
  if (fs.existsSync(profile.files.stopped)) return log("stopped on purpose; not starting");
  const why = profile.guard();
  if (why) return log(`not started: ${why}`);
  const other = busyNow(profile.files.busy);
  if (other) return log(`busy: ${other.what} since ${other.since} (process ${other.pid}); not checking`);
  let release;
  try {
    release = holdBusy(profile.files.busy, "the scheduled check", { who: profile.title });
  } catch (e) {
    return log(`busy: ${e instanceof Error ? e.message : e}; not checking`);
  }
  const restart = async (reason) => {
    log(`${reason}; starting`);
    try {
      await start();
      log("started");
    } catch (e) {
      log(`start failed: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
      throw e;
    }
  };
  try {
    const dbUp = await dbCheck();
    console.log(`  ${dbUp ? "✓" : "✗"} Database`);
    const parts = [
      ["database", dbUp],
      ["API", await check("API", `${profile.localApi}/rest/v1/`, [200, 401])],
      ["functions", await check("Edge functions", `${profile.localApi}/functions/v1/place-order`, [200, 401, 405], 30_000)],
      ["website", await check("Website", `http://127.0.0.1:${profile.ports.web}/terms`)],
      ["console", await check(profile.labels.console, `http://127.0.0.1:${profile.ports.console}/login`)],
    ];
    const down = parts.filter(([, ok]) => !ok).map(([name]) => name);
    if (down.length && (!restartParts || down.some((d) => !ALONE.includes(d)))) return await restart(`down: ${down.join(", ")}`);
    if (down.length) {
      log(`down: ${down.join(", ")}; starting only ${down.length === 1 ? "that part" : "those parts"} again`);
      try {
        await restartParts(down);
        log(`started again: ${down.join(", ")}`);
      } catch (e) {
        return await restart(`starting ${down.join(", ")} again failed (${e instanceof Error ? e.message.split("\n")[0] : e})`);
      }
    }
    if (dbUp) noteCounter();
    if (!(await sys.tunnel.healthy())) {
      log("tunnel down; reconnecting");
      await sys.tunnel.prepare();
      sys.tunnel.open();
    }
    const live = sys.tunnel.liveUrls?.() ?? null;
    const built = builtUrls(profile);
    if (live && isPublic(live) && built && (built.web !== live.web || built.api !== live.api))
      return await restart(`built for ${built.web}, but the public address is ${live.web}`);
    if (!down.length) log("all up");
  } finally {
    release();
  }
};
