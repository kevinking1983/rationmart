import { assertEquals } from "jsr:@std/assert@1";

import { onlineAmount, sameAmount } from "./split.ts";

const placed = { order_id: "o1", order_number: "RT26517300100001", total: 50500 };

Deno.test("wallet + UPI: the gateway's order is for the rest after the wallet", () => {
  assertEquals(onlineAmount({ ...placed, status: "pending_payment", wallet_paid: 30000, to_pay: 20500 }, true), 20500);
});

Deno.test("no wallet, or an answer from before the wallet split: the whole total", () => {
  assertEquals(onlineAmount({ ...placed, status: "pending_payment", wallet_paid: 0, to_pay: 50500 }, true), 50500);
  assertEquals(onlineAmount({ ...placed, status: "pending_payment" }, true), 50500);
});

Deno.test("no checkout: the wallet covered everything, cash on delivery, or nothing left to pay", () => {
  // The customer chose UPI, but the wallet paid it all: a wallet order, already placed.
  assertEquals(onlineAmount({ ...placed, status: "placed", payment_method: "ration_wallet", wallet_paid: 50500, to_pay: 0 }, true), null);
  // Wallet + cash on delivery: the rider collects the rest.
  assertEquals(onlineAmount({ ...placed, status: "placed", payment_method: "cod", wallet_paid: 30000, to_pay: 20500 }, false), null);
  assertEquals(onlineAmount({ ...placed, status: "pending_payment", to_pay: 0 }, true), null);
});

Deno.test("an open Cashfree order is reused only for exactly what is due", () => {
  assertEquals(sameAmount(205, 20500), true);
  assertEquals(sameAmount(205.1, 20510), true);
  // Opened for the whole total before the wallet part: not reused for the rest.
  assertEquals(sameAmount(505, 20500), false);
});
