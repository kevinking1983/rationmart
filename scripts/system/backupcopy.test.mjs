// node --test scripts/system/  Backups copied to the owner's PC (backupserve.mjs on the server,
// backuppull.mjs on the PC), wired together in this process instead of over SSH.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import { decodePath, encodePath, manifest, requestedFile, serveRequest } from "./backupserve.mjs";
import { backupTime, completeBackups, folderKey, openBackup, prune, pull, readConfig, sshArgs, sshProblem } from "./backuppull.mjs";
import { fakeProfile, tmpDir, write } from "./fixtures.mjs";

const FAST = { N: 1 << 10, r: 8, p: 1, maxmem: 32 * 1024 * 1024 };

/** A server with backups: { name: { dump: text, files: { path: text } } }. */
const server = (backups) => {
  const profile = fakeProfile();
  for (const [name, b] of Object.entries(backups)) {
    write(path.join(profile.dirs.backups, `${name}.dump`), b.dump);
    for (const [p, text] of Object.entries(b.files ?? {})) write(path.join(profile.dirs.backups, `${name}-files`, ...p.split("/")), text);
    for (const [p, text] of Object.entries(b.book ?? {})) write(path.join(profile.dirs.backups, `${name}-book`, ...p.split("/")), text);
  }
  return profile;
};

/** The PC's transport, answered by serveRequest directly (what SSH would carry). */
const inProcess = (profile, { calls = [], recorded = [], breakFile = null } = {}) => {
  const ask = async (request) => {
    calls.push(request);
    const out = new PassThrough();
    const chunks = [];
    out.on("data", (c) => chunks.push(c));
    const errs = [];
    const code = await serveRequest(profile, request, { out, err: (m) => errs.push(m), psqlFn: (_p, sql) => recorded.push(sql) });
    out.end();
    if (code !== 0) throw new Error(errs.join(" ") || `exit ${code}`);
    let body = Buffer.concat(chunks);
    if (breakFile && request.includes(breakFile)) body = Buffer.concat([body, Buffer.from("x")]);
    return body;
  };
  return {
    list: async () => JSON.parse((await ask("list")).toString()),
    get: async (name, kind, p) => {
      const s = new PassThrough();
      s.end(await ask(kind === "dump" ? `get ${name} dump` : `get ${name} ${kind} ${encodePath(p)}`));
      return s;
    },
    done: async (name) => ask(`done ${name} OWNER-PC`),
  };
};

const N1 = "ration-unit-2026-11-24T22-00-00";
const N2 = "ration-unit-2026-11-25T22-00-00";
const NOW = new Date("2026-11-26T06:00:00Z");

