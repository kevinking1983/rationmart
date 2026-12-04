// The server's side of the backup copies to the owner's PC (production on the cloud server).
//
// The owner's PC pulls the nightly backups over Tailscale with SSH (scripts/backup-pull.mjs). Its key
// is allowed on the server for one thing only: this script, as a forced command
// (command="node .../scripts/backup-serve.mjs",restrict in ~/.ssh/authorized_keys, written by
// infra/production/linux/server-setup.sh --pc-key). So the key cannot open a shell, change anything or
// read anything but the backups. It answers three requests (SSH_ORIGINAL_COMMAND):
//
//   list                            the backups here, newest first: each one's database file and photos
//                                   with their sizes and SHA-256 (JSON)
//   get <name> dump                 one backup's database file
//   get <name> file <path, base64url>   one photo of that backup (the path is in the list)
//   get <name> book <path, base64url>   one file of its console extension records (Console 2's record
//                                   book, in <name>-book; runner build R53: it never left the server)
//   done <name> [<device>]          the PC has every file of <name>, checked: recorded for the Console
//                                   (core.backup_copied, 0115)
//
// Photos are the same in most backups, so the PC fetches only those it does not have yet (by their
// SHA-256). Working out a SHA-256 is remembered (.workdir/backup-hashes.json) by file, size and time,
// so the hourly list does not read every photo again.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { listBackups } from "./backup.mjs";
import { psql, sqlText } from "./stack.mjs";

export const NAME_RE = /^[a-z0-9][a-z0-9-]*-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}$/;

/** "a/b c.jpg" <-> "YS9iIGMuanBn": a photo's path in a request, so spaces and quotes need no quoting. */
export const encodePath = (p) => Buffer.from(p, "utf8").toString("base64url");
export const decodePath = (s) => (/^[A-Za-z0-9_-]+$/.test(s ?? "") ? Buffer.from(s, "base64url").toString("utf8") : null);

/** Every file under `dir`, as forward-slash paths relative to it, sorted. */
export const walkFiles = (dir) => {
  const out = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else if (e.isFile()) out.push(r);
    }
  };
  if (fs.existsSync(dir)) walk(dir, "");
  return out.sort();
};

const sha256File = (file) => {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(1 << 20);
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest("hex");
};

/** A SHA-256 cache by file, size and modification time; save() keeps only the files asked for this time. */
export const hashCache = (file) => {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    saved = {};
  }
  const used = {};
  return {
    hash: (abs) => {
      const st = fs.statSync(abs);
      const key = `${abs}|${st.size}|${Math.round(st.mtimeMs)}`;
      used[key] = saved[key] ?? sha256File(abs);
      return { size: st.size, sha256: used[key] };
    },
    save: () => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.new`, JSON.stringify(used));
      fs.renameSync(`${file}.new`, file);
    },
  };
};

/** The list: { system, backups: [{ name, dump: {size, sha256}, files: [{path, size, sha256}], book: [...] }] }, newest first. */
export const manifest = (profile) => {
  const dir = profile.dirs.backups;
  const cache = hashCache(path.join(profile.dirs.work, "backup-hashes.json"));
  const backups = listBackups(dir, profile.backupPrefix).map((name) => {
    const filesDir = path.join(dir, `${name}-files`);
    const bookDir = path.join(dir, `${name}-book`);
    return {
      name,
      dump: cache.hash(path.join(dir, `${name}.dump`)),
      files: walkFiles(filesDir).map((p) => ({ path: p, ...cache.hash(path.join(filesDir, ...p.split("/"))) })),
      book: walkFiles(bookDir).map((p) => ({ path: p, ...cache.hash(path.join(bookDir, ...p.split("/"))) })),
    };
  });
  cache.save();
  return { system: profile.name, backups };
};

/** The file a get request asks for, or null when it is not one of this system's backups. */
export const requestedFile = (profile, name, kind, encoded) => {
  const dir = profile.dirs.backups;
  if (!NAME_RE.test(name ?? "") || !listBackups(dir, profile.backupPrefix).includes(name)) return null;
  if (kind === "dump" && encoded === undefined) return path.join(dir, `${name}.dump`);
  if (kind !== "file" && kind !== "book") return null;
  const rel = decodePath(encoded);
  if (!rel || rel.includes("\\") || rel.includes("\0") || rel.split("/").some((part) => !part || part === "." || part === "..")) return null;
  const root = path.resolve(dir, `${name}-${kind === "book" ? "book" : "files"}`);
  const abs = path.resolve(root, ...rel.split("/"));
  if (!abs.startsWith(root + path.sep)) return null;
  try {
    if (!fs.lstatSync(abs).isFile()) return null;
    // A link inside the folder could point elsewhere: only real files under it.
    if (!fs.realpathSync(abs).startsWith(fs.realpathSync(root) + path.sep)) return null;
  } catch {
    return null;
  }
  return abs;
};

/** A device name as the PC gives it (its computer name), kept short and plain. */
export const cleanDevice = (s) => String(s ?? "").replace(/[^A-Za-z0-9 ._-]/g, "").slice(0, 40) || null;

/**
 * Answers one request. `out` is a writable stream (the SSH channel); returns the exit code.
 * Errors go to `err` in plain words; nothing about the data is ever written there.
 */
export const serveRequest = async (profile, request, { out = process.stdout, err = (m) => process.stderr.write(`${m}\n`), psqlFn = psql } = {}) => {
  const words = String(request ?? "").trim().split(/\s+/).filter(Boolean);
  const [cmd, name, kind, encoded, ...rest] = words;
  if (cmd === "list" && words.length === 1) {
    out.write(`${JSON.stringify(manifest(profile))}\n`);
    return 0;
  }
  if (cmd === "get" && !rest.length) {
    const file = requestedFile(profile, name, kind, encoded);
    if (!file) {
      err("No such backup file here (it may have been pruned: ask for the list again).");
      return 3;
    }
    await new Promise((resolve, reject) => {
      const stream = fs.createReadStream(file);
      stream.on("error", reject);
      stream.on("end", resolve);
      stream.pipe(out, { end: false });
    });
    return 0;
  }
  if (cmd === "done" && NAME_RE.test(name ?? "") && words.length <= 3) {
    try {
      psqlFn(profile, `select core.backup_copied(${sqlText(name)}, ${sqlText(cleanDevice(kind))});`);
    } catch {
      err("The copy is complete, but the server could not record it (is production running?). It is recorded at the next copy.");
      return 4;
    }
    return 0;
  }
  err("This key can only list and fetch RationMart's backups.");
  return 2;
};
