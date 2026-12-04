// The owner's PC copies production's backups from the cloud server (scripts/backup-pull.mjs; an
// hourly scheduled task on Windows, infra/production/pc-backup.ps1 setup). Whenever the PC is on, it
// asks the server over Tailscale (SSH, a key that may only fetch backups: backupserve.mjs) which
// backups it has, and copies what is new, encrypted with the owner's password, into the owner's folder:
//
//   <folder>/key.json                    the salt and a check value (never the password or the key)
//   <folder>/backups/<name>/dump.enc     the database
//   <folder>/backups/<name>/files.enc    the list of that backup's photos (path, size, SHA-256)
//   <folder>/backups/<name>/book.enc     the list of its console extension records (Console 2's record
//                                        book; R53), kept like the photos
//   <folder>/backups/<name>/complete     written last: every file of the backup is here and checked
//   <folder>/photos/<sha256>.enc         each photo once: copied only when new or changed
//
// Every file is AES-256-GCM with a key made from the password (scrypt) and a fresh random IV, so the
// folder (and a copy of it on another disk) shows nothing without the password. Every file is checked
// against the server's SHA-256 before it counts. Backups older than 30 days are removed, then the photos
// no backup needs any more. When a backup is complete the PC tells the server (done), so the Console
// knows (0115) and warns when no copy came for 3 days.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import { encodePath } from "./backupserve.mjs";

export const MAGIC = Buffer.from("RMBK1");
const IV_LEN = 12;
const TAG_LEN = 16;
export const KEEP_DAYS = 30;
const CHECK_TEXT = "RationMart backups";
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// ---------------------------------------------------------------------------
// The password and the key
// ---------------------------------------------------------------------------

/** The key from the password and a salt (scrypt, 32 bytes). */
export const deriveKey = (password, salt, params = SCRYPT) => crypto.scryptSync(String(password).normalize("NFC"), salt, 32, params);

const sealBuffer = (key, data) => {
  const iv = crypto.randomBytes(IV_LEN);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  return Buffer.concat([MAGIC, iv, c.update(data), c.final(), c.getAuthTag()]);
};

