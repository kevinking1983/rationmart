// Run: deno test --allow-env notify-order/
import { assertEquals } from "jsr:@std/assert@1";

import { MESSAGES, newOrderMessage, orderMessage } from "./messages.ts";

Deno.test("ready and refunded are told to the customer", () => {
  assertEquals(orderMessage("ready", "RT26482910100001")?.title, "Packed and ready");
  assertEquals(orderMessage("ready", "RT26482910100001")?.body, "Order #RT26482910100001 is packed and waiting for its delivery partner.");
  const refunded = orderMessage("refunded", "RT26482910100002");
  assertEquals(refunded?.title, "Order refunded");
  assertEquals(refunded?.body.startsWith("Order #RT26482910100002 has been refunded."), true);
  assertEquals(refunded?.body.includes("5 to 7 working days"), true);
});

Deno.test("statuses with no message stay quiet", () => {
  assertEquals(orderMessage("awaiting_confirmation", "X"), null);
  assertEquals(orderMessage("something_new", "X"), null);
  // Every message names the order.
  for (const [status, m] of Object.entries(MESSAGES)) assertEquals(m.body.includes("#{n}"), true, status);
});

Deno.test("a new order: cash and wallet orders are confirmed at once", () => {
  assertEquals(newOrderMessage({ status: "placed", order_number: "RT26000000000001" })?.title, "Order confirmed");
  assertEquals(newOrderMessage({ status: "placed", order_number: "RT26000000000001" })?.body, "The store has your order #RT26000000000001. We will update you as it moves.");
  assertEquals(newOrderMessage({ status: "awaiting_customer", order_number: "RT26000000000002" })?.title, "Please review your order");
  // Online orders are confirmed when the payment arrives (an update); B2B waits for the shop.
  assertEquals(newOrderMessage({ status: "pending_payment", order_number: "RT26000000000003" }), null);
  assertEquals(newOrderMessage({ status: "awaiting_confirmation", order_number: "RT26000000000004" }), null);
});
