import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";

import { handleReviewerLogin, handleReviewerPrepare, type PrepareDeps, randomPassword, type ReviewerDeps, reviewerPhone } from "./handler.ts";

/** A fake system: one reviewer login (919000000001, code 480913, customer app). */
const fake = (opts: { allowed?: boolean; userId?: string | null; signInFails?: boolean } = {}) => {
  const passwords: string[] = [];
  const calls: string[] = [];
  let n = 0;
  const deps: ReviewerDeps = {
    allowed: opts.allowed ?? true,
    check: (phone, code, app) => {
      calls.push(`check ${phone} ${app}`);
      return Promise.resolve(phone === "919000000001" && code === "480913" && app === "customer"
        ? { ok: true, login_id: "login-1", user_id: opts.userId === undefined ? "user-1" : opts.userId, phone }
        : { ok: false });
    },
    createUser: (phone) => {
      calls.push(`create ${phone}`);
      return Promise.resolve("user-new");
    },
    confirmPhone: (userId) => {
      calls.push(`confirm ${userId}`);
      return Promise.resolve();
    },
    setPassword: (userId, password) => {
      passwords.push(`${userId}:${password}`);
      return Promise.resolve();
    },
    signIn: (phone, password) => {
      calls.push(`sign in ${phone}`);
      if (opts.signInFails) return Promise.reject(new Error("refused"));
      assert(passwords.at(-1)?.endsWith(`:${password}`), "signs in with the password just set");
      return Promise.resolve({ access_token: "at", refresh_token: "rt", expires_in: 3600, token_type: "bearer" });
    },
    ready: (loginId, userId) => {
      calls.push(`ready ${loginId} ${userId}`);
      return Promise.resolve({ test_order: null });
    },
    randomPassword: () => `pw${++n}`,
  };
  return { deps, passwords, calls };
};

Deno.test("only where the system allows it", async () => {
  const { deps, calls } = fake({ allowed: false });
  const a = await handleReviewerLogin(deps, { phone: "+919000000001", code: "480913", app: "customer" });
  assertEquals(a.status, 404);
  assertEquals(calls, [], "nothing is checked or logged");
});

Deno.test("the right code opens a session; the password used is replaced at once", async () => {
  const { deps, passwords, calls } = fake();
  const a = await handleReviewerLogin(deps, { phone: "+919000000001", code: "480913", app: "customer" });
  assertEquals(a.status, 200);
  assertEquals(a.body.access_token, "at");
  assertEquals(a.body.refresh_token, "rt");
  assertEquals(passwords, ["user-1:pw1", "user-1:pw2"]);
  assertEquals(calls, ["check 919000000001 customer", "confirm user-1", "sign in 919000000001", "ready login-1 user-1"]);
});

Deno.test("a reviewer's first login makes the account", async () => {
  const { deps, calls } = fake({ userId: null });
  const a = await handleReviewerLogin(deps, { phone: "9000000001", code: "480913", app: "customer" });
  assertEquals(a.status, 200);
  assertEquals(calls[1], "create 919000000001");
  assertEquals(calls[2], "confirm user-new");
  assertEquals(calls.at(-1), "ready login-1 user-new");
});

Deno.test("wrong code, other number, wrong app: the same answer, no session", async () => {
  for (const body of [
    { phone: "9000000001", code: "480914", app: "customer" },
    { phone: "9999900001", code: "480913", app: "customer" },
    { phone: "9000000001", code: "480913", app: "delivery" },
  ]) {
    const { deps, passwords } = fake();
    const a = await handleReviewerLogin(deps, body);
    assertEquals(a, { status: 401, body: { error: "WRONG_CODE", message: "That code did not match." } });
    assertEquals(passwords, []);
  }
});

Deno.test("a bad request is refused before any check", async () => {
  for (const body of [null, {}, { phone: "123", code: "480913", app: "customer" }, { phone: "9000000001", code: "48091", app: "customer" }, { phone: "9000000001", code: "480913", app: "admin" }]) {
    const { deps, calls } = fake();
    assertEquals((await handleReviewerLogin(deps, body)).status, 400);
    assertEquals(calls, []);
  }
});

Deno.test("a failed sign-in still replaces the password", async () => {
  const { deps, passwords } = fake({ signInFails: true });
  let failed = false;
  try {
    await handleReviewerLogin(deps, { phone: "9000000001", code: "480913", app: "customer" });
  } catch {
    failed = true;
  }
  assert(failed);
  assertEquals(passwords, ["user-1:pw1", "user-1:pw2"]);
});

Deno.test("phones and passwords", () => {
  assertEquals(reviewerPhone("+91 90000 00001"), "919000000001");
  assertEquals(reviewerPhone("9000000001"), "919000000001");
  assertEquals(reviewerPhone("5000000001"), null);
  const a = randomPassword(), b = randomPassword();
  assertNotEquals(a, b);
  assert(a.length >= 30);
});

const LOGIN = "6f1c3c1e-2b1a-4c55-9d7e-0a1b2c3d4e5f";
const prep = (opts: { allowed?: boolean; admin?: boolean; info?: { phone: string; app: "customer" | "delivery"; has_account: boolean } | null } = {}) => {
  const calls: string[] = [];
  const deps: PrepareDeps = {
    allowed: opts.allowed ?? true,
    isAdmin: (id) => Promise.resolve((calls.push(`admin? ${id}`), opts.admin ?? true)),
    info: (id) => Promise.resolve((calls.push(`info ${id}`), opts.info === undefined ? { phone: "919000000002", app: "delivery", has_account: false } : opts.info)),
    createUser: (phone) => Promise.resolve((calls.push(`create ${phone}`), "user-new")),
  };
  return { deps, calls };
};

Deno.test("prepare: an admin who passed the second step makes the delivery reviewer's account", async () => {
  const { deps, calls } = prep();
  const a = await handleReviewerPrepare(deps, { id: "admin-1", twoStepOk: true }, { prepare: LOGIN });
  assertEquals(a, { status: 200, body: { made: true } });
  assertEquals(calls, ["admin? admin-1", `info ${LOGIN}`, "create 919000000002"]);
});

Deno.test("prepare: nothing is made twice, for a staff number or a login that is not there", async () => {
  const had = prep({ info: { phone: "919000000002", app: "delivery", has_account: true } });
  assertEquals((await handleReviewerPrepare(had.deps, { id: "a", twoStepOk: true }, { prepare: LOGIN })).body, { made: false });
  const none = prep({ info: null });
  assertEquals((await handleReviewerPrepare(none.deps, { id: "a", twoStepOk: true }, { prepare: LOGIN })).status, 404);
  for (const c of [had.calls, none.calls]) assertEquals(c.some((x) => x.startsWith("create")), false);
});

Deno.test("prepare: refused on other systems, without a login, before the second step, for others than admins", async () => {
  const cases: [Parameters<typeof prep>[0], { id: string; twoStepOk: boolean } | null, unknown, number][] = [
    [{ allowed: false }, { id: "a", twoStepOk: true }, { prepare: LOGIN }, 404],
    [{}, null, { prepare: LOGIN }, 401],
    [{}, { id: "a", twoStepOk: false }, { prepare: LOGIN }, 403],
    [{ admin: false }, { id: "a", twoStepOk: true }, { prepare: LOGIN }, 403],
    [{}, { id: "a", twoStepOk: true }, { prepare: "not-an-id" }, 400],
  ];
  for (const [opts, caller, body, status] of cases) {
    const { deps, calls } = prep(opts);
    assertEquals((await handleReviewerPrepare(deps, caller, body)).status, status);
    assertEquals(calls.some((x) => x.startsWith("create")), false);
  }
});
