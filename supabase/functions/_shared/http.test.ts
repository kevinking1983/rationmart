import { assertEquals } from "jsr:@std/assert@1";

import { errorResponse } from "./http.ts";

Deno.test("a database refusal reaches the app as its code: cash on delivery off for dues (0073)", async () => {
  const res = errorResponse(new Error("COD_BLOCKED_DUES"));
  assertEquals(res.status, 400);
  assertEquals(await res.json(), { error: "COD_BLOCKED_DUES", message: "COD_BLOCKED_DUES" });
});
