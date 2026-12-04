// The owner's PC: copies production's nightly backups from the cloud server, encrypted with the
// owner's password (scripts/system/backuppull.mjs). Run by the hourly scheduled task that
// infra/production/pc-backup.ps1 setup creates; the password reaches it from Windows' own
// protected store (never a file in plain text, never the command line).
//
//   node scripts/backup-pull.mjs pull               copy what is new (what the hourly task runs)
//   node scripts/backup-pull.mjs status             the backups copied here, newest first
//   node scripts/backup-pull.mjs check              the password opens the folder (the first time: sets it)
//   node scripts/backup-pull.mjs open <name> [--to <folder>]
//                                                   decrypt one backup for a restore: <name>.dump and
//                                                   <name>-files, as the server's backups folder holds them
//   --config <file>                                 settings other than %LOCALAPPDATA%\RationMart\backup-pull.json
//   --folder <folder>                               status, check or open an encrypted BACKUP_COPY_DIR copy
//                                                   (BACKUP_COPY_PASSWORD) instead: the password in
//                                                   RATION_BACKUP_PASSWORD
//
// The password comes from RATION_BACKUP_PASSWORD (pc-backup.ps1 sets it for this run only).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { backupTime, completeBackups, defaultConfigFile, folderKey, openBackup, pull, readConfig, sshTransport } from "./system/backuppull.mjs";
import { fail, main } from "./system/procs.mjs";

const LOCK_MAX_MS = 6 * 3600_000;

/** One copy at a time: a lock file in the folder (a lock older than six hours, or of a gone process, no longer counts). */
const lock = (folder) => {
  const file = path.join(folder, "pull.lock");
  try {
    const held = JSON.parse(fs.readFileSync(file, "utf8"));
    let alive = true;
    try {
      process.kill(held.pid, 0);
    } catch (e) {
      alive = e?.code === "EPERM";
    }
    if (alive && Date.now() - Date.parse(held.since) < LOCK_MAX_MS) return null;
  } catch {
    // no lock, or a damaged one
  }
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, since: new Date().toISOString() }));
  return () => fs.rmSync(file, { force: true });
};

await main(async () => {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const words = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
  const [command = "pull", name] = words;
  let cfg;
  // --folder: an encrypted copy folder of its own (BACKUP_COPY_DIR with BACKUP_COPY_PASSWORD on the
  // computer that makes the backups, backup.mjs): status, check and open only; nothing to pull.
  const folder = opt("--folder");
  if (folder) {
    if (!path.isAbsolute(folder)) fail("--folder must be a full path, for example \"G:\\My Drive\\RATION backups\\production\".");
    if (command === "pull") fail("--folder is for status, check and open: that folder is filled by the backups themselves, not pulled.");
    cfg = { folder };
  } else
    try {
      cfg = readConfig(opt("--config") ?? defaultConfigFile());
    } catch (e) {
      fail(e.message);
    }
  const logFile = path.join(cfg.folder, "pull.log");
  const log = (line) => {
    fs.mkdirSync(cfg.folder, { recursive: true });
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`);
    console.log(line);
  };

  if (command === "status") {
    const done = completeBackups(cfg.folder);
    console.log(done.length ? `Backups copied to ${cfg.folder} (newest first):\n  ${done.slice(0, 40).join("\n  ")}` : `No backup copied to ${cfg.folder} yet.`);
    const last = done[0] ? backupTime(done[0]) : null;
    if (last) console.log(`The newest was made ${Math.floor((Date.now() - last) / 86_400_000)} day(s) ago.`);
    return;
  }

  const password = process.env.RATION_BACKUP_PASSWORD;
  if (!password) fail("No backup password given: run this through infra\\production\\pc-backup.ps1 (it asks for the password or reads it from Windows' protected store).");
  let key;
  try {
    key = folderKey(cfg.folder, password);
  } catch (e) {
    fail(e.message);
  }

  // The setup checks the password once (the first time it makes the folder's key.json).
  if (command === "check") return console.log(`The password opens ${cfg.folder}.`);

  if (command === "open") {
    if (!name) fail("Say which backup: node scripts/backup-pull.mjs open <name> (status lists them).");
    const to = opt("--to") ?? path.join(cfg.folder, "opened");
    try {
      const r = await openBackup({ folder: cfg.folder, key, name, to });
      console.log(`Opened ${name} in ${to} (${r.files} photos${r.book ? `, ${r.book} files of Console 2's records in ${name}-book` : ""}). It holds customers' details: delete the opened copy after the restore.
To restore on the server: copy ${name}.dump and the ${name}-files folder into infra/production/backups/ there, then run npm run prod -- restore ${name}.`);
    } catch (e) {
      fail(e.message);
    }
    return;
  }

  if (command !== "pull") fail(`Unknown command "${command}". Use: pull | status | check | open <name> [--to <folder>]`);
  const release = lock(cfg.folder);
  if (!release) return log("another copy is still running; this one waits for the next hour");
  try {
    const r = await pull({ folder: cfg.folder, key, keepDays: cfg.keepDays, transport: sshTransport(cfg, { spawnFn: spawn }), log });
    if (!r.copied.length && !r.failed.length) log(`nothing new${r.newest ? ` (newest here: ${r.newest})` : ""}`);
    if (r.failed.length) fail(`Could not copy ${r.failed.join(", ")} (see ${logFile}); the next hour tries again.`);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    log(`could not reach the server: ${why}`);
    // A rebuilt server says so in plain words (sshProblem); anything else is most often Tailscale.
    if (e?.rebuilt) fail(`${why} Until then no backup is copied to this PC.`);
    fail(`Could not reach the server ${cfg.server} (is Tailscale on, on this PC?). The next hour tries again.`);
  } finally {
    release();
  }
});
