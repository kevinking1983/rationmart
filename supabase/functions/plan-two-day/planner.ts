/**
 * The nightly 2-day plan for one godown slot: fixed, deterministic rules (no AI).
 *
 * 1. Areas: orders are grouped by area over a large radius (the farthest order from the godown
 *    starts an area; every order within the radius of it joins).
 * 2. Riders: areas go to rostered riders within their drops and weight, biggest areas first; a
 *    rider already serving a nearby area takes the next one; an area too big for one rider is split.
 * 3. Route order: nearest neighbour from the godown, then 2-opt, on travel times.
 * 4. Arrival times: leave the godown at departAt, travel, never arrive before the slot starts,
 *    stopMin minutes at each stop.
 * 5. Window: a route that ends after the slot is split: the stops that cost most come off and go to
 *    another rider with room and time, or stay unplanned for staff.
 *
 * Hard limits are never exceeded: drops, weight and the slot window per rider (the database
 * checks them again when the plan is saved).
 */

export interface Point {
  lat: number;
  lng: number;
}

export interface PlanOrder extends Point {
  order_id: string;
  kg: number;
  drops: number;
}

export interface PlanRider {
  rider_id: string;
  vehicle_type: string;
  max_kg: number;
  max_drops: number;
}

/** Travel between points: index 0 is the godown, index i + 1 is orders[i]. Seconds and metres. */
export interface Matrix {
  durations: number[][];
  distances: number[][];
}

export interface PlanInput {
  depot: Point;
  /** Milliseconds since the epoch. */
  slotStart: number;
  slotEnd: number;
  departAt: number;
  stopMin: number;
  areaRadiusM: number;
  riders: PlanRider[];
  orders: PlanOrder[];
}

export interface PlannedStop {
  order_id: string;
  eta: number;
}

export interface PlannedRoute {
  rider_id: string;
  stops: PlannedStop[];
  drops: number;
  kg: number;
  distance_m: number;
}

export interface Plan {
  routes: PlannedRoute[];
  unplanned: string[];
}

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Straight-line distance in metres. */
export const haversine = (a: Point, b: Point): number => {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
};

const byId = (a: PlanOrder, b: PlanOrder) => (a.order_id < b.order_id ? -1 : a.order_id > b.order_id ? 1 : 0);

/** 1. Areas: farthest first, everything within the radius of it. Indexes into orders. */
export const clusterAreas = (orders: PlanOrder[], depot: Point, radiusM: number): number[][] => {
  const idx = orders.map((_, i) => i).sort((i, j) => haversine(depot, orders[j]) - haversine(depot, orders[i]) || byId(orders[i], orders[j]));
  const taken = new Set<number>();
  const areas: number[][] = [];
  for (const seed of idx) {
    if (taken.has(seed)) continue;
    const area = idx.filter((i) => !taken.has(i) && haversine(orders[seed], orders[i]) <= radiusM);
    area.forEach((i) => taken.add(i));
    areas.push(area);
  }
  return areas;
};

const centroid = (orders: PlanOrder[], ids: number[]): Point => ({
  lat: ids.reduce((s, i) => s + orders[i].lat, 0) / ids.length,
  lng: ids.reduce((s, i) => s + orders[i].lng, 0) / ids.length,
});

interface Load {
  rider: PlanRider;
  ids: number[];
  drops: number;
  kg: number;
}

const fits = (l: Load, o: PlanOrder) => l.drops + o.drops <= l.rider.max_drops && l.kg + o.kg <= l.rider.max_kg + 1e-9;

