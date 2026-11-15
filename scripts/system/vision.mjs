// The vision service: reading text in photos (customers' list photos, the executive's photo orders,
// supplier bills, delivery slips and price lists) and picture fingerprints for Lens product search,
// an optional service of the PC's stack, free and local (services/vision: open-source models on the
// CPU, in Docker). The edge function ai-assist uses it when VISION_URL is set; when it is off or not
// running, every feature works as before (list photos go to the AI that reads photos, Lens is not
// offered, documents are read from the photo alone).
//
//   <cli> vision prepare   build the service's image from services/vision: Python packages and the
//                          models are downloaded now (about 1 GB of downloads, 1.2 GB on disk), once,
//                          and again after an update changed services/vision (start says so).
//   <cli> vision start | stop | status   (start and stop also run with the system's start and stop)
//   <cli> vision index [--all]   a fingerprint of every catalogue photo for Lens: each photo is
//                          downloaded, fingerprinted by the service and saved with its address, so
//                          only new and changed photos are done next time (--all: every photo again).
//                          Run it after adding products or changing photos. Photos are not kept.
//
// Settings (the system's settings file): VISION=on switches it on; VISION_PORT (8090);
// VISION_MEMORY (the most memory Docker lets it use, 2g; the models need about 700 MB);
// VISION_CPUS (2). Off unless switched on: the owner's PC has 16 GB shared with everything else.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { fail, runStatus, say } from "./procs.mjs";

export const VISION_IMAGE = "ration-vision:1";
export const CONTAINER = "ration-vision";
/** The image's label holding a hash of the service's source, so start can tell when to prepare again. */
export const SOURCE_LABEL = "ration.vision.source";
/** The fingerprint model the service uses (services/vision/app.py); the index belongs to it. */
export const EMBED_MODEL = "Qdrant/clip-ViT-B-32-vision";
/** Photos larger than this are skipped by the index (the service takes about 4.5 MB). */
export const MAX_PHOTO_BYTES = 4_500_000;

/** The vision service's settings from a system's settings. */
export const visionSettings = (S = {}) => {
  const port = Number(S.VISION_PORT);
  const cpus = Number(S.VISION_CPUS);
  return {
    on: String(S.VISION ?? "").toLowerCase() === "on",
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 8090,
    memory: /^\d+(\.\d+)?[mg]$/i.test(String(S.VISION_MEMORY ?? "").trim()) ? String(S.VISION_MEMORY).trim().toLowerCase() : "2g",
    cpus: Number.isFinite(cpus) && cpus >= 0.5 && cpus <= 16 ? String(cpus) : "2",
  };
};

/** Where the edge functions reach the service (inside Docker), or null when it is off. */
export const visionUrl = (S) => {
  const v = visionSettings(S);
  return v.on ? `http://host.docker.internal:${v.port}` : null;
};

/** The service's source folder in the system's code. */
export const visionDir = (profile) => path.join(profile.root, "services", "vision");

/** A hash of what goes into the image (not the tests), to tell when the image is out of date. */
export const sourceHash = (dir) => {
  const hash = crypto.createHash("sha256");
  for (const f of fs.readdirSync(dir).filter((f) => !/^test_|__pycache__|\.pyc$/.test(f)).sort()) {
    const file = path.join(dir, f);
    if (!fs.statSync(file).isFile()) continue;
    hash.update(f).update("\0").update(fs.readFileSync(file)).update("\0");
  }
  return hash.digest("hex").slice(0, 16);
};

const ok = (res) => res && res.status === 0;

/** docker run for the service: CPU only, capped memory, on this computer only. */
export const serviceArgs = ({ port, memory, cpus }) => [
  "run", "-d", "--name", CONTAINER, "--restart", "unless-stopped", "--memory", memory, "--cpus", cpus,
  "-p", `127.0.0.1:${port}:8000`, VISION_IMAGE,
];

/** The source hash of the built image, or null when there is no image. */
export const imageSource = (exec = runStatus) => {
  const res = exec("docker", ["image", "inspect", "-f", `{{index .Config.Labels "${SOURCE_LABEL}"}}`, VISION_IMAGE], { quiet: true });
  return ok(res) ? (res.stdout ?? "").trim() || "unknown" : null;
};

/** docker inspect: "running", "exited", ... or null when there is no such container. */
export const containerState = (exec = runStatus) => {
  const res = exec("docker", ["inspect", "-f", "{{.State.Status}}", CONTAINER], { quiet: true });
  return ok(res) ? (res.stdout ?? "").trim() || null : null;
};

