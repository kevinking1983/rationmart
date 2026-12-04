import { assertEquals } from "jsr:@std/assert@1";

import { clientIp, handleLoginCode, type LoginCodeDeps, loginCodePhone, turnstileVerify } from "./handler.ts";

const fake = (opts: { on?: boolean; good?: string; refuse?: { message: string; status?: number; code?: string } } = {}) => {
  const calls: string[] = [];
  const deps: LoginCodeDeps = {
    on: opts.on ?? true,
    verify: (token, ip) => {
      calls.push(`verify ${token} ${ip}`);
      return Promise.resolve(token === (opts.good ?? "good-token"));
    },
    sendCode: (phone, create, ip) => {
      calls.push(`send ${phone} ${create} ${ip}`);
      return Promise.resolve(opts.refuse ?? null);
    },
  };
  return { deps, calls };
};

Deno.test("off on a system without the secret: nothing is checked or sent", async () => {
  const { deps, calls } = fake({ on: false });
  const a = await handleLoginCode(deps, { phone: "9876543210", token: "good-token" }, "1.2.3.4");
  assertEquals(a.status, 404);
  assertEquals(calls, []);
});

Deno.test("a confirmed token sends the code, for the person's address", async () => {
  const { deps, calls } = fake();
  const a = await handleLoginCode(deps, { phone: "+91 98765 43210", token: "good-token" }, "1.2.3.4");
  assertEquals(a, { status: 200, body: { sent: true } });
  assertEquals(calls, ["verify good-token 1.2.3.4", "send +919876543210 true 1.2.3.4"]);
});

Deno.test("the Console asks without making new accounts", async () => {
  const { deps, calls } = fake();
  await handleLoginCode(deps, { phone: "919876543210", token: "good-token", shouldCreateUser: false }, null);
  assertEquals(calls.at(-1), "send +919876543210 false null");
});

Deno.test("no token, a bad token or a huge one: no code, and the pages say to finish the check", async () => {
  for (const token of [undefined, "", "used-token", "x".repeat(5000)]) {
    const { deps, calls } = fake();
    const a = await handleLoginCode(deps, { phone: "9876543210", token }, null);
    assertEquals(a.status, 400);
    assertEquals(a.body.code, "captcha_failed");
    assertEquals(calls.some((c) => c.startsWith("send")), false);
  }
});

Deno.test("a bad number is refused before the check", async () => {
  const { deps, calls } = fake();
  const a = await handleLoginCode(deps, { phone: "12345", token: "good-token" }, null);
  assertEquals(a.status, 400);
  assertEquals(calls, []);
});

Deno.test("the login service's refusal comes back in its own words", async () => {
  const { deps } = fake({ refuse: { message: "Signups not allowed for otp", status: 422, code: "otp_disabled" } });
  const a = await handleLoginCode(deps, { phone: "9876543210", token: "good-token", shouldCreateUser: false }, null);
  assertEquals(a, { status: 422, body: { error: "otp_disabled", code: "otp_disabled", message: "Signups not allowed for otp" } });
});

Deno.test("phones and addresses", () => {
  assertEquals(loginCodePhone("98765 43210"), "+919876543210");
  assertEquals(loginCodePhone("+919876543210"), "+919876543210");
  assertEquals(loginCodePhone("5000000001"), "+915000000001");
  assertEquals(loginCodePhone("4876543210"), null);
  assertEquals(loginCodePhone(null), null);
  assertEquals(clientIp(new Headers({ "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" })), "1.1.1.1");
  assertEquals(clientIp(new Headers({ "x-forwarded-for": "2.2.2.2, 10.0.0.1" })), "2.2.2.2");
  assertEquals(clientIp(new Headers()), null);
});

Deno.test("Cloudflare's answer: success and the login action only", async () => {
  const answer = (body: unknown, ok = true) => (() => Promise.resolve(new Response(JSON.stringify(body), { status: ok ? 200 : 500 }))) as unknown as typeof fetch;
  assertEquals(await turnstileVerify("s", "t", null, answer({ success: true, action: "login" })), true);
  assertEquals(await turnstileVerify("s", "t", null, answer({ success: true })), true);
  assertEquals(await turnstileVerify("s", "t", null, answer({ success: true, action: "other" })), false);
  assertEquals(await turnstileVerify("s", "t", null, answer({ success: false })), false);
  assertEquals(await turnstileVerify("s", "t", null, answer({}, false)), false);
  const down = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
  assertEquals(await turnstileVerify("s", "t", "1.1.1.1", down), false);
});

Deno.test("build pay (P9): the human check carries a time limit; a time-out refuses the code", async () => {
  let signal: AbortSignal | null | undefined;
  const f = ((_url: string, init?: RequestInit) => {
    signal = init?.signal;
    return Promise.resolve(Response.json({ success: true, action: "login" }));
  }) as unknown as typeof fetch;
  assertEquals(await turnstileVerify("s", "t", null, f), true);
  assertEquals(signal instanceof AbortSignal, true);
  const slow = (() => Promise.reject(new DOMException("timed out", "TimeoutError"))) as unknown as typeof fetch;
  assertEquals(await turnstileVerify("s", "t", null, slow), false);
});
