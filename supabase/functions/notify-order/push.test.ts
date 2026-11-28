import { assertEquals } from "jsr:@std/assert@1.0.14";

import { neverFails } from "./push.ts";

Deno.test("a push service that is down counts as no device reached, and the rest goes on", async () => {
  const lines: string[] = [];
  assertEquals(await neverFails("order", () => Promise.resolve(2), (l) => lines.push(l)), 2);
  assertEquals(await neverFails("order", () => Promise.reject(new TypeError("error sending request")), (l) => lines.push(l)), 0);
  assertEquals(await neverFails("order", async () => JSON.parse("<html>502</html>") as number, (l) => lines.push(l)), 0);
  assertEquals(lines.length, 2);
  assertEquals(lines[0].startsWith("notify-order: order push not delivered"), true);
});