test("the server lists its backups with sizes and SHA-256, and serves only their files", async () => {
  const profile = server({ [N1]: { dump: "db one", files: { "stub/stub/products/a b.jpg": "photo a", "stub/stub/products/c.jpg": "photo c" } } });
  write(path.join(profile.dirs.backups, "notes.txt"), "not a backup");
  write(path.join(profile.dirs.backups, "secret.dump"), "nope");
  const m = manifest(profile);
  assert.equal(m.backups.length, 1);
  assert.equal(m.backups[0].name, N1);
  assert.equal(m.backups[0].dump.size, 6);
  assert.match(m.backups[0].dump.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(m.backups[0].files.map((f) => f.path), ["stub/stub/products/a b.jpg", "stub/stub/products/c.jpg"]);
  // The hashes are remembered for the next list.
  assert.ok(fs.existsSync(path.join(profile.dirs.work, "backup-hashes.json")));
  assert.deepEqual(manifest(profile), m);

  assert.equal(decodePath(encodePath("a/é b.jpg")), "a/é b.jpg");
  assert.ok(requestedFile(profile, N1, "dump"));
  assert.ok(requestedFile(profile, N1, "file", encodePath("stub/stub/products/a b.jpg")));
  // Nothing outside the backup: other names, parent folders, absolute paths, other files.
  assert.equal(requestedFile(profile, "secret", "dump"), null);
  assert.equal(requestedFile(profile, N1, "file", encodePath("../../unit.env")), null);
  assert.equal(requestedFile(profile, N1, "file", encodePath("/etc/passwd")), null);
  assert.equal(requestedFile(profile, N1, "file", encodePath("stub/../../x")), null);
  assert.equal(requestedFile(profile, N1, "file", "not base64!"), null);
  assert.equal(requestedFile(profile, N1, "file", encodePath("stub")), null);
  // A link out of the folder is refused too.
  write(path.join(profile.root, "outside.txt"), "outside");
  fs.symlinkSync(path.join(profile.root, "outside.txt"), path.join(profile.dirs.backups, `${N1}-files`, "link.jpg"));
  assert.equal(requestedFile(profile, N1, "file", encodePath("link.jpg")), null);

  // Anything else is refused; done records the copy for the Console.
  const errs = [];
  const recorded = [];
  const out = new PassThrough();
  assert.equal(await serveRequest(profile, "cat /etc/passwd", { out, err: (e) => errs.push(e) }), 2);
  assert.equal(await serveRequest(profile, "get ../x dump", { out, err: (e) => errs.push(e) }), 3);
  assert.equal(await serveRequest(profile, `done ${N1} OWNER-PC`, { out, err: () => {}, psqlFn: (_p, sql) => recorded.push(sql) }), 0);
  assert.deepEqual(recorded, [`select core.backup_copied('${N1}', 'OWNER-PC');`]);
  assert.equal(await serveRequest(profile, "done x; drop table y", { out, err: () => {} }), 2);
});

test("the PC copies new backups encrypted, each photo once, checked, and tells the server", async () => {
  const profile = server({
    [N1]: { dump: "database one", files: { "p/a.jpg": "photo a", "p/b.jpg": "photo b" } },
    [N2]: { dump: "database two", files: { "p/a.jpg": "photo a", "p/b.jpg": "photo b changed", "p/c.jpg": "photo c" } },
  });
  const folder = path.join(tmpDir(), "ration-backups");
  const key = folderKey(folder, "a long password", { params: FAST });
  const calls = [];
  const recorded = [];
  const r = await pull({ folder, key, transport: inProcess(profile, { calls, recorded }), now: NOW });
  assert.deepEqual(r.copied, [N1, N2]);
  assert.equal(r.recorded, true);
  assert.deepEqual(recorded, [`select core.backup_copied('${N2}', 'OWNER-PC');`]);
  // a, b, then only b changed and c: four photos fetched, not five.
  assert.equal(calls.filter((c) => c.includes(" file ")).length, 4);
  assert.equal(fs.readdirSync(path.join(folder, "photos")).length, 4);
  assert.deepEqual(completeBackups(folder), [N2, N1]);
  // Nothing in the folder is readable without the password.
  for (const f of [path.join(folder, "backups", N2, "dump.enc"), ...fs.readdirSync(path.join(folder, "photos")).map((p) => path.join(folder, "photos", p))]) {
    const text = fs.readFileSync(f).toString("latin1");
    assert.ok(!/database|photo/.test(text), `${f} is not encrypted`);
  }

  // The next hour: nothing new, nothing fetched; the server is told the newest again.
  calls.length = 0;
  const again = await pull({ folder, key, transport: inProcess(profile, { calls }), now: NOW });
  assert.deepEqual(again.copied, []);
  assert.deepEqual(calls, ["list", `done ${N2} OWNER-PC`]);

  // Opened for a restore: exactly the server's files.
  const to = path.join(tmpDir(), "opened");
  const o = await openBackup({ folder, key, name: N2, to });
  assert.equal(o.files, 3);
  assert.equal(fs.readFileSync(path.join(to, `${N2}.dump`), "utf8"), "database two");
  assert.equal(fs.readFileSync(path.join(to, `${N2}-files`, "p", "b.jpg"), "utf8"), "photo b changed");
  assert.equal(fs.readFileSync(path.join(to, `${N2}-files`, "p", "a.jpg"), "utf8"), "photo a");

  // The wrong password is refused before anything is read; the right one opens the folder again.
  assert.throws(() => folderKey(folder, "another password", { params: FAST }), /not the one this folder was made with/);
  assert.throws(() => folderKey(folder, "short", { params: FAST }), /at least 8 characters/);
  assert.ok(folderKey(folder, "a long password", { params: FAST }).equals(key));

  // A file changed on the disk cannot be opened.
  const dump = path.join(folder, "backups", N1, "dump.enc");
  const bytes = fs.readFileSync(dump);
  bytes[bytes.length - 20] ^= 1;
  fs.writeFileSync(dump, bytes);
  await assert.rejects(() => openBackup({ folder, key, name: N1, to: tmpDir() }), /damaged or was changed/);
});

test("a file that does not arrive whole is not kept and the backup is not complete", async () => {
  const profile = server({ [N1]: { dump: "database one", files: { "p/a.jpg": "photo a" } } });
  const folder = path.join(tmpDir(), "ration-backups");
  const key = folderKey(folder, "a long password", { params: FAST });
  const logs = [];
  const r = await pull({ folder, key, transport: inProcess(profile, { breakFile: " dump" }), now: NOW, log: (l) => logs.push(l) });
  assert.deepEqual(r.copied, []);
  assert.deepEqual(r.failed, [N1]);
  assert.equal(r.recorded, false);
  assert.ok(!fs.existsSync(path.join(folder, "backups", N1, "complete")));
  assert.ok(!fs.existsSync(path.join(folder, "backups", N1, "dump.enc")));
  assert.match(logs.join("\n"), /did not arrive whole/);
  // The next run, with the file whole again, completes it without fetching the photo again.
  const calls = [];
  const next = await pull({ folder, key, transport: inProcess(profile, { calls }), now: NOW });
  assert.deepEqual(next.copied, [N1]);
  assert.equal(calls.filter((c) => c.includes(" file ")).length, 0);
});

test("30 days kept: older backups go, then the photos no backup needs; the newest always stays", async () => {
  const folder = path.join(tmpDir(), "ration-backups");
  const key = folderKey(folder, "a long password", { params: FAST });
  const old = "ration-unit-2026-10-01T22-00-00";
  const recent = "ration-unit-2026-11-20T22-00-00";
  const profile = server({ [old]: { dump: "old", files: { "p/old.jpg": "only in the old one", "p/both.jpg": "both" } } });
  // Copied back then.
  await pull({ folder, key, transport: inProcess(profile), now: new Date("2026-10-02T00:00:00Z") });
  assert.equal(fs.readdirSync(path.join(folder, "photos")).length, 2);
  // Later the server has pruned it and made a new one.
  fs.rmSync(path.join(profile.dirs.backups, `${old}.dump`));
  fs.rmSync(path.join(profile.dirs.backups, `${old}-files`), { recursive: true });
  write(path.join(profile.dirs.backups, `${recent}.dump`), "new");
  write(path.join(profile.dirs.backups, `${recent}-files`, "p", "both.jpg"), "both");
  const r = await pull({ folder, key, transport: inProcess(profile), now: new Date("2026-11-21T00:00:00Z") });
  assert.deepEqual(r.pruned.backups, [old]);
  assert.deepEqual(completeBackups(folder), [recent]);
  assert.equal(fs.readdirSync(path.join(folder, "photos")).length, 1);

  // Nothing new for a long time: the newest copy is never removed.
  const p = prune(folder, key, { now: new Date("2027-03-01T00:00:00Z") });
  assert.deepEqual(p.backups, []);
  assert.deepEqual(completeBackups(folder), [recent]);
  assert.equal(backupTime(recent).toISOString(), "2026-11-20T22:00:00.000Z");
});

test("the PC's settings and its ssh command", () => {
  const dir = tmpDir();
  const keyFile = write(path.join(dir, "rationmart-backup"), "key");
  const file = write(path.join(dir, "backup-pull.json"), JSON.stringify({ server: "ration-server", key: keyFile, folder: path.join(dir, "b") }));
  const cfg = readConfig(file);
  assert.deepEqual(cfg, { server: "ration-server", user: "ration", key: keyFile, folder: path.join(dir, "b"), keepDays: 30 });
  const args = sshArgs(cfg, "list");
  assert.deepEqual(args.slice(-2), ["ration@ration-server", "list"]);
  assert.ok(args.includes("BatchMode=yes") && args.includes("StrictHostKeyChecking=accept-new"));
  write(file, JSON.stringify({ server: "ration server; rm", key: keyFile, folder: path.join(dir, "b") }));
  assert.throws(() => readConfig(file), /server must be/);
  write(file, JSON.stringify({ server: "s", key: keyFile, folder: "relative" }));
  assert.throws(() => readConfig(file), /folder must be a full path/);
  assert.throws(() => readConfig(path.join(dir, "none.json")), /pc-backup\.ps1 setup/);
});

// runner build (R53): Console 2's record book was kept only on the server.
test("a backup's console extension records (its -book folder) are listed, served, copied encrypted and opened with it", async () => {
  const book = { "console2/x/book.sqlite": "the record book", "console2/x/backup.json": "{}" };
  const profile = server({ [N1]: { dump: "database one", files: { "p/a.jpg": "photo a" }, book } });
  const m = manifest(profile);
  assert.deepEqual(m.backups[0].book.map((f) => f.path), ["console2/x/backup.json", "console2/x/book.sqlite"]);
  assert.ok(requestedFile(profile, N1, "book", encodePath("console2/x/book.sqlite")));
  assert.equal(requestedFile(profile, N1, "book", encodePath("../" + N1 + ".dump")), null);
  const folder = path.join(tmpDir(), "copies");
  const key = folderKey(folder, "a long password", { params: FAST });
  const r = await pull({ folder, key, transport: inProcess(profile), now: NOW });
  assert.deepEqual(r.copied, [N1]);
  for (const f of fs.readdirSync(path.join(folder, "photos"))) assert.ok(!/record book/.test(fs.readFileSync(path.join(folder, "photos", f)).toString("latin1")));
  const to = path.join(tmpDir(), "opened");
  const o = await openBackup({ folder, key, name: N1, to });
  assert.equal(o.book, 2);
  assert.equal(fs.readFileSync(path.join(to, `${N1}-book`, "console2", "x", "book.sqlite"), "utf8"), "the record book");
  // Pruning keeps the records of every backup left.
  prune(folder, key, { now: NOW });
  assert.equal(fs.readdirSync(path.join(folder, "photos")).length, 3);
  // A backup without them (or a server from before) copies as before.
  const plain = server({ [N2]: { dump: "database two" } });
  assert.deepEqual(manifest(plain).backups[0].book, []);
});

test("prune can keep chosen backups however old (the copies' backups made before new migrations)", async () => {
  const old = "ration-unit-before-0164-2026-09-01T22-00-00";
  const profile = server({ [old]: { dump: "before" }, [N1]: { dump: "new" } });
  const folder = path.join(tmpDir(), "copies");
  const key = folderKey(folder, "a long password", { params: FAST });
  // The server lists only timed backups; the old one is placed by hand, complete.
  fs.mkdirSync(path.join(folder, "backups", old), { recursive: true });
  fs.writeFileSync(path.join(folder, "backups", old, "complete"), "{}");
  await pull({ folder, key, transport: inProcess(profile), now: NOW, keep: (n) => n.includes("-before-") });
  assert.ok(fs.existsSync(path.join(folder, "backups", old)));
  prune(folder, key, { now: NOW });
  assert.ok(!fs.existsSync(path.join(folder, "backups", old)), "without keep, older than 30 days goes");
});

// runner build (R62): after a server rebuild the copies stopped with "is Tailscale on?".
test("a rebuilt server: a changed identity or a name gone from Tailscale is said in plain words, with what to do", () => {
  const cfg = { server: "ration-server" };
  assert.match(sshProblem("@@@@@@@@@@@\n@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @\nHost key verification failed.", cfg), /new identity .* ssh-keygen -R ration-server/);
  assert.match(sshProblem("ssh: Could not resolve hostname ration-server: Name or service not known", cfg), /There is no ration-server on your Tailscale network/);
  assert.equal(sshProblem("Connection timed out", cfg), null);
});
