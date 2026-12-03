// Our own map pictures (decided 30 Nov 2026, livemap): the maps in the apps, on the website and in the
// Console drawn from our own server instead of an outside map service. Vector map tiles made from the
// same OpenStreetMap data as the road map (osrm.mjs: Geofabrik's southern zone, the extract
// ROAD_MAP_SOURCE names), cut to Telangana, and served with a map style by a small tile server, an
// optional service of the PC's stack like the road map.
//
//   <cli> map-tiles prepare   download the extract (checked against its MD5), cut it to the box with
//                             osmium, and draw the tiles with tilemaker (the OpenMapTiles layout) into
//                             one MBTiles file. The map in use stays until the new one is ready, then it
//                             is swapped in (and the service restarted if it runs).
//   <cli> map-tiles refresh   the same; once a month, with the road map (OpenStreetMap changes).
//   <cli> map-tiles start | stop | status   (start and stop also run with the system's start and stop)
//
// How it reaches people: the tile server listens on this computer only; the website passes
// <website>/map-tiles/... to it (apps/web/next.config.ts, RATION_MAP_TILES_URL), so phones and
// browsers reach the map through the website's own public address. The website, the Console and
// the apps get the style's address (NEXT_PUBLIC_MAP_STYLE_URL, EXPO_PUBLIC_MAP_STYLE_URL: app-keys,
// then an app build or update) only once the map is prepared and MAP_TILES=on; until then, or with
// it off, the maps use OpenFreeMap as before (packages/api mapStyle.ts).
//
// Settings (the system's settings file): MAP_TILES=on switches it on; MAP_TILES_PORT (8095);
// MAP_TILES_BOX (west,south,east,north; Telangana by default). The source is the road map's.
//
// Disk and memory (Telangana, z0 to 14; estimates, `map-tiles status` shows the real figures):
//   preparing: the southern-zone download (about 1.3 GB, deleted afterwards), the Telangana cut
//   (about 150 to 250 MB) and tilemaker's working store (1 to 2 GB, deleted afterwards); tilemaker
//   needs about 2 to 4 GB of memory for 10 to 30 minutes (--store keeps it lower).
//   in use: the MBTiles file, about 300 to 600 MB on disk; the tile server about 100 to 200 MB of
//   memory (a vector-only server: the phones and browsers draw the pictures themselves).
// Everything runs in Docker: tilemaker's own image, MapTiler's tile server (the "light" image,
// vector only), and the osmium image the road map builds. The map lives in
// <main project>/infra/map-tiles (git-ignored), shared by every system on this computer.
import fs from "node:fs";
import path from "node:path";

import { OSMIUM_DOCKERFILE, OSMIUM_IMAGE, ageDays, downloadFile, expectedMd5, roadMapSettings } from "./osrm.mjs";
import { fail, runStatus, say } from "./procs.mjs";

export const TILEMAKER_IMAGE = "ghcr.io/systemed/tilemaker:2026-11-25T10-00";
export const TILESERVER_IMAGE = "maptiler/tileserver-gl-light:v5.6.0";
export const CONTAINER = "ration-map-tiles";
export const MAP_NAME = "telangana";
export const TILES_FILE = `${MAP_NAME}.mbtiles`;
/** The style that comes with the tile server (fonts included), drawn for the OpenMapTiles layout tilemaker makes. */
export const STYLE_ID = "basic-preview";
const STYLES_ROOT = "/usr/src/app/node_modules/tileserver-gl-styles";
/** Telangana: west, south, east, north. */
export const DEFAULT_BOX = [77.2, 15.8, 81.4, 19.95];
/** Under the website's address. */
export const PATH_PREFIX = "/map-tiles";
export const REFRESH_DAYS = 35;

/** The map tiles' settings from a system's settings. */
export const mapTilesSettings = (S = {}) => {
  const box = String(S.MAP_TILES_BOX ?? "").split(",").map((x) => Number(x.trim()));
  const validBox = box.length === 4 && box.every(Number.isFinite) && box[0] < box[2] && box[1] < box[3] && box[0] >= -180 && box[2] <= 180 && box[1] >= -90 && box[3] <= 90;
  const port = Number(S.MAP_TILES_PORT);
  return {
    on: String(S.MAP_TILES ?? "").toLowerCase() === "on",
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 8095,
    // The same OpenStreetMap data as the road map.
    source: roadMapSettings(S).source,
    box: validBox ? box : DEFAULT_BOX,
  };
};

