/**
 * The time on the live map (decided 30 Nov 2026): from the road route of our own road map (OSRM,
 * scripts/system/osrm.mjs; OSRM_URL), "About 6 min · 1.8 km by road", through the drops the rider
 * makes first. When the road map does not answer within 5 seconds (restarting, a map swap, a pin
 * outside the map) or is not set, the distance only ("1.2 km away"), straight from the rider to the
 * address: never a guessed time.
 *
 * Answers are cached briefly per route (points rounded to about 11 m), so every phone and browser
 * following the same order shares one road-map question; a road map that did not answer is not
 * asked again for a short while, so nobody waits 5 seconds on every refresh.
 */
export interface Point {
  lat: number;
  lng: number;
}

/** What the database gives (public.track_route_points, 0140). */
export interface RoutePoints {
  rider: Point & { updated_at: string };
  destination: Point;
  /** The drops before this order, in the rider's order (points only; never sent to the caller). */
  stops: Point[];
  stops_before: number;
  /** Minutes at each door before this one (Settings > Delivery rules). */
  stop_min: number | null;
}

export type Eta =
  | { on_the_way: false }
  | {
    on_the_way: true;
    /** road: the road map answered; distance: only the straight distance to the address. */
    source: "road" | "distance";
    /** Road only. */
    minutes: number | null;
    /** Road: the whole route by road (through the drops first); distance: straight to the address. */
    metres: number;
    stops_before: number;
    /** When the rider's position was last reported ("Last updated location"). */
    updated_at: string;
  };

export interface Route {
  distance: number;
  duration: number;
}

/** The road map's question waits this long at most (decided: 5 s). */
export const ROAD_TIMEOUT_MS = 5_000;
/** A road answer is reused this long for the same route. */
export const ROUTE_TTL_MS = 30_000;
/** After no answer, the road map is not asked again for this long. */
export const DOWN_TTL_MS = 15_000;
const MAX_ENTRIES = 500;

/** Straight-line distance in metres. */
export const haversine = (a: Point, b: Point): number => {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** The cache key: the points rounded to 4 decimals (about 11 m), so a standing rider's small GPS jitter reuses the answer. */
export const routeKey = (points: Point[]): string => points.map((p) => `${p.lng.toFixed(4)},${p.lat.toFixed(4)}`).join(";");

export interface RouteCache {
  get(key: string): { route: Route | null } | undefined;
  set(key: string, route: Route | null): void;
}

export const createRouteCache = (now: () => number = Date.now): RouteCache => {
  const entries = new Map<string, { route: Route | null; until: number }>();
  return {
    get(key) {
      const e = entries.get(key);
      if (!e) return undefined;
      if (e.until <= now()) {
        entries.delete(key);
        return undefined;
      }
      return { route: e.route };
    },
    set(key, route) {
      if (entries.size >= MAX_ENTRIES) {
        // Drop the oldest (Map keeps insertion order).
        const first = entries.keys().next().value;
        if (first !== undefined) entries.delete(first);
      }
      entries.set(key, { route, until: now() + (route ? ROUTE_TTL_MS : DOWN_TTL_MS) });
    },
  };
};

/** OSRM's route through the points in order, or null when it does not answer in time or cannot route them. */
export const osrmRoute = async (points: Point[], opts: { osrmUrl: string; timeoutMs?: number; fetch?: typeof fetch }): Promise<Route | null> => {
  const doFetch = opts.fetch ?? fetch;
  const coords = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(";");
  const url = `${opts.osrmUrl.replace(/\/+$/, "")}/route/v1/driving/${coords}?overview=false&steps=false`;
  try {
    const res = await doFetch(url, { signal: AbortSignal.timeout(opts.timeoutMs ?? ROAD_TIMEOUT_MS) });
    if (!res.ok) return null;
    const body = (await res.json()) as { code?: string; routes?: { distance?: number; duration?: number }[] };
    const r = body.code === "Ok" ? body.routes?.[0] : undefined;
    if (!r || typeof r.distance !== "number" || typeof r.duration !== "number" || !Number.isFinite(r.distance) || !Number.isFinite(r.duration)) return null;
    return { distance: r.distance, duration: r.duration };
  } catch {
    return null;
  }
};

export interface EtaOptions {
  osrmUrl?: string | null;
  cache: RouteCache;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/** The answer for one order's route points (null: not on its way, or no position yet). */
export const computeEta = async (points: RoutePoints | null, opts: EtaOptions): Promise<Eta> => {
  if (!points) return { on_the_way: false };
  const path: Point[] = [points.rider, ...points.stops, points.destination];
  const base = { on_the_way: true as const, stops_before: points.stops_before, updated_at: points.rider.updated_at };
  let route: Route | null = null;
  if (opts.osrmUrl) {
    const key = routeKey(path);
    const hit = opts.cache.get(key);
    if (hit) route = hit.route;
    else {
      route = await osrmRoute(path, { osrmUrl: opts.osrmUrl, timeoutMs: opts.timeoutMs, fetch: opts.fetch });
      opts.cache.set(key, route);
    }
  }
  if (!route) return { ...base, source: "distance", minutes: null, metres: Math.round(haversine(points.rider, points.destination)) };
  // The time at each door before this one (the 2-day planner's own setting).
  const doors = points.stops_before * Math.max(0, points.stop_min ?? 0) * 60;
  return { ...base, source: "road", minutes: Math.max(1, Math.round((route.duration + doors) / 60)), metres: Math.round(route.distance) };
};
