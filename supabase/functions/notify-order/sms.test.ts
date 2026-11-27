import { assertEquals } from "jsr:@std/assert@1.0.14";

import { fillSms, smsMobile, smsNotReady, smsRequest } from "../_shared/sms.ts";
import { orderSmsKind, smsValues } from "./sms.ts";

const BODY = "RationMart: the refund of Rs {#var#} for your order {#var#} is done. Wallet refunds are there now.";

Deno.test("the SMS text is the DLT text with the values in order", () => {
  assertEquals(fillSms(BODY, ["120.50", "RT26482910365571"]), "RationMart: the refund of Rs 120.50 for your order RT26482910365571 is done. Wallet refunds are there now.");
  assertEquals(fillSms("Your RationMart order {#var#} is out for delivery.", ["RT26482910365571"]), "Your RationMart order RT26482910365571 is out for delivery.");
  assertEquals(fillSms(BODY, ["120"]), null, "too few values");
  assertEquals(fillSms(BODY, ["120", ""]), null, "an empty value");
  assertEquals(fillSms(BODY, ["120", "x".repeat(31)]), null, "DLT takes at most 30 characters a value");
});

Deno.test("not sent without its DLT template ID, the sender ID or the key", () => {
  const m = { kind: "delivered" as const, body: "Your RationMart order {#var#} has been delivered.", dlt_template_id: null };
  assertEquals(smsNotReady(m, { authKey: "k", senderId: "RTNMRT" })?.startsWith("no DLT template ID"), true);
  assertEquals(smsNotReady({ ...m, dlt_template_id: "1107170000000000001" }, { authKey: "k", senderId: null })?.startsWith("no sender ID"), true);
  assertEquals(smsNotReady({ ...m, dlt_template_id: "1107170000000000001" }, { authKey: "", senderId: "RTNMRT" }), "MSG91_AUTH_KEY is not set");
  assertEquals(smsNotReady({ ...m, dlt_template_id: "1107170000000000001" }, { authKey: "k", senderId: "RTNMRT" }), null);
  assertEquals(smsNotReady(null, { authKey: "k", senderId: "RTNMRT" }), "no such message");
});

Deno.test("Indian mobiles only, and the request carries the text, the template ID and the sender", () => {
  assertEquals(smsMobile("+91 98765 43210"), "919876543210");
  assertEquals(smsMobile("9876543210"), "919876543210");
  assertEquals(smsMobile("+447700900123"), null);
  const { url } = smsRequest({ authKey: "k", senderId: "RTNMRT" }, "919876543210", "Your RationMart order RT26482910365571 has been delivered.", "1107170000000000001");
  const q = new URL(url).searchParams;
  assertEquals([q.get("mobiles"), q.get("sender"), q.get("DLT_TE_ID"), q.get("route"), q.get("message")],
    ["919876543210", "RTNMRT", "1107170000000000001", "4", "Your RationMart order RT26482910365571 has been delivered."]);
});

Deno.test("which order changes send an SMS", () => {
  assertEquals(orderSmsKind("INSERT", "placed", null), "order_placed");
  assertEquals(orderSmsKind("INSERT", "pending_payment", null), null, "online orders wait for their payment");
  assertEquals(orderSmsKind("UPDATE", "placed", "pending_payment"), "order_placed");
  assertEquals(orderSmsKind("UPDATE", "out_for_delivery", "picked_up"), "out_for_delivery");
  assertEquals(orderSmsKind("UPDATE", "delivered", "out_for_delivery"), "delivered");
  assertEquals(orderSmsKind("UPDATE", "delivered", "delivered"), null, "a rider change only");
  assertEquals(orderSmsKind("UPDATE", "packing", "accepted"), null);
  assertEquals(smsValues("delivered", "RT26482910365571"), ["RT26482910365571"]);
  assertEquals(smsValues("refund_done", "", ["120", "RT26482910365571"]), ["120", "RT26482910365571"]);
  assertEquals(smsValues("refund_done", "", ["120"]), null);
});
