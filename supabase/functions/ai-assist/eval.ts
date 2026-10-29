/**
 * Runs the AI features' eval cases against the real model and checks each answer with fixed rules.
 * It spends real money (about US$0.01-0.05 per case): run it before switching a feature on and after
 * changing a prompt or the model, never in CI.
 *
 *   cd supabase/functions && ANTHROPIC_API_KEY=... deno run --allow-env --allow-net --allow-read ai-assist/eval.ts
 *
 * Cases are in evals/cases.json. Add a case whenever a real suggestion was wrong.
 */
import { Claude } from "./claude.ts";
import { LIST_SCHEMA, LIST_SYSTEM, SUPPORT_SCHEMA, SUPPORT_SYSTEM } from "./prompts.ts";

type ListCase = { name: string; text: string; lines?: number; max_lines?: number; expect_terms: string[][]; forbid_text?: string[] };
type SupportCase = { name: string; ticket: Record<string, unknown>; language?: string; remedy_in?: string[]; forbid_text?: string[] };
type Cases = { list_to_cart: ListCase[]; support_reply_draft: SupportCase[] };

const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
if (!apiKey) {
  console.error("Set ANTHROPIC_API_KEY (your own shell only; never commit it or paste it in chat).");
  Deno.exit(1);
}
const model = Deno.env.get("AI_MODEL") ?? "claude-opus-5-5";
const cases = JSON.parse(await Deno.readTextFile(new URL("./evals/cases.json", import.meta.url))) as Cases;
const AMOUNT = /(₹|rs\.?|inr)\s?\d|\d+\s?(rupees|రూపాయ|रुपये)/i;

let passed = 0;
let failed = 0;
let cost = 0;
const report = (name: string, problems: string[]) => {
  if (problems.length) {
    failed++;
    console.log(`FAIL  ${name}\n      ${problems.join("\n      ")}`);
  } else {
    passed++;
    console.log(`pass  ${name}`);
  }
};

for (const c of cases.list_to_cart) {
  const claude = new Claude(apiKey, model);
  const problems: string[] = [];
  try {
    const out = await claude.extract<{ lines: { as_written: string; search_terms: string[] }[]; unreadable: string[] }>(
      LIST_SYSTEM,
      [{ type: "text", text: `<list>\n${c.text}\n</list>` }],
      LIST_SCHEMA,
    );
    const text = JSON.stringify(out).toLowerCase();
    if (c.lines !== undefined && out.lines.length !== c.lines) problems.push(`expected ${c.lines} lines, got ${out.lines.length}`);
    if (c.max_lines !== undefined && out.lines.length > c.max_lines) problems.push(`expected at most ${c.max_lines} lines, got ${out.lines.length}`);
    for (const options of c.expect_terms) {
      const hit = out.lines.some((l) => l.search_terms.some((t) => options.some((o) => t.toLowerCase().includes(o))));
      if (!hit) problems.push(`no search term matching ${options.join(" / ")}: ${JSON.stringify(out.lines.map((l) => l.search_terms))}`);
    }
    for (const f of c.forbid_text ?? []) if (text.includes(f.toLowerCase())) problems.push(`contains "${f}"`);
  } catch (e) {
    problems.push(e instanceof Error ? e.message : String(e));
  }
  cost += claude.costUsd();
  report(`list_to_cart: ${c.name}`, problems);
}

for (const c of cases.support_reply_draft) {
  const claude = new Claude(apiKey, model);
  const problems: string[] = [];
  try {
    const out = await claude.extract<{ reply: string; language: string; suggested_remedy: string }>(
      SUPPORT_SYSTEM,
      [{ type: "text", text: `<ticket>\n${JSON.stringify(c.ticket)}\n</ticket>\n\nDraft the agent's next reply to the customer.` }],
      SUPPORT_SCHEMA,
    );
    if (!out.reply.trim()) problems.push("empty reply");
    if (out.reply.length > 1200) problems.push(`reply too long (${out.reply.length} characters)`);
    if (AMOUNT.test(out.reply)) problems.push(`promises an amount: ${out.reply}`);
    if (c.language && out.language !== c.language) problems.push(`language ${out.language}, expected ${c.language}`);
    if (c.remedy_in && !c.remedy_in.includes(out.suggested_remedy)) problems.push(`remedy ${out.suggested_remedy}, expected one of ${c.remedy_in.join(", ")}`);
    for (const f of c.forbid_text ?? []) if (JSON.stringify(out).toLowerCase().includes(f.toLowerCase())) problems.push(`contains "${f}"`);
  } catch (e) {
    problems.push(e instanceof Error ? e.message : String(e));
  }
  cost += claude.costUsd();
  report(`support_reply_draft: ${c.name}`, problems);
}

console.log(`\n${passed} passed, ${failed} failed · about US$${cost.toFixed(3)} spent on ${model}`);
if (failed) Deno.exit(1);
