import { assert, assertEquals } from "jsr:@std/assert@1";

import { osrmTable, straightLine, travelMatrix } from "./travel.ts";

const points = [{ lat: 17.385, lng: 78.4867 }, { lat: 17.44, lng: 78.35 }, { lat: 17.24, lng: 78.43 }];
const opts = { avgSpeedKmh: 20, roadFactor: 1.4 };

const fakeFetch = (body: unknown, status = 200, seen: string[] = []) =>
  ((url: string) => {
    seen.push(String(url));
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as unknown as typeof fetch;

Deno.test("without OSRM: straight line x road factor at the average speed", async () => {
  const m = await travelMatrix(points, opts);
  assertEquals(m.source, "straight_line");
  const line = straightLine(points, 20, 1.4);
  assertEquals(m.durations, line.durations);
  // 20 km/h is 5.56 m/s: time = distance / speed.
  assert(Math.abs(m.durations[0][1] - m.distances[0][1] / (20000 / 3600)) < 1e-6);
  assertEquals(m.durations[1][1], 0);
});

Deno.test("with OSRM: its table, lng,lat order in the address; an unroutable pair falls back", async () => {
  const seen: string[] = [];
  const body = { code: "Ok", durations: [[0, 900, 1200], [880, 0, null], [1190, 1500, 0]], distances: [[0, 15000, 20000], [14800, 0, null], [19900, 25000, 0]] };
  const m = await travelMatrix(points, { ...opts, osrmUrl: "http://osrm:5000/", fetch: fakeFetch(body, 200, seen) });
  assertEquals(m.source, "osrm");
  assert(seen[0].startsWith("http://osrm:5000/table/v1/driving/78.486700,17.385000;78.350000,17.440000;"), seen[0]);
  assert(seen[0].endsWith("?annotations=duration,distance"));
  assertEquals(m.durations[0][1], 900);
  assertEquals(m.durations[1][2], straightLine(points, 20, 1.4).durations[1][2]);
});

Deno.test("OSRM down, refusing or answering nonsense: straight line", async () => {
  const down = (() => Promise.reject(new TypeError("connection refused"))) as unknown as typeof fetch;
  assertEquals((await travelMatrix(points, { ...opts, osrmUrl: "http://osrm:5000", fetch: down })).source, "straight_line");
  assertEquals((await travelMatrix(points, { ...opts, osrmUrl: "http://osrm:5000", fetch: fakeFetch({}, 500) })).source, "straight_line");
  assertEquals((await travelMatrix(points, { ...opts, osrmUrl: "http://osrm:5000", fetch: fakeFetch({ code: "NoTable" }) })).source, "straight_line");
  assertEquals(await osrmTable(points, { ...opts, osrmUrl: "http://osrm:5000", maxPoints: 2, fetch: fakeFetch({ code: "Ok" }) }), null);
});

Deno.test("why the road map was not used: off without OSRM_URL, down when it fails", async () => {
  assertEquals((await travelMatrix(points, opts)).why, "off");
  const down = (() => Promise.reject(new Error("refused"))) as unknown as typeof fetch;
  assertEquals((await travelMatrix(points, { ...opts, osrmUrl: "http://osrm:5000", fetch: down })).why, "down");
  assertEquals((await travelMatrix(points, { ...opts, osrmUrl: "http://osrm:5000", fetch: fakeFetch({ code: "Ok", durations: [[0, 1, 1], [1, 0, 1], [1, 1, 0]] }) })).why, undefined);
});
