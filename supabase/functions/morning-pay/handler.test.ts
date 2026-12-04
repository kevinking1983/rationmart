import { assertEquals, assertRejects } from "jsr:@std/assert@1";

import type { CashfreeOrder, CashfreePayment } from "../_shared/cashfree.ts";
import { checkMorningPayment, isMorningCfOrder, type MorningDeps, morningCfOrderId, type MorningPaymentInfo, startMorningPayment } from "./handler.ts";

const PAY = "5a1c2b3a-1111-4000-8000-000000000001";
const USER = "0f0e0d0c-2222-4000-8000-000000000002";

const fake = (info: Partial<MorningPaymentInfo> = {}, cf: { status?: CashfreeOrder["order_status"]; amount?: number; payments?: CashfreePayment[] } = {}) => {
  const state: MorningPaymentInfo = { payment_id: PAY, kind: "booking", booking_number: "MB-2612-0001", amount: 100800, status: "created", attempts: [], ...info };
  const log = { created: [] as { id: string; note: string; tags: Record<string, string> }[], attached: [] as { id: string; amount: number }[], confirmed: [] as { id: string; amount: number; method: string | null }[], terminated: [] as string[] };
  const deps: MorningDeps = {
    info: (p, u) => (p === PAY && u === USER ? Promise.resolve(structuredClone(state)) : Promise.reject(new Error("NOT_FOUND"))),
    attach: (_p, id, amount) => {
      log.attached.push({ id, amount });
      state.attempts.unshift({ provider_order_id: id, amount, status: "created" });
      return Promise.resolve();
    },
    confirm: (id, _p, amount, method) => {
      log.confirmed.push({ id, amount, method });
      state.status = "captured";
      return Promise.resolve("captured");
    },
    phone: () => Promise.resolve("9876543210"),
    cashfree: {
      mode: "sandbox",
      hostedUrl: "https://ration.example/pay/cashfree",
      create: (p) => {
        log.created.push({ id: p.orderId, note: p.note, tags: p.tags });
        return Promise.resolve({ cf_order_id: 1, order_id: p.orderId, order_amount: p.amountPaise / 100, order_currency: "INR", order_status: "ACTIVE", payment_session_id: "sess_new" });
      },
      order: (id) => Promise.resolve({ cf_order_id: 2, order_id: id, order_amount: cf.amount ?? 1008, order_currency: "INR", order_status: cf.status ?? "ACTIVE", payment_session_id: "sess_old" }),
      payments: () => Promise.resolve(cf.payments ?? []),
      terminate: (id) => {
        log.terminated.push(id);
        return Promise.resolve(true);
      },
    },
  };
  return { deps, log, state };
};

Deno.test("morning order ids never look like an order's or dues' and fit Cashfree", () => {
  const id = morningCfOrderId(PAY, 1_700_000_000_000);
  assertEquals(isMorningCfOrder(id), true);
  assertEquals(isMorningCfOrder("DUES-abc_1"), false);
  assertEquals(isMorningCfOrder("RT26517300100123_abc"), false);
  assertEquals(id.length <= 45, true);
  assertEquals(/^[A-Za-z0-9_-]+$/.test(id), true);
});

Deno.test("start opens a Cashfree order for the whole booking, tagged with the payment", async () => {
  const { deps, log } = fake();
  const a = await startMorningPayment(deps, PAY, USER);
  assertEquals(a.amount, 100800);
  assertEquals(a.checkout?.payment_session_id, "sess_new");
  assertEquals(a.checkout?.order_number, "MB-2612-0001");
  assertEquals(log.created[0].tags.ration_morning_payment_id, PAY);
  assertEquals(log.created[0].note, "RationMart morning deliveries MB-2612-0001");
  assertEquals(log.attached, [{ id: log.created[0].id, amount: 100800 }]);
});

Deno.test("start gives back the checkout still open for the same amount", async () => {
  const { deps, log } = fake({ attempts: [{ provider_order_id: "MORN-old_1", amount: 100800, status: "created" }] });
  const a = await startMorningPayment(deps, PAY, USER);
  assertEquals(a.checkout?.payment_session_id, "sess_old");
  assertEquals(log.created.length, 0);
});

Deno.test("a way to pay chosen this time opens a new checkout for it", async () => {
  const { deps, log } = fake({ attempts: [{ provider_order_id: "MORN-old_1", amount: 100800, status: "created" }] });
  const a = await startMorningPayment(deps, PAY, USER, "card");
  assertEquals(a.checkout?.payment_session_id, "sess_new");
  assertEquals(log.terminated, ["MORN-old_1"]);
});