/** The folders: current (in use), next (being prepared), downloads. */
export const mapTilesDirs = (profile) => {
  const base = path.join(profile.main ?? profile.root, "infra", "map-tiles");
  return { base, current: path.join(base, "current"), next: path.join(base, "next"), downloads: path.join(base, "downloads") };
};

/** What was prepared and when (current/prepared.json), or null. */
export const preparedInfo = (dirs) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dirs.current, "prepared.json"), "utf8"));
  } catch {
    return null;
  }
};

/** On and prepared: only then do the website, the Console and the apps get our style. */
export const mapTilesReady = (sys) => mapTilesSettings(sys.settings).on && !!preparedInfo(mapTilesDirs(sys.profile));

/** Where the website's server passes /map-tiles/... (this computer), or null. */
export const mapTilesInternalUrl = (sys) => (mapTilesReady(sys) ? `http://127.0.0.1:${mapTilesSettings(sys.settings).port}` : null);

const webBase = (sys) => String(sys.urls?.().web ?? "").replace(/\/+$/, "");

/** The style's public address (through the website), or null while not ready. */
export const mapStyleUrl = (sys) => {
  const web = webBase(sys);
  return mapTilesReady(sys) && /^https?:\/\//.test(web) ? `${web}${PATH_PREFIX}/styles/${STYLE_ID}/style.json` : null;
};

/** What the apps are built with: our style, only through a public https address (phones cannot reach this computer otherwise). */
export const mapStyleAppEnv = (sys) => {
  const url = mapStyleUrl(sys);
  return url && url.startsWith("https://") ? { EXPO_PUBLIC_MAP_STYLE_URL: url } : {};
};

/** The tile server's own settings (current/config.json): our tiles and the style that comes with it. */
export const serverConfig = (box) => ({
  options: { paths: { root: STYLES_ROOT, fonts: "fonts", styles: "styles", mbtiles: "/data" } },
  styles: { [STYLE_ID]: { style: `${STYLE_ID}/style.json`, tilejson: { bounds: box } } },
  // The style asks for "v3" (the OpenMapTiles layout).
  data: { v3: { mbtiles: TILES_FILE } },
});

const docker = (args) => ({ cmd: "docker", args });

/** The preparation, step by step (each a docker command): cut the extract to the box, then draw the tiles. */
export const prepareSteps = ({ dirs, box, pbf }) => [
  { label: "Cutting the map to the box", ...docker(["run", "--rm", "-v", `${dirs.downloads}:/data`, "-v", `${dirs.next}:/out`, OSMIUM_IMAGE,
    "osmium", "extract", "--strategy", "complete_ways", "-b", box.join(","), `/data/${pbf}`, "-o", `/out/${MAP_NAME}.osm.pbf`, "--overwrite"]) },
  { label: "Drawing the map tiles (tilemaker, OpenMapTiles layout)", ...docker(["run", "--rm", "-v", `${dirs.next}:/data`, TILEMAKER_IMAGE,
    `/data/${MAP_NAME}.osm.pbf`, "--output", `/data/${TILES_FILE}`,
    "--config", "/usr/src/app/resources/config-openmaptiles.json", "--process", "/usr/src/app/resources/process-openmaptiles.lua",
    "--bbox", box.join(","), "--store", "/data/store"]) },
];

/** docker run for the service: on this computer only; the website passes requests to it. */
export const serviceArgs = ({ dirs, port, publicUrl }) => [
  "run", "-d", "--name", CONTAINER, "--restart", "unless-stopped", "-p", `127.0.0.1:${port}:8080`, "-v", `${dirs.current}:/data:ro`,
  TILESERVER_IMAGE, "--config", "/data/config.json", "--port", "8080", "--public_url", publicUrl, "--silent",
];

const ok = (res) => res && res.status === 0;

/** docker inspect: "running", "exited", ... or null when there is no such container. */
export const containerState = (exec = runStatus) => {
  const res = exec("docker", ["inspect", "-f", "{{.State.Status}}", CONTAINER], { quiet: true });
  return ok(res) ? (res.stdout ?? "").trim() || null : null;
};

