import { assertEquals } from "jsr:@std/assert@1";

import { cashfreeWebhookSignature } from "../_shared/cashfree.ts";
import { eventIdOf, freshTimestamp, handleCashfreeWebhook, REPLAY_WINDOW_MS, type WebhookStore } from "./handler.ts";

const SECRET = "cf_test_secret";
const ORDER = "2f6c1f6e-6a59-4c86-9a1e-0d0f1b2c3d4e";

/** A fake database: what was recorded, what was called, and a switch to make calls fail. */
const fakeStore = () => {
  const events = new Set<string>();
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const state = { failRpc: false, failRemember: false };
  const store: WebhookStore = {
    seen: (id) => Promise.resolve(events.has(id)),
    remember: (id) => {
      if (state.failRemember) return Promise.reject(new Error("db down"));
      events.add(id);
      return Promise.resolve();
    },
    orderFor: (cf) => Promise.resolve(cf === "RT26517300100001_abc" ? ORDER : null),
    rpc: (fn, args) => {
      calls.push({ fn, args });
      return state.failRpc ? Promise.reject(new Error("confirm failed")) : Promise.resolve();
    },
  };
  return { store, events, calls, state };
};

const paymentSuccess = (paymentId = 5114910001) => JSON.stringify({
  type: "PAYMENT_SUCCESS_WEBHOOK",
  event_time: "2026-11-11T10:00:00+05:30",
  data: {
    order: { order_id: "RT26517300100001_abc", order_amount: 245.5, order_tags: { ration_order_id: ORDER } },
    payment: { cf_payment_id: paymentId, payment_status: "SUCCESS", payment_amount: 245.5, payment_group: "upi" },
  },
});

const signed = async (raw: string, idempotencyKey: string | null = null) => {
  const timestamp = "1762835400000";
  return { raw, timestamp, signature: await cashfreeWebhookSignature(SECRET, timestamp, raw), idempotencyKey };
};

Deno.test("signature: the right one passes; a changed body, timestamp or secret does not", async () => {
  const { store, calls } = fakeStore();
  const req = await signed(paymentSuccess());
  assertEquals((await handleCashfreeWebhook(store, "another_secret", req)).status, 400);
  assertEquals((await handleCashfreeWebhook(store, SECRET, { ...req, raw: req.raw.replace("245.5", "1") })).status, 400);
  assertEquals((await handleCashfreeWebhook(store, SECRET, { ...req, timestamp: "1762835400001" })).status, 400);
  assertEquals((await handleCashfreeWebhook(store, SECRET, { ...req, signature: null })).status, 400);
  assertEquals((await handleCashfreeWebhook(store, "", req)).status, 400, "no secret set: nothing is trusted");
  assertEquals(calls.length, 0);
  assertEquals((await handleCashfreeWebhook(store, SECRET, req)).status, 200);
  assertEquals(calls.length, 1);
});

Deno.test("a payment is recorded with the gateway, in paise, as UPI", async () => {
  const { store, calls } = fakeStore();
  await handleCashfreeWebhook(store, SECRET, await signed(paymentSuccess()));
  assertEquals(calls[0].fn, "confirm_payment");
  assertEquals(calls[0].args.p_order_id, ORDER);
  assertEquals(calls[0].args.p_provider, "cashfree");
  assertEquals(calls[0].args.p_provider_payment_id, "5114910001");
  assertEquals(calls[0].args.p_amount, 24550);
  assertEquals(calls[0].args.p_method, "upi");
});

