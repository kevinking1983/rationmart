import { assertEquals } from "jsr:@std/assert@1";

import { handleAssign } from "./run.ts";

const post = (auth?: string) => new Request("http://x/assign-riders", { method: "POST", headers: auth ? { Authorization: auth } : {}, body: "{}" });
const result = { assigned: 2, waiting: 1, alerted: 0 };

Deno.test("only the database's service key starts a run, and it runs once", async () => {
  let runs = 0;
  const deps = { serviceKey: "svc", run: () => { runs++; return Promise.resolve(result); } };
  const ok = await handleAssign(post("Bearer svc"), deps);
  assertEquals(ok.status, 200);
  assertEquals(await ok.json(), result);
  assertEquals(runs, 1);
  assertEquals((await handleAssign(post("Bearer other"), deps)).status, 401);
  assertEquals((await handleAssign(post(), deps)).status, 401);
  assertEquals(runs, 1, "a refused call never runs");
});

Deno.test("a server without its key refuses everyone (an empty key never matches)", async () => {
  const deps = { serviceKey: undefined, run: () => Promise.resolve(result) };
  assertEquals((await handleAssign(post("Bearer undefined"), deps)).status, 401);
  assertEquals((await handleAssign(post("Bearer "), deps)).status, 401);
});

Deno.test("GET is refused, OPTIONS answered, a database error is an error", async () => {
  const deps = { serviceKey: "svc", run: () => Promise.reject(new Error("connection lost")) };
  assertEquals((await handleAssign(new Request("http://x/assign-riders"), deps)).status, 405);
  assertEquals((await handleAssign(new Request("http://x/assign-riders", { method: "OPTIONS" }), deps)).status, 200);
  const failed = await handleAssign(post("Bearer svc"), deps);
  assertEquals(failed.status, 500);
});