/** Starts the service on the prepared map (replacing an older container). Returns why not, or null. */
export const startMapTiles = (sys, { exec = runStatus, log = console.log } = {}) => {
  const t = mapTilesSettings(sys.settings);
  if (!t.on) return "off";
  const dirs = mapTilesDirs(sys.profile);
  const info = preparedInfo(dirs);
  if (!info) {
    log(`  (Our own map is on but not prepared yet: run ${sys.profile.cli} map-tiles prepare. Until then the maps use OpenFreeMap.)`);
    return "not prepared";
  }
  exec("docker", ["rm", "-f", CONTAINER], { quiet: true });
  const res = exec("docker", serviceArgs({ dirs, port: t.port, publicUrl: `${webBase(sys)}${PATH_PREFIX}/` }), { quiet: true });
  if (!ok(res)) {
    log(`  (Our own map did not start: ${(res?.stderr ?? "").trim().split("\n")[0] || "docker failed"}. The maps stay blank until it runs: ${sys.profile.cli} map-tiles status.)`);
    return "failed";
  }
  const age = ageDays(info);
  if (age !== null && age > REFRESH_DAYS) log(`  (The map tiles are ${age} days old: run ${sys.profile.cli} map-tiles refresh.)`);
  return null;
};

export const stopMapTiles = (_sys, { exec = runStatus } = {}) => {
  exec("docker", ["rm", "-f", CONTAINER], { quiet: true });
};

/**
 * Downloads and prepares new tiles into next/, then swaps them in for current/ (the ones in use stay
 * until the new ones are complete) and restarts the service if it was running.
 */
export const prepareMapTiles = async (sys, { exec = runStatus, fetchFn = fetch, now = new Date(), log = console.log, sayFn = say } = {}) => {
  const t = mapTilesSettings(sys.settings);
  const dirs = mapTilesDirs(sys.profile);
  if (!ok(exec("docker", ["info"], { quiet: true }))) fail("Docker is not running. Start Docker Desktop, then try again.");
  fs.mkdirSync(dirs.downloads, { recursive: true });
  fs.rmSync(dirs.next, { recursive: true, force: true });
  fs.mkdirSync(dirs.next, { recursive: true });

  sayFn("Getting the osmium, tilemaker and tile server tools (first time only)");
  if (!ok(exec("docker", ["image", "inspect", OSMIUM_IMAGE], { quiet: true }))) {
    const ctx = path.join(dirs.base, "osmium-image");
    fs.mkdirSync(ctx, { recursive: true });
    fs.writeFileSync(path.join(ctx, "Dockerfile"), OSMIUM_DOCKERFILE);
    if (!ok(exec("docker", ["build", "-t", OSMIUM_IMAGE, ctx]))) fail("Building the osmium tool failed (see above).");
  }
  for (const image of [TILEMAKER_IMAGE, TILESERVER_IMAGE]) {
    if (!ok(exec("docker", ["pull", image]))) fail(`Could not get ${image} (see above). Check the internet connection.`);
  }

  const pbf = path.basename(new URL(t.source).pathname);
  sayFn(`Downloading the map (${t.source})`);
  const want = await expectedMd5(t.source, { fetchFn });
  const got = await downloadFile(t.source, path.join(dirs.downloads, pbf), { fetchFn });
  if (got !== want) fail(`The downloaded map is damaged (checksum ${got}, expected ${want}). Run the command again.`);

  try {
    for (const step of prepareSteps({ dirs, box: t.box, pbf })) {
      sayFn(step.label);
      if (!ok(exec(step.cmd, step.args))) fail(`${step.label} failed (see above). The map in use was not changed.`);
    }
  } finally {
    // The full extract is only needed while preparing.
    fs.rmSync(path.join(dirs.downloads, pbf), { force: true });
  }
  const tiles = path.join(dirs.next, TILES_FILE);
  if (!fs.existsSync(tiles) || fs.statSync(tiles).size === 0) fail("The map tiles are incomplete. The map in use was not changed.");
  // Only the tiles stay: the cut extract and tilemaker's working store go.
  fs.rmSync(path.join(dirs.next, `${MAP_NAME}.osm.pbf`), { force: true });
  fs.rmSync(path.join(dirs.next, "store"), { recursive: true, force: true });
  fs.writeFileSync(path.join(dirs.next, "config.json"), JSON.stringify(serverConfig(t.box), null, 2));
  const size = fs.statSync(tiles).size;
  fs.writeFileSync(path.join(dirs.next, "prepared.json"), JSON.stringify({ at: now.toISOString(), source: t.source, md5: want, box: t.box, tilemaker: TILEMAKER_IMAGE, server: TILESERVER_IMAGE, bytes: size }, null, 2));

  const wasRunning = containerState(exec) === "running";
  if (wasRunning) stopMapTiles(sys, { exec });
  const old = `${dirs.current}.old`;
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(dirs.current)) fs.renameSync(dirs.current, old);
  fs.renameSync(dirs.next, dirs.current);
  fs.rmSync(old, { recursive: true, force: true });
  log(`The map tiles are ready (${Math.round(size / 1e6)} MB on disk).`);
  if (wasRunning || t.on) startMapTiles(sys, { exec, log });
  if (!t.on) log(`Switch it on with MAP_TILES=on in ${path.basename(sys.profile.settings)}, then start the system again (the website and Console are built with the map's address) and run app-keys for the apps.`);
  else if (!wasRunning) log(`Start the system again so the website, the Console and the apps use it (and app-keys for the apps).`);
};