/** Starts the service (replacing an older container). Returns why not, or null. */
export const startVision = (sys, { exec = runStatus, log = console.log } = {}) => {
  const v = visionSettings(sys.settings);
  if (!v.on) return "off";
  const built = imageSource(exec);
  if (!built) {
    log(`  (Reading photos is on but not prepared yet: run ${sys.profile.cli} vision prepare. Until then photos are read as before and Lens is not offered.)`);
    return "not prepared";
  }
  exec("docker", ["rm", "-f", CONTAINER], { quiet: true });
  const res = exec("docker", serviceArgs(v), { quiet: true });
  if (!ok(res)) {
    log(`  (The vision service did not start: ${(res?.stderr ?? "").trim().split("\n")[0] || "docker failed"}. Photos are read as before.)`);
    return "failed";
  }
  try {
    if (built !== sourceHash(visionDir(sys.profile))) log(`  (The vision service changed in this update: run ${sys.profile.cli} vision prepare to build it again.)`);
  } catch {
    // No source folder (an older code copy): nothing to compare.
  }
  return null;
};

export const stopVision = (_sys, { exec = runStatus } = {}) => {
  exec("docker", ["rm", "-f", CONTAINER], { quiet: true });
};

/** Builds the image (downloads the packages and models now), then restarts the service if it runs or is on. */
export const prepareVision = (sys, { exec = runStatus, log = console.log, sayFn = say } = {}) => {
  const v = visionSettings(sys.settings);
  const dir = visionDir(sys.profile);
  if (!fs.existsSync(path.join(dir, "Dockerfile"))) fail(`The vision service is not in this code (${dir}). Update the code first.`);
  if (!ok(exec("docker", ["info"], { quiet: true }))) fail("Docker is not running. Start Docker Desktop, then try again.");
  sayFn("Building the vision service (the first time downloads about 1 GB: Python packages and the models)");
  if (!ok(exec("docker", ["build", "-t", VISION_IMAGE, "--label", `${SOURCE_LABEL}=${sourceHash(dir)}`, dir]))) {
    fail("Building the vision service failed (see above). Check the internet connection and try again; the service in use was not changed.");
  }
  const wasRunning = containerState(exec) === "running";
  log("The vision service is ready (it uses about 700 MB of memory while running).");
  if (wasRunning || v.on) startVision(sys, { exec, log });
  if (!v.on) log(`Switch it on with VISION=on in ${path.basename(sys.profile.settings)}, then start the system again.`);
};

