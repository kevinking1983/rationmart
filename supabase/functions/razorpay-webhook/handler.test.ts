import { assertEquals } from "jsr:@std/assert@1";

import { handleRazorpayWebhook, type RazorpayStore, razorpayEventId } from "./handler.ts";

const ORDER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORDER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const fakeStore = (orders: Record<string, string> = {}, failOn: string | null = null) => {
  const ids = new Set<string>();
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const store: RazorpayStore = {
    claim: (id) => Promise.resolve(ids.has(id) ? false : (ids.add(id), true)),
    release: (id) => Promise.resolve(void ids.delete(id)),
    orderFor: (rzp) => Promise.resolve(orders[rzp] ?? null),
    rpc: (fn, args) => {
      calls.push({ fn, args });
      return fn === failOn ? Promise.reject(new Error("DOWN")) : Promise.resolve();
    },
    markFailed: () => Promise.resolve(),
  };
  return { store, calls, ids };
};

const captured = (orderId: string, rzpOrder: string, paymentId: string, amount: number) =>
  JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paymentId, order_id: rzpOrder, amount, method: "upi", status: "captured", notes: { order_id: orderId } } } } });

Deno.test("H1: the order comes from the Razorpay order, never from the payment's notes", async () => {
  const { store, calls } = fakeStore({ order_rzp_b: ORDER_B });
  // B's checkout, with notes pointing at A (the customer can set notes).
  const answer = await handleRazorpayWebhook(store, captured(ORDER_A, "order_rzp_b", "pay_1", 6000), "evt_1");
  assertEquals(answer.status, 200);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].fn, "confirm_payment");
  assertEquals(calls[0].args.p_order_id, ORDER_B);
  assertEquals(calls[0].args.p_amount, 6000);
  assertEquals(calls[0].args.p_provider, "razorpay");
});

Deno.test("a payment for a Razorpay order no order here has is held for a person, not placed", async () => {
  const { store, calls } = fakeStore({});
  const answer = await handleRazorpayWebhook(store, captured(ORDER_A, "order_rzp_lost", "pay_2", 500000), "evt_2");
  assertEquals(answer.status, 200);
  assertEquals(calls.map((c) => c.fn), ["record_unmatched_payment"]);
  assertEquals(calls[0].args, { p_provider: "razorpay", p_provider_order_id: "order_rzp_lost", p_provider_payment_id: "pay_2", p_amount: 500000, p_ref: ORDER_A });
});

Deno.test("a repeat without the event id header is caught by the event's own identity", async () => {
  const { store, calls } = fakeStore({ order_rzp_b: ORDER_B });
  const body = captured(ORDER_B, "order_rzp_b", "pay_3", 6000);
  assertEquals((await handleRazorpayWebhook(store, body, null)).status, 200);
  const again = await handleRazorpayWebhook(store, body, null);
  assertEquals(again.body.duplicate, true);
  assertEquals(calls.length, 1);
  assertEquals(razorpayEventId(JSON.parse(body), null), "payment.captured:pay_3:captured");
  assertEquals(razorpayEventId(JSON.parse(body), "evt_9"), "evt_9");
});

Deno.test("a failure answers 500 and forgets the event, so Razorpay sends it again", async () => {
  const { store, ids } = fakeStore({ order_rzp_b: ORDER_B }, "confirm_payment");
  const answer = await handleRazorpayWebhook(store, captured(ORDER_B, "order_rzp_b", "pay_4", 6000), "evt_4");
  assertEquals(answer.status, 500);
  assertEquals(ids.has("evt_4"), false);
});

Deno.test("refund events are recorded with our refund id", async () => {
  const { store, calls } = fakeStore();
  const refundId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const body = JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { id: "rfnd_1", payment_id: "pay_1", receipt: refundId, notes: [] } } } });
  assertEquals((await handleRazorpayWebhook(store, body, "evt_5")).status, 200);
  assertEquals(calls[0], { fn: "record_refund_event", args: { p_provider_refund_id: "rfnd_1", p_refund_id: refundId, p_processed: true, p_error: null } });
});

Deno.test("a body that is not JSON is refused", async () => {
  const { store } = fakeStore();
  assertEquals((await handleRazorpayWebhook(store, "{nope", "evt_6")).status, 400);
});
