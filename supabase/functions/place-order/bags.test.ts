import { assertEquals } from "jsr:@std/assert@1.0.14";

import { carryBagsParam } from "./bags.ts";

Deno.test("carry bags: the customer's choice, or null from older apps (the server gives bags)", () => {
  assertEquals(carryBagsParam(true), true);
  assertEquals(carryBagsParam(false), false);
  assertEquals(carryBagsParam(undefined), null);
  assertEquals(carryBagsParam("false"), null);
  assertEquals(carryBagsParam(0), null);
});
