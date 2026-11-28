// The road map: OSRM (free, open source road routing) with an OpenStreetMap extract cut to
// Hyderabad and its surroundings (the Outer Ring Road and the godowns), an optional service of the
// PC's stack. The 2-day planner (supabase/functions/plan-two-day) asks it for road travel times. There
// is no straight-line backup any more (decided 23 Nov 2026, 0088): when the road map is off or not
// running, no plan is saved or released; the admins get the alert "Road map engine is off: plan not
// released" on the Dashboard, and the Console rings it with a sound and a browser pop-up (0095). The
// planner tries again on its next run (within 10 minutes), so starting the road map is enough. Only a
// single pair it cannot route (a pin off the map) still takes the straight line x road factor.
//
//   <cli> road-map prepare   download the southern-zone extract from Geofabrik (checked against its
//                            MD5), cut it to the box with osmium, and prepare it for OSRM (MLD:
//                            extract, partition, customize). The map in use stays until the new one
//                            is ready, then it is swapped in (and the service restarted if it runs).
//   <cli> road-map refresh   the same; run it once a month (OpenStreetMap changes).
//   <cli> road-map start | stop | status   (start and stop also run with the system's start and stop)
//
// Settings (the system's settings file): ROAD_MAP=on switches it on; ROAD_MAP_PORT (5000);
// ROAD_MAP_SOURCE (a Geofabrik .osm.pbf address); ROAD_MAP_BOX (west,south,east,north).
// Everything runs in Docker: the OSRM project's own image (GitHub's registry: Docker Hub stops at v5.25), and a small osmium image built here from
// Debian's osmium-tool package. The map lives in <main project>/infra/osrm (git-ignored), shared
// by every system on this computer (one runs at a time).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { fail, runStatus, say } from "./procs.mjs";

export const OSRM_IMAGE = "ghcr.io/project-osrm/osrm-backend:v5.27.1";
export const OSMIUM_IMAGE = "ration-osmium:1";
export const OSMIUM_DOCKERFILE = `FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends osmium-tool && rm -rf /var/lib/apt/lists/*
`;
export const CONTAINER = "ration-osrm";
export const MAP_NAME = "hyderabad";
/** Telangana is in Geofabrik's southern zone of India. */
export const DEFAULT_SOURCE = "https://download.geofabrik.de/asia/india/southern-zone-latest.osm.pbf";
/** Hyderabad, the Outer Ring Road and the godowns: west, south, east, north. */
export const DEFAULT_BOX = [78.2, 17.2, 78.75, 17.65];
/** Older than this, status and start say to refresh. */
export const REFRESH_DAYS = 35;

/** The road map's settings from a system's settings. */
export const roadMapSettings = (S = {}) => {
  const box = String(S.ROAD_MAP_BOX ?? "").split(",").map((x) => Number(x.trim()));
  const validBox = box.length === 4 && box.every(Number.isFinite) && box[0] < box[2] && box[1] < box[3] && box[0] >= -180 && box[2] <= 180 && box[1] >= -90 && box[3] <= 90;
  const port = Number(S.ROAD_MAP_PORT);
  return {
    on: String(S.ROAD_MAP ?? "").toLowerCase() === "on",
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 5000,
    source: /^https:\/\/\S+\.osm\.pbf$/.test(S.ROAD_MAP_SOURCE ?? "") ? S.ROAD_MAP_SOURCE : DEFAULT_SOURCE,
    box: validBox ? box : DEFAULT_BOX,
  };
};

/** Where the edge functions reach OSRM (inside Docker), or null when the road map is off. */
export const osrmUrl = (S) => {
  const r = roadMapSettings(S);
  return r.on ? `http://host.docker.internal:${r.port}` : null;
};

/** The folders: current (in use), next (being prepared), downloads. */
export const roadMapDirs = (profile) => {
  const base = path.join(profile.main ?? profile.root, "infra", "osrm");
  return { base, current: path.join(base, "current"), next: path.join(base, "next"), downloads: path.join(base, "downloads") };
};

const docker = (args) => ({ cmd: "docker", args });
const mount = (dir) => ["-v", `${dir}:/data`];

/**
 * The preparation, step by step (each a docker command): cut the extract to the box, then OSRM's
 * MLD pipeline. `pbf` is the downloaded file's name in `downloads`.
 */
export const prepareSteps = ({ dirs, box, pbf }) => [
  { label: "Cutting the map to the box", ...docker(["run", "--rm", ...mount(dirs.downloads), "-v", `${dirs.next}:/out`, OSMIUM_IMAGE,
    "osmium", "extract", "--strategy", "complete_ways", "-b", box.join(","), `/data/${pbf}`, "-o", `/out/${MAP_NAME}.osm.pbf`, "--overwrite"]) },
  { label: "Reading the roads (osrm-extract, car profile)", ...docker(["run", "--rm", ...mount(dirs.next), OSRM_IMAGE, "osrm-extract", "-p", "/opt/car.lua", `/data/${MAP_NAME}.osm.pbf`]) },
  { label: "Dividing the map (osrm-partition)", ...docker(["run", "--rm", ...mount(dirs.next), OSRM_IMAGE, "osrm-partition", `/data/${MAP_NAME}.osrm`]) },
  { label: "Weighing the roads (osrm-customize)", ...docker(["run", "--rm", ...mount(dirs.next), OSRM_IMAGE, "osrm-customize", `/data/${MAP_NAME}.osrm`]) },
];

