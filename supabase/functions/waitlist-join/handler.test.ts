import { assertEquals, assertNotEquals } from "jsr:@std/assert@1";

import { turnstileVerify } from "../login-code/handler.ts";
import { handleWaitlistJoin, type JoinArgs, keyedHash, type WaitlistDeps } from "./handler.ts";

const fake = (opts: { checkOn?: boolean; good?: string; status?: string; throws?: string } = {}) => {
  const calls: string[] = [];
  const joins: JoinArgs[] = [];
  const deps: WaitlistDeps = {
    checkOn: opts.checkOn ?? true,
    verify: (token, ip) => {
      calls.push(`verify ${token} ${ip}`);
      return Promise.resolve(token === (opts.good ?? "good-token"));
    },
    hash: (text) => Promise.resolve(`h(${text})`),
    join: (args) => {
      joins.push(args);
      if (opts.throws) return Promise.reject(new Error(opts.throws));
      return Promise.resolve({ status: opts.status ?? "joined" });
    },
  };
  return { deps, calls, joins };
};

const form = { name: "Ravi", phone: "98765 43210", area: "Kondapur", consent: true, device: "browser-1234" };

Deno.test("the website: a confirmed token joins, with hashed ids and the person's details", async () => {
  const { deps, calls, joins } = fake();
  const a = await handleWaitlistJoin(deps, { ...form, from: "web", token: "good-token", lat: 17.4, lng: 78.3, pincode: "500084" }, "1.2.3.4");
  assertEquals(a, { status: 200, body: { status: "joined" } });
  assertEquals(calls, ["verify good-token 1.2.3.4"]);
  assertEquals(joins[0], {
    p_name: "Ravi", p_phone: "98765 43210", p_area: "Kondapur", p_lat: 17.4, p_lng: 78.3, p_pincode: "500084",
    p_source: "web", p_device: "h(device:browser-1234)", p_network: "h(ip:1.2.3.4)", p_consent: true,
  });
});

Deno.test("the website: no token, a bad one or a huge one is refused before anything is saved", async () => {
  for (const token of [undefined, "", "used-token", "x".repeat(5000)]) {
    const { deps, joins } = fake();
    const a = await handleWaitlistJoin(deps, { ...form, from: "web", token }, "1.2.3.4");
    assertEquals(a.status, 400);
    assertEquals(a.body.code, "captcha_failed");
    assertEquals(joins.length, 0);
  }
});

Deno.test("the website on a system without the check: joins without a token", async () => {
  const { deps, calls, joins } = fake({ checkOn: false });
  const a = await handleWaitlistJoin(deps, { ...form, from: "web" }, null);
  assertEquals(a.status, 200);
  assertEquals(calls, []);
  assertEquals(joins[0].p_network, null);
});

Deno.test("the app is never asked for the check", async () => {
  const { deps, calls } = fake();
  const a = await handleWaitlistJoin(deps, { ...form, from: "app", device: "install-abcdef" }, "1.2.3.4");
  assertEquals(a, { status: 200, body: { status: "joined" } });
  assertEquals(calls, []);
});

Deno.test("already on the list, and the daily limit", async () => {
  assertEquals(await handleWaitlistJoin(fake({ status: "already" }).deps, { ...form, from: "app" }, null), { status: 200, body: { status: "already" } });
  assertEquals(await handleWaitlistJoin(fake({ status: "limited" }).deps, { ...form, from: "app" }, null), { status: 429, body: { error: "DAILY_LIMIT" } });
});

Deno.test("the database's refusals come back as their codes; anything else is not shown", async () => {
  assertEquals(await handleWaitlistJoin(fake({ throws: "INVALID_PHONE" }).deps, { ...form, from: "app" }, null), { status: 400, body: { error: "INVALID_PHONE" } });
  assertEquals(await handleWaitlistJoin(fake({ throws: "connection reset by peer" }).deps, { ...form, from: "app" }, null), { status: 500, body: { error: "INTERNAL" } });
});

Deno.test("where it came from and the device id are needed", async () => {
  for (const b of [{ ...form }, { ...form, from: "sms" }, { ...form, from: "app", device: "short" }, { ...form, from: "app", device: "x".repeat(129) }, null]) {
    const { deps, joins } = fake();
    assertEquals((await handleWaitlistJoin(deps, b, null)).body, { error: "BAD_REQUEST" });
    assertEquals(joins.length, 0);
  }
});

Deno.test("the keyed hash: the same text gives the same hex, another key another one", async () => {
  const a = await keyedHash("k1", "ip:1.2.3.4");
  assertEquals(a, await keyedHash("k1", "ip:1.2.3.4"));
  assertEquals(/^[0-9a-f]{64}$/.test(a), true);
  assertNotEquals(a, await keyedHash("k2", "ip:1.2.3.4"));
  assertNotEquals(a, await keyedHash("k1", "ip:1.2.3.5"));
});

Deno.test("a login token is not accepted for the waitlist, nor the other way round", async () => {
  const answer = (action: string) => () => Promise.resolve(new Response(JSON.stringify({ success: true, action })));
  assertEquals(await turnstileVerify("s", "t", null, answer("waitlist") as typeof fetch, "waitlist"), true);
  assertEquals(await turnstileVerify("s", "t", null, answer("login") as typeof fetch, "waitlist"), false);
  assertEquals(await turnstileVerify("s", "t", null, answer("waitlist") as typeof fetch), false);
  assertEquals(await turnstileVerify("s", "t", null, answer("login") as typeof fetch), true);
});

// b2border build (0151): the business list.
Deno.test("the business list: the tag, with the business name and type when given", async () => {
  const { deps, joins } = fake({ checkOn: false });
  await handleWaitlistJoin(deps, { ...form, from: "app", business: true, business_name: "  Annapurna Tiffins ", business_type: "tiffin" }, null);
  assertEquals([joins[0].p_business, joins[0].p_business_name, joins[0].p_business_type], [true, "Annapurna Tiffins", "tiffin"]);
  await handleWaitlistJoin(deps, { ...form, from: "app", business: true, business_name: "", business_type: null }, null);
  assertEquals([joins[1].p_business, joins[1].p_business_name, joins[1].p_business_type], [true, null, null]);
  await handleWaitlistJoin(deps, { ...form, from: "app", business: "yes" }, null);
  assertEquals("p_business" in joins[2], false);
});

// waitlist build (0175, point 132): the app's notification token goes with its sign-up; the website's never.
Deno.test("the app's notification token is passed on; the website's is dropped; the database's SPOT_REQUIRED comes back", async () => {
  const app = fake();
  await handleWaitlistJoin(app.deps, { ...form, from: "app", device: "install-abcdef", lat: 17.4, lng: 78.3, push_token: " ExponentPushToken[abc] " }, null);
  assertEquals(app.joins[0].p_push_token, "ExponentPushToken[abc]");
  const none = fake();
  await handleWaitlistJoin(none.deps, { ...form, from: "app", device: "install-abcdef", lat: 17.4, lng: 78.3, push_token: "   " }, null);
  assertEquals("p_push_token" in none.joins[0], false);
  const web = fake({ checkOn: false });
  await handleWaitlistJoin(web.deps, { ...form, from: "web", push_token: "ExponentPushToken[abc]" }, null);
  assertEquals("p_push_token" in web.joins[0], false);
  const spot = fake({ throws: "SPOT_REQUIRED" });
  assertEquals(await handleWaitlistJoin(spot.deps, { ...form, from: "app", device: "install-abcdef" }, null), { status: 400, body: { error: "SPOT_REQUIRED" } });
});
