// b2border build (0151). Run: deno test --allow-env notify-order/
import { assertEquals } from "jsr:@std/assert@1";

import { b2bPackMessage, clockWords, rupees, standingEveningMessage, windowWords } from "./messages.ts";

Deno.test("times in the business's words", () => {
  assertEquals(clockWords("06:30"), "6:30 am");
  assertEquals(clockWords("21:00"), "9 pm");
  assertEquals(clockWords("12:00"), "12 pm");
  assertEquals(clockWords("00:15"), "12:15 am");
  assertEquals(windowWords("06:30", "08:00"), "6:30 to 8 am");
  assertEquals(windowWords("11:00", "13:00"), "11 am to 1 pm");
  assertEquals(rupees(1842000), "₹18,420");
  assertEquals(rupees(1842050), "₹18,420.50");
});

Deno.test("the evening message is the business's own order: amount, shop, items, time, cut-off", () => {
  const m = standingEveningMessage({ day_name: "Monday", amount: 1842000, store_name: "Sri Balaji Wholesale", items: 8, window_from: "06:30", window_to: "08:00", cutoff: "21:00", payment: "cod" });
  assertEquals(m.title, "Monday's order: ₹18,420");
  assertEquals(m.body, "Sri Balaji Wholesale · 8 items · 6:30 to 8 am. Change or skip by 9 pm.");
  const p = standingEveningMessage({ day_name: "Thursday", amount: 195000, store_name: "Shop", items: 1, window_from: "07:00", window_to: "08:30", cutoff: "21:00", payment: "prepaid" });
  assertEquals(p.body, "Shop · 1 item · 7 to 8:30 am. Change or skip by 9 pm. Pay online in the app before it comes, or at the door.");
  for (const x of [m, p]) assertEquals(/!|hurry|running low|you usually|we noticed|order again/i.test(`${x.title} ${x.body}`), false);
});

Deno.test("the shop hears how an order from stock is paid", () => {
  assertEquals(b2bPackMessage("R-1", "upi").body, "Order #R-1 is paid. Please pack it.");
  assertEquals(b2bPackMessage("R-1", "cod").body, "Order #R-1 will be paid at the door (cash or UPI). Please pack it.");
});
