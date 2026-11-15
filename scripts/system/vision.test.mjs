// node --test scripts/system/  The vision service (vision.mjs), with Docker, the service and the database faked.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { fakeProfile, tmpDir, write } from "./fixtures.mjs";
import { features } from "./profile.mjs";
import { functionsEnv } from "./stack.mjs";
import {
  CONTAINER, EMBED_MODEL, SOURCE_LABEL, VISION_IMAGE, indexCatalog, localPhotoUrl, prepareVision, realArray, serviceArgs, sourceHash, startVision,
  visionCommand, visionDir, visionSettings, visionStatus, visionUrl,
} from "./vision.mjs";

/** A fake docker: records every call; answers as told. */
const fakeDocker = ({ fail = null, running = false, built = null } = {}) => {
  const calls = [];
  const exec = (cmd, args) => {
    calls.push([cmd, ...args]);
    const line = args.join(" ");
    if (fail && line.includes(fail)) return { status: 1, stdout: "", stderr: `${fail} broke` };
    if (args[0] === "image" && args[1] === "inspect") return built ? { status: 0, stdout: `${built}\n` } : { status: 1, stdout: "" };
    if (args[0] === "inspect") return running ? { status: 0, stdout: "running\n" } : { status: 1, stdout: "" };
    if (args[0] === "stats") return { status: 0, stdout: "702MiB / 2GiB\n" };
    return { status: 0, stdout: "" };
  };
  return { exec, calls };
};

/** A system whose code has the service's folder. */
const system = (settings = {}) => {
  const profile = fakeProfile({ localApi: "http://127.0.0.1:57321" }, tmpDir());
  for (const f of ["Dockerfile", "app.py", "reading.py", "requirements.txt"]) write(path.join(visionDir(profile), f), `${f}\n`);
  write(path.join(visionDir(profile), "test_reading.py"), "tests\n");
  return { profile, settings, urls: () => ({ api: "https://api.example.test" }) };
};

test("settings: off unless VISION=on; port, memory and CPUs with safe defaults", () => {
  assert.deepEqual(visionSettings({}), { on: false, port: 8090, memory: "2g", cpus: "2" });
  assert.deepEqual(visionSettings({ VISION: "ON", VISION_PORT: "8100", VISION_MEMORY: "1500M", VISION_CPUS: "1.5" }), { on: true, port: 8100, memory: "1500m", cpus: "1.5" });
  assert.deepEqual(visionSettings({ VISION_PORT: "99999", VISION_MEMORY: "lots", VISION_CPUS: "64" }), { on: false, port: 8090, memory: "2g", cpus: "2" });
});

test("the edge functions get VISION_URL only when the service is on", () => {
  assert.equal(visionUrl({}), null);
  assert.equal(visionUrl({ VISION: "on", VISION_PORT: "8091" }), "http://host.docker.internal:8091");
  const profile = fakeProfile();
  const secrets = { smsHookSecret: "s" };
  assert.equal("VISION_URL" in functionsEnv({ profile, settings: {}, secrets, features: features({}) }), false);
  assert.equal(functionsEnv({ profile, settings: { VISION: "on" }, secrets, features: features({ VISION: "on" }) }).VISION_URL, "http://host.docker.internal:8090");
  assert.equal(features({ VISION: "on" }).vision, true);
});

test("the service runs on this computer only, with its memory and CPUs capped", () => {
  const args = serviceArgs({ port: 8090, memory: "2g", cpus: "2" });
  assert.ok(args.includes("127.0.0.1:8090:8000"), "not reachable from the network");
  assert.deepEqual(args.slice(args.indexOf("--memory"), args.indexOf("--memory") + 4), ["--memory", "2g", "--cpus", "2"]);
  assert.equal(args.at(-1), VISION_IMAGE);
  assert.ok(args.includes(CONTAINER));
});

test("the source hash ignores the tests and changes with the code", () => {
  const sys = system();
  const dir = visionDir(sys.profile);
  const h = sourceHash(dir);
  fs.writeFileSync(path.join(dir, "test_reading.py"), "other tests\n");
  assert.equal(sourceHash(dir), h);
  fs.writeFileSync(path.join(dir, "app.py"), "changed\n");
  assert.notEqual(sourceHash(dir), h);
});

test("prepare: builds the image with its source label, then starts it when on", () => {
  const sys = system({ VISION: "on" });
  const { exec, calls } = fakeDocker({ built: "x" });
  prepareVision(sys, { exec, log: () => {}, sayFn: () => {} });
  const build = calls.find((c) => c[1] === "build");
  assert.ok(build, "built");
  assert.deepEqual(build.slice(2, 6), ["-t", VISION_IMAGE, "--label", `${SOURCE_LABEL}=${sourceHash(visionDir(sys.profile))}`]);
  assert.equal(build.at(-1), visionDir(sys.profile));
  assert.ok(calls.at(-1).join(" ").includes(`--name ${CONTAINER}`), "started");
  assert.throws(() => prepareVision(sys, { exec: fakeDocker({ fail: "info" }).exec, log: () => {}, sayFn: () => {} }), /Docker is not running/);
  assert.throws(() => prepareVision(sys, { exec: fakeDocker({ fail: "build" }).exec, log: () => {}, sayFn: () => {} }), /in use was not changed/);
  const off = system();
  const d = fakeDocker();
  const logs = [];
  prepareVision(off, { exec: d.exec, log: (s) => logs.push(s), sayFn: () => {} });
  assert.equal(d.calls.some((c) => c[1] === "run"), false, "off: built but not started");
  assert.match(logs.at(-1), /VISION=on/);
});

