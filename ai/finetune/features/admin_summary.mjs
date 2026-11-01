/**
 * The admin assistant's summaries (card "Admin assistant"; for purchase orders and price changes
 * the cards "Assistant: purchase orders to place" and "Assistant: price cuts and price changes",
 * whose routes admin.ts uses for those): a short summary in plain English of the figures RATION
 * already worked out, in the ADMIN_SUMMARY_SCHEMA shape. The request is captured from production's
 * own admin.ts as it answers a made-up question (figures, explanations, summaries and suggestions)
 * from made-up read-function data: ADMIN_SUMMARY_SYSTEM and `<facts title="…">{figures,
 * sentences}</facts>`, exactly as phrase() sends it.
 *
 * Every number in the right answer is copied from the facts, as production's check demands (admin.ts
 * phrase: uncheckedFigures and strayNumbers); the run fails if production would not use the answer.
 * Scored with that check plus: the summary fits production's 800 characters, and the headline
 * figure is in it (score.py "admin_summary").
 */
import { adminRead, LOCATIONS, readFunctions, runAdmin, someToday } from "../lib/admin_world.mjs";
import { writeSummary } from "../lib/admin_summaries.mjs";
import { fail, figures, prompts } from "../lib/production.mjs";

const { ADMIN_SUMMARY_SCHEMA, ADMIN_PERIODS } = prompts;

/** The questions whose answers admin.ts phrases with the model, and how often each is trained on. */
export const SUMMARY_TOPICS = {
  "ask_data/sales": 3, "ask_data/orders": 2, "ask_data/margin": 3, "ask_data/stock": 2, "ask_data/low_stock": 2, "ask_data/expiring_batches": 2, "ask_data/unmet_demand": 2,
  "ask_data/failed_deliveries": 2, "ask_data/register_mismatches": 1.5, "ask_data/rider_performance": 2, "ask_data/tickets": 2,
  "explain/register_mismatch": 2, "explain/margin_drop": 2, "explain/week_change": 2,
  "summarise/daily_brief": 2.5, "summarise/ticket_themes": 1.5, "summarise/supplier_performance": 2, "summarise/stock_lost": 2, "summarise/review_themes": 1.5,
  "recommend/reorder": 2, "recommend/expiry_price_cut": 2, "recommend/price_change": 2, "recommend/ticket_priority": 1.5, "recommend/merge_duplicates": 1, "recommend/staffing": 1.5,
};
const NEEDS_LOCATION = new Set(["explain/register_mismatch", "recommend/staffing", "recommend/price_change"]);
const PERIOD_TOPICS = /^(ask_data\/(sales|orders|margin|failed_deliveries|rider_performance|tickets)|explain\/margin_drop|summarise\/(ticket_themes|stock_lost|review_themes))$/;
const DAYS_TOPICS = /^(ask_data\/(stock|expiring_batches|unmet_demand)|summarise\/supplier_performance|recommend\/expiry_price_cut)$/;
const ITEMS = ["toor dal", "sugar", "sunflower oil", "atta", "rice", "milk", "paneer", "eggs", "tea", "onion", "basmati rice", "ghee", "besan", "curd"];

/** A question admin.ts answers with figures: the reading the model gave (intent, topic, slots) and its text. */
export const question = (r, key, today) => {
  const [intent, topic] = key.split("/");
  const slots = {};
  // Every location here is RATION's own (dark stores and godowns), which price changes and staffing need.
  if (NEEDS_LOCATION.has(key) || r.chance(0.35)) slots.location = r.pick(LOCATIONS).code;
  if (PERIOD_TOPICS.test(key) && r.chance(0.8)) {
    const p = r.pick(ADMIN_PERIODS);
    if (p === "custom") {
      const to = `${today.slice(0, 8)}${String(Math.max(1, Number(today.slice(8)) - r.int(0, 5))).padStart(2, "0")}`;
      slots.period = "custom";
      slots.from = `${to.slice(0, 8)}01`;
      slots.to = to;
    } else slots.period = p;
  }
  if (DAYS_TOPICS.test(key) && r.chance(0.5)) slots.days = r.pick([3, 5, 7, 14, 30, 60, 90]);
  if (key === "explain/register_mismatch") slots.product = r.pick(ITEMS);
  if (key === "recommend/price_change" && r.chance(0.4)) {
    slots.product = r.pick(ITEMS);
    slots.percent = r.pick([3, 5, 8, 10, 15]);
  }
  if (key === "recommend/reorder" && r.chance(0.3)) slots.budget_rupees = r.pick([20000, 50000, 100000]);
  // admin.ts reads the direction of a price change from the words ("raise", "increase"...).
  const said = key === "recommend/price_change" ? (r.chance(0.5) ? `raise ${slots.product ?? "prices"} ${slots.percent ? `by ${slots.percent}%` : ""}` : `cut ${slots.product ?? "prices"} ${slots.percent ? `by ${slots.percent}%` : ""}`) : `${intent} ${topic}`;
  return { said: said.trim(), read: adminRead(intent, topic, slots) };
};

