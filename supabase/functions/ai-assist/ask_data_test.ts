import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.14";

import { askData } from "./ask_data.ts";
import { ASK_ANSWER_SCHEMA, ASK_PLAN_SCHEMA } from "./prompts.ts";
import { type Input, type Provider, ProviderError } from "./providers.ts";
import type { Json } from "./util.ts";

/** Answers the plan and the answer by schema; the answer may be worked out from what was sent. */
class Fake implements Provider {
  readonly name = "gemini";
  readonly model = "fake";
  readonly readsImages = false;
  readonly contextChars = 12_000;
  readonly usage = { input: 0, output: 0 };
  readonly seen: Input[] = [];
  constructor(private plan: unknown, private answer: (text: string) => unknown) {}
  extract(input: Input, schema: Json): Promise<unknown> {
    this.seen.push(input);
    if (schema === ASK_PLAN_SCHEMA) return Promise.resolve(this.plan);
    if (schema === ASK_ANSWER_SCHEMA) return Promise.resolve(this.answer(input.text));
    return Promise.reject(new ProviderError("no fake answer"));
  }
  costUsd() {
    return 0;
  }
  prompts() {
    return this.seen.map((s) => `${s.system}\n${s.text}`).join("\n");
  }
}

const RIDERS = {
  riders: [
    { rider_id: "r1", name: "Ravi Kumar", delivered: 9, on_time: 8, avg_minutes: 14, failed: 1 },
    { rider_id: "r2", name: "Sita Devi", delivered: 4, on_time: 4, avg_minutes: 12, failed: 0 },
    { rider_id: "r3", name: "Rider 3f2a", delivered: 2, on_time: 1, avg_minutes: 20, failed: 0 },
  ],
  totals: { riders: 3, delivered: 15, on_time: 13, failed: 1 },
};
const db = (data: Record<string, unknown>) => {
  const calls: string[] = [];
  return { calls, call: <T>(fn: string): Promise<T> => (calls.push(fn), fn in data ? Promise.resolve(data[fn] as T) : Promise.reject(new Error(`permission denied for function ${fn}`))) };
};
const PLAN = { reports: [{ name: "rider_performance", from: null, to: null, days: null }] };

Deno.test("ask your data: riders' names reach the model as labels; the answer shown has the names", async () => {
  // The model answers with the label of the rider it read first in the table.
  const ai = new Fake(PLAN, (text) => {
    const label = /"(Rider [A-Z])",9/.exec(text)?.[1] ?? "nobody";
    return { answer: `${label} delivered the most (9); Rider B delivered 4.`, figures: [{ label: `${label} delivered`, value: "9", report: "rider_performance" }], reports_used: ["rider_performance"], caveats: `${label} had 1 failed delivery.` };
  });
  const d = db({ ai_admin_rider_performance: RIDERS });
  const out = await askData({ call: d.call, providers: [ai], skipped: [], body: { question: "Which rider delivered the most this week? Is Sita Devi slower? Call 98480 22338" }, today: () => "2026-11-01" });
  // No name from a report reaches the model; with the reports read, a name in the question is labelled too.
  for (const name of ["Ravi", "Sita", "3f2a"]) assert(!ai.seen[1].text.includes(name), `${name} reached the model`);
  for (const name of ["Ravi", "3f2a"]) assert(!ai.prompts().includes(name), `${name} reached the model`);
  // The plan is made from the question as typed (redacted): no report has been read yet.
  assertEquals(ai.seen[0].text, "Which rider delivered the most this week? Is Sita Devi slower? Call [number]");
  assertStringIncludes(ai.seen[1].text, "Is Rider B slower?");
  assertStringIncludes(ai.seen[1].text, `"rows":[["Rider A",9,8,14,1],["Rider B",4,4,12,0],["Rider C",2,1,20,0]]`);
  // Shown to the admin: the names, and the figures still checked against the reports.
  const output = out.output as Json & { figures: { label: string }[] };
  assertEquals(output.answer, "Ravi Kumar delivered the most (9); Sita Devi delivered 4.");
  assertEquals(output.figures.map((f) => f.label), ["Ravi Kumar delivered"]);
  assertEquals(output.caveats, "Ravi Kumar had 1 failed delivery.");
  assertEquals(output.checked, true);
  assertEquals(d.calls, ["ai_admin_rider_performance"]);
  // console build (R28): the answer's request as the model saw it (names as labels), for the training-data switch.
  assertEquals([out.modelInput?.prompt, out.modelInput?.params, out.modelInput?.user], ["ASK_ANSWER_SYSTEM", ["2026-11-01"], ai.seen[1].text]);
});

