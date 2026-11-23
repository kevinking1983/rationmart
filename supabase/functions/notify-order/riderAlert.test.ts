import { assertEquals } from "jsr:@std/assert@1";

import { riderAlert } from "./riderAlert.ts";

Deno.test("a new rider gets the loud new-orders alert", () => {
  const a = riderAlert({ rider_id: "r2", status: "packing", order_number: "RC01-12" }, { rider_id: null, status: "packing" });
  assertEquals(a?.channelId, "new_orders");
  assertEquals(a?.title, "New order for you");
});

Deno.test("an order handed to the next rider alerts that rider", () => {
  const a = riderAlert({ rider_id: "r2", status: "ready", order_number: "RC01-12" }, { rider_id: "r1", status: "ready" });
  assertEquals(a?.channelId, "new_orders");
});

Deno.test("ready for pickup stays on the orders channel", () => {
  const a = riderAlert({ rider_id: "r1", status: "ready", order_number: "RC01-12" }, { rider_id: "r1", status: "packing" });
  assertEquals(a, { title: "Order ready for pickup", body: "Order #RC01-12 is packed and waiting at the store.", channelId: "orders" });
});

Deno.test("no rider, or nothing new for the rider: no alert", () => {
  assertEquals(riderAlert({ rider_id: null, status: "ready", order_number: "X" }, { rider_id: "r1", status: "ready" }), null);
  assertEquals(riderAlert({ rider_id: "r1", status: "picked_up", order_number: "X" }, { rider_id: "r1", status: "ready" }), null);
});