const openBuffer = (key, sealed) => {
  if (sealed.length < MAGIC.length + IV_LEN + TAG_LEN || !sealed.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("not a RationMart backup file");
  const iv = sealed.subarray(MAGIC.length, MAGIC.length + IV_LEN);
  const d = crypto.createDecipheriv("aes-256-gcm", key, iv);
  d.setAuthTag(sealed.subarray(sealed.length - TAG_LEN));
  return Buffer.concat([d.update(sealed.subarray(MAGIC.length + IV_LEN, sealed.length - TAG_LEN)), d.final()]);
};

/**
 * The folder's key. The first time, a new salt and a check value are written to key.json; after
 * that a wrong password is refused before anything is copied or opened.
 */
export const folderKey = (folder, password, { params = SCRYPT } = {}) => {
  if (!password || String(password).length < 8) throw new Error("The backup password must have at least 8 characters.");
  const file = path.join(folder, "key.json");
  if (!fs.existsSync(file)) {
    const salt = crypto.randomBytes(16);
    const key = deriveKey(password, salt, params);
    fs.mkdirSync(folder, { recursive: true });
    const data = { version: 1, kdf: "scrypt", N: params.N, r: params.r, p: params.p, salt: salt.toString("base64"), check: sealBuffer(key, Buffer.from(CHECK_TEXT)).toString("base64") };
    fs.writeFileSync(`${file}.new`, `${JSON.stringify(data, null, 2)}\n`);
    fs.renameSync(`${file}.new`, file);
    return key;
  }
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const key = deriveKey(password, Buffer.from(data.salt, "base64"), { ...params, N: data.N, r: data.r, p: data.p });
  let ok = false;
  try {
    ok = openBuffer(key, Buffer.from(data.check, "base64")).toString() === CHECK_TEXT;
  } catch {
    ok = false;
  }
  if (!ok) throw new Error(`The backup password is not the one this folder was made with (${folder}).`);
  return key;
};

// ---------------------------------------------------------------------------
// Files: encrypted while they arrive, checked against the server's SHA-256
// ---------------------------------------------------------------------------

/** A stream that encrypts what passes through it (MAGIC, IV, data, tag) and hashes the plain data. */
export const sealingStream = (key) => {
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const hash = crypto.createHash("sha256");
  let size = 0;
  let started = false;
  const header = () => {
    started = true;
    return Buffer.concat([MAGIC, iv]);
  };
  const t = new Transform({
    transform(chunk, _enc, cb) {
      if (!started) this.push(header());
      size += chunk.length;
      hash.update(chunk);
      cb(null, cipher.update(chunk));
    },
    flush(cb) {
      if (!started) this.push(header());
      this.push(cipher.final());
      this.push(cipher.getAuthTag());
      t.result = { size, sha256: hash.digest("hex") };
      cb();
    },
  });
  return t;
};

/**
 * Fetches one file (`source()` gives a readable stream) into `dest`, encrypted, and keeps it only
 * when its size and SHA-256 are what the server said. Returns true when kept.
 */
export const fetchSealed = async (source, dest, key, want) => {
  const temp = `${dest}.part`;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const seal = sealingStream(key);
  try {
    await pipeline(await source(), seal, fs.createWriteStream(temp));
  } catch (e) {
    fs.rmSync(temp, { force: true });
    throw e;
  }
  if (seal.result.size !== want.size || seal.result.sha256 !== want.sha256) {
    fs.rmSync(temp, { force: true });
    return false;
  }
  fs.renameSync(temp, dest);
  return true;
};

/** Decrypts a sealed file to `dest` (streaming; the file is removed again if it was changed or damaged). */
export const openSealedFile = async (key, src, dest) => {
  const size = fs.statSync(src).size;
  if (size < MAGIC.length + IV_LEN + TAG_LEN) throw new Error(`${path.basename(src)} is damaged (too short).`);
  const fd = fs.openSync(src, "r");
  const head = Buffer.alloc(MAGIC.length + IV_LEN);
  const tag = Buffer.alloc(TAG_LEN);
  fs.readSync(fd, head, 0, head.length, 0);
  fs.readSync(fd, tag, 0, TAG_LEN, size - TAG_LEN);
  fs.closeSync(fd);
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error(`${path.basename(src)} is not a RationMart backup file.`);
  const d = crypto.createDecipheriv("aes-256-gcm", key, head.subarray(MAGIC.length));
  d.setAuthTag(tag);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    await pipeline(fs.createReadStream(src, { start: head.length, end: size - TAG_LEN - 1 }), d, fs.createWriteStream(dest));
  } catch {
    fs.rmSync(dest, { force: true });
    throw new Error(`${path.basename(src)} is damaged or was changed: it cannot be opened with this password.`);
  }
};

// ---------------------------------------------------------------------------
// The folder
// ---------------------------------------------------------------------------

/** The time a backup was made, from its name (<prefix>-2026-11-26T22-00-00, UTC). */
export const backupTime = (name) => {
  const m = /(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})$/.exec(name);
  return m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) : null;
};

const backupDir = (folder, name) => path.join(folder, "backups", name);
const photoFile = (folder, sha) => path.join(folder, "photos", `${sha}.enc`);
const isComplete = (folder, name) => fs.existsSync(path.join(backupDir(folder, name), "complete"));

/** The backups copied completely, newest first. */
export const completeBackups = (folder) => {
  const dir = path.join(folder, "backups");
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => backupTime(n) && isComplete(folder, n)).sort((a, b) => backupTime(b) - backupTime(a) || (a < b ? 1 : -1)) : [];
};

/** A backup's photo list (decrypted). */
export const readFileList = (folder, key, name) => JSON.parse(openBuffer(key, fs.readFileSync(path.join(backupDir(folder, name), "files.enc"))).toString("utf8"));

