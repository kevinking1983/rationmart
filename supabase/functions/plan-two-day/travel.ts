/**
 * Travel times between points for the planner: OSRM's table API (the road-routing engine the PC's
 * stack runs with the Hyderabad map, scripts/system/osrm.mjs) when it is set (OSRM_URL) and
 * answers. Any pair it cannot route (a pin off the map) takes the straight line x the road factor
 * at the average speed (delivery_rules). When the engine is off (no OSRM_URL) or down, the matrix is
 * the straight line with why = off | down: the planner does not save or release such a plan
 * (decided 23 Nov 2026, no silent straight-line backup; index.ts).
 */
import { haversine, type Matrix, type Point } from "./planner.ts";

export interface TravelOptions {
  osrmUrl?: string | null;
  avgSpeedKmh: number;
  roadFactor: number;
  timeoutMs?: number;
  fetch?: typeof fetch;
  /** OSRM's table size limit (osrm-routed --max-table-size, set to 1000 by the stack). */
  maxPoints?: number;
}

export interface TravelMatrix extends Matrix {
  source: "osrm" | "straight_line";
  /** Straight line only: the engine is not set (off) or did not answer properly (down). */
  why?: "off" | "down";
}

/** Straight line x road factor at the average speed. */
export const straightLine = (points: Point[], avgSpeedKmh: number, roadFactor: number): Matrix => {
  const mps = (avgSpeedKmh * 1000) / 3600;
  const distances = points.map((a) => points.map((b) => haversine(a, b) * roadFactor));
  return { distances, durations: distances.map((row) => row.map((d) => d / mps)) };
};

const coords = (points: Point[]) => points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(";");

/** OSRM's table, or null when it is not set, does not answer, or answers something else. */
export const osrmTable = async (points: Point[], opts: TravelOptions): Promise<Matrix | null> => {
  if (!opts.osrmUrl || points.length < 2 || points.length > (opts.maxPoints ?? 1000)) return null;
  const doFetch = opts.fetch ?? fetch;
  const url = `${opts.osrmUrl.replace(/\/+$/, "")}/table/v1/driving/${coords(points)}?annotations=duration,distance`;
  try {
    const res = await doFetch(url, { signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { code?: string; durations?: (number | null)[][]; distances?: (number | null)[][] };
    if (body.code !== "Ok" || !Array.isArray(body.durations) || body.durations.length !== points.length) return null;
    const line = straightLine(points, opts.avgSpeedKmh, opts.roadFactor);
    // A pair OSRM cannot route (a pin off the map) falls back to the straight line.
    const pick = (table: (number | null)[][] | undefined, fallback: number[][]) =>
      fallback.map((row, i) => row.map((v, j) => (typeof table?.[i]?.[j] === "number" ? (table[i][j] as number) : v)));
    return { durations: pick(body.durations, line.durations), distances: pick(body.distances, line.distances) };
  } catch {
    return null;
  }
};

export const travelMatrix = async (points: Point[], opts: TravelOptions): Promise<TravelMatrix> => {
  const osrm = await osrmTable(points, opts);
  if (osrm) return { ...osrm, source: "osrm" };
  return { ...straightLine(points, opts.avgSpeedKmh, opts.roadFactor), source: "straight_line", why: opts.osrmUrl ? "down" : "off" };
};
