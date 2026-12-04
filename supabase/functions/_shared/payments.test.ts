import { assertEquals } from "jsr:@std/assert@1";

import type { CashfreeConfig } from "./cashfree.ts";
import { type Db, processDueRefunds, processExtraRefunds, reconcileUnpaidOrders, settleCashfreeOrder } from "./payments.ts";

const cashfree: CashfreeConfig = { appId: "app", secretKey: "secret", env: "sandbox", baseUrl: "https://cf.test/pg", returnUrl: null, hostedUrl: null, notifyUrl: null };

/** A fake database answering the functions the worker calls, and remembering every call. */
const fakeDb = (answers: Record<string, unknown>) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db: Db = {
    rpc: (fn, args = {}) => {
      calls.push({ fn, args });
      return Promise.resolve({ data: answers[fn] ?? null, error: null });
    },
  };
  return { db, calls };
};

Deno.test("refunds go to the gateway that took the money; one without keys is retried later", async () => {
  const due = [
    { refund_id: "11111111-1111-4111-8111-111111111111", payment_id: "p1", provider: "cashfree", provider_order_id: "RT1_x", provider_payment_id: "511", amount: 8000, order_id: "o1", attempts: 1 },
    { refund_id: "22222222-2222-4222-8222-222222222222", payment_id: "p2", provider: "razorpay", provider_order_id: "order_1", provider_payment_id: "pay_1", amount: 500, order_id: "o2", attempts: 1 },
  ];
  const { db, calls } = fakeDb({ claim_due_refunds: due, record_refund_attempt: "submitted" });
  const urls: string[] = [];
  const f = ((url: string) => {
    urls.push(url);
    return Promise.resolve(Response.json({ cf_refund_id: 900, refund_id: due[0].refund_id, order_id: "RT1_x", refund_amount: 80, refund_status: "PENDING" }));
  }) as typeof fetch;
  const result = await processDueRefunds(db, { cashfree, razorpay: null }, 10, f);
  assertEquals(result, { sent: 1, failed: 1 });
  assertEquals(urls, ["https://cf.test/pg/orders/RT1_x/refunds"]);
  const recorded = calls.filter((c) => c.fn === "record_refund_attempt");
  assertEquals(recorded[0].args, { p_refund_id: due[0].refund_id, p_provider_refund_id: "900", p_provider_status: "pending", p_error: null });
  assertEquals(recorded[1].args.p_error, "RAZORPAY_NOT_CONFIGURED");
});

const payments = (statuses: string[]) =>
  Response.json(statuses.map((s, i) => ({ cf_payment_id: 700 + i, order_id: "RT1_x", payment_amount: 120.5, payment_status: s, payment_group: "upi" })));

Deno.test("a Cashfree order: each successful payment is confirmed (the database records it once)", async () => {
  const { db, calls } = fakeDb({ confirm_payment: "placed" });
  const f = (() => Promise.resolve(payments(["FAILED", "SUCCESS"]))) as unknown as typeof fetch;
  assertEquals(await settleCashfreeOrder(db, cashfree, "o1", "RT1_x", f), "paid");
  assertEquals(calls.length, 1);
  assertEquals(calls[0].args, { p_order_id: "o1", p_provider_order_id: "RT1_x", p_provider_payment_id: "701", p_method: "upi", p_raw: { cf_payment_id: 701, order_id: "RT1_x", payment_amount: 120.5, payment_status: "SUCCESS", payment_group: "upi" }, p_amount: 12050, p_provider: "cashfree" });
  const pending = fakeDb({});
  assertEquals(await settleCashfreeOrder(pending.db, cashfree, "o1", "RT1_x", (() => Promise.resolve(payments(["PENDING"]))) as unknown as typeof fetch), "pending");
  assertEquals(pending.calls.length, 0);
});