/** A backup's list of console extension records (decrypted); empty for a backup without them. */
export const readBookList = (folder, key, name) => {
  const file = path.join(backupDir(folder, name), "book.enc");
  return fs.existsSync(file) ? JSON.parse(openBuffer(key, fs.readFileSync(file)).toString("utf8")) : [];
};

/** A path from a backup's list, checked: forward-slash parts, none empty, "." or "..". */
const safeParts = (p, name) => {
  const parts = String(p).split("/");
  if (parts.some((x) => !x || x === "." || x === "..")) throw new Error(`A file path in ${name} is not safe: ${p}`);
  return parts;
};

/**
 * Removes backups made more than `keepDays` ago (never the newest complete one), unfinished ones
 * the server no longer has, then the photos no remaining backup lists. Returns what was removed.
 */
export const prune = (folder, key, { keepDays = KEEP_DAYS, now = new Date(), serverNames = null, keep = () => false } = {}) => {
  const dir = path.join(folder, "backups");
  if (!fs.existsSync(dir)) return { backups: [], photos: 0 };
  const newest = completeBackups(folder)[0];
  const removed = [];
  for (const name of fs.readdirSync(dir)) {
    const when = backupTime(name);
    if (!when || name === newest) continue;
    const old = now - when > keepDays * 86_400_000 && !keep(name);
    const abandoned = !isComplete(folder, name) && serverNames && !serverNames.includes(name);
    if (old || abandoned) {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true });
      removed.push(name);
    }
  }
  // Photos still needed: those of every backup left (complete or still being copied).
  const needed = new Set();
  for (const name of fs.readdirSync(dir)) {
    if (!fs.existsSync(path.join(dir, name, "files.enc"))) continue;
    for (const f of [...readFileList(folder, key, name), ...readBookList(folder, key, name)]) needed.add(f.sha256);
  }
  let photos = 0;
  const pdir = path.join(folder, "photos");
  if (fs.existsSync(pdir))
    for (const f of fs.readdirSync(pdir)) {
      const sha = f.replace(/\.enc$/, "");
      if (f.endsWith(".part") || !needed.has(sha)) {
        fs.rmSync(path.join(pdir, f), { force: true });
        photos++;
      }
    }
  return { backups: removed, photos };
};

/**
 * Copies every backup the server has that is not complete here, oldest first, then prunes.
 * `transport.list()` gives the server's list; `transport.get(name, kind, path?)` a readable stream of
 * one file; `transport.done(name)` records the copy on the server. Returns { copied, photos, failed }.
 */
