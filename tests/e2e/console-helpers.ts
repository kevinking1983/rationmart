import crypto from "node:crypto";

import { expect, type Locator, type Page } from "@playwright/test";

import { TEST_OTP, addToCart, ossEnv } from "./helpers";

/** The Business Console (Console 1), started beside the website: `next start -p 3001` in apps/admin. */
export const CONSOLE_URL = (process.env.E2E_CONSOLE_URL ?? "http://127.0.0.1:3001").replace(/\/$/, "");

// Test numbers with the fixed code 123456 (supabase/config.toml, [auth.sms.test_otp]).
export const ADMIN_PHONE = "9999900004";
export const CONSOLE_CUSTOMER_PHONE = "9999900002";
/** The rider the simulator uses too (infra/opensource/simulate-rider.mjs). */
export const RIDER_PHONE = "9999900003";
export const RIDER_NAME = "Sim Rider";

/** The service key's REST and Auth admin calls: test set-up only, never what a screen does. */
export const service = async <T>(pathAndQuery: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> => {
  const env = ossEnv();
  const res = await fetch(`${env.SUPABASE_URL}${pathAndQuery}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(init.prefer ? { Prefer: init.prefer } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${pathAndQuery}: HTTP ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
};

/**
 * A person with a login and the given role and name: created through Auth's admin API when the
 * number has no account yet (the Console never creates accounts at login), then the profile set.
 */
export const ensurePerson = async (phone: string, role: "admin" | "rider" | "partner" | "customer", fullName: string): Promise<{ id: string; name: string }> => {
  const e164 = `91${phone}`;
  const find = () => service<{ id: string }[]>(`/rest/v1/profiles?phone=eq.${e164}&select=id`);
  let [profile] = await find();
  if (!profile) {
    await service("/auth/v1/admin/users", { method: "POST", body: { phone: e164, phone_confirm: true } });
    // The profile row is made by the database when the Auth user is created.
    await expect.poll(async () => (await find()).length, { timeout: 15_000, message: `profile for ${e164}` }).toBe(1);
    [profile] = await find();
  }
  await service(`/rest/v1/profiles?id=eq.${profile.id}`, { method: "PATCH", body: { role, full_name: fullName }, prefer: "return=minimal" });
  return { id: profile.id, name: fullName };
};

/** Removes the person's authenticators, so each run sets up two-step login from the start (also after a retry). */
export const removeAuthenticators = async (userId: string) => {
  const factors = await service<{ id: string }[] | { factors?: { id: string }[] }>(`/auth/v1/admin/users/${userId}/factors`);
  const list = Array.isArray(factors) ? factors : (factors?.factors ?? []);
  for (const f of list) await service(`/auth/v1/admin/users/${userId}/factors/${f.id}`, { method: "DELETE" });
};

const base32Decode = (secret: string): Buffer => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/[\s=]/g, "").toUpperCase()) {
    const v = alphabet.indexOf(c);
    if (v < 0) throw new Error(`not a base32 key: ${secret}`);
    bits += v.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
};

/** The 6-digit code an authenticator app shows for this key (RFC 6238: SHA-1, 30-second steps). */
export const totp = (secret: string, at = Date.now()): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = crypto.createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
};

/**
 * Logs in to the Console as an admin: the phone code, then two-step login set up afresh with the
 * key the screen shows (as a person types it into their authenticator app).
 */
export const consoleLogin = async (page: Page, admin: { id: string }, phone = ADMIN_PHONE) => {
  await removeAuthenticators(admin.id);
  await page.goto(`${CONSOLE_URL}/login`);
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Send OTP" }).click();
  await page.getByLabel("6-digit OTP").fill(TEST_OTP);
  await page.getByRole("button", { name: "Verify" }).click();

  await expect(page.getByRole("heading", { name: "Set up two-step login" })).toBeVisible({ timeout: 30_000 });
  const key = (await page.locator("code").first().textContent())?.trim() ?? "";
  expect(key, "authenticator key on the set-up screen").toMatch(/^[A-Z2-7]+=*$/);
  // A code about to change could expire on its way: wait for the next 30-second step.
  if (Date.now() % 30_000 > 26_000) await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 500);
  await page.getByLabel("6-digit code").fill(totp(key));
  await page.getByRole("button", { name: "Turn on two-step login" }).click();
  // reports build (0142): admins land on the morning page.
  await expect(page.getByRole("heading", { name: "Good morning" })).toBeVisible({ timeout: 30_000 });
};

/** Through the website, as the customer: one item (quantity units, enough for the ₹99 minimum), cash on delivery. Returns the order's id and number. */
export const placeCashOrder = async (page: Page, productName: string, quantity = 1): Promise<{ id: string; number: string }> => {
  await page.goto("/");
  await addToCart(page, productName, quantity);
  await page.getByRole("button", { name: new RegExp(`^Cart, ${quantity} item`) }).click();
  await page.getByRole("link", { name: "Go to checkout" }).click();
  // Choose cash once the payment options have loaded, and see that it stuck (the button turns into
  // "Place order") before ordering. Since 0095 checkout shows no payment choice until the options are
  // known and a click on a ticked option counts, so the first try sticks; the retry stays only as a
  // guard against a slow page and should never be needed.
  await expect(page.getByRole("button", { name: "More ways to pay" })).toBeVisible();
  await expect(async () => {
    await page.getByLabel("Cash on delivery").check();
    await expect(page.getByRole("button", { name: /^Place order/ })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByRole("button", { name: /^Place order/ }).click();
  await page.waitForURL(/\/account\/orders\/[0-9a-f-]{36}/, { timeout: 60_000 });
  await expect(page.getByText("Order placed.")).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const heading = await page.getByRole("heading", { name: /Order #RT\d{14}/ }).textContent();
  const number = heading?.match(/RT\d{14}/)?.[0];
  expect(number, "order number on the order page").toBeTruthy();
  return { id, number: number! };
};

/** A column of the Console's order board ("New", "Preparing", "Ready", "Out for delivery"). */
export const boardColumn = (page: Page, title: string): Locator =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: new RegExp(`^${title} ?\\(\\d+\\)$`) }) });

/** An order's card on the board. */
export const boardCard = (page: Page, orderNumber: string): Locator =>
  page.locator("div.rounded-card").filter({ has: page.getByRole("link", { name: `#${orderNumber}`, exact: true }) });

/** A titled card on a Console page ("Record goods in or out", "Physical count"). */
export const consoleCard = (page: Page, title: string): Locator =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