Deno.test("unpaid Cashfree orders: paid ones placed, a young pending one waits, the rest stopped at Cashfree and expired", async () => {
  const now = new Date().toISOString();
  const old = new Date(Date.now() - 5 * 3600_000).toISOString();
  const stale = [
    { order_id: "paid", provider: "cashfree", provider_order_id: "cf_paid", created_at: now },
    { order_id: "waiting", provider: "cashfree", provider_order_id: "cf_waiting", created_at: now },
    { order_id: "gone", provider: "cashfree", provider_order_id: "cf_gone", created_at: old },
  ];
  const { db, calls } = fakeDb({ stale_unpaid_orders: stale, expire_unpaid_order: true, confirm_payment: "placed" });
  const seen: string[] = [];
  const f = ((url: string, init?: RequestInit) => {
    seen.push(`${init?.method ?? "GET"} ${url}`);
    if (url.includes("cf_paid")) return Promise.resolve(payments(["SUCCESS"]));
    if (url.includes("cf_waiting")) return Promise.resolve(payments(["PENDING"]));
    if (init?.method === "PATCH") return Promise.resolve(Response.json({ order_status: "TERMINATED" }));
    return Promise.resolve(payments(["USER_DROPPED"]));
  }) as typeof fetch;
  assertEquals(await reconcileUnpaidOrders(db, { cashfree, razorpay: null }, f), { placed: 1, expired: 1 });
  assertEquals(calls.filter((c) => c.fn === "expire_unpaid_order").map((c) => c.args.p_order_id), ["gone"]);
  assertEquals(seen.includes("PATCH https://cf.test/pg/orders/cf_gone"), true);
});

Deno.test("a demo store order's refund goes to Cashfree's test mode (0116)", async () => {
  const due = [{ refund_id: "33333333-3333-4333-8333-333333333333", payment_id: "p3", provider: "cashfree", provider_order_id: "RT9_x", provider_payment_id: "9", amount: 100, order_id: "o9", attempts: 1 }];
  const { db } = fakeDb({ claim_due_refunds: due, record_refund_attempt: "submitted", payment_test_mode: true });
  const urls: string[] = [];
  const f = ((url: string) => {
    urls.push(url);
    return Promise.resolve(Response.json({ cf_refund_id: 901, refund_id: due[0].refund_id, order_id: "RT9_x", refund_amount: 1, refund_status: "SUCCESS" }));
  }) as typeof fetch;
  const test: CashfreeConfig = { ...cashfree, appId: "test", baseUrl: "https://sandbox.test/pg" };
  assertEquals(await processDueRefunds(db, { cashfree, cashfreeTest: test, razorpay: null }, 10, f), { sent: 1, failed: 0 });
  assertEquals(urls, ["https://sandbox.test/pg/orders/RT9_x/refunds"]);
  // Without test keys it waits (retried later), never with the live keys.
  assertEquals(await processDueRefunds(db, { cashfree, razorpay: null }, 10, f), { sent: 0, failed: 1 });
  assertEquals(urls.length, 1);
});