Deno.test("ask your data: a figure not in the reports is flagged, with the names shown", async () => {
  const ai = new Fake(PLAN, () => ({ answer: "Rider A delivered 99.", figures: [{ label: "Rider A delivered", value: "99", report: "rider_performance" }], reports_used: ["rider_performance"], caveats: null }));
  const out = await askData({ call: db({ ai_admin_rider_performance: RIDERS }).call, providers: [ai], skipped: [], body: { question: "best rider?" }, today: () => "2026-11-01" });
  const output = out.output as Json;
  assertEquals([output.checked, output.unchecked_figures], [false, ["Ravi Kumar delivered: 99"]]);
  assertEquals(output.answer, "Ravi Kumar delivered 99.");
});

Deno.test("ask your data: reports without people's names are sent as they are", async () => {
  const ai = new Fake({ reports: [{ name: "sales", from: null, to: null, days: null }] }, () => ({ answer: "12 orders.", figures: [{ label: "Orders", value: "12", report: "sales" }], reports_used: ["sales"], caveats: null }));
  const sales = { stores: [{ code: "RC01", name: "RATION Central", orders: 12, delivered: 10, cancelled: 2, sales: 456000, avg_order: 38000 }], totals: { orders: 12, delivered: 10, cancelled: 2, sales: 456000, avg_order: 38000 } };
  const out = await askData({ call: db({ ai_admin_sales: sales }).call, providers: [ai], skipped: [], body: { question: "orders this week at RC01, order RT26482910100045?" }, today: () => "2026-11-01" });
  assertStringIncludes(ai.seen[1].text, `"rows":[["RC01",12,10,2,"Rs 4,560","Rs 380"]]`);
  assertStringIncludes(ai.seen[1].text, "<question>\norders this week at RC01, order RT26482910100045?\n</question>");
  assertEquals((out.output as Json).answer, "12 orders.");
});

// console build (R27): a wrong number in the answer's sentence (or its caveats) is caught too, not only in the figures list.
Deno.test("ask your data: a number in the sentence that is not in the reports is flagged", async () => {
  const ai = new Fake(PLAN, () => ({ answer: "Rider A delivered 9, which is 75 more than last week.", figures: [{ label: "Rider A delivered", value: "9", report: "rider_performance" }], reports_used: ["rider_performance"], caveats: "About 640 orders were late." }));
  const out = await askData({ call: db({ ai_admin_rider_performance: RIDERS }).call, providers: [ai], skipped: [], body: { question: "best rider in the last 7 days?" }, today: () => "2026-11-01" });
  const output = out.output as Json;
  assertEquals([output.checked, output.unchecked_figures], [false, ["in the answer: 75", "in the answer: 640"]]);
  // Numbers from the reports, the question and today's date are fine.
  const fine = new Fake(PLAN, () => ({ answer: "In the last 7 days Rider A delivered 9 of 15 (on 2026-11-01).", figures: [], reports_used: ["rider_performance"], caveats: null }));
  const ok = await askData({ call: db({ ai_admin_rider_performance: RIDERS }).call, providers: [fine], skipped: [], body: { question: "best rider in the last 7 days?" }, today: () => "2026-11-01" });
  assertEquals((ok.output as Json).checked, true);
});
