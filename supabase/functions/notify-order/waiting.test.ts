import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";

import { waitingMessages } from "./waiting.ts";

Deno.test("the store's manager is asked to accept; the customer hears nothing yet", () => {
  const m = waitingMessages("store", "RC01-0042", "ten_min");
  assertStringIncludes(m.staff!.body, "#RC01-0042");
  assertStringIncludes(m.staff!.body, "accepted");
  assertEquals(m.customer, null);
});

Deno.test("with the admins, the customer is told the store is taking longer", () => {
  const m = waitingMessages("admins", "7", "ten_min");
  assertStringIncludes(m.staff!.body, "control room");
  assertStringIncludes(m.customer!.body, "taking longer to confirm");
  assertStringIncludes(m.customer!.body, "We're on it");
});

Deno.test("the cancel offer goes to the customer only, with the full refund", () => {
  const m = waitingMessages("cancel", "7", "ten_min");
  assertEquals(m.staff, null);
  assertStringIncludes(m.customer!.body, "full refund");
});

Deno.test("B2B orders wait to be confirmed by the shop", () => {
  assert(waitingMessages("store", "9", "b2b").staff!.body.includes("confirmed"));
});