// hunt-server: Razorpay takes no idempotency key for refunds. A first try whose answer was lost had
// refunded already; trying again must find that refund, not make a second one.
Deno.test("a Razorpay refund tried again finds the refund the lost try made, and never refunds twice", async () => {
  const razorpay = { keyId: "rzp_test", keySecret: "s", webhookSecret: "" };
  const refundId = "33333333-3333-4333-8333-333333333333";
  const due = (attempts: number) => [{ refund_id: refundId, payment_id: "p3", provider: "razorpay", provider_order_id: "order_3", provider_payment_id: "pay_3", amount: 5000, order_id: "o3", attempts }];
  const run = async (attempts: number, existing: unknown[]) => {
    const { db, calls } = fakeDb({ claim_due_refunds: due(attempts), record_refund_attempt: "submitted" });
    const asked: string[] = [];
    const f = ((url: string, init?: RequestInit) => {
      asked.push(`${init?.method ?? "GET"} ${url.replace(/^.*\/v1/, "")}`);
      if (url.includes("/refunds?")) return Promise.resolve(Response.json({ entity: "collection", count: existing.length, items: existing }));
      return Promise.resolve(Response.json({ id: "rfnd_new", status: "pending" }));
    }) as typeof fetch;
    await processDueRefunds(db, { cashfree: null, razorpay }, 10, f);
    return { asked, recorded: calls.find((c) => c.fn === "record_refund_attempt")!.args };
  };
  // First try: straight to the refund.
  const first = await run(1, []);
  assertEquals(first.asked, ["POST /payments/pay_3/refund"]);
  // Tried again, the lost try's refund is there: recorded, no second refund.
  const again = await run(2, [{ id: "rfnd_other", status: "processed", receipt: "someone-else" }, { id: "rfnd_lost", status: "processed", receipt: refundId }]);
  assertEquals(again.asked, ["GET /payments/pay_3/refunds?count=100"]);
  assertEquals(again.recorded, { p_refund_id: refundId, p_provider_refund_id: "rfnd_lost", p_provider_status: "processed", p_error: null });
  // Tried again and nothing was made: the refund is made now.
  const none = await run(3, [{ id: "rfnd_other", status: "processed", receipt: null, notes: [] }]);
  assertEquals(none.asked, ["GET /payments/pay_3/refunds?count=100", "POST /payments/pay_3/refund"]);
  assertEquals(none.recorded.p_provider_refund_id, "rfnd_new");
});

Deno.test("build pay: money paid twice goes back on the Cashfree order that took it, with its own id as the refund id", async () => {
  const due = [
    { id: "33333333-3333-4333-8333-333333333333", provider: "cashfree", provider_order_id: "MORN-abc_2", provider_payment_id: "611", amount: 45000, attempts: 1 },
    { id: "44444444-4444-4444-8444-444444444444", provider: "razorpay", provider_order_id: "order_9", provider_payment_id: "pay_9", amount: 100, attempts: 1 },
  ];
  const { db, calls } = fakeDb({ claim_extra_refunds: due, record_extra_refund_attempt: "submitted" });
  const sent: { url: string; body: Record<string, unknown>; key: string | null }[] = [];
  const f = ((url: string, init?: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init?.body ?? "{}")), key: new Headers(init?.headers).get("x-idempotency-key") });
    return Promise.resolve(Response.json({ cf_refund_id: 901, refund_id: due[0].id, order_id: "MORN-abc_2", refund_amount: 450, refund_status: "SUCCESS" }));
  }) as typeof fetch;
  assertEquals(await processExtraRefunds(db, { cashfree, razorpay: null }, 10, f), { sent: 1, failed: 1 });
  assertEquals(sent.length, 1);
  assertEquals(sent[0].url, "https://cf.test/pg/orders/MORN-abc_2/refunds");
  assertEquals(sent[0].body.refund_amount, 450);
  assertEquals(sent[0].body.refund_id, due[0].id);
  assertEquals(sent[0].key, due[0].id);
  const recorded = calls.filter((c) => c.fn === "record_extra_refund_attempt");
  assertEquals(recorded[0].args, { p_id: due[0].id, p_provider_refund_id: "901", p_provider_status: "processed", p_error: null });
  assertEquals(recorded[1].args.p_error, "ONLY_CASHFREE");
});

Deno.test("build pay: without Cashfree keys an extra refund is tried again later", async () => {
  const due = [{ id: "55555555-5555-4555-8555-555555555555", provider: "cashfree", provider_order_id: "DUES-x", provider_payment_id: "1", amount: 100, attempts: 1 }];
  const { db, calls } = fakeDb({ claim_extra_refunds: due });
  assertEquals(await processExtraRefunds(db, { cashfree: null, razorpay: null }), { sent: 0, failed: 1 });
  assertEquals(calls.find((c) => c.fn === "record_extra_refund_attempt")?.args.p_error, "CASHFREE_NOT_CONFIGURED");
});