Deno.test("wallet + UPI (0089): the payment is the online part only, recorded as paid; the database places the order", async () => {
  const { store, calls } = fakeStore();
  // A ₹505 order: ₹300 from the RATION wallet, so the Cashfree order and its payment are ₹205.
  const raw = JSON.stringify({
    type: "PAYMENT_SUCCESS_WEBHOOK",
    data: {
      order: { order_id: "RT26517300100001_abc", order_amount: 205, order_tags: { ration_order_id: ORDER } },
      payment: { cf_payment_id: 5114910002, payment_status: "SUCCESS", payment_amount: 205, payment_group: "credit_card" },
    },
  });
  assertEquals((await handleCashfreeWebhook(store, SECRET, await signed(raw))).status, 200);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].fn, "confirm_payment");
  assertEquals(calls[0].args.p_amount, 20500);
  assertEquals(calls[0].args.p_method, "card");
});

Deno.test("wallet + UPI: a failed online part changes nothing here; the wallet part comes back when the order closes", async () => {
  const { store, calls } = fakeStore();
  const raw = JSON.stringify({
    type: "PAYMENT_FAILED_WEBHOOK",
    data: { order: { order_id: "RT26517300100001_abc", order_amount: 205 }, payment: { cf_payment_id: 5114910003, payment_status: "FAILED", payment_amount: 205 } },
  });
  assertEquals((await handleCashfreeWebhook(store, SECRET, await signed(raw))).status, 200);
  assertEquals(calls.length, 0);
});

Deno.test("the same event twice is handled once", async () => {
  const { store, calls } = fakeStore();
  const req = await signed(paymentSuccess(), "idem-1");
  assertEquals((await handleCashfreeWebhook(store, SECRET, req)).body, { ok: true });
  assertEquals((await handleCashfreeWebhook(store, SECRET, req)).body, { ok: true, duplicate: true });
  assertEquals(calls.length, 1);
});

Deno.test("an event that fails is not recorded, answers 500 and is handled when Cashfree sends it again", async () => {
  const { store, calls, events, state } = fakeStore();
  const req = await signed(paymentSuccess());
  state.failRpc = true;
  assertEquals((await handleCashfreeWebhook(store, SECRET, req)).status, 500);
  assertEquals(events.size, 0);
  state.failRpc = false;
  assertEquals((await handleCashfreeWebhook(store, SECRET, req)).status, 200);
  assertEquals(calls.length, 2);
  assertEquals(events.size, 1);
});

Deno.test("when the event cannot be recorded after handling, Cashfree retries (handling again is harmless)", async () => {
  const { store, state } = fakeStore();
  state.failRemember = true;
  assertEquals((await handleCashfreeWebhook(store, SECRET, await signed(paymentSuccess()))).status, 500);
});

Deno.test("failed and dropped payments change nothing: the same Cashfree order can still be paid", async () => {
  const { store, calls, events } = fakeStore();
  const raw = JSON.stringify({ type: "PAYMENT_FAILED_WEBHOOK", data: { order: { order_id: "RT26517300100001_abc" }, payment: { cf_payment_id: 9, payment_status: "FAILED" } } });
  assertEquals((await handleCashfreeWebhook(store, SECRET, await signed(raw))).status, 200);
  assertEquals(calls.length, 0);
  assertEquals(events.has("PAYMENT_FAILED_WEBHOOK:9:FAILED"), true);
});

Deno.test("an order found by its Cashfree id when the tags are missing", async () => {
  const { store, calls } = fakeStore();
  const raw = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: "RT26517300100001_abc" }, payment: { cf_payment_id: 7, payment_status: "SUCCESS", payment_amount: 10 } } });
  await handleCashfreeWebhook(store, SECRET, await signed(raw));
  assertEquals(calls[0].args.p_order_id, ORDER);
  assertEquals(calls[0].args.p_amount, 1000);
});

