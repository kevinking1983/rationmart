// node --test scripts/system/  Our own map pictures (maptiles.mjs, livemap), with Docker and the download faked.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { appEnv, appKeyValues } from "./apps.mjs";
import { fakeProfile, tmpDir } from "./fixtures.mjs";
import {
  CONTAINER, DEFAULT_BOX, STYLE_ID, TILEMAKER_IMAGE, TILESERVER_IMAGE, TILES_FILE, mapStyleAppEnv, mapStyleUrl, mapTilesCommand, mapTilesDirs, mapTilesInternalUrl,
  mapTilesReady, mapTilesSettings, mapTilesStatus, prepareMapTiles, prepareSteps, preparedInfo, serverConfig, serviceArgs, startMapTiles,
} from "./maptiles.mjs";
import { DEFAULT_SOURCE, OSMIUM_IMAGE } from "./osrm.mjs";
import { features } from "./profile.mjs";

/** A fake docker: records every call; tilemaker "writes" the tiles; answers as told. */
const fakeDocker = ({ fail = null, running = false, imageThere = true, noTiles = false } = {}) => {
  const calls = [];
  const exec = (cmd, args) => {
    calls.push([cmd, ...args]);
    const line = args.join(" ");
    if (fail && line.includes(fail)) return { status: 1, stdout: "", stderr: `${fail} broke` };
    if (args[0] === "image" && args[1] === "inspect") return { status: imageThere ? 0 : 1, stdout: "" };
    if (args[0] === "inspect") return running ? { status: 0, stdout: "running\n" } : { status: 1, stdout: "" };
    if (args[0] === "stats") return { status: 0, stdout: "142MiB / 15.5GiB\n" };
    if (args[0] === "run" && args.includes(TILEMAKER_IMAGE) && !noTiles) {
      const dir = args[args.indexOf("-v") + 1].split(":/data")[0];
      fs.writeFileSync(path.join(dir, TILES_FILE), "tiles");
      fs.mkdirSync(path.join(dir, "store"), { recursive: true });
      fs.writeFileSync(path.join(dir, "store", "nodes"), "x");
    }
    if (args[0] === "run" && args.includes(OSMIUM_IMAGE)) {
      const out = args[args.indexOf("-v", args.indexOf("-v") + 1) + 1].split(":/out")[0];
      fs.writeFileSync(path.join(out, "telangana.osm.pbf"), "cut");
    }
    return { status: 0, stdout: "" };
  };
  return { exec, calls };
};

const pbfBytes = Buffer.from("not really a map");
const md5 = crypto.createHash("md5").update(pbfBytes).digest("hex");
const fakeFetch = ({ badSum = false } = {}) => async (url) => {
  if (String(url).endsWith(".md5")) return new Response(`${badSum ? "0".repeat(32) : md5}  southern-zone-latest.osm.pbf\n`);
  if (String(url).endsWith(".osm.pbf")) return new Response(pbfBytes);
  return new Response("", { status: 404 });
};

const system = (settings = {}, web = "https://rationmart.in") => ({ profile: fakeProfile({}, tmpDir()), settings, features: features(settings), urls: () => ({ web, api: "https://api.rationmart.in", console: "https://console.rationmart.in" }) });
const prepared = (sys, info = { at: new Date().toISOString(), bytes: 420e6 }) => {
  const dirs = mapTilesDirs(sys.profile);
  fs.mkdirSync(dirs.current, { recursive: true });
  fs.writeFileSync(path.join(dirs.current, "prepared.json"), JSON.stringify(info));
  return dirs;
};

test("settings: off unless MAP_TILES=on; port and box with safe defaults; the road map's source", () => {
  assert.deepEqual(mapTilesSettings({}), { on: false, port: 8095, source: DEFAULT_SOURCE, box: DEFAULT_BOX });
  const t = mapTilesSettings({ MAP_TILES: "ON", MAP_TILES_PORT: "8100", MAP_TILES_BOX: "78.1, 17.1, 78.9, 17.7", ROAD_MAP_SOURCE: "https://download.geofabrik.de/asia/india-latest.osm.pbf" });
  assert.deepEqual(t, { on: true, port: 8100, source: "https://download.geofabrik.de/asia/india-latest.osm.pbf", box: [78.1, 17.1, 78.9, 17.7] });
  assert.deepEqual(mapTilesSettings({ MAP_TILES_BOX: "79,17,78,18", MAP_TILES_PORT: "0" }).box, DEFAULT_BOX);
  assert.equal(mapTilesSettings({ MAP_TILES_PORT: "0" }).port, 8095);
  assert.equal(features({ MAP_TILES: "on" }).mapTiles, true);
  assert.equal(features({}).mapTiles, false);
});