/** Asks the service for its health; null when it does not answer. */
export const visionHealth = async (port, { fetchFn = fetch } = {}) => {
  try {
    const res = await fetchFn(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(5000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
};

const dbHasLens = (sys, psqlFn) => {
  try {
    return psqlFn(sys.profile, "select to_regprocedure('public.lens_save_fingerprint(uuid, text, text, real[])') is not null;", { rows: true }).trim() === "t";
  } catch {
    return false;
  }
};

/** status: settings, the image, the service, its memory and health, and how much of the catalogue is indexed. */
export const visionStatus = async (sys, { exec = runStatus, fetchFn = fetch, log = console.log, psqlFn = null } = {}) => {
  const v = visionSettings(sys.settings);
  const built = imageSource(exec);
  log(`  Reading photos   ${v.on ? "on" : "off (VISION=on to use it)"}; port ${v.port}, at most ${v.memory} memory and ${v.cpus} CPUs`);
  let current = null;
  try {
    current = sourceHash(visionDir(sys.profile));
  } catch {
    // no source folder
  }
  log(`  Prepared         ${built ? (current && built !== current ? "yes, but the code changed: run vision prepare again" : "yes") : "not yet"}`);
  const state = containerState(exec);
  log(`  Service          ${state ?? "not running"}${state ? ` on port ${v.port}` : ""}`);
  let health = null;
  if (state === "running") {
    const mem = exec("docker", ["stats", "--no-stream", "--format", "{{.MemUsage}}", CONTAINER], { quiet: true });
    log(`  Memory           ${ok(mem) ? (mem.stdout ?? "").trim() : "unknown"}`);
    health = await visionHealth(v.port, { fetchFn });
    log(`  Answers          ${health ? `yes: ${health.reader}; fingerprints ${health.embedder}` : "no (it may still be loading its models: try again in a minute)"}`);
  }
  if (psqlFn && dbHasLens(sys, psqlFn)) {
    try {
      const s = JSON.parse(psqlFn(sys.profile, `select public.lens_index_summary('${EMBED_MODEL}');`, { rows: true }).trim());
      log(`  Lens index       ${s.indexed} of ${s.photos} catalogue photos${s.to_index ? `; ${s.to_index} to do (vision index)` : ""}${s.last_indexed_at ? `; last ${String(s.last_indexed_at).slice(0, 10)}` : ""}`);
    } catch {
      log("  Lens index       unknown (is the system running?)");
    }
  }
  return { on: v.on, built: !!built, state, healthy: !!health };
};

/** A photo's address as this computer reaches it: the system's own public storage through the local API. */
export const localPhotoUrl = (url, { publicApi = null, localApi = null } = {}) =>
  publicApi && localApi && url.startsWith(`${publicApi.replace(/\/$/, "")}/`) ? `${localApi.replace(/\/$/, "")}/${url.slice(publicApi.replace(/\/$/, "").length + 1)}` : url;

/** A SQL real[] literal. */
export const realArray = (v) => `'{${v.map((x) => (Number.isFinite(x) ? String(Math.round(x * 1e6) / 1e6) : "0")).join(",")}}'::real[]`;
const sqlText = (v) => `'${String(v).replace(/'/g, "''")}'`;

/**
 * index: every catalogue photo without a fingerprint (all with --all) is downloaded, sent to the
 * service's /embed and saved with its address (lens_save_fingerprint, as the database owner);
 * fingerprints of photos no longer on their product go first (lens_prune). Nothing is kept of the
 * photos. Returns { indexed, failed, removed }.
 */
export const indexCatalog = async (sys, { all = false, fetchFn = fetch, psqlFn, log = console.log, pauseMs = 150, batch = 25 } = {}) => {
  const v = visionSettings(sys.settings);
  if (!dbHasLens(sys, psqlFn)) fail(`${sys.profile.title} is not running, or its database does not have Lens yet. Start it (after the update) first: ${sys.profile.cli} start`);
  const health = await visionHealth(v.port, { fetchFn });
  if (!health) fail(`The vision service does not answer on port ${v.port}. ${v.on ? `Start it (${sys.profile.cli} vision start) and wait a minute for its models to load.` : `Switch it on (VISION=on in ${path.basename(sys.profile.settings)}), then ${sys.profile.cli} vision start.`}`);
  const model = health.embedder || EMBED_MODEL;
  const removed = Number(psqlFn(sys.profile, `select public.lens_prune(${sqlText(model)});`, { rows: true }).trim()) || 0;
  const todo = psqlFn(sys.profile, `select product_id || chr(9) || image_url from public.lens_photos_to_index(${sqlText(model)}, ${all ? "true" : "false"});`, { rows: true })
    .split(/\r?\n/)
    .map((l) => l.split("\t"))
    .filter((p) => p.length === 2 && /^[0-9a-f-]{36}$/i.test(p[0]) && /^https?:\/\//i.test(p[1]));
  log(`  ${todo.length} photo(s) to fingerprint${removed ? `; ${removed} old fingerprint(s) removed` : ""}.`);
  let publicApi = null;
  try {
    publicApi = sys.urls?.()?.api ?? null;
  } catch {
    // No public address yet: photos in the system's own storage are then addressed locally anyway.
  }
  const urls = { publicApi, localApi: sys.profile.localApi ?? null };
  const failed = [];
  let pending = [];
  let indexed = 0;
  const flush = () => {
    if (!pending.length) return;
    psqlFn(sys.profile, `begin;\n${pending.join("\n")}\ncommit;`);
    indexed += pending.length;
    pending = [];
  };
  for (const [productId, url] of todo) {
    try {
      const res = await fetchFn(localPhotoUrl(url, urls), { signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "RATION catalogue index" } });
      if (!res.ok) throw new Error(`download ${res.status}`);
      const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
      if (type && !type.startsWith("image/")) throw new Error(`not a photo (${type})`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > MAX_PHOTO_BYTES) throw new Error("photo too large");
      const e = await fetchFn(`http://127.0.0.1:${v.port}/embed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: bytes.toString("base64") }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!e.ok) throw new Error(`fingerprint ${e.status}`);
      const { vector } = await e.json();
      if (!Array.isArray(vector) || vector.length < 16) throw new Error("no fingerprint");
      pending.push(`select public.lens_save_fingerprint(${sqlText(productId)}, ${sqlText(url)}, ${sqlText(model)}, ${realArray(vector)});`);
      if (pending.length >= batch) flush();
    } catch (err) {
      failed.push({ url, why: err instanceof Error ? err.message : String(err) });
    }
    // Other sites' photos (Open Food Facts, Wikimedia): politely, one at a time.
    if (pauseMs && !url.startsWith(urls.publicApi ?? "\0")) await new Promise((r) => setTimeout(r, pauseMs));
  }
  flush();
  log(`Lens index: ${indexed} photo(s) fingerprinted${failed.length ? `, ${failed.length} not (run vision index again later):\n  ${failed.slice(0, 20).map((f) => `${f.url}: ${f.why}`).join("\n  ")}${failed.length > 20 ? "\n  ..." : ""}` : ""}.`);
  return { indexed, failed: failed.length, removed };
};

/** vision prepare | start | stop | status | index [--all] */
export const visionCommand = async (sys, flags, deps = {}) => {
  const [what] = flags;
  switch (what) {
    case "prepare":
      return prepareVision(sys, deps);
    case "start": {
      const why = startVision(sys, deps);
      if (why === "off") console.log(`Reading photos is off: set VISION=on in ${path.basename(sys.profile.settings)}.`);
      return why;
    }
    case "stop":
      return stopVision(sys, deps);
    case "status":
      return visionStatus(sys, deps);
    case "index":
      return indexCatalog(sys, { ...deps, all: flags.includes("--all") });
    default:
      fail(`Use: ${sys.profile.cli} vision prepare | start | stop | status | index [--all]`);
  }
};