Deno.test("refunds: done or cancelled are recorded against our refund id; pending waits", async () => {
  const { store, calls } = fakeStore();
  const refund = (status: string) =>
    JSON.stringify({ type: "REFUND_STATUS_WEBHOOK", data: { refund: { cf_refund_id: 77, refund_id: ORDER, order_id: "RT26517300100001_abc", refund_status: status, refund_amount: 80 } } });
  await handleCashfreeWebhook(store, SECRET, await signed(refund("PENDING")));
  assertEquals(calls.length, 0);
  await handleCashfreeWebhook(store, SECRET, await signed(refund("SUCCESS")));
  assertEquals(calls[0], { fn: "record_refund_event", args: { p_provider_refund_id: "77", p_refund_id: ORDER, p_processed: true, p_error: null } });
  await handleCashfreeWebhook(store, SECRET, await signed(refund("CANCELLED")));
  assertEquals(calls[1].args.p_processed, false);
});

Deno.test("event ids: Cashfree's idempotency key, else the event's own identity", () => {
  assertEquals(eventIdOf({ type: "X" }, "key-1"), "key-1");
  assertEquals(eventIdOf({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { payment: { cf_payment_id: 5, payment_status: "SUCCESS" } } }, null), "PAYMENT_SUCCESS_WEBHOOK:5:SUCCESS");
});

Deno.test("dues (0073): a payment for dues is recorded against the dues, never as an order's", async () => {
  const { store, calls } = fakeStore();
  const dues = "7d1c2b3a-0000-4000-8000-000000000001";
  const tagged = JSON.stringify({
    type: "PAYMENT_SUCCESS_WEBHOOK",
    data: { order: { order_id: "DUES-7d1c2b3a0000_abc", order_tags: { ration_dues_id: dues } }, payment: { cf_payment_id: 31, payment_status: "SUCCESS", payment_amount: 123.45 } },
  });
  await handleCashfreeWebhook(store, SECRET, await signed(tagged));
  assertEquals(calls[0], { fn: "confirm_dues_payment", args: { p_provider_order_id: "DUES-7d1c2b3a0000_abc", p_provider_payment_id: "31", p_amount: 12345, p_raw: { cf_payment_id: 31, payment_status: "SUCCESS", payment_amount: 123.45 } } });
  // Without tags, the Cashfree order id says it is dues.
  const untagged = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: "DUES-7d1c2b3a0000_def" }, payment: { cf_payment_id: 32, payment_status: "SUCCESS", payment_amount: 1 } } });
  await handleCashfreeWebhook(store, SECRET, await signed(untagged));
  assertEquals(calls[1].fn, "confirm_dues_payment");
  assertEquals(calls.some((c) => c.fn === "confirm_payment"), false);
});

// The demo store (0116): events signed with Cashfree's test keys count only for its orders.
const TEST_SECRET = "cf_sandbox_secret";
const signedWith = async (secret: string, raw: string) => {
  const timestamp = "1762835400000";
  return { raw, timestamp, signature: await cashfreeWebhookSignature(secret, timestamp, raw), idempotencyKey: null };
};

Deno.test("test-mode events: recorded for a demo store order, ignored for a real one, never for dues", async () => {
  const demo = fakeStore();
  demo.store.isTestOrder = (id) => Promise.resolve(id === ORDER);
  const ok = await handleCashfreeWebhook(demo.store, SECRET, await signedWith(TEST_SECRET, paymentSuccess()), TEST_SECRET);
  assertEquals(ok.status, 200);
  assertEquals(demo.calls.map((c) => c.fn), ["confirm_payment"]);
  assertEquals([...demo.events][0].startsWith("test:"), true, "remembered apart from live events");

  const real = fakeStore();
  real.store.isTestOrder = () => Promise.resolve(false);
  assertEquals((await handleCashfreeWebhook(real.store, SECRET, await signedWith(TEST_SECRET, paymentSuccess()), TEST_SECRET)).status, 200);
  assertEquals(real.calls.length, 0, "a test-signed payment never pays a real order");

  const noCheck = fakeStore();
  assertEquals((await handleCashfreeWebhook(noCheck.store, SECRET, await signedWith(TEST_SECRET, paymentSuccess()), TEST_SECRET)).status, 200);
  assertEquals(noCheck.calls.length, 0, "without the check nothing counts");

  const dues = fakeStore();
  dues.store.isTestOrder = () => Promise.resolve(true);
  const duesEvent = JSON.stringify({
    type: "PAYMENT_SUCCESS_WEBHOOK",
    data: { order: { order_id: "DUES1_abc", order_tags: { ration_dues_id: ORDER } }, payment: { cf_payment_id: 1, payment_status: "SUCCESS", payment_amount: 10 } },
  });
  await handleCashfreeWebhook(dues.store, SECRET, await signedWith(TEST_SECRET, duesEvent), TEST_SECRET);
  assertEquals(dues.calls.length, 0);

  // Without a test secret, a test-signed event is just a bad signature.
  assertEquals((await handleCashfreeWebhook(fakeStore().store, SECRET, await signedWith(TEST_SECRET, paymentSuccess()))).status, 400);
});

