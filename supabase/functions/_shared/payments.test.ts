import { assertEquals } from "jsr:@std/assert@1";

import type { CashfreeConfig } from "./cashfree.ts";
import type { RazorpayConfig } from "./razorpay.ts";
import { checkSubmittedExtraRefunds, checkSubmittedRefunds, closeStandingCheckouts, type Db, processDueRefunds, processExtraRefunds, reconcileUnpaidOrders, settleCashfreeOrder } from "./payments.ts";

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

// money build (0161), r3: the grace counts from when paying started, not from the order's creation.
Deno.test("a pending UPI payment started just now on an order made hours ago still gets its grace", async () => {
  const old = new Date(Date.now() - 12 * 3600_000).toISOString();
  const now = new Date().toISOString();
  const stale = [
    { order_id: "standing", provider: "cashfree", provider_order_id: "cf_morning", created_at: old, payment_started_at: now },
    { order_id: "stale", provider: "cashfree", provider_order_id: "cf_stale", created_at: old, payment_started_at: old },
  ];
  const { db, calls } = fakeDb({ stale_unpaid_orders: stale, expire_unpaid_order: true });
  const f = ((_url: string, init?: RequestInit) =>
    Promise.resolve(init?.method === "PATCH" ? Response.json({ order_status: "TERMINATED" }) : payments(["PENDING"]))) as typeof fetch;
  assertEquals(await reconcileUnpaidOrders(db, { cashfree, razorpay: null }, f), { placed: 0, expired: 1 });
  assertEquals(calls.filter((c) => c.fn === "expire_unpaid_order").map((c) => c.args.p_order_id), ["stale"]);
});

