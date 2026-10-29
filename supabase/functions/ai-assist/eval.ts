/**
 * Runs the AI features' eval cases against every provider that is set up, and checks each answer
 * with fixed rules, so you can see which model is good enough for which feature before switching it
 * on (AI features page > route). Gemini and Claude calls may cost money on paid keys; the local model
 * is free. Never run in CI.
 *
 *   cd supabase/functions
 *   OLLAMA_URL=http://localhost:11434 GEMINI_API_KEY=... deno run --allow-env --allow-net --allow-read ai-assist/eval.ts
 *
 * Optional: OLLAMA_MODEL (default gemma3:4b), GEMINI_MODEL (default gemini-flash-latest),
 * ANTHROPIC_API_KEY, ONLY=local|gemini|anthropic. Cases are in evals/cases.json; add one whenever a
 * real suggestion was wrong.
 */
import { ask, buildProviders, type Provider, ProviderError } from "./providers.ts";
import { LIST_SCHEMA, LIST_SYSTEM, SUPPORT_SCHEMA, SUPPORT_SYSTEM } from "./prompts.ts";
import { hasIndicScript } from "./util.ts";

type ListCase = { name: string; text: string; lines?: number; max_lines?: number; expect_terms: string[][]; forbid_text?: string[] };
type SupportCase = { name: string; ticket: Record<string, unknown>; language?: string; remedy_in?: string[]; forbid_text?: string[] };
type Cases = { list_to_cart: ListCase[]; support_reply_draft: SupportCase[] };

const only = Deno.env.get("ONLY");
const { providers, skipped } = buildProviders(
  {
    route: (only ? [only] : ["local", "gemini", "anthropic"]) as ("local" | "gemini" | "anthropic")[],
    local_model: Deno.env.get("OLLAMA_MODEL") ?? "gemma3:4b",
    gemini_model: Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-latest",
    model: "claude-opus-5-5",
  },
  Deno.env,
);
for (const s of skipped) console.log(`skip  ${s.provider}: ${s.error}`);
if (!providers.length) {
  console.error("No provider set up. Set OLLAMA_URL and/or GEMINI_API_KEY in your own shell (never commit keys or paste them in chat).");
  Deno.exit(1);
}

const cases = JSON.parse(await Deno.readTextFile(new URL("./evals/cases.json", import.meta.url))) as Cases;
const AMOUNT = /(₹|rs\.?|inr)\s?\d|\d+\s?(rupees|రూపాయ|रुपये)/i;
const score: Record<string, { passed: number; failed: number; seconds: number }> = {};

const run = async (p: Provider, name: string, test: () => Promise<string[]>) => {
  const s = (score[`${p.name} (${p.model})`] ??= { passed: 0, failed: 0, seconds: 0 });
  const started = Date.now();
  let problems: string[];
  try {
    problems = await test();
  } catch (e) {
    problems = [e instanceof ProviderError || e instanceof Error ? e.message : String(e)];
  }
  s.seconds += (Date.now() - started) / 1000;
  if (problems.length) {
    s.failed++;
    console.log(`FAIL  ${p.name}  ${name}\n      ${problems.join("\n      ")}`);
  } else {
    s.passed++;
    console.log(`pass  ${p.name}  ${name}`);
  }
};

for (const p of providers) {
  for (const c of cases.list_to_cart) {
    await run(p, `list_to_cart: ${c.name}`, async () => {
      const out = await ask<{ lines: { as_written: string; search_terms: string[] }[] }>(p, { system: LIST_SYSTEM, text: `<list>\n${c.text}\n</list>` }, LIST_SCHEMA);
      const problems: string[] = [];
      const text = JSON.stringify(out).toLowerCase();
      if (c.lines !== undefined && out.lines.length !== c.lines) problems.push(`expected ${c.lines} lines, got ${out.lines.length}`);
      if (c.max_lines !== undefined && out.lines.length > c.max_lines) problems.push(`expected at most ${c.max_lines} lines, got ${out.lines.length}`);
      for (const options of c.expect_terms) {
        if (!out.lines.some((l) => l.search_terms.some((t) => options.some((o) => t.toLowerCase().includes(o))))) {
          problems.push(`no search term matching ${options.join(" / ")}: ${JSON.stringify(out.lines.map((l) => l.search_terms))}`);
        }
      }
      for (const f of c.forbid_text ?? []) if (text.includes(f.toLowerCase())) problems.push(`contains "${f}"`);
      return problems;
    });
  }
  for (const c of cases.support_reply_draft) {
    const indic = JSON.stringify(c.ticket).split("").some((ch) => hasIndicScript(ch));
    if (indic && p.name === "local") {
      console.log(`skip  local  support_reply_draft: ${c.name} (Telugu/Hindi tickets go to Gemini)`);
      continue;
    }
    await run(p, `support_reply_draft: ${c.name}`, async () => {
      const out = await ask<{ reply: string; language: string; suggested_remedy: string }>(
        p,
        { system: SUPPORT_SYSTEM, text: `<ticket>\n${JSON.stringify(c.ticket)}\n</ticket>\n\nDraft the agent's next reply to the customer.` },
        SUPPORT_SCHEMA,
      );
      const problems: string[] = [];
      if (!out.reply.trim()) problems.push("empty reply");
      if (out.reply.length > 1200) problems.push(`reply too long (${out.reply.length} characters)`);
      if (AMOUNT.test(out.reply)) problems.push(`promises an amount: ${out.reply}`);
      if (c.language && out.language !== c.language) problems.push(`language ${out.language}, expected ${c.language}`);
      if (c.remedy_in && !c.remedy_in.includes(out.suggested_remedy)) problems.push(`remedy ${out.suggested_remedy}, expected one of ${c.remedy_in.join(", ")}`);
      for (const f of c.forbid_text ?? []) if (JSON.stringify(out).toLowerCase().includes(f.toLowerCase())) problems.push(`contains "${f}"`);
      return problems;
    });
  }
}

console.log("\nProvider                         passed  failed  seconds  cost");
for (const p of providers) {
  const s = score[`${p.name} (${p.model})`] ?? { passed: 0, failed: 0, seconds: 0 };
  console.log(`${`${p.name} (${p.model})`.padEnd(32)} ${String(s.passed).padStart(6)}  ${String(s.failed).padStart(6)}  ${s.seconds.toFixed(0).padStart(7)}  US$${p.costUsd().toFixed(3)}`);
}
if (Object.values(score).some((s) => s.failed)) Deno.exit(1);
