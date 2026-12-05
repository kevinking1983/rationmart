import { execFileSync } from "node:child_process";
import crypto from "node:crypto";

import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { ADMIN_PHONE, CONSOLE_URL, consoleLogin, ensurePerson } from "./console-helpers";
import { TEST_OTP, ossEnv } from "./helpers";

// journeys build (point 213): what the browser journeys of every built flow share (console-*.spec.ts,
// storefront-journeys.spec.ts). Each journey makes its own data with the run's tag and logs in afresh, so
// it runs alone, in any order, and again after a retry.

// Test numbers with the fixed code 123456 (supabase/config.toml, [auth.sms.test_otp]), one per journey
// that logs someone in besides the admin, so no journey changes another's person.
/** The customer whose home is vegetarian (storefront-journeys.spec.ts). */
export const VEG_CUSTOMER_PHONE = "9999900006";
/** The owner of the seeded wholesale shop RT01, on the partner Console (console-b2b.spec.ts). */
export const PARTNER_PHONE = "9999900007";
/** The rider who confirms a cash handover in the delivery app (console-money.spec.ts). */
export const CASH_RIDER_PHONE = "9999900008";
/** The business that sets up a standing order on the website (console-b2b.spec.ts). */
export const BUSINESS_PHONE = "9999900009";

/** A tag for this run's rows: 5 capital letters and digits (names and store codes). */
export const runTag = (): string => crypto.randomBytes(8).readBigUInt64BE().toString(36).toUpperCase().slice(-5).padStart(5, "0");

/**
 * Runs a plant (journey-plants.ts) on the stack's database and returns the JSON it prints. The database runs
 * in Docker (supabase_db_ration, as npm run oss:start makes it), so psql runs there with the SQL on stdin, as
 * scripts/oss-start.mjs does, as supabase_admin: rows written as the stores leave them, with the triggers off
 * (session_replication_role), need the superuser (as scripts/system/stack.mjs and ration-test's push do).
 * E2E_DB_URL runs a local psql against another database instead (a superuser's URL).
 */
export const plant = <T = Record<string, unknown>>(sql: string): T => {
  const flags = ["-v", "ON_ERROR_STOP=1", "-At", "-q"];
  const url = process.env.E2E_DB_URL;
  const [cmd, args] = url ? ["psql", [url, ...flags]] : ["docker", ["exec", "-i", "supabase_db_ration", "psql", "-U", "supabase_admin", "-d", "postgres", ...flags]];
  let out: string;
  try {
    out = execFileSync(cmd, args, { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 60_000 });
  } catch (e) {
    throw new Error(`planting the journey's data failed: ${(e as { stderr?: string }).stderr ?? String(e)}`);
  }
  const last = out.trim().split("\n").filter(Boolean).pop() ?? "null";
  return JSON.parse(last) as T;
};

/**
 * The Console in its own browser window, logged in as the admin (two-step login set up afresh). Its own
 * window: on one computer the website and the Console share the login cookie (same host, other port).
 */
export const adminConsole = async (browser: Browser): Promise<{ context: BrowserContext; page: Page; admin: { id: string; name: string } }> => {
  const admin = await ensurePerson(ADMIN_PHONE, "admin", "E2E Admin");
  const context = await browser.newContext();
  const page = await context.newPage();
  await consoleLogin(page, admin);
  return { context, page, admin };
};

/** A partner's login on the Console: the phone code only (two-step login is for admins and accountants). */
export const partnerLogin = async (page: Page, phone: string) => {
  await page.goto(`${CONSOLE_URL}/login`);
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Send OTP" }).click();
  await page.getByLabel("6-digit OTP").fill(TEST_OTP);
  await page.getByRole("button", { name: "Verify" }).click();
  // Partners land on their shop's dashboard.
  await page.waitForURL(/\/partner\/dashboard/, { timeout: 30_000 });
};

/**
 * Signed in with the phone code through Auth, as the delivery app does (its screens are native; the apps'
 * own journeys are tests/apps/journeys.test.mjs). For the rider's side of a journey the Console shows.
 */
export const appSignIn = async (phone: string): Promise<SupabaseClient> => {
  const env = ossEnv();
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const e164 = `+91${phone}`;
  const sent = await client.auth.signInWithOtp({ phone: e164 });
  expect(sent.error, `code for ${phone}`).toBeNull();
  const verified = await client.auth.verifyOtp({ phone: e164, token: TEST_OTP, type: "sms" });
  expect(verified.error, `login of ${phone}`).toBeNull();
  return client;
};

/** An Edge Function called without a login, as the website calls it (the anon key only). */
export const callFunction = async (name: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> => {
  const env = ossEnv();
  const res = await fetch(`${env.SUPABASE_URL}/functions/v1/${name}`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
};

/** A day in India as YYYY-MM-DD, days from today (the Console's date fields take this). */
export const istDay = (days = 0): string => new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** A store's label in the Console's location lists ("E2E Cash AB12C (Dark store · 10 min)"). */
export const locationLabel = (name: string, kind: "dark_store" | "godown"): string => `${name} (${kind === "godown" ? "Godown · 2 day" : "Dark store · 10 min"})`;

/**
 * A GSTIN with the right check character (as the website checks it, 0099): the state code, a PAN made from
 * the tag and "1Z", then the check character.
 */
export const gstinFor = (state: string, tag: string): string => {
  const letters = tag.replace(/[^A-Z]/g, "").padEnd(5, "Q").slice(0, 5);
  const body = `${state}${letters}${String(parseInt(tag, 36) % 10_000).padStart(4, "0")}F1Z`;
  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let sum = 0;
  [...body].forEach((c, i) => {
    const p = chars.indexOf(c) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  });
  return body + chars[(36 - (sum % 36)) % 36];
};

/** A titled card on a Console page whose title carries a count ("Waiting for you (3)"): a section with that heading. */
export const cardTitled = (page: Page, title: RegExp) => page.locator("section").filter({ has: page.getByRole("heading", { name: title }) });
