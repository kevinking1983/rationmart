import { assertEquals } from "jsr:@std/assert@1.0.14";

import { followsOrderUpdatesKind, keepAndSend, messageArgs, messageData, type MessageResult, messageResult, messageSends, NO_PHONE, sendMessages, smsState, SWITCHED_OFF } from "./inbox.ts";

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

// recall build (0195, point 221): a recall's safety notice goes as a notification and an SMS; both results are reported.
Deno.test("a database message with an SMS: sent alongside the push, its result reported; a bad SMS entry is dropped", async () => {
  const sends = [
    { id: "r1", user_id: "u1", kind: "recall", title: "Safety notice", body: "Please do not use it.", order_id: "o1", sms: { kind: "recall", values: ["Toor Dal 1 kg", "RT26000001"] } },
    { id: "r2", user_id: "u2", kind: "recall", title: "Safety notice", body: "Please do not use it.", sms: { kind: "recall", values: ["Toor Dal 1 kg", "RT26000002"] } },
    { id: "r3", user_id: "u3", kind: "recall", title: "Safety notice", body: "Please do not use it.", sms: { kind: "Not A Kind", values: [1] } },
  ];
  assertEquals(messageSends(sends).map((s) => !!s.sms), [true, true, false]);
  const texts: string[] = [];
  const reported: MessageResult[] = [];
  const out = await sendMessages(
    sends,
    (s) => (s.user_id === "u2" ? Promise.reject(new Error("Expo is down")) : Promise.resolve({ devices: 1 })),
    (r) => (reported.push(r), Promise.resolve()),
    () => {},
    (s) => (texts.push(`${s.sms.kind}:${s.sms.values.join("|")}`), Promise.resolve(s.user_id === "u1" ? "sent" : "failed: 500")),
  );
  assertEquals(texts, ["recall:Toor Dal 1 kg|RT26000001", "recall:Toor Dal 1 kg|RT26000002"]);
  assertEquals(out, [
    { id: "r1", devices: 1, sms: "sent" },
    { id: "r2", devices: 0, error: "Expo is down", sms: "failed" },
    { id: "r3", devices: 1 },
  ]);
  assertEquals(reported.length, 3);
  // Without an SMS sender (older callers) the push goes as before.
  assertEquals(await sendMessages(sends.slice(0, 1), () => Promise.resolve({ devices: 2 }), () => Promise.resolve()), [{ id: "r1", devices: 2 }]);
});

// rv-msgs (0200): the 2-day window is an order update. A customer who switched order updates off still has it in
// Messages, but it is not pushed (before, the database's messages were pushed whatever the switch).
Deno.test("an order update from the database follows the Order updates switch; the redelivery offer and a recall do not", async () => {
  assertEquals(["delivery_window", "order", "redelivery", "recall", "statement", undefined].map((k) => followsOrderUpdatesKind(k)), [true, true, false, false, false, false]);
  const sends = [
    { id: "w1", user_id: "off", kind: "delivery_window", title: "Your delivery time", body: "Your RationMart order comes tomorrow between 8 am and 9 am.", order_id: "o1" },
    { id: "w2", user_id: "on", kind: "delivery_window", title: "Your delivery time", body: "Your RationMart order comes tomorrow between 8 am and 9 am.", order_id: "o2" },
    { id: "d1", user_id: "off", kind: "redelivery", title: "We couldn't reach you", body: "Choose another slot.", order_id: "o3" },
    { id: "r1", user_id: "off", kind: "recall", title: "Safety notice", body: "Please do not use it.", order_id: "o4" },
  ];
  const pushed: string[] = [];
  const out = await sendMessages(
    sends,
    (s) => (pushed.push(s.id), Promise.resolve({ devices: 1 })),
    () => Promise.resolve(),
    () => {},
    undefined,
    (userId) => Promise.resolve(userId !== "off"),
  );
  assertEquals(pushed, ["w2", "d1", "r1"]);
  assertEquals(out, [{ id: "w1", devices: 0, error: SWITCHED_OFF }, { id: "w2", devices: 1 }, { id: "d1", devices: 1 }, { id: "r1", devices: 1 }]);
  // The switch unreadable: pushed, as notify-order's own order updates are.
  assertEquals(await sendMessages(sends.slice(0, 1), () => Promise.resolve({ devices: 1 }), () => Promise.resolve(), () => {}, undefined, () => Promise.reject(new Error("db down"))), [{ id: "w1", devices: 1 }]);
});