/** The facts in a summary request: { title, known: { figures, sentences } }. */
export const factsOf = (user) => {
  const m = user.match(/^<facts title="(.*)">\n([\s\S]*)\n<\/facts>$/);
  if (!m) fail(`a summary request is not <facts title="...">...</facts>: ${user.slice(0, 120)}`);
  return { title: m[1], known: JSON.parse(m[2]) };
};

/** Runs admin.ts for one question and returns its summary request with the right answer (or null when admin.ts asked none). */
export const summaryRequest = async (r, key, today, { quiet = false, texts = null, themes = null } = {}) => {
  const { said, read } = question(r, key, today);
  const world = readFunctions(r, today, { quiet, texts });
  const run = await runAdmin({
    said, today, read, call: world.call,
    answer: async (kind, input) => {
      if (kind === "summary") {
        const { title, known } = factsOf(input.text);
        return writeSummary(title, known, r);
      }
      if (kind === "themes" && themes) return themes(input);
      fail(`admin.ts asked an unexpected ${kind} request for ${key}`);
    },
  });
  const req = run.requests.find((x) => x.kind === "summary");
  if (!req) return null;
  if (!run.output.summary_by_ai) fail(`production did not use the right summary for ${key}: ${JSON.stringify(req.answer).slice(0, 300)}\n  facts: ${req.user.slice(0, 600)}`);
  return { req, run };
};

export default {
  name: "admin_summary",
  card: "Admin assistant",
  cards: ["Admin assistant", "Assistant: purchase orders to place", "Assistant: price cuts and price changes"],
  production: "admin_assistant",
  label: "Admin assistant: a short summary of RATION's figures",
  schema: ADMIN_SUMMARY_SCHEMA,
  maxTokens: 600,
  scorer: "admin_summary",
  counts: { train: 450, test: 50 },
  groups: { en: "English" },

  async make(r, { split }) {
    const key = split === "test" ? r.pick(Object.keys(SUMMARY_TOPICS)) : r.weighted(Object.entries(SUMMARY_TOPICS));
    const today = someToday(r, split);
    const quiet = r.chance(0.1);
    const got = await summaryRequest(r, key, today, { quiet, themes: () => ({ themes: [], summary: "No clear themes." }) });
    if (!got) return null;
    const { req } = got;
    if (req.maxTokens !== this.maxTokens || JSON.stringify(req.schema) !== JSON.stringify(ADMIN_SUMMARY_SCHEMA)) fail("admin.ts asks for summaries with another schema or answer limit; update features/admin_summary.mjs");
    const { title, known } = factsOf(req.user);
    const key_numbers = req.answer.figures_used.length ? figures.numbersInValue(req.answer.figures_used[0].value) : [];
    return {
      group: "en", kind: quiet ? `${key} (nothing)` : key, intent: key, lang: "en", system: req.system, user: req.user, answer: req.answer,
      case: { name: `${key}${quiet ? " (nothing to report)" : ""}: ${title}`, title, facts: known, key_numbers },
    };
  },

  /** The right answer passes production's check (every number one of the facts), fits 800 characters and gives the headline figure. */
  check(ex) {
    const known = ex.case.facts;
    if (!ex.answer.summary.trim()) return "empty summary";
    const bad = [...figures.uncheckedFigures(ex.answer.figures_used, known), ...figures.numbersInValue(ex.answer.summary).filter((x) => !figures.inReports(x, figures.numbersIn(known)))];
    if (bad.length) return `numbers not in the facts: ${bad.join("; ")}`;
    if (ex.answer.summary.length > 800) return "longer than 800 characters";
    for (const f of ex.answer.figures_used) if (!known.figures.some((k) => k.label === f.label && k.value === f.value)) return `figure ${f.label}: ${f.value} is not one of the facts as written`;
    return null;
  },
};
