import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";

import { arrivals, assignAreas, clusterAreas, haversine, makePlan, moveOrder, orderRoute, type PlanInput, type PlanOrder, PlanError } from "./planner.ts";
import { straightLine } from "./travel.ts";

const GODOWN = { lat: 17.385, lng: 78.4867 };
const T0 = Date.parse("2026-11-13T03:30:00Z"); // 09:00 India time
const H = 3_600_000;

// A point d metres north and e metres east of the godown.
const at = (north: number, east: number) => ({ lat: GODOWN.lat + north / 111_320, lng: GODOWN.lng + east / (111_320 * Math.cos((GODOWN.lat * Math.PI) / 180)) });
const order = (id: string, north: number, east: number, kg = 2, drops = 1): PlanOrder => ({ order_id: id, ...at(north, east), kg, drops });
const bike = (id: string, drops = 10) => ({ rider_id: id, vehicle_type: "bike", max_kg: 15, max_drops: drops });
const auto = (id: string, drops = 18) => ({ rider_id: id, vehicle_type: "auto", max_kg: 150, max_drops: drops });

const input = (orders: PlanOrder[], riders = [bike("r1"), bike("r2")], hours = 4): PlanInput => ({
  depot: GODOWN, slotStart: T0, slotEnd: T0 + hours * H, departAt: T0 - 0.5 * H, stopMin: 4, areaRadiusM: 3000, riders, orders,
});
const matrixFor = (i: PlanInput) => straightLine([i.depot, ...i.orders], 20, 1.4);

Deno.test("areas: orders close together form one area, far ones another", () => {
  const orders = [order("a", 8000, 0), order("b", 8500, 300), order("c", 0, -9000), order("d", 300, -9200), order("e", 8200, -200)];
  const areas = clusterAreas(orders, GODOWN, 3000).map((a) => a.map((i) => orders[i].order_id).sort());
  assertEquals(areas.length, 2);
  assert(areas.some((a) => a.join() === "a,b,e"));
  assert(areas.some((a) => a.join() === "c,d"));
});

Deno.test("areas go to riders within drops and weight; a big area is split", () => {
  const north = Array.from({ length: 12 }, (_, k) => order(`n${String(k).padStart(2, "0")}`, 8000 + k * 50, k * 40, 1));
  const { loads, left } = assignAreas(north, clusterAreas(north, GODOWN, 3000), [bike("r1", 8), bike("r2", 8)], 3000);
  assertEquals(left.length, 0);
  assertEquals(loads.map((l) => l.drops).sort(), [4, 8]);
  // Weight: 7 orders of 2 kg are 14 kg, the bike takes 15; one more is split off.
  const heavy = Array.from({ length: 8 }, (_, k) => order(`h${k}`, 5000, k * 30, 2));
  const w = assignAreas(heavy, clusterAreas(heavy, GODOWN, 3000), [bike("r1", 20), bike("r2", 20)], 3000);
  assert(w.loads.every((l) => l.kg <= 15));
  assertEquals(w.loads.reduce((s, l) => s + l.ids.length, 0), 8);
});

Deno.test("an area that fits one vehicle whole goes to the smallest that takes it; nothing fits: left over", () => {
  const orders = [order("a", 6000, 0, 40, 3), order("b", 6100, 0, 40, 3)];
  const r = assignAreas(orders, clusterAreas(orders, GODOWN, 3000), [bike("b1"), auto("a1"), { rider_id: "v1", vehicle_type: "van", max_kg: 500, max_drops: 26 }], 3000);
  assertEquals(r.loads.find((l) => l.ids.length)?.rider.rider_id, "a1");
  const none = assignAreas(orders, clusterAreas(orders, GODOWN, 3000), [bike("b1")], 3000);
  assertEquals(none.left.length, 2);
});

Deno.test("route order: nearest neighbour then 2-opt gives the short way along a line", () => {
  const orders = [order("far", 9000, 0), order("near", 1000, 0), order("mid", 5000, 0), order("mid2", 3000, 0)];
  const i = input(orders);
  const path = orderRoute(matrixFor(i), [0, 1, 2, 3]).map((k) => orders[k].order_id);
  assertEquals(path, ["near", "mid2", "mid", "far"]);
});

