import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.14";

import { ask, buildProviders, geminiPrices, LocalProvider, NoProviderAnswered, route } from "./providers.ts";
import { LIST_SCHEMA } from "./prompts.ts";

/** A stand-in for Ollama on this computer that answers with the given message content. */
const fakeOllama = (content: (body: Record<string, unknown>) => string) => {
  const seen: Record<string, unknown>[] = [];
  const server = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen: () => {} }, async (req) => {
    const url = new URL(req.url);
    if (url.pathname === "/api/tags") return Response.json({ models: [{ name: "gemma3:4b" }] });
    const body = await req.json();
    seen.push(body);
    return Response.json({ message: { content: content(body) }, prompt_eval_count: 120, eval_count: 30, done_reason: "stop" });
  });
  return { url: `http://127.0.0.1:${server.addr.port}`, seen, close: () => server.shutdown() };
};

const goodList = JSON.stringify({ lines: [{ as_written: "kandi pappu 1kg", quantity: 1, unit: "kg", search_terms: ["toor dal"] }], unreadable: [] });

Deno.test("the local model is asked for JSON in the schema, and its answer is checked", async () => {
  const ollama = fakeOllama(() => goodList);
  try {
    const p = new LocalProvider(ollama.url, "gemma3:4b", false);
    const out = await ask<{ lines: unknown[] }>(p, { system: "s", text: "kandi pappu 1kg" }, LIST_SCHEMA);
    assertEquals(out.lines.length, 1);
    assertEquals(ollama.seen[0].model, "gemma3:4b");
    assertEquals(ollama.seen[0].format, LIST_SCHEMA);
    assertEquals(ollama.seen[0].stream, false);
    assertEquals(ollama.seen[0].think, false, "an answer straight away, without thinking first");
    assertEquals(p.usage, { input: 120, output: 30 });
    assertEquals((await LocalProvider.status(ollama.url)).models, ["gemma3:4b"]);
  } finally {
    await ollama.close();
  }
});

Deno.test("a wrong-shaped answer moves on to the next provider; nothing left means do it by hand", async () => {
  const bad = fakeOllama(() => JSON.stringify({ lines: "nope" }));
  const good = fakeOllama(() => goodList);
  try {
    const providers = [new LocalProvider(bad.url, "a", false), new LocalProvider(good.url, "b", false)];
    const r = await route(providers, [], (p) => ask(p, { system: "s", text: "t" }, LIST_SCHEMA));
    assertEquals(r.provider.model, "b");
    assertEquals(r.attempts.length, 1);
    await assertRejects(() => route([providers[0]], [], (p) => ask(p, { system: "s", text: "t" }, LIST_SCHEMA)), NoProviderAnswered);
  } finally {
    await bad.close();
    await good.close();
  }
});

Deno.test("photos skip providers that cannot read them; providers not set up are noted", async () => {
  const env = new Map([["OLLAMA_URL", "http://127.0.0.1:9"]]);
  const { providers, skipped } = buildProviders({ route: ["local", "gemini"], local_model: "gemma3:4b", gemini_model: "x", model: "y" }, { get: (k) => env.get(k) });
  assertEquals(providers.map((p) => p.name), ["local"]);
  assertEquals(skipped, [{ provider: "gemini", error: "not set up (GEMINI_API_KEY)" }]);
  const err = await assertRejects(() => route(providers, skipped, () => Promise.resolve(1), { needsImage: true }), NoProviderAnswered);
  assertEquals((err as NoProviderAnswered).attempts.map((a) => a.error), ["not set up (GEMINI_API_KEY)", "does not read photos"]);
});

Deno.test("an answer that fails the check is tried elsewhere, and kept with its problem if nothing passes", async () => {
  const one = fakeOllama(() => goodList);
  try {
    const providers = [new LocalProvider(one.url, "a", false)];
    const r = await route(providers, [], () => Promise.resolve({ n: 5 }), { check: (v) => (v.n === 5 ? "figure not in the reports" : null) });
    assertEquals(r.problem, "figure not in the reports");
  } finally {
    await one.close();
  }
});

Deno.test("build pay (R10): a Gemini key is used only with its prices, or marked free", () => {
  assertEquals(geminiPrices("0.3,2.5"), [0.3, 2.5]);
  assertEquals(geminiPrices(" free "), [0, 0]);
  assertEquals(geminiPrices(undefined), null);
  assertEquals(geminiPrices(""), null);
  assertEquals(geminiPrices("abc"), null);
  assertEquals(geminiPrices("0,0"), null, "zero prices: say free");
  assertEquals(geminiPrices("1"), null);
  assertEquals(geminiPrices("-1,2"), null);
  const cfg = { route: ["gemini"] as ("gemini")[], local_model: "a", gemini_model: "g", model: "m" };
  const noPrices = buildProviders(cfg, { get: (k) => (k === "GEMINI_API_KEY" ? "key" : undefined) });
  assertEquals(noPrices.providers.length, 0);
  assertEquals(noPrices.skipped[0].error.startsWith("no prices (GEMINI_PRICES"), true);
  const env = new Map([["GEMINI_API_KEY", "key"], ["GEMINI_PRICES", "free"]]);
  assertEquals(buildProviders(cfg, { get: (k) => env.get(k) }).providers.map((p) => p.name), ["gemini"]);
});

// console build (r4): the cloud route's model comes from the AI features page, never a default in code.
Deno.test("the cloud route is skipped without a model chosen", () => {
  const env = { get: (k: string) => (k === "ANTHROPIC_API_KEY" ? "key" : undefined) };
  const none = buildProviders({ route: ["anthropic"], local_model: "x", gemini_model: "x", model: null }, env);
  assertEquals([none.providers.length, none.skipped], [0, [{ provider: "anthropic", error: "no model chosen (AI features page)" }]]);
  assertEquals(buildProviders({ route: ["anthropic"], local_model: "x", gemini_model: "x", model: "typed-by-admin" }, env).providers.map((p) => p.name), ["anthropic"]);
});
