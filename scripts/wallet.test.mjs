// The Wallet switch (0114, packages/api/src/wallet.ts): what a help request asks, what it saves, and
// where the Console's refund form starts. Pure functions; the database's side is supabase/tests/wallet-switch.sql.
// Run: node --test scripts/wallet.test.mjs
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const W = await import("../packages/api/src/wallet.ts");

test("a help request asks nothing while the wallet is Off, and always asks (nothing chosen) while On", () => {
  assert.deepEqual(W.refundChoices(false), []);
  assert.deepEqual(W.refundChoices(true), ["original", "wallet", "coupon"]);
  // Off: nothing is saved, so the database keeps "back to how they paid".
  assert.equal(W.refundAnswer(false, "wallet"), undefined);
  assert.equal(W.refundAnswer(false, "coupon"), undefined);
  // On: the customer's answer, or nothing when they did not answer.
  assert.equal(W.refundAnswer(true, "wallet"), "wallet");
  assert.equal(W.refundAnswer(true, "original"), "original");
  assert.equal(W.refundAnswer(true, null), undefined);
});

test("the Console starts from the customer's answer, else back to how they paid, never the wallet while Off", () => {
  const d = W.defaultRefundDestination;
  assert.equal(d({ preference: "wallet", canOriginal: true, walletOn: true }), "wallet");
  assert.equal(d({ preference: "wallet", canOriginal: true, walletOn: false }), "original");
  assert.equal(d({ preference: "wallet", canOriginal: false, walletOn: false }), "manual", "a cash order: bank or UPI transfer");
  assert.equal(d({ preference: "original", canOriginal: false, walletOn: true }), "manual");
  assert.equal(d({ preference: "original", canOriginal: false, walletOn: true, paidFromWallet: true }), "wallet", "paid from the wallet: that is its source");
  assert.equal(d({ preference: "original", canOriginal: false, walletOn: false, paidFromWallet: true }), "manual");
  assert.equal(d({ preference: "coupon", canOriginal: true, walletOn: false }), "coupon");
  assert.equal(d({ preference: null, canOriginal: true, walletOn: true }), "original");
});

test("back to how they paid, in the customer's words; the store-credit line; the switch's error", () => {
  assert.match(W.refundToSourceText("upi"), /UPI, card or bank/);
  assert.match(W.refundToSourceText("cod"), /bank or UPI transfer/);
  assert.match(W.refundToSourceText("ration_wallet"), /wallet/);
  assert.equal(W.WALLET_STORE_CREDIT, "Store credit: spent only on RationMart; it cannot be withdrawn or transferred.");
  assert.ok(W.describeWalletError({ message: "WALLET_OFF" }));
  assert.equal(W.describeWalletError({ message: "OTHER" }), null);
});

test("the switch reads Off when it cannot be read", async () => {
  const api = (rpc) => W.createWalletApi({ rpc });
  assert.equal(await api(async () => ({ data: true, error: null })).isOn(), true);
  assert.equal(await api(async () => ({ data: false, error: null })).isOn(), false);
  assert.equal(await api(async () => ({ data: null, error: { message: "down" } })).isOn(), false);
  assert.equal(await api(async () => { throw new Error("offline"); }).isOn(), false);
});

test("the legal pages say nothing of the wallet while it is Off, and keep their wallet parts while On", async () => {
  const L = await import("../packages/shared/src/legal.ts");
  const { COMPANY } = await import("../packages/shared/src/company.ts");
  for (const key of L.LEGAL_PAGE_KEYS) {
    const off = L.legalPage(key, COMPANY, { wallet: false });
    const text = off.sections.map((s) => [s.heading ?? "", ...s.body].join(" ")).join(" ");
    assert.ok(!/wallet/i.test(text), `${key} mentions the wallet while Off: ${text.match(/[^.]*wallet[^.]*/i)?.[0]}`);
    const on = L.legalPage(key, COMPANY, { wallet: true });
    assert.ok(on.sections.length >= off.sections.length);
  }
  assert.ok(L.legalPage("refunds", COMPANY, { wallet: true }).sections.some((s) => s.wallet), "the refunds page has its wallet part");
});