Deno.test("2-opt removes a crossing nearest neighbour leaves", () => {
  // Nearest neighbour from the godown zig-zags; 2-opt must not be longer and visits all.
  const orders = [order("a", 1000, 1000), order("b", 1000, -1200), order("c", 3000, 1100), order("d", 3000, -1000), order("e", 5000, 0)];
  const i = input(orders);
  const m = matrixFor(i);
  const path = orderRoute(m, [0, 1, 2, 3, 4]);
  assertEquals([...path].sort(), [0, 1, 2, 3, 4]);
  const time = (p: number[]) => p.reduce((s, x, k) => s + m.durations[k === 0 ? 0 : p[k - 1] + 1][x + 1], 0);
  const permutations = (a: number[]): number[][] => (a.length <= 1 ? [a] : a.flatMap((x, k) => permutations([...a.slice(0, k), ...a.slice(k + 1)]).map((p) => [x, ...p])));
  const best = Math.min(...permutations([0, 1, 2, 3, 4]).map(time));
  assert(time(path) <= best * 1.05, `route ${time(path)} vs best ${best}`);
});

Deno.test("arrival times: travel plus 4 minutes per stop, never before the slot starts", () => {
  const orders = [order("a", 2000, 0), order("b", 4000, 0)];
  const i = input(orders);
  const m = matrixFor(i);
  const [a, b] = arrivals(m, [0, 1], i);
  assertEquals(a, T0); // leaves 30 minutes early; 2.8 km at 20 km/h is under 9 minutes: waits for the slot
  const leg = m.durations[1][2] * 1000;
  assertEquals(b, T0 + 4 * 60_000 + leg);
});

Deno.test("a route that does not fit the window is split to another rider", () => {
  // 16 light orders in one area: one bike takes them by drops and weight, but not in 90 minutes.
  const orders = Array.from({ length: 16 }, (_, k) => order(`o${String(k).padStart(2, "0")}`, 6000 + (k % 4) * 900, Math.floor(k / 4) * 900, 0.5));
  const i = input(orders, [bike("r1", 30), bike("r2", 30), bike("r3", 30)], 1.5);
  const m = matrixFor(i);
  const alone = orderRoute(m, orders.map((_, k) => k));
  assert(arrivals(m, alone, i).at(-1)! > i.slotEnd, "one rider would be late");
  const plan = makePlan(i, m);
  assert(plan.routes.length >= 2, "split over riders");
  assertEquals(plan.unplanned, []);
  for (const r of plan.routes) {
    assert(r.stops.at(-1)!.eta <= i.slotEnd, "inside the window");
    assert(r.kg <= 15 && r.drops <= 30);
    for (let k = 1; k < r.stops.length; k++) assert(r.stops[k].eta >= r.stops[k - 1].eta);
  }
  const placed = plan.routes.flatMap((r) => r.stops.map((s) => s.order_id));
  assertEquals(new Set(placed).size, placed.length);
  assertEquals(placed.length + plan.unplanned.length, 16);
});

Deno.test("hard limits: what no rider can take stays unplanned", () => {
  const orders = Array.from({ length: 10 }, (_, k) => order(`o${k}`, 3000, k * 100));
  const i = input(orders, [bike("r1", 4)]);
  const plan = makePlan(i, matrixFor(i));
  assertEquals(plan.routes.length, 1);
  assertEquals(plan.routes[0].drops, 4);
  assertEquals(plan.unplanned.length, 6);
  const none = makePlan(input(orders, []), matrixFor(input(orders, [])));
  assertEquals(none.routes.length, 0);
  assertEquals(none.unplanned.length, 10);
});

Deno.test("move an order to another rider: both routes in order again; limits refused", () => {
  const orders = [order("a", 2000, 0), order("b", 2100, 100), order("c", 9000, 0)];
  const i = input(orders, [bike("r1"), bike("r2", 2)]);
  const m = matrixFor(i);
  const current = new Map([["r1", ["a", "b"]], ["r2", ["c"]]]);
  const moved = moveOrder(i, m, current, "b", "r2");
  assertEquals(moved.routes.find((r) => r.rider_id === "r1")!.stops.map((s) => s.order_id), ["a"]);
  assertEquals(moved.routes.find((r) => r.rider_id === "r2")!.stops.map((s) => s.order_id), ["b", "c"]);
  assertThrows(() => moveOrder(i, m, new Map([["r1", ["a"]], ["r2", ["b", "c"]]]), "a", "r2"), PlanError, "PLAN_OVER_DROPS");
  assertThrows(() => moveOrder(i, m, current, "a", "nobody"), PlanError, "PLAN_RIDER_NOT_ROSTERED");
  const heavy = { ...i, orders: [order("a", 2000, 0, 14), order("b", 2100, 100, 2), order("c", 9000, 0)] };
  assertThrows(() => moveOrder(heavy, m, current, "b", "r1"), PlanError, "PLAN_OVER_WEIGHT");
});

Deno.test("haversine: 1 degree of latitude is about 111 km", () => {
  const d = haversine({ lat: 17, lng: 78 }, { lat: 18, lng: 78 });
  assert(Math.abs(d - 111_195) < 50, String(d));
});