/** status: settings, the tiles' age and size, the service, its memory and the style it serves. */
export const mapTilesStatus = async (sys, { exec = runStatus, fetchFn = fetch, log = console.log, now = new Date() } = {}) => {
  const t = mapTilesSettings(sys.settings);
  const info = preparedInfo(mapTilesDirs(sys.profile));
  const age = ageDays(info, now);
  log(`  Our own map      ${t.on ? "on" : "off (MAP_TILES=on to use it; the maps use OpenFreeMap)"}; box ${t.box.join(",")}`);
  log(`  Tiles prepared   ${info ? `${info.at.slice(0, 10)} (${age} days ago${age > REFRESH_DAYS ? ": refresh it" : ""}), ${Math.round((info.bytes ?? 0) / 1e6)} MB` : "not yet"}`);
  const state = containerState(exec);
  log(`  Service          ${state ?? "not running"}${state ? ` on port ${t.port}` : ""}`);
  let style = false;
  if (state === "running") {
    const mem = exec("docker", ["stats", "--no-stream", "--format", "{{.MemUsage}}", CONTAINER], { quiet: true });
    log(`  Memory           ${ok(mem) ? (mem.stdout ?? "").trim() : "unknown"}`);
    try {
      const res = await fetchFn(`http://127.0.0.1:${t.port}/styles/${STYLE_ID}/style.json`, { signal: AbortSignal.timeout(5000) });
      const body = res.ok ? await res.json() : null;
      style = Array.isArray(body?.layers);
      log(`  Style            ${style ? `served (${body.layers.length} layers)` : `no answer (${res.status})`}`);
    } catch (e) {
      log(`  Style            no answer (${e instanceof Error ? e.message : e})`);
    }
  }
  const url = mapStyleUrl(sys);
  log(`  Maps use         ${url ? `${url} (website, Console, and the apps after app-keys and a build or update)` : "OpenFreeMap (not on or not prepared)"}`);
  return { on: t.on, state, age, style };
};

/** map-tiles prepare | refresh | start | stop | status */
export const mapTilesCommand = async (sys, flags, deps = {}) => {
  const [what] = flags;
  switch (what) {
    case "prepare":
    case "refresh":
      return prepareMapTiles(sys, deps);
    case "start": {
      const why = startMapTiles(sys, deps);
      if (why === "off") console.log(`Our own map is off: set MAP_TILES=on in ${path.basename(sys.profile.settings)}.`);
      if (why === null) console.log(`Running. If MAP_TILES was off when the system last started, restart it (${sys.profile.cli} stop, then ${sys.profile.cli} start) so the website and Console use it.`);
      return why;
    }
    case "stop":
      return stopMapTiles(sys, deps);
    case "status":
      return mapTilesStatus(sys, deps);
    default:
      fail(`Use: ${sys.profile.cli} map-tiles prepare | refresh | start | stop | status`);
  }
};
