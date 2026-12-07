// recall build (0195, point 216): small refunds in minutes, the speed sent to each gateway.
import { assertEquals } from "jsr:@std/assert@1";

import type { CashfreeConfig } from "./cashfree.ts";
import { type Db, processDueRefunds } from "./payments.ts";
import { cashfreeRefundSpeed, razorpayRefundSpeed, tookStandard } from "./refundSpeed.ts";

Deno.test("refund speed: Off keeps each gateway as before; On asks instant up to the amount and standard above", () => {
  // Off (no speed): Cashfree STANDARD, Razorpay optimum, exactly as before the rule.
  assertEquals([cashfreeRefundSpeed(null), razorpayRefundSpeed(null)], ["STANDARD", "optimum"]);
  assertEquals([cashfreeRefundSpeed(undefined), razorpayRefundSpeed(undefined)], ["STANDARD", "optimum"]);
  assertEquals([cashfreeRefundSpeed("instant"), razorpayRefundSpeed("instant")], ["INSTANT", "optimum"]);
  assertEquals([cashfreeRefundSpeed("standard"), razorpayRefundSpeed("standard")], ["STANDARD", "normal"]);
});

Deno.test("refund speed: an instant request the gateway took at standard speed is noticed", () => {
  assertEquals(tookStandard("instant", { refund_speed: { requested: "INSTANT", accepted: "STANDARD" } }), true);
  assertEquals(tookStandard("instant", { refund_speed: { requested: "INSTANT", accepted: "INSTANT", processed: "STANDARD" } }), true);
  assertEquals(tookStandard("instant", { refund_speed: { requested: "INSTANT", accepted: "INSTANT" } }), false);
  assertEquals(tookStandard("instant", { speed_processed: "normal" }), true);
  assertEquals(tookStandard("instant", { speed_processed: "instant" }), false);
  assertEquals(tookStandard("instant", {}), false);
  // Only an instant request can be taken slower.
  assertEquals(tookStandard("standard", { speed_processed: "normal" }), false);
  assertEquals(tookStandard(null, { refund_speed: { accepted: "STANDARD" } }), false);
});

const cashfree: CashfreeConfig = { appId: "app", secretKey: "secret", env: "sandbox", baseUrl: "https://cf.test/pg", returnUrl: null, hostedUrl: null, notifyUrl: null };
const razorpay = { keyId: "rzp_test", keySecret: "s", webhookSecret: "" };

const run = async (due: Record<string, unknown>[], answer: (provider: string) => Record<string, unknown>) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db: Db = {
    rpc: (fn, args = {}) => {
      calls.push({ fn, args });
      return Promise.resolve({ data: fn === "claim_due_refunds" ? due : fn === "record_refund_attempt" ? "submitted" : fn === "record_refund_speed" ? true : null, error: null });
    },
  };
  const bodies: Record<string, unknown>[] = [];
  const f = ((url: string, init?: RequestInit) => {
    if (init?.body) bodies.push(JSON.parse(String(init.body)));
    return Promise.resolve(Response.json(answer(url.includes("cf.test") ? "cashfree" : "razorpay")));
  }) as typeof fetch;
  await processDueRefunds(db, { cashfree, razorpay }, 10, f);
  return { calls, bodies };
};

const cf = (speed: string | null | undefined) => ({ refund_id: "11111111-1111-4111-8111-111111111111", payment_id: "p1", provider: "cashfree", provider_order_id: "RT1_x", provider_payment_id: "511", amount: 30000, order_id: "o1", attempts: 1, speed });
const rz = (speed: string | null | undefined) => ({ refund_id: "22222222-2222-4222-8222-222222222222", payment_id: "p2", provider: "razorpay", provider_order_id: "order_1", provider_payment_id: "pay_1", amount: 30000, order_id: "o2", attempts: 1, speed });
const cfAnswer = (accepted: string) => ({ cf_refund_id: 900, refund_id: "x", order_id: "RT1_x", refund_amount: 300, refund_status: "PENDING", refund_speed: { requested: accepted, accepted } });

Deno.test("the payments worker: the rule Off sends what it always sent, and records nothing more", async () => {
  const { calls, bodies } = await run([cf(null), rz(undefined)], (p) => (p === "cashfree" ? cfAnswer("STANDARD") : { id: "rfnd_1", status: "pending" }));
  assertEquals(bodies.map((b) => b.refund_speed ?? b.speed), ["STANDARD", "optimum"]);
  assertEquals(calls.some((c) => c.fn === "record_refund_speed"), false);
});

Deno.test("the payments worker: the rule On sends instant and standard refunds at their speed", async () => {
  const { calls, bodies } = await run([cf("instant"), rz("standard"), rz("instant")], (p) => (p === "cashfree" ? cfAnswer("INSTANT") : { id: "rfnd_1", status: "pending", speed_processed: "instant" }));
  assertEquals(bodies.map((b) => b.refund_speed ?? b.speed), ["INSTANT", "normal", "optimum"]);
  assertEquals(calls.some((c) => c.fn === "record_refund_speed"), false);
  // record_refund_attempt gets exactly the arguments it always got.
  assertEquals(Object.keys(calls.find((c) => c.fn === "record_refund_attempt")!.args).sort(), ["p_error", "p_provider_refund_id", "p_provider_status", "p_refund_id"]);
});

Deno.test("the payments worker: an instant refund taken at standard speed is recorded as standard", async () => {
  const { calls } = await run([cf("instant"), rz("instant")], (p) => (p === "cashfree" ? cfAnswer("STANDARD") : { id: "rfnd_1", status: "pending", speed_processed: "normal" }));
  assertEquals(calls.filter((c) => c.fn === "record_refund_speed").map((c) => c.args), [
    { p_refund_id: "11111111-1111-4111-8111-111111111111", p_speed: "standard" },
    { p_refund_id: "22222222-2222-4222-8222-222222222222", p_speed: "standard" },
  ]);
});