// money build (0161), r3: refunds left "submitted" are asked about and recorded as the webhook would.
Deno.test("refunds left submitted: done and cancelled ones are recorded, pending ones wait", async () => {
  const due = [
    { refund_id: "r-done", payment_id: "p1", provider: "cashfree", provider_order_id: "RT1", provider_payment_id: "511", provider_refund_id: "900", amount: 5000, order_id: "o1" },
    { refund_id: "r-cancel", payment_id: "p2", provider: "cashfree", provider_order_id: "RT2", provider_payment_id: "512", provider_refund_id: null, amount: 3000, order_id: "o2" },
    { refund_id: "r-wait", payment_id: "p3", provider: "cashfree", provider_order_id: "RT3", provider_payment_id: "513", provider_refund_id: "902", amount: 1000, order_id: "o3" },
    { refund_id: "r-rzp", payment_id: "p4", provider: "razorpay", provider_order_id: "order_4", provider_payment_id: "pay_4", provider_refund_id: "rfnd_4", amount: 700, order_id: "o4" },
  ];
  const { db, calls } = fakeDb({ claim_submitted_refunds: due, payment_test_mode: false });
  const urls: string[] = [];
  const f = ((url: string) => {
    urls.push(url);
    const status = url.includes("/RT1/") ? "SUCCESS" : url.includes("/RT2/") ? "CANCELLED" : "PENDING";
    if (url.includes("razorpay")) return Promise.resolve(Response.json({ items: [{ id: "rfnd_4", status: "processed", receipt: "r-rzp" }] }));
    return Promise.resolve(Response.json({ cf_refund_id: 901, refund_id: "x", order_id: "x", refund_amount: 1, refund_status: status }));
  }) as typeof fetch;
  const razorpay: RazorpayConfig = { keyId: "rzp_test", keySecret: "s", webhookSecret: "w" };
  assertEquals(await checkSubmittedRefunds(db, { cashfree, razorpay }, f), { processed: 2, failed: 1 });
  assertEquals(urls.slice(0, 3), ["https://cf.test/pg/orders/RT1/refunds/r-done", "https://cf.test/pg/orders/RT2/refunds/r-cancel", "https://cf.test/pg/orders/RT3/refunds/r-wait"]);
  const events = calls.filter((c) => c.fn === "record_refund_event").map((c) => c.args);
  assertEquals(events, [
    { p_provider_refund_id: "900", p_refund_id: "r-done", p_processed: true, p_error: null },
    { p_provider_refund_id: "901", p_refund_id: "r-cancel", p_processed: false, p_error: "Refund cancelled at Cashfree" },
    { p_provider_refund_id: "rfnd_4", p_refund_id: "r-rzp", p_processed: true, p_error: null },
  ]);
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

Deno.test("rvmoney: money paid twice whose refund was left submitted is asked about; cancelled and done are recorded", async () => {
  const due = [
    { id: "66666666-6666-4666-8666-666666666666", provider: "cashfree", provider_order_id: "DUES-a", provider_refund_id: "801", amount: 4000 },
    { id: "77777777-7777-4777-8777-777777777777", provider: "cashfree", provider_order_id: "MORN-b", provider_refund_id: null, amount: 2000 },
    { id: "88888888-8888-4888-8888-888888888888", provider: "cashfree", provider_order_id: "MORN-c", provider_refund_id: "803", amount: 1000 },
  ];
  const { db, calls } = fakeDb({ claim_submitted_extra_refunds: due });
  const urls: string[] = [];
  const f = ((url: string) => {
    urls.push(url);
    const status = url.includes("/DUES-a/") ? "SUCCESS" : url.includes("/MORN-b/") ? "CANCELLED" : "PENDING";
    return Promise.resolve(Response.json({ cf_refund_id: 802, refund_id: "x", order_id: "x", refund_amount: 1, refund_status: status }));
  }) as typeof fetch;
  assertEquals(await checkSubmittedExtraRefunds(db, { cashfree, razorpay: null }, f), { processed: 1, failed: 1 });
  assertEquals(urls, [
    `https://cf.test/pg/orders/DUES-a/refunds/${due[0].id}`,
    `https://cf.test/pg/orders/MORN-b/refunds/${due[1].id}`,
    `https://cf.test/pg/orders/MORN-c/refunds/${due[2].id}`,
  ]);
  assertEquals(calls.filter((c) => c.fn === "record_refund_event").map((c) => c.args), [
    { p_provider_refund_id: "801", p_refund_id: due[0].id, p_processed: true, p_error: null },
    { p_provider_refund_id: "802", p_refund_id: due[1].id, p_processed: false, p_error: "Refund cancelled at Cashfree" },
  ]);
  // Without Cashfree keys nothing is asked (they are handed again in 6 hours).
  const none = fakeDb({ claim_submitted_extra_refunds: due });
  assertEquals(await checkSubmittedExtraRefunds(none.db, { cashfree: null, razorpay: null }, f), { processed: 0, failed: 0 });
});

// leftovers build (0185): prepaid standing orders that went to cash at the door at the delivery-day switch.
Deno.test("standing checkouts: paid ones recorded, open ones closed at Cashfree, Razorpay left, a refusal tried again", async () => {
  const due = [
    { payment_id: "p_paid", order_id: "o1", provider: "cashfree", provider_order_id: "cf_paid", tries: 0 },
    { payment_id: "p_open", order_id: "o2", provider: "cashfree", provider_order_id: "cf_open", tries: 0 },
    { payment_id: "p_stuck", order_id: "o3", provider: "cashfree", provider_order_id: "cf_stuck", tries: 2 },
    { payment_id: "p_rzp", order_id: "o4", provider: "razorpay", provider_order_id: "order_9", tries: 0 },
  ];
  const { db, calls } = fakeDb({ standing_checkouts_to_close: due, confirm_payment: "placed" });
  const seen: string[] = [];
  const f = ((url: string, init?: RequestInit) => {
    seen.push(`${init?.method ?? "GET"} ${url}`);
    if (init?.method === "PATCH") return Promise.resolve(url.includes("cf_stuck") ? new Response("no", { status: 400 }) : Response.json({ order_status: "TERMINATED" }));
    if (url.includes("cf_paid")) return Promise.resolve(payments(["SUCCESS"]));
    return Promise.resolve(payments(["USER_DROPPED"]));
  }) as typeof fetch;
  // Razorpay without keys here: left for a run that has them (nothing recorded).
  assertEquals(await closeStandingCheckouts(db, { cashfree, razorpay: null }, f), { closed: 1, paid: 1, gone: 0, failed: 1 });
  const answers = calls.filter((c) => c.fn === "standing_checkout_closed").map((c) => [c.args.p_payment_id, c.args.p_outcome, c.args.p_error]);
  assertEquals(answers, [["p_paid", "paid", null], ["p_open", "closed", null], ["p_stuck", null, "Cashfree did not close the checkout"]]);
  assertEquals(seen.includes("PATCH https://cf.test/pg/orders/cf_paid"), false);
  assertEquals(seen.includes("PATCH https://cf.test/pg/orders/cf_open"), true);
  assertEquals(calls.filter((c) => c.fn === "confirm_payment").length, 1);
});
