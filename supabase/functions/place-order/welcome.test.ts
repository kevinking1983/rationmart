import { assertEquals } from "jsr:@std/assert@1.0.14";

import { isWelcomeRefusal, noteWelcomeRefusal } from "./welcome.ts";

Deno.test("welcome offer per home: only place_order's WELCOME_USED_AT_HOME is a refusal", () => {
  assertEquals(isWelcomeRefusal("WELCOME_USED_AT_HOME"), true);
  assertEquals(isWelcomeRefusal("WELCOME_USED_AT_HOME: detail"), true);
  assertEquals(isWelcomeRefusal("COUPON_FIRST_ORDER_ONLY"), false);
  assertEquals(isWelcomeRefusal(""), false);
  assertEquals(isWelcomeRefusal(undefined), false);
});

Deno.test("welcome offer per home: the refusal is noted with the account, address and code; a failure is only logged", async () => {
  const calls: [string, Record<string, unknown>][] = [];
  await noteWelcomeRefusal({ rpc: (fn, args) => (calls.push([fn, args]), Promise.resolve({ error: null })) }, "u1", "a1", "WELCOME50");
  assertEquals(calls, [["welcome_refusal_note", { p_user_id: "u1", p_address_id: "a1", p_coupon_code: "WELCOME50" }]]);
  const quiet = console.error;
  console.error = () => {};
  try {
    await noteWelcomeRefusal({ rpc: () => Promise.reject(new Error("down")) }, "u1", "a1", null);
    await noteWelcomeRefusal({ rpc: () => Promise.resolve({ error: { message: "nope" } }) }, "u1", "a1", null);
  } finally {
    console.error = quiet;
  }
});
