/**
 * The admin assistant's themes (card "Admin assistant"): the latest support tickets' first messages,
 * or the notes customers left with an order rating, grouped into two to six themes with a summary that
 * has no numbers (RATION counts), in the ADMIN_THEMES_SCHEMA shape. The request is captured from
 * production's own admin.ts answering "ticket themes" or "review themes" with made-up texts (no
 * names, phone numbers or addresses): ADMIN_THEMES_SYSTEM and `<texts>[{n, text}]</texts>`, redacted
 * as admin.ts does.
 *
 * Scored with production's check (no numbers in the summary) plus: two to six themes, every text
 * number one that was sent, no text in two themes, and the texts grouped as they belong (each theme
 * holds texts of one kind, and texts of one kind are in one theme; texts that fit no theme may be
 * left out or put anywhere). Theme names are free (score.py "admin_themes").
 */
import { REVIEW_OTHER, REVIEW_THEMES, someToday, TICKET_OTHER, TICKET_THEMES } from "../lib/admin_world.mjs";
import { writeThemes } from "../lib/admin_summaries.mjs";
import { fail, prompts } from "../lib/production.mjs";
import { summaryRequest } from "./admin_summary.mjs";

const { ADMIN_THEMES_SCHEMA } = prompts;
const heldOut = (i) => i % 4 === 2;

/** Texts for one request: 2 to 5 themes with 1 to 6 texts each, and sometimes texts that fit none. */
const pickTexts = (r, pools, other, split) => {
  const keys = r.sample(Object.keys(pools), r.int(2, Math.min(5, Object.keys(pools).length)));
  const chosen = [];
  for (const k of keys) {
    const texts = pools[k].texts.map((t, i) => ({ t, i }));
    const allowed = split === "test" ? texts : texts.filter((x) => !heldOut(x.i));
    const n = Math.min(allowed.length, r.int(1, 6));
    let picks = r.sample(allowed, n);
    // Test requests always hold a text the model never saw in training.
    if (split === "test" && !picks.some((x) => heldOut(x.i))) picks = [r.pick(texts.filter((x) => heldOut(x.i))), ...picks.slice(1)];
    for (const p of picks) chosen.push({ text: p.t, key: k });
  }
  for (const t of r.sample(other, r.chance(0.4) ? r.int(1, 2) : 0)) chosen.push({ text: t, key: null });
  return r.shuffle(chosen).map((x, i) => ({ ...x, n: i + 1 }));
};

export default {
  name: "admin_themes",
  card: "Admin assistant",
  production: "admin_assistant",
  label: "Admin assistant: themes in tickets and customer reviews",
  schema: ADMIN_THEMES_SCHEMA,
  maxTokens: 1200,
  scorer: "admin_themes",
  counts: { train: 200, test: 30 },
  groups: { en: "English" },

  async make(r, { split }) {
    const reviews = r.chance(0.45);
    const pools = reviews ? REVIEW_THEMES : TICKET_THEMES;
    const chosen = pickTexts(r, pools, reviews ? REVIEW_OTHER : TICKET_OTHER, split);
    const themeOf = new Map(chosen.map((x) => [x.n, x.key]));
    const names = Object.fromEntries(Object.entries(pools).map(([k, v]) => [k, v.theme]));
    const texts = chosen.map((x) => (reviews ? { n: x.n, text: x.text, rating: r.int(1, 5) } : { n: x.n, text: x.text, category: pools[x.key]?.category ?? "other" }));
    const key = reviews ? "summarise/review_themes" : "summarise/ticket_themes";
    const today = someToday(r, split);
    const got = await summaryRequest(r, key, today, {
      texts,
      themes: (input) => {
        const m = input.text.match(/^<texts>\n([\s\S]*)\n<\/texts>$/);
        if (!m) fail(`a themes request is not <texts>...</texts>: ${input.text.slice(0, 100)}`);
        return writeThemes(JSON.parse(m[1]), themeOf, names, r, { reviews });
      },
    });
    const req = got?.run.requests.find((x) => x.kind === "themes");
    if (!req) fail(`admin.ts sent no themes request for ${key}`);
    if (req.maxTokens !== this.maxTokens || JSON.stringify(req.schema) !== JSON.stringify(ADMIN_THEMES_SCHEMA)) fail("admin.ts asks for themes with another schema or answer limit; update features/admin_themes.mjs");
    if (!got.run.output.reply.endsWith(req.answer.summary)) fail(`production did not use the themes summary: ${got.run.output.reply}`);
    const sent = JSON.parse(req.user.match(/^<texts>\n([\s\S]*)\n<\/texts>$/)[1]);
    const groups = {};
    for (const t of sent) if (themeOf.get(t.n)) (groups[themeOf.get(t.n)] ??= []).push(t.n);
    return {
      group: "en", kind: reviews ? "review_themes" : "ticket_themes", lang: "en", system: req.system, user: req.user, answer: req.answer,
      case: { name: `${reviews ? "review" : "ticket"} themes: ${Object.keys(groups).map((k) => names[k]).join(", ")}`, numbers: sent.map((t) => t.n), groups: Object.values(groups) },
    };
  },

  check(ex) {
    if (/\d/.test(ex.answer.summary)) return "numbers in the themes summary";
    if (ex.answer.themes.length < 1 || ex.answer.themes.length > 6) return `${ex.answer.themes.length} themes`;
    return null;
  },
};
