/**
 * Ask your data, first request (card "Ask your data", feature ask_data): a manager's question
 * becomes a plan of one to three fixed reports with dates or days, in the ASK_PLAN_SCHEMA shape,
 * exactly as ask_data.ts askData asks the model (ASK_PLAN_SYSTEM with today's date, the question as it
 * is). Scored by what production would then fetch (lib/questions.mjs, score.py ask_data_plan).
 */
import { frame, prompts } from "../lib/production.mjs";
import { makeQuestion, someDay } from "../lib/questions.mjs";
import { day } from "../lib/reports.mjs";

const { ASK_PLAN_SCHEMA } = prompts;

export default {
  name: "ask_data",
  card: "Ask your data",
  production: "ask_data",
  label: "Ask your data: which reports answer a question",
  schema: ASK_PLAN_SCHEMA,
  maxTokens: 1500,
  scorer: "ask_data_plan",
  counts: { train: 420, test: 50 },
  groups: { en: "English", hi_latn: "Hindi-English (Latin letters)", te_latn: "Telugu-English (Latin letters)" },

  make(r, { split }) {
    const lang = r.weighted([["en", 80], ["hi", 10], ["te", 10]]);
    const todayMs = someDay(r);
    const q = makeQuestion(r, todayMs, { lang, uniform: split === "test", split });
    const { system, user } = frame.ask_data(q.question, day(todayMs));
    return {
      group: lang === "en" ? "en" : `${lang}_latn`,
      kind: q.type,
      lang,
      system,
      user,
      answer: { reports: q.plan.map(({ name, from, to, days }) => ({ name, from, to, days })) },
      case: { name: `${q.type} (${q.periodKey})`, question: q.question, today: q.today, expect: q.expect },
    };
  },

  review(ex) {
    if (ex.lang === "en") return null;
    return { said: ex.user, understood: ex.answer.reports.map((p) => `${p.name}${p.from ? ` ${p.from} to ${p.to}` : ""}${p.days ? ` last ${p.days} days` : ""}`).join(" | ") };
  },
};
