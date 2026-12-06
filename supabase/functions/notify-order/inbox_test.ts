import { assertEquals } from "jsr:@std/assert@1.0.14";

import { keepAndSend, messageArgs, messageData, type MessageResult, messageResult, messageSends, NO_PHONE, sendMessages, smsState, SWITCHED_OFF } from "./inbox.ts";

const order = { userId: "u1", kind: "order", title: "On the way", body: "Order #RT1 is out for delivery.", orderId: "o1" };

Deno.test("the SMS's result in the record: sent, skipped while SMS is not ready, else failed; none when no SMS", () => {
  assertEquals(smsState("sent"), "sent");
  assertEquals(smsState("not ready: no DLT template ID yet (Console > Settings > SMS messages)"), "skipped");
  assertEquals(smsState("failed: 500 error"), "failed");
  assertEquals(smsState("bad number"), "failed");
  assertEquals(smsState(null), undefined);
  assertEquals(smsState(""), undefined);
});

Deno.test("message_add's arguments: an order opens the order; a product only when there is no order; never pushed by the database", () => {
  assertEquals(messageArgs(order), { p_user_id: "u1", p_kind: "order", p_title: "On the way", p_body: "Order #RT1 is out for delivery.", p_order_id: "o1", p_product_id: null, p_push: false });
  assertEquals(messageArgs({ ...order, orderId: null, productId: "p1", kind: "product" }).p_product_id, "p1");
  assertEquals(messageArgs({ ...order, productId: "p1" }).p_product_id, null);
});

Deno.test("each message's result: phones reached, why not, switched off, and the SMS", () => {
  assertEquals(messageResult("m1", { devices: 2 }, "sent"), { id: "m1", devices: 2, sms: "sent" });
  assertEquals(messageResult("m1", { devices: 0, error: "DeviceNotRegistered" }, "failed: 401"), { id: "m1", devices: 0, error: "DeviceNotRegistered", sms: "failed" });
  assertEquals(messageResult("m1", { devices: 0, error: NO_PHONE }), { id: "m1", devices: 0, error: NO_PHONE });
  assertEquals(messageResult("m1", null, null), { id: "m1", devices: 0, error: SWITCHED_OFF });
  assertEquals(messageResult("m1", { devices: 0 }).error, "not delivered");
});

Deno.test("a message is kept, pushed with its id (a tap marks it read), and reported once with the SMS", async () => {
  const reported: MessageResult[] = [];
  const pushed: Record<string, string>[] = [];
  const n = await keepAndSend(
    { add: () => Promise.resolve("m9"), report: (r) => (reported.push(r), Promise.resolve()) },
    order,
    (data) => (pushed.push(data), Promise.resolve({ devices: 1 })),
    Promise.resolve("sent"),
  );
  assertEquals(n, 1);
  assertEquals(pushed, [{ message_id: "m9" }]);
  assertEquals(reported, [{ id: "m9", devices: 1, sms: "sent" }]);
});

Deno.test("switched off: kept, not pushed, reported as switched off", async () => {
  const reported: MessageResult[] = [];
  const n = await keepAndSend({ add: () => Promise.resolve("m2"), report: (r) => (reported.push(r), Promise.resolve()) }, order, () => null, "sent");
  assertEquals(n, 0);
  assertEquals(reported, [{ id: "m2", devices: 0, error: SWITCHED_OFF, sms: "sent" }]);
});

Deno.test("keeping or reporting that fails never stops the push", async () => {
  const lines: string[] = [];
  let pushedWith: Record<string, string> | null = null;
  const n = await keepAndSend(
    { add: () => Promise.reject(new Error("database down")), report: () => Promise.reject(new Error("never called")), log: (l) => lines.push(l) },
    order,
    (data) => ((pushedWith = data), Promise.resolve({ devices: 2 })),
  );
  assertEquals(n, 2);
  assertEquals(pushedWith, {});
  assertEquals(lines.length, 1);
  const lines2: string[] = [];
  assertEquals(await keepAndSend({ add: () => Promise.resolve("m3"), report: () => Promise.reject(new Error("timeout")), log: (l) => lines2.push(l) }, order, () => Promise.resolve({ devices: 1 })), 1);
  assertEquals(lines2[0].includes("result not kept"), true);
});

Deno.test("the database's own messages: each pushed and reported, a bad entry skipped, one failure never stops the rest", async () => {
  assertEquals(messageSends([{ id: "a", user_id: "u", title: "T", body: "B" }, { id: "a", user_id: "u", body: "again" }, { id: "b", body: "no user" }, null, "x"]).map((s) => s.id), ["a"]);
  assertEquals(messageData({ id: "m1", user_id: "u", kind: "statement", title: "T", body: "B", order_id: "o1" }), { message_id: "m1", role: "customer", message_kind: "statement", order_id: "o1" });
  const reported: MessageResult[] = [];
  const out = await sendMessages(
    [{ id: "m1", user_id: "u1", title: "T", body: "B" }, { id: "m2", user_id: "u2", title: "T", body: "B" }, { id: "m3", user_id: "u3", title: "T", body: "B" }],
    (s) => s.user_id === "u2" ? Promise.reject(new Error("Expo is down")) : Promise.resolve(s.user_id === "u1" ? { devices: 1 } : { devices: 0, error: NO_PHONE }),
    (r) => (reported.push(r), Promise.resolve()),
  );
  assertEquals(out, [{ id: "m1", devices: 1 }, { id: "m2", devices: 0, error: "Expo is down" }, { id: "m3", devices: 0, error: NO_PHONE }]);
  assertEquals(reported.length, 3);
});
