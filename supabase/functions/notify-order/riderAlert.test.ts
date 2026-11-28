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

// hunt-server (0138): the text fits how the rider came to have the order.
Deno.test("an offer asks to accept; given by the store or an admin says so; the rider's own claim sends nothing", () => {
  const order = { rider_id: "r2", status: "ready", order_number: "RC01-12" };
  const before = { rider_id: null, status: "ready" };
  assertEquals(riderAlert(order, before, "offer")?.body, "Order #RC01-12 is yours. Open RationMart Delivery and accept it now.");
  const given = riderAlert(order, before, "assigned");
  assertEquals(given, { title: "Order assigned to you", body: "Order #RC01-12 was given to you. Open RationMart Delivery to see it.", channelId: "new_orders" });
  assertEquals(given?.body.includes("accept"), false);
  assertEquals(riderAlert(order, before, "own"), null);
  // Ready for pickup is the same whoever assigned it.
  assertEquals(riderAlert({ ...order, rider_id: "r1" }, { rider_id: "r1", status: "packing" }, "own")?.title, "Order ready for pickup");
});