Deno.test("a closed checkout is ended and a new one opened", async () => {
  const { deps, log } = fake({ attempts: [{ provider_order_id: "MORN-old_1", amount: 100800, status: "created" }] }, { status: "EXPIRED" });
  await startMorningPayment(deps, PAY, USER);
  assertEquals(log.terminated, ["MORN-old_1"]);
  assertEquals(log.created.length, 1);
});

Deno.test("paid meanwhile: recorded, with the method from Cashfree's group, and no new checkout", async () => {
  const paid: CashfreePayment = { cf_payment_id: 77, order_id: "MORN-old_1", payment_amount: 1008, payment_status: "SUCCESS", payment_group: "upi" };
  const { deps, log } = fake({ attempts: [{ provider_order_id: "MORN-old_1", amount: 100800, status: "created" }] }, { status: "PAID", payments: [paid] });
  const a = await startMorningPayment(deps, PAY, USER);
  assertEquals(a.checkout, null);
  assertEquals(a.status, "captured");
  assertEquals(log.confirmed, [{ id: "MORN-old_1", amount: 100800, method: "upi" }]);
});

Deno.test("an expired payment is refused; a paid one answers without a checkout", async () => {
  await assertRejects(() => startMorningPayment(fake({ status: "expired" }).deps, PAY, USER), Error, "PAYMENT_EXPIRED");
  assertEquals((await startMorningPayment(fake({ status: "captured" }).deps, PAY, USER)).checkout, null);
});

Deno.test("check records what went through and says paid, pending or failed", async () => {
  const card: CashfreePayment = { cf_payment_id: 9, order_id: "MORN-a_1", payment_amount: 50, payment_status: "SUCCESS", payment_group: "credit_card" };
  const ok = fake({ kind: "extra_items", amount: 5000, attempts: [{ provider_order_id: "MORN-a_1", amount: 5000, status: "created" }] }, { payments: [card] });
  const r = await checkMorningPayment(ok.deps, PAY, USER);
  assertEquals([r.status, r.payment], ["captured", "paid"]);
  assertEquals(ok.log.confirmed, [{ id: "MORN-a_1", amount: 5000, method: "card" }]);
  const pending = fake({ attempts: [{ provider_order_id: "MORN-a_1", amount: 100800, status: "created" }] }, { payments: [{ cf_payment_id: 1, order_id: "MORN-a_1", payment_amount: 1008, payment_status: "PENDING" }] });
  assertEquals((await checkMorningPayment(pending.deps, PAY, USER)).payment, "pending");
  const failed = fake({ attempts: [{ provider_order_id: "MORN-a_1", amount: 100800, status: "created" }] }, { payments: [{ cf_payment_id: 1, order_id: "MORN-a_1", payment_amount: 1008, payment_status: "FAILED" }] });
  assertEquals((await checkMorningPayment(failed.deps, PAY, USER)).payment, "failed");
});

Deno.test("someone else's payment is not found", async () => {
  await assertRejects(() => startMorningPayment(fake().deps, PAY, "someone-else"), Error, "NOT_FOUND");
});

Deno.test("build pay: an old checkout Cashfree did not stop and still open is not left beside a new one", async () => {
  const { deps, log } = fake({ attempts: [{ provider_order_id: "MORN-old_1", amount: 100800, status: "created" }] });
  deps.cashfree.terminate = (id) => {
    log.terminated.push(id);
    return Promise.resolve(false);
  };
  const err = await assertRejects(() => startMorningPayment(deps, PAY, USER, "card"));
  assertEquals((err as { code?: string }).code, "PAYMENT_IN_PROGRESS");
  assertEquals(log.created.length, 0);
});

Deno.test("build pay: an old checkout paid while it was being stopped is recorded, not opened again", async () => {
  const { deps, log } = fake({ attempts: [{ provider_order_id: "MORN-old_1", amount: 100800, status: "created" }] },
    { payments: [{ cf_payment_id: 91, payment_status: "SUCCESS", payment_amount: 1008, payment_group: "upi" } as CashfreePayment] });
  let looks = 0;
  const order = deps.cashfree.order;
  deps.cashfree.order = async (id) => ({ ...(await order(id)), order_status: looks++ === 0 ? "ACTIVE" : "PAID" });
  deps.cashfree.terminate = () => Promise.resolve(false);
  const a = await startMorningPayment(deps, PAY, USER, "card");
  assertEquals(a.checkout, null);
  assertEquals(a.status, "captured");
  assertEquals(log.confirmed.length, 1);
  assertEquals(log.created.length, 0);
});
