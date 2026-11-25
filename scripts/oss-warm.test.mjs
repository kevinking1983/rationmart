// The local stack warms every server function before tests (scripts/oss-lib.mjs warmFunctions):
// a function counts as warm after two replies of its own in a row; a gateway or boot error, or no
// reply, starts the count again (the browser tests once failed while payment-options still booted).
import assert from "node:assert/strict";
import test from "node:test";

import { functionNames, warmFunctions } from "./oss-lib.mjs";

const reply = (status, body = "ok") => ({ status, text: async () => body });

test("every function folder is warmed, _shared and files are not", () => {
  const names = functionNames();
  assert.ok(names.includes("payment-options") && names.includes("place-order"));
  assert.ok(!names.includes("_shared"));
  assert.ok(names.every((n) => !n.includes(".")));
});

test("warm after two good replies in a row; boot errors and failures start again; never-warm names are returned", async () => {
  const script = {
    quick: [reply(200), reply(200)],
    slow: [new Error("ECONNRESET"), reply(503, "BOOT_ERROR"), reply(200), reply(500, '{"code":"WORKER_ERROR"}'), reply(200), reply(401)],
    dead: Array.from({ length: 50 }, () => reply(502)),
  };
  const calls = [];
  const fetchImpl = async (url, init) => {
    const name = url.split("/").pop();
    calls.push([name, init.method]);
    const next = script[name].shift() ?? reply(502);
    if (next instanceof Error) throw next;
    return next;
  };
  const cold = await warmFunctions("http://api", "anon", ["quick", "slow", "dead"], { seconds: 0.2, fetchImpl, pause: 1 });
  assert.deepEqual(cold, ["dead"]);
  assert.equal(calls.filter(([n]) => n === "quick").length, 2);
  assert.equal(calls.filter(([n]) => n === "slow").length, 6, "a 401 is the function's own answer: warm");
  assert.ok(calls.every(([, m]) => m === "OPTIONS"), "only harmless OPTIONS requests");
});
