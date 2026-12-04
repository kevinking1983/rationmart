import { assertEquals, assertRejects } from "jsr:@std/assert@1";

import type { CashfreeOrder, CashfreePayment } from "../_shared/cashfree.ts";
import { checkDuesPayment, duesCfOrderId, type DuesDeps, type DuesInfo, isDuesCfOrder, startDuesPayment } from "./handler.ts";

const DUES = "7d1c2b3a-1111-4000-8000-000000000001";
const USER = "0f0e0d0c-2222-4000-8000-000000000002";

/** Fake database and Cashfree: what was opened, attached and confirmed. */
const fake = (info: Partial<DuesInfo> = {}, cf: { status?: CashfreeOrder["order_status"]; amount?: number; payments?: CashfreePayment[] } = {}) => {
  const state: DuesInfo = { dues_id: DUES, order_number: "RT26517300100123", owed: 5650, status: "open", attempts: [], ...info };
  const log = { created: [] as string[], attached: [] as { id: string; amount: number }[], confirmed: [] as { id: string; amount: number }[], terminated: [] as string[] };
  const deps: DuesDeps = {
    info: (d, u) => (d === DUES && u === USER ? Promise.resolve(structuredClone(state)) : Promise.reject(new Error("NOT_FOUND"))),
    attach: (_d, id, amount) => {
      log.attached.push({ id, amount });
      state.attempts.unshift({ provider_order_id: id, amount, status: "created" });
      return Promise.resolve();
    },
    confirm: (id, _p, amount) => {
      log.confirmed.push({ id, amount });
      if (amount >= state.owed) state.status = "paid";
      return Promise.resolve(state.status);
    },
    phone: () => Promise.resolve("9876543210"),
    cashfree: {
      mode: "sandbox",
      hostedUrl: "https://ration.example/pay/cashfree",
      create: (p) => {
        log.created.push(p.orderId);
        return Promise.resolve({ cf_order_id: 1, order_id: p.orderId, order_amount: p.amountPaise / 100, order_currency: "INR", order_status: "ACTIVE", payment_session_id: "sess_new" });
      },
      order: (id) => Promise.resolve({ cf_order_id: 2, order_id: id, order_amount: cf.amount ?? 56.5, order_currency: "INR", order_status: cf.status ?? "ACTIVE", payment_session_id: "sess_old" }),
      payments: () => Promise.resolve(cf.payments ?? []),
      terminate: (id) => {
        log.terminated.push(id);
        return Promise.resolve(true);
      },
    },
  };
  return { deps, log, state };
};

Deno.test("dues order ids never look like an order's and fit Cashfree", () => {
  const id = duesCfOrderId(DUES, 1_700_000_000_000);
  assertEquals(isDuesCfOrder(id), true);
  assertEquals(isDuesCfOrder("RT26517300100123_abc"), false);
  assertEquals(id.length <= 45, true);
  assertEquals(/^[A-Za-z0-9_-]+$/.test(id), true);
});

Deno.test("start opens a checkout for what is owed, tagged with the dues", async () => {
  const { deps, log } = fake();
  const a = await startDuesPayment(deps, DUES, USER);
  assertEquals(a.amount, 5650);
  assertEquals(a.checkout?.payment_session_id, "sess_new");
  assertEquals(a.checkout?.hosted_url, "https://ration.example/pay/cashfree");
  assertEquals(log.attached, [{ id: log.created[0], amount: 5650 }]);
});

Deno.test("start gives back the checkout still open for the same amount; a changed amount closes it", async () => {
  const open = fake({ attempts: [{ provider_order_id: "DUES-old", amount: 5650, status: "created" }] });
  assertEquals((await startDuesPayment(open.deps, DUES, USER)).checkout?.payment_session_id, "sess_old");
  assertEquals(open.log.created.length, 0);
  const changed = fake({ attempts: [{ provider_order_id: "DUES-old", amount: 9000, status: "created" }] }, { amount: 90 });
  assertEquals((await startDuesPayment(changed.deps, DUES, USER)).checkout?.payment_session_id, "sess_new");
  assertEquals(changed.log.terminated, ["DUES-old"]);
});

Deno.test("start records a checkout paid meanwhile instead of charging again", async () => {
  const { deps, log } = fake({ attempts: [{ provider_order_id: "DUES-old", amount: 5650, status: "created" }] }, {
    status: "PAID",
    payments: [{ cf_payment_id: 9, order_id: "DUES-old", payment_amount: 56.5, payment_status: "SUCCESS" }],
  });
  const a = await startDuesPayment(deps, DUES, USER);
  assertEquals(a.checkout, null);
  assertEquals(a.status, "paid");
  assertEquals(log.confirmed, [{ id: "DUES-old", amount: 5650 }]);
  assertEquals(log.created.length, 0);
});

Deno.test("settled dues and other people's dues are refused", async () => {
  await assertRejects(() => startDuesPayment(fake({ status: "waived" }).deps, DUES, USER), Error, "DUES_SETTLED");
  await assertRejects(() => startDuesPayment(fake().deps, DUES, "someone-else"), Error, "NOT_FOUND");
});

Deno.test("check records what went through and says where it stands", async () => {
  const pending = fake({ attempts: [{ provider_order_id: "DUES-a", amount: 5650, status: "created" }] }, {
    payments: [{ cf_payment_id: 1, order_id: "DUES-a", payment_amount: 56.5, payment_status: "PENDING" }],
  });
  assertEquals(await checkDuesPayment(pending.deps, DUES, USER), { dues_id: DUES, status: "open", payment: "pending" });
  const paid = fake({ attempts: [{ provider_order_id: "DUES-a", amount: 5650, status: "created" }] }, {
    payments: [{ cf_payment_id: 2, order_id: "DUES-a", payment_amount: 56.5, payment_status: "SUCCESS" }],
  });
  assertEquals(await checkDuesPayment(paid.deps, DUES, USER), { dues_id: DUES, status: "paid", payment: "paid" });
  assertEquals(await checkDuesPayment(fake().deps, DUES, USER), { dues_id: DUES, status: "open", payment: "none" });
});

Deno.test("build pay: an old checkout Cashfree did not stop and still open is not left beside a new one", async () => {
  // The old checkout was for less (₹40): the dues grew since, so it is stopped before a new one opens.
  const { deps, log } = fake({ attempts: [{ provider_order_id: "DUES-old", amount: 4000, status: "created" }] }, { amount: 40 });
  deps.cashfree.terminate = (id) => {
    log.terminated.push(id);
    return Promise.resolve(false);
  };
  const err = await assertRejects(() => startDuesPayment(deps, DUES, USER));
  assertEquals((err as { code?: string }).code, "PAYMENT_IN_PROGRESS");
  assertEquals(log.terminated, ["DUES-old"]);
  assertEquals(log.created.length, 0);
});

Deno.test("build pay: an old checkout that ended (expired) while being stopped lets a new one open", async () => {
  const { deps, log } = fake({ attempts: [{ provider_order_id: "DUES-old", amount: 4000, status: "created" }] }, { status: "EXPIRED" });
  deps.cashfree.terminate = () => Promise.resolve(false);
  const a = await startDuesPayment(deps, DUES, USER);
  assertEquals(a.checkout?.payment_session_id, "sess_new");
  assertEquals(log.created.length, 1);
});