test("the maps get our style only once it is on and prepared; the apps only through https", () => {
  const off = system();
  assert.equal(mapTilesReady(off), false);
  assert.equal(mapStyleUrl(off), null);
  const notPrepared = system({ MAP_TILES: "on" });
  assert.equal(mapStyleUrl(notPrepared), null, "never an address that answers nothing");
  const st = { ANON_KEY: "anon" };
  assert.equal(appEnv(notPrepared, st).NEXT_PUBLIC_MAP_STYLE_URL, "");
  assert.equal(appEnv(notPrepared, st).RATION_MAP_TILES_URL, "");

  const on = system({ MAP_TILES: "on", MAP_TILES_PORT: "8101" });
  prepared(on);
  assert.equal(mapStyleUrl(on), `https://rationmart.in/map-tiles/styles/${STYLE_ID}/style.json`);
  assert.equal(mapTilesInternalUrl(on), "http://127.0.0.1:8101");
  const env = appEnv(on, st);
  assert.equal(env.NEXT_PUBLIC_MAP_STYLE_URL, `https://rationmart.in/map-tiles/styles/${STYLE_ID}/style.json`);
  assert.equal(env.RATION_MAP_TILES_URL, "http://127.0.0.1:8101");
  assert.equal(appKeyValues(on, st).EXPO_PUBLIC_MAP_STYLE_URL, `https://rationmart.in/map-tiles/styles/${STYLE_ID}/style.json`);
  assert.equal("EXPO_PUBLIC_MAP_STYLE_URL" in appKeyValues(off, st), false);

  const local = system({ MAP_TILES: "on" }, "http://localhost:3700");
  prepared(local);
  assert.deepEqual(mapStyleAppEnv(local), {}, "phones cannot reach this computer's own address");
  assert.equal(mapStyleUrl(local), `http://localhost:3700/map-tiles/styles/${STYLE_ID}/style.json`);
});

test("preparation: osmium cuts Telangana, tilemaker draws the OpenMapTiles layout; the server runs on this computer only", () => {
  const dirs = mapTilesDirs(fakeProfile());
  const [cut, draw] = prepareSteps({ dirs, box: DEFAULT_BOX, pbf: "southern-zone-latest.osm.pbf" });
  assert.ok(cut.args.join(" ").includes("-b 77.2,15.8,81.4,19.95 /data/southern-zone-latest.osm.pbf -o /out/telangana.osm.pbf"));
  const d = draw.args.join(" ");
  assert.ok(d.includes(`${TILEMAKER_IMAGE} /data/telangana.osm.pbf --output /data/${TILES_FILE}`), d);
  assert.ok(d.includes("config-openmaptiles.json") && d.includes("process-openmaptiles.lua") && d.includes("--bbox 77.2,15.8,81.4,19.95") && d.includes("--store /data/store"), d);
  const run = serviceArgs({ dirs, port: 8095, publicUrl: "https://rationmart.in/map-tiles/" });
  assert.ok(run.includes("127.0.0.1:8095:8080"), "not reachable from the network");
  assert.ok(run.includes(`${dirs.current}:/data:ro`));
  assert.deepEqual(run.slice(run.indexOf(TILESERVER_IMAGE) + 1), ["--config", "/data/config.json", "--port", "8080", "--public_url", "https://rationmart.in/map-tiles/", "--silent"]);
  const cfg = serverConfig(DEFAULT_BOX);
  assert.equal(cfg.data.v3.mbtiles, TILES_FILE);
  assert.equal(cfg.styles[STYLE_ID].style, `${STYLE_ID}/style.json`);
  assert.equal(cfg.options.paths.mbtiles, "/data");
});

test("prepare: downloads with a checksum, draws into next/, keeps only the tiles, swaps them in and starts the service", async () => {
  const sys = system({ MAP_TILES: "on" });
  const { exec, calls } = fakeDocker({ imageThere: false });
  const now = new Date("2026-12-03T10:00:00Z");
  const logs = [];
  await prepareMapTiles(sys, { exec, fetchFn: fakeFetch(), now, sayFn: () => {}, log: (s) => logs.push(s) });
  const dirs = mapTilesDirs(sys.profile);
  const info = preparedInfo(dirs);
  assert.equal(info.at, now.toISOString());
  assert.equal(info.md5, md5);
  assert.deepEqual(info.box, DEFAULT_BOX);
  assert.deepEqual(fs.readdirSync(dirs.current).sort(), ["config.json", "prepared.json", TILES_FILE].sort(), "the cut and tilemaker's store are removed");
  assert.equal(fs.existsSync(dirs.next), false);
  assert.equal(fs.existsSync(path.join(dirs.downloads, "southern-zone-latest.osm.pbf")), false, "the big extract is removed");
  assert.ok(calls.some((c) => c.join(" ").startsWith(`docker build -t ${OSMIUM_IMAGE}`)), "osmium image built the first time");
  for (const image of [TILEMAKER_IMAGE, TILESERVER_IMAGE]) assert.ok(calls.some((c) => c.join(" ") === `docker pull ${image}`));
  const last = calls.at(-1).join(" ");
  assert.ok(last.includes(`--name ${CONTAINER}`) && last.includes("--public_url https://rationmart.in/map-tiles/"), last);
  assert.ok(logs.some((l) => /ready/.test(l)));
});

