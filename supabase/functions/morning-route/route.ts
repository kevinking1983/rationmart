/**
 * The order of a store's morning doors (0144): from the store, the nearest door by road time next,
 * then the nearest from that door, and so on, with 2-opt passes that undo crossings. Fixed rules, no
 * AI. The database's own order (straight line) stands when the road map does not answer.
 */
import type { Matrix } from "../plan-two-day/planner.ts";

/** Doors 1..n of the matrix (0 is the store), in driving order: indexes into the doors' list (0-based). */
export const doorOrder = (matrix: Pick<Matrix, "durations">, n: number): number[] => {
  const d = matrix.durations;
  const left = new Set(Array.from({ length: n }, (_, i) => i + 1));
  const route: number[] = [];
  let at = 0;
  while (left.size) {
    let best = -1;
    for (const j of left) if (best < 0 || d[at][j] < d[at][best] || (d[at][j] === d[at][best] && j < best)) best = j;
    route.push(best);
    left.delete(best);
    at = best;
  }
  // 2-opt on the open path from the store (the rider does not come back between doors).
  const cost = (r: number[]) => r.reduce((t, x, i) => t + d[i === 0 ? 0 : r[i - 1]][x], 0);
  let improved = true;
  for (let pass = 0; improved && pass < 20; pass++) {
    improved = false;
    for (let i = 0; i < route.length - 1; i++) {
      for (let k = i + 1; k < route.length; k++) {
        const next = [...route.slice(0, i), ...route.slice(i, k + 1).reverse(), ...route.slice(k + 1)];
        if (cost(next) + 1e-9 < cost(route)) {
          route.splice(0, route.length, ...next);
          improved = true;
        }
      }
    }
  }
  return route.map((x) => x - 1);
};