test("start: off, not prepared or failing only warns (photos are read as before); a changed service asks to prepare again", () => {
  const logs = [];
  const log = (s) => logs.push(s);
  assert.equal(startVision(system(), { exec: fakeDocker().exec, log }), "off");
  const sys = system({ VISION: "on" });
  assert.equal(startVision(sys, { exec: fakeDocker().exec, log }), "not prepared");
  assert.match(logs.at(-1), /vision prepare/);
  assert.equal(startVision(sys, { exec: fakeDocker({ built: "x", fail: "run -d" }).exec, log }), "failed");
  logs.length = 0;
  assert.equal(startVision(sys, { exec: fakeDocker({ built: sourceHash(visionDir(sys.profile)) }).exec, log }), null);
  assert.deepEqual(logs, []);
  assert.equal(startVision(sys, { exec: fakeDocker({ built: "old" }).exec, log }), null);
  assert.match(logs.at(-1), /changed in this update: run .* vision prepare/);
});

test("status: the service, its memory, its answer and the Lens index", async () => {
  const sys = system({ VISION: "on" });
  const logs = [];
  const health = async () => new Response(JSON.stringify({ ok: true, reader: "RapidOCR (PP-OCRv4)", embedder: EMBED_MODEL }));
  const psqlFn = (_p, sql) => (sql.includes("to_regprocedure") ? "t\n" : `${JSON.stringify({ photos: 120, indexed: 100, to_index: 20, last_indexed_at: "2026-11-14T10:00:00Z" })}\n`);
  const r = await visionStatus(sys, { exec: fakeDocker({ running: true, built: sourceHash(visionDir(sys.profile)) }).exec, fetchFn: health, log: (s) => logs.push(s), psqlFn });
  assert.deepEqual(r, { on: true, built: true, state: "running", healthy: true });
  assert.ok(logs.some((l) => l.includes("702MiB")));
  assert.ok(logs.some((l) => l.includes("100 of 120 catalogue photos; 20 to do")));
});

test("index: prunes, downloads each photo (own storage through the local API), fingerprints it and saves it as the owner", async () => {
  const sys = system({ VISION: "on" });
  const sql = [];
  const id1 = "11111111-1111-1111-1111-111111111111";
  const id2 = "22222222-2222-2222-2222-222222222222";
  const id3 = "33333333-3333-3333-3333-333333333333";
  const psqlFn = (_p, q) => {
    sql.push(q);
    if (q.includes("to_regprocedure")) return "t\n";
    if (q.includes("lens_prune")) return "2\n";
    if (q.includes("lens_photos_to_index")) return [`${id1}\thttps://images.example.org/a.jpg`, `${id2}\thttps://api.example.test/storage/v1/object/public/product-images/b.jpg`, `${id3}\thttps://images.example.org/missing.jpg`, "junk"].join("\n");
    return "";
  };
  const fetched = [];
  const fetchFn = async (url, opts = {}) => {
    fetched.push(String(url));
    if (String(url).endsWith("/health")) return new Response(JSON.stringify({ ok: true, embedder: EMBED_MODEL }));
    if (String(url).endsWith("/embed")) {
      assert.ok(JSON.parse(opts.body).image.length > 0);
      return new Response(JSON.stringify({ vector: Array.from({ length: 512 }, (_, i) => (i === 0 ? 1 : 0)) }));
    }
    if (String(url).includes("missing")) return new Response("", { status: 404 });
    return new Response(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), { headers: { "content-type": "image/jpeg" } });
  };
  const r = await indexCatalog(sys, { psqlFn, fetchFn, log: () => {}, pauseMs: 0 });
  assert.deepEqual(r, { indexed: 2, failed: 1, removed: 2 });
  assert.ok(fetched.includes("http://127.0.0.1:57321/storage/v1/object/public/product-images/b.jpg"), "own storage through the local API");
  assert.ok(fetched.includes("https://images.example.org/a.jpg"));
  const saves = sql.filter((q) => q.startsWith("begin;"));
  assert.equal(saves.length, 1, "saved in one batch");
  assert.ok(saves[0].startsWith("begin;") && saves[0].trim().endsWith("commit;"));
  assert.ok(saves[0].includes(`'${id2}', 'https://api.example.test/storage/v1/object/public/product-images/b.jpg', '${EMBED_MODEL}', '{1,0,`), "saved with the photo's own address");
  assert.ok(sql.some((q) => q.includes(`lens_photos_to_index('${EMBED_MODEL}', false)`)));
  await indexCatalog(sys, { psqlFn, fetchFn, log: () => {}, pauseMs: 0, all: true });
  assert.ok(sql.some((q) => q.includes(`lens_photos_to_index('${EMBED_MODEL}', true)`)));
  // The service down, or a database without Lens: a plain-words failure.
  await assert.rejects(indexCatalog(sys, { psqlFn, fetchFn: async () => { throw new Error("refused"); }, log: () => {} }), /does not answer on port 8090/);
  await assert.rejects(indexCatalog(sys, { psqlFn: () => "f\n", fetchFn, log: () => {} }), /does not have Lens yet/);
  await assert.rejects(visionCommand(sys, ["nonsense"]), /vision prepare \| start \| stop \| status \| index/);
});

test("helpers: photo addresses and real[] literals", () => {
  const urls = { publicApi: "https://api.example.test", localApi: "http://127.0.0.1:57321" };
  assert.equal(localPhotoUrl("https://api.example.test/storage/v1/x.jpg", urls), "http://127.0.0.1:57321/storage/v1/x.jpg");
  assert.equal(localPhotoUrl("https://api.example.testing/x.jpg", urls), "https://api.example.testing/x.jpg");
  assert.equal(localPhotoUrl("https://other.org/x.jpg", {}), "https://other.org/x.jpg");
  assert.equal(realArray([0.5, -0.1234567, NaN]), "'{0.5,-0.123457,0}'::real[]");
});