test("prepare: a damaged download, a failed step or no tiles leave the map in use alone", async () => {
  const sys = system();
  const d = prepared(sys, { at: "2026-10-01T00:00:00Z" });
  const quiet = { sayFn: () => {}, log: () => {} };
  await assert.rejects(prepareMapTiles(sys, { exec: fakeDocker().exec, fetchFn: fakeFetch({ badSum: true }), ...quiet }), /damaged/);
  await assert.rejects(prepareMapTiles(sys, { exec: fakeDocker({ fail: "config-openmaptiles" }).exec, fetchFn: fakeFetch(), ...quiet }), /map in use was not changed/);
  await assert.rejects(prepareMapTiles(sys, { exec: fakeDocker({ noTiles: true }).exec, fetchFn: fakeFetch(), ...quiet }), /incomplete/);
  assert.equal(preparedInfo(d).at, "2026-10-01T00:00:00Z");
  assert.equal(fs.existsSync(path.join(d.downloads, "southern-zone-latest.osm.pbf")), false, "the extract goes even when a step fails");
  await assert.rejects(prepareMapTiles(sys, { exec: fakeDocker({ fail: "info" }).exec, fetchFn: fakeFetch(), ...quiet }), /Docker is not running/);
});

test("start: off, not prepared or failing only warns; old tiles are flagged", () => {
  const logs = [];
  const log = (s) => logs.push(s);
  assert.equal(startMapTiles(system(), { exec: fakeDocker().exec, log }), "off");
  const sys = system({ MAP_TILES: "on" });
  assert.equal(startMapTiles(sys, { exec: fakeDocker().exec, log }), "not prepared");
  assert.match(logs.at(-1), /map-tiles prepare/);
  prepared(sys, { at: new Date(Date.now() - 50 * 86_400_000).toISOString() });
  assert.equal(startMapTiles(sys, { exec: fakeDocker({ fail: "tileserver" }).exec, log }), "failed");
  const { exec, calls } = fakeDocker();
  assert.equal(startMapTiles(sys, { exec, log }), null);
  assert.match(logs.at(-1), /50 days old: run .* map-tiles refresh/);
  assert.deepEqual(calls[0], ["docker", "rm", "-f", CONTAINER], "an older container is replaced");
});

test("status: the tiles, the service, its memory and the style it serves", async () => {
  const sys = system({ MAP_TILES: "on" });
  prepared(sys, { at: "2026-11-23T00:00:00Z", bytes: 420e6 });
  const logs = [];
  const style = async (url) => {
    assert.equal(String(url), `http://127.0.0.1:8095/styles/${STYLE_ID}/style.json`);
    return new Response(JSON.stringify({ version: 8, layers: [{}, {}, {}] }));
  };
  const r = await mapTilesStatus(sys, { exec: fakeDocker({ running: true }).exec, fetchFn: style, log: (s) => logs.push(s), now: new Date("2026-12-03T00:00:00Z") });
  assert.deepEqual(r, { on: true, state: "running", age: 10, style: true });
  assert.ok(logs.some((l) => l.includes("142MiB")));
  assert.ok(logs.some((l) => l.includes("served (3 layers)")));
  assert.ok(logs.some((l) => l.includes("420 MB")));
  assert.ok(logs.some((l) => l.includes("https://rationmart.in/map-tiles/styles/")));
});

test("the command: start, stop and an unknown word", async () => {
  const sys = system({ MAP_TILES: "on" });
  prepared(sys);
  const { exec, calls } = fakeDocker();
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal(await mapTilesCommand(sys, ["start"], { exec, log: () => {} }), null);
    await mapTilesCommand(sys, ["stop"], { exec });
  } finally {
    console.log = log;
  }
  assert.deepEqual(calls.at(-1), ["docker", "rm", "-f", CONTAINER]);
  await assert.rejects(async () => mapTilesCommand(sys, ["paint"], {}), /map-tiles prepare \| refresh \| start \| stop \| status/);
});