/** 2. Areas to riders within drops and weight. Returns each rider's orders and those that fit nobody. */
export const assignAreas = (orders: PlanOrder[], areas: number[][], riders: PlanRider[], radiusM: number): { loads: Load[]; left: number[] } => {
  const loads: Load[] = riders.map((rider) => ({ rider, ids: [], drops: 0, kg: 0 }));
  const left: number[] = [];
  const sum = (ids: number[], k: "drops" | "kg") => ids.reduce((s, i) => s + orders[i][k], 0);
  const queue = [...areas].sort((a, b) => sum(b, "drops") - sum(a, "drops") || b.length - a.length);
  for (const area of queue) {
    let rest = [...area];
    while (rest.length) {
      const c = centroid(orders, rest);
      const drops = sum(rest, "drops");
      const kg = sum(rest, "kg");
      const whole = loads.filter((l) => l.drops + drops <= l.rider.max_drops && l.kg + kg <= l.rider.max_kg + 1e-9);
      // A rider already serving a nearby area, else the smallest empty vehicle that takes it all.
      const near = whole.filter((l) => l.ids.length && haversine(centroid(orders, l.ids), c) <= 2 * radiusM)
        .sort((a, b) => haversine(centroid(orders, a.ids), c) - haversine(centroid(orders, b.ids), c));
      const empty = whole.filter((l) => !l.ids.length).sort((a, b) => a.rider.max_drops - b.rider.max_drops || a.rider.max_kg - b.rider.max_kg);
      const pick = near[0] ?? empty[0] ?? whole[0];
      if (pick) {
        rest.forEach((i) => { pick.ids.push(i); pick.drops += orders[i].drops; pick.kg += orders[i].kg; });
        break;
      }
      // Split: the rider with most room takes what fits, nearest the area's first order first.
      const roomy = loads.filter((l) => rest.some((i) => fits(l, orders[i]))).sort((a, b) => b.rider.max_drops - b.drops - (a.rider.max_drops - a.drops));
      if (!roomy.length) {
        left.push(...rest);
        break;
      }
      const l = roomy[0];
      const seed = orders[rest[0]];
      const took: number[] = [];
      for (const i of [...rest].sort((a, b) => haversine(seed, orders[a]) - haversine(seed, orders[b]))) {
        if (fits(l, orders[i])) {
          l.ids.push(i); l.drops += orders[i].drops; l.kg += orders[i].kg; took.push(i);
        }
      }
      rest = rest.filter((i) => !took.includes(i));
    }
  }
  return { loads, left };
};

/** Travel time of an open path from the godown (matrix indexes: order i is i + 1). */
const pathTime = (m: Matrix, path: number[]) => path.reduce((s, i, k) => s + m.durations[k === 0 ? 0 : path[k - 1] + 1][i + 1], 0);

/** 3. Nearest neighbour from the godown, then 2-opt (open path: the route ends at the last stop). */
export const orderRoute = (m: Matrix, ids: number[]): number[] => {
  const left = [...ids];
  const path: number[] = [];
  let at = 0;
  while (left.length) {
    let best = 0;
    for (let k = 1; k < left.length; k++) {
      const d = m.durations[at][left[k] + 1] - m.durations[at][left[best] + 1];
      if (d < 0 || (d === 0 && left[k] < left[best])) best = k;
    }
    const next = left.splice(best, 1)[0];
    path.push(next);
    at = next + 1;
  }
  return twoOpt(m, path);
};

export const twoOpt = (m: Matrix, path: number[]): number[] => {
  let best = [...path];
  let bestTime = pathTime(m, best);
  for (let improved = true, rounds = 0; improved && rounds < 50; rounds++) {
    improved = false;
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        const next = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
        const t = pathTime(m, next);
        if (t < bestTime - 1e-6) {
          best = next;
          bestTime = t;
          improved = true;
        }
      }
    }
  }
  return best;
};

/** 4. Arrival at each stop (ms): leave at departAt, not before the slot starts, stopMin at each. */
export const arrivals = (m: Matrix, path: number[], input: Pick<PlanInput, "departAt" | "slotStart" | "stopMin">): number[] => {
  let t = input.departAt;
  let at = 0;
  return path.map((i) => {
    t = Math.max(input.slotStart, t + m.durations[at][i + 1] * 1000);
    const eta = t;
    t += input.stopMin * 60_000;
    at = i + 1;
    return eta;
  });
};

const onTime = (m: Matrix, path: number[], input: PlanInput) => !path.length || arrivals(m, path, input).at(-1)! <= input.slotEnd;

/** 5. Splits routes that end after the slot: costly stops go to another rider with room and time, else unplanned. */
export const fitWindow = (m: Matrix, input: PlanInput, loads: Load[], left: number[]): { paths: Map<string, number[]>; left: number[] } => {
  const { orders } = input;
  const paths = new Map(loads.map((l) => [l.rider.rider_id, orderRoute(m, l.ids)]));
  const moved: number[] = [];
  for (const l of loads) {
    let path = paths.get(l.rider.rider_id)!;
    while (path.length && !onTime(m, path, input)) {
      // Take off the stop whose removal shortens the route most.
      let best = 0;
      let bestEnd = Infinity;
      for (let k = 0; k < path.length; k++) {
        const without = path.filter((_, x) => x !== k);
        const end = without.length ? arrivals(m, without, input).at(-1)! : 0;
        if (end < bestEnd) { bestEnd = end; best = k; }
      }
      const out = path[best];
      path = twoOpt(m, path.filter((_, x) => x !== best));
      l.ids = l.ids.filter((i) => i !== out);
      l.drops -= orders[out].drops;
      l.kg -= orders[out].kg;
      moved.push(out);
    }
    paths.set(l.rider.rider_id, path);
  }
  // Moved and left-over orders: cheapest insertion into a route with room that stays on time.
  const still: number[] = [];
  for (const o of [...moved, ...left].sort((a, b) => a - b)) {
    let bestLoad: Load | null = null;
    let bestPath: number[] = [];
    let bestCost = Infinity;
    for (const l of loads) {
      if (!fits(l, orders[o])) continue;
      const path = paths.get(l.rider.rider_id)!;
      const base = pathTime(m, path);
      for (let k = 0; k <= path.length; k++) {
        const next = [...path.slice(0, k), o, ...path.slice(k)];
        const cost = pathTime(m, next) - base;
        if (cost < bestCost && onTime(m, next, input)) {
          bestCost = cost; bestLoad = l; bestPath = next;
        }
      }
    }
    if (bestLoad) {
      bestLoad.ids.push(o); bestLoad.drops += orders[o].drops; bestLoad.kg += orders[o].kg;
      const improved = twoOpt(m, bestPath);
      paths.set(bestLoad.rider.rider_id, onTime(m, improved, input) ? improved : bestPath);
    } else {
      still.push(o);
    }
  }
  return { paths, left: still };
};

