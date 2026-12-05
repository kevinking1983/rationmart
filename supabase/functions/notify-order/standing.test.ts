// b2border build (0151). Run: deno test --allow-env notify-order/
import { assertEquals } from "jsr:@std/assert@1";

import { b2bPackMessage, clockWords, rupees, standingBillMessage, standingEveningMessage, standingSwitchMessage, windowWords } from "./messages.ts";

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

Deno.test("the evening message is the business's own order: an estimate, shop, items, time, cut-off", () => {
  const m = standingEveningMessage({ day_name: "Monday", amount: 1842000, store_name: "Sri Balaji Wholesale", items: 8, window_from: "06:30", window_to: "08:00", cutoff: "21:00", payment: "cod" });
  // standing build (0173): an estimate; the bill is made at the prices when it leaves the shop.
  assertEquals(m.title, "Monday's order: about ₹18,420");
  assertEquals(m.body, "Sri Balaji Wholesale · 8 items · 6:30 to 8 am. Estimate at today's prices; the bill uses the prices when it leaves the shop. Change or skip by 9 pm.");
  const p = standingEveningMessage({ day_name: "Thursday", amount: 195000, store_name: "Shop", items: 1, window_from: "07:00", window_to: "08:30", cutoff: "21:00", payment: "prepaid" });
  assertEquals(p.body, "Shop · 1 item · 7 to 8:30 am. Estimate at today's prices; the bill uses the prices when it leaves the shop. Change or skip by 9 pm. Pay online when the bill is made, or at the door.");
  for (const x of [m, p]) assertEquals(/!|hurry|running low|you usually|we noticed|order again/i.test(`${x.title} ${x.body}`), false);
});

Deno.test("standing build (0173): a prepaid order's bill as it leaves, with no word about the estimate", () => {
  const m = standingBillMessage({ order_number: "RT1", amount: 1905000, pay_online: true });
  assertEquals(m.title, "Your bill: ₹19,050");
  assertEquals(m.body, "Order #RT1 is on its way. Pay online in the app now, or at the door (cash or UPI).");
  assertEquals(standingBillMessage({ order_number: "RT1", amount: 1905000, pay_online: false }).body, "Order #RT1 is on its way. Pay at the door (cash or UPI).");
  assertEquals(/estimate|more than|above|higher|!/i.test(`${m.title} ${m.body}`), false);
});

Deno.test("standing build (0173): standing orders paused, and back on with the next day", () => {
  const off = standingSwitchMessage(false);
  assertEquals(off.title, "Standing orders are paused");
  assertEquals(off.body, "RationMart has paused standing orders for now. Nothing new goes to the shop; an order already sent still comes. We'll message you when they restart.");
  assertEquals(standingSwitchMessage(true, "Monday ").body, "Your standing orders run again. The next one comes on Monday; the evening before, we send its amount.");
  assertEquals(standingSwitchMessage(true, null).body, "Your standing orders run again. The evening before each one, we send its amount.");
  assertEquals(standingSwitchMessage(true).title, "Standing orders are back");
});

Deno.test("the shop hears how an order from stock is paid", () => {
  assertEquals(b2bPackMessage("R-1", "upi").body, "Order #R-1 is paid. Please pack it.");
  assertEquals(b2bPackMessage("R-1", "cod").body, "Order #R-1 will be paid at the door (cash or UPI). Please pack it.");
});