Deno.test("test-mode refunds count only for a demo store order's refund", async () => {
  const refundEvent = JSON.stringify({
    type: "REFUND_STATUS_WEBHOOK",
    data: { refund: { cf_refund_id: 77, refund_id: ORDER, order_id: "RT100001_abc", refund_status: "SUCCESS", refund_amount: 10 } },
  });
  const real = fakeStore();
  real.store.isTestRefund = () => Promise.resolve(false);
  await handleCashfreeWebhook(real.store, SECRET, await signedWith(TEST_SECRET, refundEvent), TEST_SECRET);
  assertEquals(real.calls.length, 0);
  const demo = fakeStore();
  demo.store.isTestRefund = (id, cf) => Promise.resolve(id === ORDER && cf === "77");
  await handleCashfreeWebhook(demo.store, SECRET, await signedWith(TEST_SECRET, refundEvent), TEST_SECRET);
  assertEquals(demo.calls.map((c) => c.fn), ["record_refund_event"]);
});

// morning build (0144): a morning-deliveries payment is recorded against its booking payment.
Deno.test("morning deliveries (0144): recorded against the booking's payment, never as an order's; test-signed ignored", async () => {
  const { store, calls } = fakeStore();
  const pay = "5a1c2b3a-0000-4000-8000-000000000001";
  const tagged = JSON.stringify({
    type: "PAYMENT_SUCCESS_WEBHOOK",
    data: { order: { order_id: "MORN-5a1c2b3a0000_abc", order_tags: { ration_morning_payment_id: pay } }, payment: { cf_payment_id: 41, payment_status: "SUCCESS", payment_amount: 1008, payment_group: "upi" } },
  });
  await handleCashfreeWebhook(store, SECRET, await signed(tagged));
  assertEquals(calls[0], {
    fn: "confirm_morning_payment",
    args: { p_provider_order_id: "MORN-5a1c2b3a0000_abc", p_provider_payment_id: "41", p_amount: 100800, p_method: "upi", p_raw: { cf_payment_id: 41, payment_status: "SUCCESS", payment_amount: 1008, payment_group: "upi" } },
  });
  const untagged = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: "MORN-5a1c2b3a0000_def" }, payment: { cf_payment_id: 42, payment_status: "SUCCESS", payment_amount: 50 } } });
  await handleCashfreeWebhook(store, SECRET, await signed(untagged));
  assertEquals(calls[1].fn, "confirm_morning_payment");
  assertEquals(calls.some((c) => c.fn === "confirm_payment" || c.fn === "confirm_dues_payment"), false);
  const test = fakeStore();
  test.store.isTestOrder = () => Promise.resolve(true);
  await handleCashfreeWebhook(test.store, SECRET, await signedWith(TEST_SECRET, tagged), TEST_SECRET);
  assertEquals(test.calls.length, 0);
});

