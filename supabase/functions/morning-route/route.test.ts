import { assertEquals } from "jsr:@std/assert@1";

import { doorOrder } from "./route.ts";

// Store at 0; doors on a line at 1, 2, 3 (by index order 3, 1, 2 in the list).
const line = (xs: number[]) => {
  const pts = [0, ...xs];
  return { durations: pts.map((a) => pts.map((b) => Math.abs(a - b))) };
};

Deno.test("nearest first from the store, then from each door", () => {
  assertEquals(doorOrder(line([3, 1, 2]), 3), [1, 2, 0]);
});

Deno.test("the shortest open path from the store stays as it is", () => {
  // Doors at -1, 2, 3: nearest first goes to -1 then back; going out to 2, 3 and back to -1 is longer,
  // so the order stays -1, 2, 3 (the open path from the store is shortest that way).
  assertEquals(doorOrder(line([2, -1, 3]), 3), [1, 0, 2]);
});

Deno.test("no doors, one door", () => {
  assertEquals(doorOrder(line([]), 0), []);
  assertEquals(doorOrder(line([5]), 1), [0]);
});