const toRoute = (m: Matrix, input: PlanInput, l: Load, path: number[]): PlannedRoute => {
  const etas = arrivals(m, path, input);
  return {
    rider_id: l.rider.rider_id,
    stops: path.map((i, k) => ({ order_id: input.orders[i].order_id, eta: etas[k] })),
    drops: path.reduce((s, i) => s + input.orders[i].drops, 0),
    kg: Math.round(path.reduce((s, i) => s + input.orders[i].kg, 0) * 100) / 100,
    distance_m: Math.round(path.reduce((s, i, k) => s + m.distances[k === 0 ? 0 : path[k - 1] + 1][i + 1], 0)),
  };
};

/** The whole plan for one slot. */
export const makePlan = (input: PlanInput, m: Matrix): Plan => {
  const areas = clusterAreas(input.orders, input.depot, input.areaRadiusM);
  const { loads, left } = assignAreas(input.orders, areas, input.riders, input.areaRadiusM);
  const fitted = fitWindow(m, input, loads, left);
  return {
    routes: loads.filter((l) => fitted.paths.get(l.rider.rider_id)!.length).map((l) => toRoute(m, input, l, fitted.paths.get(l.rider.rider_id)!)),
    unplanned: fitted.left.map((i) => input.orders[i].order_id).sort(),
  };
};

/** Why a move cannot be made (the database's error codes). */
export class PlanError extends Error {}

/**
 * Moves one order to another rider: both routes are put in order again. The current plan's
 * routes are given as order ids per rider. Throws PlanError when the rider is not on the
 * roster, has no room, or cannot reach every stop in time.
 */
export const moveOrder = (input: PlanInput, m: Matrix, current: Map<string, string[]>, orderId: string, riderId: string): Plan => {
  const index = new Map(input.orders.map((o, i) => [o.order_id, i]));
  const o = index.get(orderId);
  if (o === undefined) throw new PlanError("PLAN_ORDER_NOT_IN_SLOT");
  const target = input.riders.find((r) => r.rider_id === riderId);
  if (!target) throw new PlanError("PLAN_RIDER_NOT_ROSTERED");
  const routes: PlannedRoute[] = [];
  const placed = new Set<number>();
  for (const rider of input.riders) {
    const ids = (current.get(rider.rider_id) ?? []).map((id) => index.get(id)).filter((i): i is number => i !== undefined && i !== o);
    if (rider.rider_id === riderId) ids.push(o);
    if (!ids.length) continue;
    const l: Load = { rider, ids, drops: ids.reduce((s, i) => s + input.orders[i].drops, 0), kg: ids.reduce((s, i) => s + input.orders[i].kg, 0) };
    const changed = rider.rider_id === riderId || (current.get(rider.rider_id) ?? []).includes(orderId);
    const keep = (current.get(rider.rider_id) ?? []).map((id) => index.get(id)).filter((i): i is number => i !== undefined && i !== o);
    const path = changed ? orderRoute(m, ids) : keep;
    if (rider.rider_id === riderId) {
      if (l.drops > rider.max_drops) throw new PlanError("PLAN_OVER_DROPS");
      if (l.kg > rider.max_kg + 1e-9) throw new PlanError("PLAN_OVER_WEIGHT");
      if (!onTime(m, path, input)) throw new PlanError("PLAN_OUTSIDE_WINDOW");
    }
    path.forEach((i) => placed.add(i));
    routes.push(toRoute(m, input, l, path));
  }
  return { routes, unplanned: input.orders.filter((_, i) => !placed.has(i)).map((x) => x.order_id).sort() };
};
