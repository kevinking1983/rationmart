// morning build (0144). Run: deno test --allow-env notify-order/
import { assertEquals } from "jsr:@std/assert@1";

import { morningEndsMessage, morningOrderMessage } from "./messages.ts";

Deno.test("a morning order is quiet until the bag is at the door", () => {
  for (const s of ["accepted", "picked_up", "out_for_delivery", "cancelled"]) assertEquals(morningOrderMessage(s), null);
  assertEquals(morningOrderMessage("delivered")?.title, "Left at your door");
});

Deno.test("the message before the last delivery names the day, and nothing more", () => {
  const m = morningEndsMessage("Friday   ");
  assertEquals(m.body, "Your morning deliveries end on Friday. Book the next ones anytime.");
  assertEquals(/!|hurry|last chance|don't miss/i.test(m.body), false);
});
