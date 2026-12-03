import { assertEquals } from "jsr:@std/assert@1.0.14";

import { cleanSuggestions, notifySuggest, NOTIFY_SUGGEST_SYSTEM } from "./notify_suggest.ts";
import type { Provider } from "./providers.ts";

const ctx = {
  topics: [{ key: "weekend", phrases: ["Weekend cooking plans? Fresh vegetables and basics are in."] }, { key: "month", phrases: [] }],
  item_groups: [{ key: "tea_coffee" }, { key: "snacks" }],
};

Deno.test("suggestions keep only known topics, real item groups and dates, never a sentence already there", () => {
  const out = cleanSuggestions([
    { kind: "phrase", topic_key: "weekend", topic: null, phrase: "  Slow Sunday?  Fresh dosa batter is in. ", why: "A fifth weekend phrase." },
    { kind: "phrase", topic_key: "weekend", topic: null, phrase: "Weekend cooking plans? Fresh vegetables and basics are in.", why: "repeat" },
    { kind: "phrase", topic_key: "nope", topic: null, phrase: "Fresh tea is in.", why: "unknown topic" },
    { kind: "topic", topic_key: null, topic: { name: "Monsoon", date_from: "06-15", date_to: "09-15", mentions: ["tea_coffee", "made_up"] }, phrase: "Rainy evening? Tea and snacks are in.", why: "rains" },
    { kind: "topic", topic_key: null, topic: { name: "Bad dates", date_from: "June", date_to: "09-15", mentions: [] }, phrase: "Something.", why: "x" },
  ], ctx);
  assertEquals(out.map((s) => s.phrase), ["Slow Sunday? Fresh dosa batter is in.", "Rainy evening? Tea and snacks are in."]);
  assertEquals(out[1].topic?.mentions, ["tea_coffee"]);
});

Deno.test("the instructions carry section 8 and the approved examples; the answer is recorded as suggestions for an admin", async () => {
  for (const w of ["we noticed", "top-up", "hurry", "we miss you", "No prices", "New month, fresh shelves."]) {
    assertEquals(NOTIFY_SUGGEST_SYSTEM.includes(w), true, w);
  }
  const calls: string[] = [];
  const provider = {
    name: "local",
    model: "test",
    readsImages: false,
    usage: { input: 0, output: 0 },
    costUsd: () => 0,
    extract: () => Promise.resolve({ suggestions: [{ kind: "phrase", topic_key: "month", topic: null, phrase: "Month start, full shelves.", why: "A second month phrase." }] }),
  } as unknown as Provider;
  const out = await notifySuggest({
    call: <T>(fn: string) => {
      calls.push(fn);
      return Promise.resolve(ctx as unknown as T);
    },
    providers: [provider],
    skipped: [],
    body: {},
  });
  assertEquals(calls, ["ai_notify_context"]);
  assertEquals(out.subjectType, "notifications");
  assertEquals((out.output as { suggestions: { phrase: string }[] }).suggestions.map((s) => s.phrase), ["Month start, full shelves."]);
});
