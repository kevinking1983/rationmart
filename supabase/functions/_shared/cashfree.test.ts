import { assertEquals, assertRejects } from "jsr:@std/assert@1";

import {
  type CashfreeConfig,
  cashfreeConfigFor,
  cashfreeConfigFromEnv,
  cashfreeTestConfigFromEnv,
  cashfreeOrderId,
  cashfreeState,
  cashfreeWebhookSignature,
  createCashfreeRefund,
  customerPhone,
  mapCashfreeGroup,
  paymentMethodsFor,
  toPaise,
  toRupees,
  verifyCashfreeWebhook,
} from "./cashfree.ts";
import { ALL_PAYMENTS_ON, chosenGateway, gatewayConfigs, methodAllowed, paymentOptions, readPaymentSettings } from "./gateway.ts";

const env = (values: Record<string, string>) => ({ get: (k: string) => values[k] });
const cfg: CashfreeConfig = { appId: "app", secretKey: "secret", env: "sandbox", baseUrl: "https://cf.test/pg", returnUrl: null, hostedUrl: null, notifyUrl: null };

Deno.test("the webhook signature: base64 HMAC-SHA256 of timestamp and body with the secret key", async () => {
  // Computed independently: printf '%s' '1700000000{"a":1}' | openssl dgst -sha256 -hmac secret -binary | base64
  assertEquals(await cashfreeWebhookSignature("secret", "1700000000", '{"a":1}'), "86FWgFUUlefScwLE0Z5MvtxlDxn6W0A3PADL6lKmRAY=");
  assertEquals(await verifyCashfreeWebhook("secret", "1700000000", '{"a":1}', "86FWgFUUlefScwLE0Z5MvtxlDxn6W0A3PADL6lKmRAY="), true);
  assertEquals(await verifyCashfreeWebhook("secret", "1700000000", '{"a":2}', "86FWgFUUlefScwLE0Z5MvtxlDxn6W0A3PADL6lKmRAY="), false);
  assertEquals(await verifyCashfreeWebhook("secret", null, '{"a":1}', "x"), false);
});

Deno.test("amounts, ids, phones and methods", () => {
  assertEquals(toRupees(24550), 245.5);
  assertEquals(toPaise(245.5), 24550);
  assertEquals(toPaise("0.29"), 29);
  assertEquals(cashfreeOrderId("RT26482910000123", 0), "RT26482910000123_0");
  assertEquals(/^[A-Za-z0-9_-]{3,45}$/.test(cashfreeOrderId("RT26/0000123")), true);
  assertEquals(customerPhone("+91 98765 43210"), "9876543210");
  assertEquals(customerPhone("919876543210"), "9876543210");
  assertEquals(customerPhone("12345"), null);
  assertEquals(paymentMethodsFor("upi"), "upi");
  assertEquals(paymentMethodsFor("card"), "cc,dc");
  assertEquals(paymentMethodsFor("netbanking"), "nb");
  assertEquals(mapCashfreeGroup("credit_card"), "card");
  assertEquals(mapCashfreeGroup("net_banking"), "netbanking");
  assertEquals(mapCashfreeGroup("upi"), "upi");
});

Deno.test("where an order's payments stand", () => {
  const p = (payment_status: string) => ({ cf_payment_id: 1, order_id: "o", payment_amount: 1, payment_status }) as never;
  assertEquals(cashfreeState([]), "none");
  assertEquals(cashfreeState([p("FAILED"), p("SUCCESS")]), "paid");
  assertEquals(cashfreeState([p("FAILED"), p("PENDING")]), "pending");
  assertEquals(cashfreeState([p("USER_DROPPED")]), "failed");
  assertEquals(cashfreeState([p("NOT_ATTEMPTED")]), "none");
});

Deno.test("settings: sandbox unless production; the pages from the website's address", () => {
  const c = cashfreeConfigFromEnv(env({ CASHFREE_APP_ID: "a", CASHFREE_SECRET_KEY: "s", SITE_URL: "https://rationmart.in/" }));
  assertEquals(c.env, "sandbox");
  assertEquals(c.baseUrl, "https://sandbox.cashfree.com/pg");
  assertEquals(c.hostedUrl, "https://rationmart.in/pay/cashfree");
  assertEquals(c.returnUrl, "https://rationmart.in/payment/return?cf_order={order_id}");
  assertEquals(cashfreeConfigFromEnv(env({ CASHFREE_APP_ID: "a", CASHFREE_SECRET_KEY: "s", CASHFREE_ENV: "production" })).baseUrl, "https://api.cashfree.com/pg");
});

Deno.test("the gateway: Cashfree when its keys are set, Razorpay as the switchable backup, none without keys", () => {
  const cf = { CASHFREE_APP_ID: "a", CASHFREE_SECRET_KEY: "s" };
  const rz = { RAZORPAY_KEY_ID: "rzp_test_1", RAZORPAY_KEY_SECRET: "s" };
  assertEquals(chosenGateway(env({})), null);
  assertEquals(chosenGateway(env(cf)), "cashfree");
  assertEquals(chosenGateway(env(rz)), "razorpay");
  assertEquals(chosenGateway(env({ ...cf, ...rz })), "cashfree");
  assertEquals(chosenGateway(env({ ...cf, ...rz, PAYMENT_PROVIDER: "razorpay" })), "razorpay");
  assertEquals(chosenGateway(env({ ...cf, PAYMENT_PROVIDER: "razorpay" })), null, "a backup without keys is off, not Cashfree");
  assertEquals(paymentOptions(env({})), { online: false, provider: null, methods: [], app: false, cod: true });
  assertEquals(paymentOptions(env(cf)).app, false, "the app pays with Cashfree through the website, so it needs SITE_URL");
  assertEquals(paymentOptions(env({ ...cf, SITE_URL: "https://rationmart.in" })), { online: true, provider: "cashfree", methods: ["upi", "card", "netbanking"], app: true, cod: true });
  assertEquals(JSON.stringify(paymentOptions(env({ ...cf, ...rz }))).includes("rzp_test_1"), false, "never a key");
});

