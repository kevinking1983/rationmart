// discover build (0118). Run: deno test --allow-env notify-order/
import { assertEquals } from "jsr:@std/assert@1";

import { followsOrderUpdates, orderUpdatesOn, productAddedMessage } from "./messages.ts";

Deno.test("order updates are on unless the customer switched them off", () => {
  assertEquals(orderUpdatesOn(null), true);
  assertEquals(orderUpdatesOn(undefined), true);
  assertEquals(orderUpdatesOn({}), true);
  assertEquals(orderUpdatesOn({ order_updates: null }), true);
  assertEquals(orderUpdatesOn({ order_updates: true }), true);
  assertEquals(orderUpdatesOn({ order_updates: false }), false);
});

Deno.test("it's in: names the product the customer asked for", () => {
  assertEquals(productAddedMessage("Kashmiri Saffron 1 g").title, "It's in: Kashmiri Saffron 1 g");
  assertEquals(productAddedMessage("  ").title, "It's in: the item you asked for");
  assertEquals(productAddedMessage("Ghee").body, "You asked for it, and it's here now. Open RationMart to add it to your cart.");
});

Deno.test("a bill to accept is sent even with order updates off; status updates follow the switch (fixes build)", () => {
  assertEquals(followsOrderUpdates("awaiting_customer"), false);
  for (const s of ["placed", "accepted", "packing", "out_for_delivery", "delivered", "cancelled"]) assertEquals(followsOrderUpdates(s), true);
});
