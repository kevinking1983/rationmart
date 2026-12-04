import { assertEquals } from "jsr:@std/assert@1";

import { aiRecordKey, isServiceCall } from "./serviceKey.ts";

Deno.test("the service key: a missing or unset key never matches", () => {
  assertEquals(isServiceCall("Bearer svc", "svc"), true);
  assertEquals(isServiceCall("Bearer other", "svc"), false);
  assertEquals(isServiceCall("Bearer undefined", undefined), false);
  assertEquals(isServiceCall("Bearer undefined", "undefined"), false);
  assertEquals(isServiceCall("Bearer ", ""), false);
  assertEquals(isServiceCall(null, ""), false);
  assertEquals(isServiceCall(null, "svc"), false);
});

Deno.test("the AI functions' key is the one the database works out (fix-pay.sql)", async () => {
  // encode(sha256(convert_to('pay-test-service-key:ai-record', 'UTF8')), 'hex') in Postgres.
  assertEquals(await aiRecordKey("pay-test-service-key"), "9c5dd3bb0a62bbbebdae545aaa0dd538668e0f4a1d8b2b1debb8ece541f9a67f");
  assertEquals(await aiRecordKey(""), "");
  assertEquals(await aiRecordKey(undefined), "");
});
