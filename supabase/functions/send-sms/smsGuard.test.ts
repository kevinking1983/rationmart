import { assertEquals } from "jsr:@std/assert@1";

import { guardSms, hookError, indianMobile } from "./smsGuard.ts";

Deno.test("Indian mobile numbers only", () => {
  assertEquals(indianMobile("+91 98765 43210"), "919876543210");
  assertEquals(indianMobile("919876543210"), "919876543210");
  assertEquals(indianMobile("915876543210"), null, "the test sets' 5-series numbers are not real mobiles");
  assertEquals(indianMobile("+447700900123"), null);
  assertEquals(indianMobile(""), null);
});

Deno.test("the guard: other countries refused without asking the database; the number goes only as a hash and its last 4 digits", async () => {
  const asked: Record<string, unknown>[] = [];
  const check = (answer: string) => async (args: Record<string, unknown>) => {
    asked.push(args);
    return answer;
  };
  assertEquals(await guardSms("+447700900123", { check: check("ok") }), "NOT_INDIAN_MOBILE");
  assertEquals(asked.length, 0);
  assertEquals(await guardSms("+919876543210", { check: check("ok") }), "ok");
  assertEquals(asked[0].p_phone_tail, "3210");
  assertEquals("p_all_per_hour" in asked[0], false, "the ceiling is the Console's setting, not the hook's");
  assertEquals(String(asked[0].p_phone_hash).length, 64);
  assertEquals(String(asked[0].p_phone_hash).includes("9876543210"), false);
  assertEquals(await guardSms("919876543210", { check: check("NUMBER_10MIN") }), "NUMBER_10MIN");
  assertEquals(await guardSms("919876543210", { check: check("something odd") }), "ALL_HOUR", "an unknown answer refuses");
});

Deno.test("refusals go back to Auth as hook errors", () => {
  assertEquals(hookError("NUMBER_DAY").error.http_code, 429);
  assertEquals(hookError("NOT_INDIAN_MOBILE").error.http_code, 400);
});