Deno.test("payment options follow the Console's settings (0087): methods, online off, cash on delivery", async () => {
  const cf = { CASHFREE_APP_ID: "a", CASHFREE_SECRET_KEY: "s", SITE_URL: "https://rationmart.in" };
  const noCards = { ...ALL_PAYMENTS_ON, card_on: false, cod_on: false };
  assertEquals(paymentOptions(env(cf), noCards), { online: true, provider: "cashfree", methods: ["upi", "netbanking"], app: true, cod: false });
  assertEquals(paymentOptions(env(cf), { ...ALL_PAYMENTS_ON, online_on: false }), { online: false, provider: null, methods: [], app: false, cod: true });
  assertEquals(paymentOptions(env({}), ALL_PAYMENTS_ON).online, false, "keys are still needed");
  assertEquals(methodAllowed("card", noCards), false);
  assertEquals(methodAllowed("upi", noCards), true);
  assertEquals(methodAllowed("cod", noCards), false);
  assertEquals(methodAllowed("ration_wallet", { ...noCards, online_on: false }), true, "the RATION wallet always");
  assertEquals(methodAllowed("wallet", { ...ALL_PAYMENTS_ON, online_on: false }), false);
  const db = (data: unknown, error: unknown = null) => ({ from: () => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data, error }) }) }) });
  assertEquals(await readPaymentSettings(db({ online_on: true, upi_on: true, card_on: false, netbanking_on: true, cod_on: true })), { ...ALL_PAYMENTS_ON, card_on: false });
  assertEquals(await readPaymentSettings(db(null, { message: "down" })), ALL_PAYMENTS_ON, "unreadable: as before the setting");
});

Deno.test("a refund sent again is never made twice: Cashfree's 409 for a known refund id reads that refund", async () => {
  const seen: string[] = [];
  const fakeFetch = ((url: string, init?: RequestInit) => {
    seen.push(`${init?.method ?? "GET"} ${url}`);
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      assertEquals(body, { refund_amount: 80, refund_id: "r-1", refund_note: "note", refund_speed: "STANDARD" });
      assertEquals((init.headers as Record<string, string>)["x-api-version"], "2023-08-01");
      return Promise.resolve(new Response('{"message":"refund_id already exists"}', { status: 409 }));
    }
    return Promise.resolve(Response.json({ cf_refund_id: 55, refund_id: "r-1", order_id: "o_1", refund_amount: 80, refund_status: "SUCCESS" }));
  }) as typeof fetch;
  const r = await createCashfreeRefund(cfg, "o_1", 8000, "r-1", "note", fakeFetch);
  assertEquals(r.refund_status, "SUCCESS");
  assertEquals(seen, ["POST https://cf.test/pg/orders/o_1/refunds", "GET https://cf.test/pg/orders/o_1/refunds/r-1"]);
  const failing = (() => Promise.resolve(new Response("bad", { status: 500 }))) as typeof fetch;
  await assertRejects(() => createCashfreeRefund(cfg, "o_1", 8000, "r-1", "note", failing), Error, "CASHFREE_REFUND_FAILED");
});

Deno.test("the demo store's test mode (0116): the test keys, or test main keys, never live keys", async () => {
  const live = { CASHFREE_APP_ID: "live_app", CASHFREE_SECRET_KEY: "live_secret", CASHFREE_ENV: "production", SITE_URL: "https://rationmart.in" };
  // Live keys only: the demo store gets no online payment, real stores pay live.
  assertEquals(cashfreeTestConfigFromEnv(env(live)), null);
  assertEquals(chosenGateway(env(live), true), null);
  assertEquals(chosenGateway(env(live)), "cashfree");
  assertEquals(paymentOptions(env(live), ALL_PAYMENTS_ON, true).online, false);
  await assertRejects(() => Promise.resolve().then(() => cashfreeConfigFor(env(live), true)), Error, "CASHFREE_NOT_CONFIGURED");
  // With the test keys: test mode in the sandbox, the live keys untouched.
  const both = { ...live, CASHFREE_TEST_APP_ID: "test_app", CASHFREE_TEST_SECRET_KEY: "test_secret" };
  const t = cashfreeConfigFor(env(both), true);
  assertEquals([t.appId, t.secretKey, t.env, t.baseUrl, t.hostedUrl], ["test_app", "test_secret", "sandbox", "https://sandbox.cashfree.com/pg", "https://rationmart.in/pay/cashfree"]);
  assertEquals(cashfreeConfigFor(env(both), false).env, "production");
  assertEquals(paymentOptions(env(both), ALL_PAYMENTS_ON, true), { ...paymentOptions(env(both)), provider: "cashfree" });
  assertEquals(gatewayConfigs(env(both)).cashfreeTest?.appId, "test_app");
  // Main keys that are test keys themselves serve the demo store too.
  const sandbox = { CASHFREE_APP_ID: "sb_app", CASHFREE_SECRET_KEY: "sb_secret" };
  assertEquals(cashfreeConfigFor(env(sandbox), true).appId, "sb_app");
  // A Razorpay-only system: the demo store still never pays live.
  assertEquals(chosenGateway(env({ RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "s" }), true), null);
});