/** docker run for the service: MLD, tables up to 1000 points (a whole slot), on this computer only. */
export const serviceArgs = ({ dirs, port }) => [
  "run", "-d", "--name", CONTAINER, "--restart", "unless-stopped", "-p", `127.0.0.1:${port}:5000`, ...mount(dirs.current),
  OSRM_IMAGE, "osrm-routed", "--algorithm", "mld", "--max-table-size", "1000", `/data/${MAP_NAME}.osrm`,
];

/** What was prepared and when (current/prepared.json), or null. */
export const preparedInfo = (dirs) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dirs.current, "prepared.json"), "utf8"));
  } catch {
    return null;
  }
};

export const ageDays = (info, now = new Date()) => (info?.at ? Math.floor((now.getTime() - Date.parse(info.at)) / 86_400_000) : null);

/** Downloads a file (streamed to disk) and returns its MD5. */
export const downloadFile = async (url, file, { fetchFn = fetch } = {}) => {
  const res = await fetchFn(url);
  if (!res.ok || !res.body) throw new Error(`download failed (${res.status}) for ${url}`);
  const hash = crypto.createHash("md5");
  const temp = `${file}.part`;
  const body = Readable.fromWeb(res.body);
  body.on("data", (chunk) => hash.update(chunk));
  await pipeline(body, fs.createWriteStream(temp));
  fs.renameSync(temp, file);
  return hash.digest("hex");
};

/** Geofabrik publishes "<md5>  <file name>" beside each extract. */
export const expectedMd5 = async (url, { fetchFn = fetch } = {}) => {
  const res = await fetchFn(`${url}.md5`);
  if (!res.ok) throw new Error(`no checksum (${res.status}) for ${url}`);
  const m = /^([0-9a-f]{32})\b/i.exec((await res.text()).trim());
  if (!m) throw new Error(`unreadable checksum for ${url}`);
  return m[1].toLowerCase();
};

const ok = (res) => res && res.status === 0;

/** docker inspect: "running", "exited", ... or null when there is no such container. */
export const containerState = (exec = runStatus) => {
  const res = exec("docker", ["inspect", "-f", "{{.State.Status}}", CONTAINER], { quiet: true });
  return ok(res) ? (res.stdout ?? "").trim() || null : null;
};

/** Starts the service on the prepared map (replacing a container of an older map). Returns why not, or null. */
export const startRoadMap = (sys, { exec = runStatus, log = console.log } = {}) => {
  const r = roadMapSettings(sys.settings);
  if (!r.on) return "off";
  const dirs = roadMapDirs(sys.profile);
  const info = preparedInfo(dirs);
  if (!info) {
    log(`  (The road map is on but not prepared yet: run ${sys.profile.cli} road-map prepare. Until then no 2-day plan is released and the Console alerts the admins.)`);
    return "not prepared";
  }
  exec("docker", ["rm", "-f", CONTAINER], { quiet: true });
  const res = exec("docker", serviceArgs({ dirs, port: r.port }), { quiet: true });
  if (!ok(res)) {
    log(`  (The road map did not start: ${(res?.stderr ?? "").trim().split("\n")[0] || "docker failed"}. No 2-day plan is released until it runs; the Console alerts the admins.)`);
    return "failed";
  }
  const age = ageDays(info);
  if (age !== null && age > REFRESH_DAYS) log(`  (The road map is ${age} days old: run ${sys.profile.cli} road-map refresh.)`);
  return null;
};

export const stopRoadMap = (_sys, { exec = runStatus } = {}) => {
  exec("docker", ["rm", "-f", CONTAINER], { quiet: true });
};

/**
 * Downloads and prepares a new map into next/, then swaps it in for current/ (the one in use stays
 * until the new one is complete) and restarts the service if it was running.
 */
