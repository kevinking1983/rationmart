import { assertEquals } from "jsr:@std/assert@1";

import { isServiceCall } from "./service.ts";

Deno.test("the service key is accepted only when the server has one", () => {
  assertEquals(isServiceCall("Bearer svc", "svc"), true);
  assertEquals(isServiceCall("Bearer other", "svc"), false);
  assertEquals(isServiceCall(null, "svc"), false);
  // The key missing on the server: nothing passes, "Bearer undefined" and "Bearer " included.
  assertEquals(isServiceCall("Bearer undefined", undefined), false);
  assertEquals(isServiceCall("Bearer ", ""), false);
  assertEquals(isServiceCall("Bearer undefined", ""), false);
});