export const pull = async ({ folder, key, transport, keepDays = KEEP_DAYS, now = new Date(), log = () => {}, keep = () => false }) => {
  const list = await transport.list();
  const backups = [...(list?.backups ?? [])].filter((b) => backupTime(b.name)).sort((a, b) => backupTime(a.name) - backupTime(b.name));
  const copied = [];
  const failed = [];
  let photos = 0;
  for (const b of backups) {
    // Older than what is kept here: not worth copying.
    if (now - backupTime(b.name) > keepDays * 86_400_000) continue;
    const dir = backupDir(folder, b.name);
    if (isComplete(folder, b.name)) continue;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const files = [...b.files];
      const book = [...(b.book ?? [])];
      // The lists first, so pruning keeps the files of a backup still being copied.
      fs.writeFileSync(path.join(dir, "files.enc"), sealBuffer(key, Buffer.from(JSON.stringify(files))));
      if (book.length) fs.writeFileSync(path.join(dir, "book.enc"), sealBuffer(key, Buffer.from(JSON.stringify(book))));
      for (const f of files) {
        if (fs.existsSync(photoFile(folder, f.sha256))) continue;
        if (!(await fetchSealed(() => transport.get(b.name, "file", f.path), photoFile(folder, f.sha256), key, f))) throw new Error(`a photo of ${b.name} did not arrive whole`);
        photos++;
      }
      // Console 2's record book of this backup (R53), each file once by its SHA-256 as the photos.
      for (const f of book) {
        if (fs.existsSync(photoFile(folder, f.sha256))) continue;
        if (!(await fetchSealed(() => transport.get(b.name, "book", f.path), photoFile(folder, f.sha256), key, f))) throw new Error(`a console extension record of ${b.name} did not arrive whole`);
      }
      if (!fs.existsSync(path.join(dir, "dump.enc")) && !(await fetchSealed(() => transport.get(b.name, "dump"), path.join(dir, "dump.enc"), key, b.dump)))
        throw new Error(`the database file of ${b.name} did not arrive whole`);
      fs.writeFileSync(path.join(dir, "complete"), `${JSON.stringify({ name: b.name, copied_at: new Date().toISOString(), photos: files.length, book_files: book.length, database_bytes: b.dump.size })}\n`);
      copied.push(b.name);
      log(`copied ${b.name} (${files.length} photos)`);
    } catch (e) {
      failed.push(b.name);
      log(`could not copy ${b.name}: ${e instanceof Error ? e.message : e}`);
      continue;
    }
  }
  // The server learns about the newest complete copy, also when it was copied in an earlier run
  // but the server could not record it then.
  const newest = completeBackups(folder)[0];
  let recorded = false;
  if (newest && backups.some((b) => b.name === newest)) {
    try {
      await transport.done(newest);
      recorded = true;
    } catch (e) {
      log(`copied, but the server did not record it: ${e instanceof Error ? e.message : e}`);
    }
  }
  const pruned = prune(folder, key, { keepDays, now, serverNames: backups.map((b) => b.name), keep });
  if (pruned.backups.length || pruned.photos) log(`removed ${pruned.backups.length} old backups and ${pruned.photos} photos no backup needs`);
  return { copied, photos, failed, recorded, newest: newest ?? null, pruned };
};

/**
 * Opens one copied backup for a restore: <to>/<name>.dump and <to>/<name>-files/... (and
 * <to>/<name>-book/... with Console 2's records), as the server's backups folder holds them (copy
 * them there, then npm run prod -- restore <name>).
 */
export const openBackup = async ({ folder, key, name, to }) => {
  if (!isComplete(folder, name)) throw new Error(`${name} is not completely copied in ${folder}.`);
  const dir = backupDir(folder, name);
  await openSealedFile(key, path.join(dir, "dump.enc"), path.join(to, `${name}.dump`));
  const files = readFileList(folder, key, name);
  for (const f of files) await openSealedFile(key, photoFile(folder, f.sha256), path.join(to, `${name}-files`, ...safeParts(f.path, name)));
  const book = readBookList(folder, key, name);
  for (const f of book) await openSealedFile(key, photoFile(folder, f.sha256), path.join(to, `${name}-book`, ...safeParts(f.path, name)));
  return { dump: path.join(to, `${name}.dump`), files: files.length, book: book.length };
};

// ---------------------------------------------------------------------------
// The SSH transport (Windows' own OpenSSH client, or any ssh)
// ---------------------------------------------------------------------------

/** The ssh command line for one request: only the key, no password prompts, a known server. */
export const sshArgs = (cfg, request) => [
  "-i", cfg.key,
  "-o", "BatchMode=yes",
  "-o", "IdentitiesOnly=yes",
  "-o", "StrictHostKeyChecking=accept-new",
  "-o", "ConnectTimeout=20",
  "-o", "ServerAliveInterval=30",
  `${cfg.user}@${cfg.server}`,
  request,
];

/**
 * runner build (R62): after the server is rebuilt the copies stopped with only "could not reach the
 * server (is Tailscale on?)". The two ways a rebuild shows, in plain words with what to do; null for
 * anything else.
 */