export const prepareRoadMap = async (sys, { exec = runStatus, fetchFn = fetch, now = new Date(), log = console.log, sayFn = say } = {}) => {
  const r = roadMapSettings(sys.settings);
  const dirs = roadMapDirs(sys.profile);
  if (!ok(exec("docker", ["info"], { quiet: true }))) fail("Docker is not running. Start Docker Desktop, then try again.");
  for (const d of [dirs.downloads, dirs.next]) fs.mkdirSync(d, { recursive: true });
  fs.rmSync(dirs.next, { recursive: true, force: true });
  fs.mkdirSync(dirs.next, { recursive: true });

  sayFn("Getting the osmium and OSRM tools (first time only)");
  if (!ok(exec("docker", ["image", "inspect", OSMIUM_IMAGE], { quiet: true }))) {
    const ctx = path.join(dirs.base, "osmium-image");
    fs.mkdirSync(ctx, { recursive: true });
    fs.writeFileSync(path.join(ctx, "Dockerfile"), OSMIUM_DOCKERFILE);
    if (!ok(exec("docker", ["build", "-t", OSMIUM_IMAGE, ctx]))) fail("Building the osmium tool failed (see above).");
  }
  if (!ok(exec("docker", ["pull", OSRM_IMAGE]))) fail(`Could not get ${OSRM_IMAGE} (see above). Check the internet connection.`);

  const pbf = path.basename(new URL(r.source).pathname);
  sayFn(`Downloading the map (${r.source})`);
  const want = await expectedMd5(r.source, { fetchFn });
  const got = await downloadFile(r.source, path.join(dirs.downloads, pbf), { fetchFn });
  if (got !== want) fail(`The downloaded map is damaged (checksum ${got}, expected ${want}). Run the command again.`);

  for (const step of prepareSteps({ dirs, box: r.box, pbf })) {
    sayFn(step.label);
    if (!ok(exec(step.cmd, step.args))) fail(`${step.label} failed (see above). The map in use was not changed.`);
  }
  const sizes = Object.fromEntries(fs.readdirSync(dirs.next).map((f) => [f, fs.statSync(path.join(dirs.next, f)).size]));
  if (!Object.keys(sizes).some((f) => f.endsWith(".osrm.mldgr"))) fail("The prepared map is incomplete. The map in use was not changed.");
  fs.writeFileSync(path.join(dirs.next, "prepared.json"), JSON.stringify({ at: now.toISOString(), source: r.source, md5: want, box: r.box, image: OSRM_IMAGE, sizes }, null, 2));

  const wasRunning = containerState(exec) === "running";
  if (wasRunning) stopRoadMap(sys, { exec });
  const old = `${dirs.current}.old`;
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(dirs.current)) fs.renameSync(dirs.current, old);
  fs.renameSync(dirs.next, dirs.current);
  fs.rmSync(old, { recursive: true, force: true });
  // The full extract is only needed while preparing.
  fs.rmSync(path.join(dirs.downloads, pbf), { force: true });
  log(`The road map is ready (${Math.round(Object.values(sizes).reduce((a, b) => a + b, 0) / 1e6)} MB on disk).`);
  if (wasRunning || r.on) startRoadMap(sys, { exec, log });
  if (!r.on) log(`Switch it on with ROAD_MAP=on in ${path.basename(sys.profile.settings)}, then start the system again.`);
};

/** status: settings, the map's age, the service, its memory and one test route. */
export const roadMapStatus = async (sys, { exec = runStatus, fetchFn = fetch, log = console.log, now = new Date() } = {}) => {
  const r = roadMapSettings(sys.settings);
  const info = preparedInfo(roadMapDirs(sys.profile));
  const age = ageDays(info, now);
  log(`  Road map         ${r.on ? "on" : "off (ROAD_MAP=on to use it)"}; box ${r.box.join(",")}`);
  log(`  Map prepared     ${info ? `${info.at.slice(0, 10)} (${age} days ago${age > REFRESH_DAYS ? ": refresh it" : ""})` : "not yet"}`);
  const state = containerState(exec);
  log(`  Service          ${state ?? "not running"}${state ? ` on port ${r.port}` : ""}`);
  if (state === "running") {
    const mem = exec("docker", ["stats", "--no-stream", "--format", "{{.MemUsage}}", CONTAINER], { quiet: true });
    log(`  Memory           ${ok(mem) ? (mem.stdout ?? "").trim() : "unknown"}`);
    try {
      const res = await fetchFn(`http://127.0.0.1:${r.port}/route/v1/driving/78.4867,17.385;78.35,17.44?overview=false`, { signal: AbortSignal.timeout(5000) });
      const body = res.ok ? await res.json() : null;
      log(`  Test route       ${body?.code === "Ok" ? `Charminar to Gachibowli: ${(body.routes[0].distance / 1000).toFixed(1)} km, ${Math.round(body.routes[0].duration / 60)} min` : `no answer (${res.status})`}`);
    } catch (e) {
      log(`  Test route       no answer (${e instanceof Error ? e.message : e})`);
    }
  }
  return { on: r.on, state, age };
};

/** road-map prepare | refresh | start | stop | status */
export const roadMapCommand = async (sys, flags, deps = {}) => {
  const [what] = flags;
  switch (what) {
    case "prepare":
    case "refresh":
      return prepareRoadMap(sys, deps);
    case "start": {
      const why = startRoadMap(sys, deps);
      if (why === "off") console.log(`The road map is off: set ROAD_MAP=on in ${path.basename(sys.profile.settings)}.`);
      // The 2-day planner (an Edge Function) gets the road map's address when the system starts.
      if (why === null) console.log(`Running. If ROAD_MAP was off when the system last started, restart it (${sys.profile.cli} stop, then ${sys.profile.cli} start) so the 2-day planner uses the road map.`);
      return why;
    }
    case "stop":
      return stopRoadMap(sys, deps);
    case "status":
      return roadMapStatus(sys, deps);
    default:
      fail(`Use: ${sys.profile.cli} road-map prepare | refresh | start | stop | status`);
  }
};
