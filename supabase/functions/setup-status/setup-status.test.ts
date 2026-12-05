// needs build (point 209): the server's check for "Built, waiting for you".
// Run (in supabase/functions): deno test --allow-env --allow-read=. setup-status/
import { assertEquals } from "jsr:@std/assert@1";

import { deployedFrom, functionStates, keyStates } from "./check.ts";
import { FUNCTIONS, KEYS, NOT_KEYS } from "./lists.ts";

const env = (values: Record<string, string>) => (k: string) => values[k];

Deno.test("keys: present or missing only, never the value", () => {
  const secret = "sk_live_very_secret_123";
  const states = keyStates(env({ MSG91_AUTH_KEY: secret, CASHFREE_APP_ID: "  " }));
  const text = JSON.stringify(states);
  assertEquals(text.includes(secret), false);
  for (const s of states) assertEquals(Object.keys(s).sort(), ["does", "label", "name", "present", "waiting"]);
  const by = Object.fromEntries(states.map((s) => [s.name, s]));
  assertEquals(by.MSG91_AUTH_KEY.present, true);
  assertEquals(by.MSG91_AUTH_KEY.waiting, false);
  // Blank counts as missing.
  assertEquals(by.CASHFREE_APP_ID.present, false);
  assertEquals(by.CASHFREE_APP_ID.waiting, true);
  // Optional keys are never waiting.
  assertEquals(by.GEMINI_API_KEY.waiting, false);
});

Deno.test("keys: the other gateway's key stands in", () => {
  const by = Object.fromEntries(keyStates(env({ RAZORPAY_KEY_ID: "rzp", RAZORPAY_KEY_SECRET: "s" })).map((s) => [s.name, s]));
  assertEquals(by.CASHFREE_APP_ID.waiting, false);
  assertEquals(by.CASHFREE_SECRET_KEY.waiting, false);
  assertEquals(by.DATA_GOV_IN_API_KEY.waiting, true);
});

Deno.test("deployed: 404 and a runtime that cannot find the function mean not deployed", () => {
  assertEquals(deployedFrom(200, ""), true);
  assertEquals(deployedFrom(204, ""), true);
  assertEquals(deployedFrom(401, "UNAUTHENTICATED"), true);
  assertEquals(deployedFrom(405, ""), true);
  assertEquals(deployedFrom(404, '{"code":"NOT_FOUND","message":"Requested function was not found"}'), false);
  assertEquals(deployedFrom(500, '{"msg":"InvalidWorkerCreation: worker boot error: could not find an appropriate entrypoint"}'), false);
  assertEquals(deployedFrom(500, '{"error":"INTERNAL"}'), true);
});

Deno.test("functions: each address asked once, an answer in time decides", async () => {
  const asked: string[] = [];
  const states = await functionStates("http://kong:8000/", async (url, init) => {
    asked.push(`${init.method} ${url}`);
    if (url.endsWith("/what-if")) return new Response("Requested function was not found", { status: 404 });
    if (url.endsWith("/tax-invoice")) throw new Error("timed out");
    return new Response("ok", { status: 200 });
  });
  const by = Object.fromEntries(states.map((s) => [s.name, s.deployed]));
  assertEquals(by["what-if"], false);
  assertEquals(by["tax-invoice"], null);
  assertEquals(by["place-order"], true);
  assertEquals(by["setup-status"], true);
  assertEquals(asked.includes("OPTIONS http://kong:8000/functions/v1/place-order"), true);
  assertEquals(asked.some((a) => a.endsWith("/setup-status")), false);
  assertEquals(asked.length, FUNCTIONS.length - 1);
});

Deno.test("lists: every function folder is listed, and nothing else", async () => {
  const root = new URL("../", import.meta.url);
  const folders: string[] = [];
  for await (const e of Deno.readDir(root)) if (e.isDirectory && !e.name.startsWith("_") && !e.name.startsWith(".")) folders.push(e.name);
  assertEquals(FUNCTIONS.map((f) => f.name).sort(), folders.sort());
});

Deno.test("lists: every setting the functions read is a key or marked not a key", async () => {
  const root = new URL("../", import.meta.url);
  const names = new Set<string>();
  const walk = async (dir: URL) => {
    for await (const e of Deno.readDir(dir)) {
      if (e.isDirectory) await walk(new URL(`${e.name}/`, dir));
      else if (e.name.endsWith(".ts") && !/test/.test(e.name)) {
        const text = await Deno.readTextFile(new URL(e.name, dir));
        for (const m of text.matchAll(/(?:env\.get|env|Deno\.env\.get)\(\s*"([A-Z][A-Z0-9_]+)"/g)) names.add(m[1]);
      }
    }
  };
  await walk(root);
  const known = new Set([...KEYS.map((k) => k.name), ...NOT_KEYS]);
  assertEquals([...names].filter((n) => !known.has(n)).sort(), []);
  // No key is listed twice, and none is both a key and not a key.
  assertEquals(new Set(KEYS.map((k) => k.name)).size, KEYS.length);
  assertEquals(KEYS.filter((k) => NOT_KEYS.includes(k.name)).map((k) => k.name), []);
});