export const sshProblem = (stderr, cfg) => {
  const t = String(stderr ?? "");
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed|host key for .* has changed/i.test(t))
    return `The server ${cfg.server} answers with a new identity (its SSH host key changed). If the server was rebuilt, run this once on this PC: ssh-keygen -R ${cfg.server} (the next copy then accepts the new one). If it was not rebuilt, do not: ask the developer.`;
  if (/Could not resolve hostname|Name or service not known|No such host is known/i.test(t))
    return `There is no ${cfg.server} on your Tailscale network. If the server was rebuilt it may have a new name (login.tailscale.com > Machines): put that name as "server" in this PC's backup-pull.json, or remove the old machine there and rename the new one ${cfg.server}.`;
  return null;
};

/** The device name the server records with a copy. */
export const deviceName = () => (process.env.COMPUTERNAME || os.hostname() || "owner-pc").replace(/[^A-Za-z0-9 ._-]/g, "").slice(0, 40);

export const sshTransport = (cfg, { spawnFn }) => {
  const once = (request) =>
    new Promise((resolve, reject) => {
      const child = spawnFn("ssh", sshArgs(cfg, request), { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      const out = [];
      let err = "";
      child.stdout.on("data", (c) => out.push(c));
      child.stderr.on("data", (c) => (err += c));
      child.on("error", (e) => reject(new Error(`ssh could not run (${e.message}): Windows' OpenSSH client is needed (Settings > Apps > Optional features).`)));
      child.on("close", (code) => {
        if (code === 0) return resolve(Buffer.concat(out));
        const problem = sshProblem(err, cfg);
        // `rebuilt`: the words already say what to do (backup-pull.mjs shows them as they are).
        reject(Object.assign(new Error(problem ?? (err.trim().split(/\r?\n/).at(-1) || `ssh exited with ${code}`)), { rebuilt: !!problem }));
      });
    });
  return {
    list: async () => JSON.parse((await once("list")).toString("utf8")),
    get: (name, kind, p) => {
      const child = spawnFn("ssh", sshArgs(cfg, kind === "dump" ? `get ${name} dump` : `get ${name} ${kind === "book" ? "book" : "file"} ${encodePath(p)}`), { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      let err = "";
      child.stderr.on("data", (c) => (err += c));
      // A failed request ends the stream with an error, so the half-copied file is dropped.
      child.on("close", (code) => {
        if (code !== 0) child.stdout.destroy(new Error(err.trim().split(/\r?\n/).at(-1) || `ssh exited with ${code}`));
      });
      return child.stdout;
    },
    done: async (name) => {
      await once(`done ${name} ${deviceName().replace(/\s+/g, "_")}`);
    },
  };
};

// ---------------------------------------------------------------------------
// The settings on the PC
// ---------------------------------------------------------------------------

/** Where the PC keeps its settings (never the password): %LOCALAPPDATA%\RationMart\backup-pull.json. */
export const defaultConfigFile = () =>
  path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), ".config"), "RationMart", "backup-pull.json");

/** The settings, checked: { server, user, key, folder, keepDays }. */
export const readConfig = (file) => {
  if (!fs.existsSync(file)) throw new Error(`No settings in ${file}: run infra\\production\\pc-backup.ps1 setup once first.`);
  const c = JSON.parse(fs.readFileSync(file, "utf8"));
  const need = (ok, what) => {
    if (!ok) throw new Error(`${file}: ${what}`);
  };
  need(/^[A-Za-z0-9.-]+$/.test(c.server ?? ""), "server must be the server's Tailscale name (for example ration-server)");
  need(/^[a-z_][a-z0-9_-]*$/.test(c.user ?? "ration"), "user must be a Linux user name");
  need(typeof c.key === "string" && c.key && fs.existsSync(c.key), "key must be the backup key file (made by pc-backup.ps1 setup)");
  need(typeof c.folder === "string" && path.isAbsolute(c.folder), "folder must be a full path, for example D:\\ration-backups");
  const keepDays = Number(c.keepDays ?? KEEP_DAYS);
  need(Number.isInteger(keepDays) && keepDays >= 7 && keepDays <= 365, "keepDays must be between 7 and 365");
  return { server: c.server, user: c.user ?? "ration", key: c.key, folder: c.folder, keepDays };
};