// ---------------------------------------------------------------------------------------------
// build pay (0160)
// ---------------------------------------------------------------------------------------------
const lostPayment = (tags: Record<string, string> | null) => JSON.stringify({
  type: "PAYMENT_SUCCESS_WEBHOOK",
  data: {
    order: { order_id: "RT26517399900001_zzz", order_amount: 980, order_tags: tags },
    payment: { cf_payment_id: 5114919999, payment_status: "SUCCESS", payment_amount: 980, payment_group: "upi" },
  },
});

Deno.test("R61: a payment for a Cashfree order no order here has is held for a person, then the event is handled", async () => {
  const { store, calls, events } = fakeStore();
  const answer = await handleCashfreeWebhook(store, SECRET, await signed(lostPayment(null)));
  assertEquals(answer.status, 200);
  assertEquals(calls, [{ fn: "record_unmatched_payment", args: { p_provider: "cashfree", p_provider_order_id: "RT26517399900001_zzz", p_provider_payment_id: "5114919999", p_amount: 98000, p_ref: null } }]);
  assertEquals(events.size, 1);
});

Deno.test("R61: a tag naming an order that is not here (lost in a restore) is held too, with the order number", async () => {
  const { store, calls } = fakeStore();
  const missing = "9f6c1f6e-6a59-4c86-9a1e-0d0f1b2c3d4e";
  store.rpc = (fn, args) => {
    calls.push({ fn, args });
    return fn === "confirm_payment" ? Promise.reject(new Error("ORDER_NOT_FOUND")) : Promise.resolve();
  };
  const answer = await handleCashfreeWebhook(store, SECRET, await signed(lostPayment({ ration_order_id: missing, order_number: "RM-2612-0042" })));
  assertEquals(answer.status, 200);
  assertEquals(calls.map((c) => c.fn), ["confirm_payment", "record_unmatched_payment"]);
  assertEquals(calls[1].args.p_ref, "RM-2612-0042");
});

Deno.test("R61: test-signed money for no order records nothing", async () => {
  const { store, calls } = fakeStore();
  const raw = lostPayment(null);
  const timestamp = "1762835400000";
  const answer = await handleCashfreeWebhook(store, SECRET, { raw, timestamp, signature: await cashfreeWebhookSignature("cf_test_keys", timestamp, raw), idempotencyKey: null }, "cf_test_keys");
  assertEquals(answer.status, 200);
  assertEquals(calls.length, 0);
});

Deno.test("replay window: a signed delivery older than ten minutes is refused; a fresh one passes", async () => {
  const now = 1762835400000;
  assertEquals(freshTimestamp(String(now), now), true);
  assertEquals(freshTimestamp(String(now - REPLAY_WINDOW_MS + 1000), now), true);
  assertEquals(freshTimestamp(String(now - REPLAY_WINDOW_MS - 1000), now), false);
  assertEquals(freshTimestamp(String(now + 10 * 60 * 1000), now), false, "far ahead");
  assertEquals(freshTimestamp(String(now / 1000), now), true, "seconds are read as seconds");
  assertEquals(freshTimestamp("soon", now), false);
  const { store, calls } = fakeStore();
  const req = await signed(paymentSuccess());
  assertEquals((await handleCashfreeWebhook(store, SECRET, { ...req, receivedAt: now + 60 * 60 * 1000 })).status, 400);
  assertEquals(calls.length, 0);
  assertEquals((await handleCashfreeWebhook(store, SECRET, { ...req, receivedAt: now + 60 * 1000 })).status, 200);
  assertEquals(calls.length, 1);
});

Deno.test("a delivery sent again with another idempotency key is caught by the event's own identity", async () => {
  const { store, calls } = fakeStore();
  assertEquals((await handleCashfreeWebhook(store, SECRET, await signed(paymentSuccess(), "key-1"))).status, 200);
  const again = await handleCashfreeWebhook(store, SECRET, await signed(paymentSuccess(), "key-2"));
  assertEquals(again.body.duplicate, true);
  assertEquals(calls.length, 1);
});
