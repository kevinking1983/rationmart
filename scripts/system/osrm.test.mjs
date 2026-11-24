// node --test scripts/system/  The road map (osrm.mjs), with Docker and the download faked.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { fakeProfile, tmpDir } from "./fixtures.mjs";
import {
  CONTAINER, DEFAULT_BOX, DEFAULT_SOURCE, OSMIUM_IMAGE, OSRM_IMAGE, ageDays, osrmUrl, prepareRoadMap, prepareSteps, preparedInfo, roadMapDirs, roadMapSettings,
  roadMapStatus, serviceArgs, startRoadMap,
} from "./osrm.mjs";
import { features } from "./profile.mjs";
import { functionsEnv } from "./stack.mjs";

/** A fake docker: records every call; osrm-customize "writes" the MLD files; answers as told. */
const fakeDocker = ({ fail = null, running = false, imageThere = false } = {}) => {
  const calls = [];
  const exec = (cmd, args) => {
    calls.push([cmd, ...args]);
    const line = args.join(" ");
    if (fail && line.includes(fail)) return { status: 1, stdout: "", stderr: `${fail} broke` };
    if (args[0] === "image" && args[1] === "inspect") return { status: imageThere ? 0 : 1, stdout: "" };
    if (args[0] === "inspect") return running ? { status: 0, stdout: "running\n" } : { status: 1, stdout: "" };
    if (args[0] === "stats") return { status: 0, stdout: "612MiB / 15.5GiB\n" };
    if (args[0] === "run" && args.includes("osrm-customize")) {
      const dir = args[args.indexOf("-v") + 1].split(":/data")[0];
      for (const ext of ["osrm.mldgr", "osrm.cells", "osrm.partition", "osrm.datasource_names"]) fs.writeFileSync(path.join(dir, `hyderabad.${ext}`), "x");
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

const system = (settings = {}) => ({ profile: fakeProfile({}, tmpDir()), settings });

test("settings: off unless ROAD_MAP=on; port, source and box with safe defaults", () => {
  assert.deepEqual(roadMapSettings({}), { on: false, port: 5000, source: DEFAULT_SOURCE, box: DEFAULT_BOX });
  const r = roadMapSettings({ ROAD_MAP: "ON", ROAD_MAP_PORT: "5100", ROAD_MAP_BOX: "78.1, 17.1, 78.9, 17.7" });
  assert.equal(r.on, true);
  assert.equal(r.port, 5100);
  assert.deepEqual(r.box, [78.1, 17.1, 78.9, 17.7]);
  assert.deepEqual(roadMapSettings({ ROAD_MAP_BOX: "78.9,17.1,78.1,17.7", ROAD_MAP_PORT: "99999", ROAD_MAP_SOURCE: "http://x/a.osm.pbf" }), { on: false, port: 5000, source: DEFAULT_SOURCE, box: DEFAULT_BOX });
  assert.deepEqual(DEFAULT_BOX, [78.2, 17.2, 78.75, 17.65]);
});

test("the edge functions get OSRM_URL only when the road map is on", () => {
  assert.equal(osrmUrl({}), null);
  assert.equal(osrmUrl({ ROAD_MAP: "on", ROAD_MAP_PORT: "5001" }), "http://host.docker.internal:5001");
  const profile = fakeProfile();
  const secrets = { smsHookSecret: "s" };
  const off = functionsEnv({ profile, settings: {}, secrets, features: features({}) });
  assert.equal("OSRM_URL" in off, false);
  const on = functionsEnv({ profile, settings: { ROAD_MAP: "on" }, secrets, features: features({ ROAD_MAP: "on" }) });
  assert.equal(on.OSRM_URL, "http://host.docker.internal:5000");
  assert.equal(features({ ROAD_MAP: "on" }).roadMap, true);
});

test("preparation: osmium cuts the box, then OSRM's MLD pipeline; the service runs MLD on this computer only", () => {
  const dirs = roadMapDirs(fakeProfile());
  const steps = prepareSteps({ dirs, box: DEFAULT_BOX, pbf: "southern-zone-latest.osm.pbf" });
  assert.deepEqual(steps.map((s) => s.args.slice(s.args.indexOf(s.args.find((a) => a === OSMIUM_IMAGE || a === OSRM_IMAGE)) + 1)[0]), ["osmium", "osrm-extract", "osrm-partition", "osrm-customize"]);
  assert.ok(steps[0].args.join(" ").includes("-b 78.2,17.2,78.75,17.65 /data/southern-zone-latest.osm.pbf -o /out/hyderabad.osm.pbf"));
  assert.ok(steps[1].args.includes("/opt/car.lua"));
  const run = serviceArgs({ dirs, port: 5000 });
  assert.ok(run.includes("127.0.0.1:5000:5000"), "not reachable from the network");
  assert.deepEqual(run.slice(run.indexOf(OSRM_IMAGE) + 1), ["osrm-routed", "--algorithm", "mld", "--max-table-size", "1000", "/data/hyderabad.osrm"]);
  assert.ok(run.includes(`${dirs.current}:/data`));
});

test("prepare: downloads with a checksum, builds into next/, swaps it in and starts the service", async () => {
  const sys = system({ ROAD_MAP: "on" });
  const { exec, calls } = fakeDocker();
  const now = new Date("2026-11-11T10:00:00Z");
  await prepareRoadMap(sys, { exec, fetchFn: fakeFetch(), now, sayFn: () => {}, log: () => {} });
  const dirs = roadMapDirs(sys.profile);
  const info = preparedInfo(dirs);
  assert.equal(info.at, now.toISOString());
  assert.equal(info.md5, md5);
  assert.deepEqual(info.box, DEFAULT_BOX);
  assert.equal(fs.existsSync(dirs.next), false);
  assert.equal(fs.existsSync(path.join(dirs.downloads, "southern-zone-latest.osm.pbf")), false, "the big extract is removed");
  assert.ok(calls.some((c) => c.join(" ").startsWith(`docker build -t ${OSMIUM_IMAGE}`)), "osmium image built the first time");
  assert.ok(fs.readFileSync(path.join(dirs.base, "osmium-image", "Dockerfile"), "utf8").includes("osmium-tool"));
  const last = calls.at(-1).join(" ");
  assert.ok(last.includes(`--name ${CONTAINER}`) && last.includes("osrm-routed"), last);
});

test("prepare: a damaged download or a failed step leaves the map in use alone", async () => {
  const sys = system();
  const dirs = roadMapDirs(sys.profile);
  fs.mkdirSync(dirs.current, { recursive: true });
  fs.writeFileSync(path.join(dirs.current, "prepared.json"), JSON.stringify({ at: "2026-10-01T00:00:00Z" }));
  await assert.rejects(prepareRoadMap(sys, { exec: fakeDocker().exec, fetchFn: fakeFetch({ badSum: true }), sayFn: () => {}, log: () => {} }), /damaged/);
  await assert.rejects(prepareRoadMap(sys, { exec: fakeDocker({ fail: "osrm-partition" }).exec, fetchFn: fakeFetch(), sayFn: () => {}, log: () => {} }), /map in use was not changed/);
  assert.equal(preparedInfo(dirs).at, "2026-10-01T00:00:00Z");
  await assert.rejects(prepareRoadMap(sys, { exec: fakeDocker({ fail: "info" }).exec, fetchFn: fakeFetch(), sayFn: () => {}, log: () => {} }), /Docker is not running/);
});

test("start: off, not prepared or failing only warns (no plan is released, the Console alerts); old maps are flagged", () => {
  const logs = [];
  const log = (s) => logs.push(s);
  assert.equal(startRoadMap(system(), { exec: fakeDocker().exec, log }), "off");
  const sys = system({ ROAD_MAP: "on" });
  assert.equal(startRoadMap(sys, { exec: fakeDocker().exec, log }), "not prepared");
  assert.match(logs.at(-1), /road-map prepare/);
  const dirs = roadMapDirs(sys.profile);
  fs.mkdirSync(dirs.current, { recursive: true });
  fs.writeFileSync(path.join(dirs.current, "prepared.json"), JSON.stringify({ at: new Date(Date.now() - 50 * 86_400_000).toISOString() }));
  assert.equal(startRoadMap(sys, { exec: fakeDocker({ fail: "osrm-routed" }).exec, log }), "failed");
  assert.equal(startRoadMap(sys, { exec: fakeDocker().exec, log }), null);
  assert.match(logs.at(-1), /50 days old: run .* road-map refresh/);
  assert.equal(ageDays({ at: "2026-11-01T00:00:00Z" }, new Date("2026-11-11T00:00:00Z")), 10);
});

test("status: the service, its memory and a test route", async () => {
  const sys = system({ ROAD_MAP: "on" });
  const dirs = roadMapDirs(sys.profile);
  fs.mkdirSync(dirs.current, { recursive: true });
  fs.writeFileSync(path.join(dirs.current, "prepared.json"), JSON.stringify({ at: "2026-11-01T00:00:00Z" }));
  const logs = [];
  const route = async () => new Response(JSON.stringify({ code: "Ok", routes: [{ distance: 18_400, duration: 2_520 }] }));
  const r = await roadMapStatus(sys, { exec: fakeDocker({ running: true }).exec, fetchFn: route, log: (s) => logs.push(s), now: new Date("2026-11-11T00:00:00Z") });
  assert.deepEqual(r, { on: true, state: "running", age: 10 });
  assert.ok(logs.some((l) => l.includes("612MiB")));
  assert.ok(logs.some((l) => l.includes("18.4 km, 42 min")));
});
