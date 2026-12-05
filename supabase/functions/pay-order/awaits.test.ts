// standing build (0173). Run: deno test --allow-env pay-order/
import { assertEquals } from "jsr:@std/assert@1";

import { awaitsOnlinePayment } from "./awaits.ts";

Deno.test("an order waiting for its payment can be paid online", () => {
  assertEquals(awaitsOnlinePayment({ status: "pending_payment" }), true);
  assertEquals(awaitsOnlinePayment({ status: "placed" }), false);
});

Deno.test("a standing order's bill, made as it left, can be paid online while it is on its way", () => {
  assertEquals(awaitsOnlinePayment({ status: "picked_up", standing_billed_at: "2026-12-07T01:30:00Z" }), true);
  assertEquals(awaitsOnlinePayment({ status: "out_for_delivery", standing_billed_at: "2026-12-07T01:30:00Z" }), true);
  // Not before the bill, and not once delivered (it was paid at the door).
  assertEquals(awaitsOnlinePayment({ status: "picked_up", standing_billed_at: null }), false);
  assertEquals(awaitsOnlinePayment({ status: "packing", standing_billed_at: "2026-12-07T01:30:00Z" }), false);
  assertEquals(awaitsOnlinePayment({ status: "delivered", standing_billed_at: "2026-12-07T01:30:00Z" }), false);
});
