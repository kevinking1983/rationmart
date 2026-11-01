/**
 * Ask your data, second request (the report digests; same card and feature, ask_data): the reports
 * production fetched for the plan, each with its "meaning" summary from digests.ts and cut to the
 * local model's share of the context (riders' names as labels, "Rider A"), plus the question,
 * framed exactly as ask_data.ts askData sends them; the answer in the ASK_ANSWER_SCHEMA shape uses
 * only figures that are in the reports (the production check, figures.ts, must find every one) and
 * never adds up or estimates.
 */
import { figures, frame, prompts } from "../lib/production.mjs";
import { makeQuestion, someDay } from "../lib/questions.mjs";
import { day } from "../lib/reports.mjs";

const { ASK_ANSWER_SCHEMA } = prompts;
const ISO = /\d{4}-\d{2}-\d{2}(T[\d:.]+(\+\d{2}:\d{2}|Z)?)?/g;

export default {
  name: "report_digest",
  card: "Ask your data",
  production: "ask_data",
  label: "Ask your data: the answer from the report summaries (digests)",
  schema: ASK_ANSWER_SCHEMA,
  maxTokens: 3000,
  scorer: "ask_data_answer",
  counts: { train: 420, test: 50 },
  groups: { en: "English" },

  async make(r, { split }) {
    const todayMs = someDay(r);
    const q = makeQuestion(r, todayMs, { lang: "en", uniform: split === "test", split });
    const empty = r.chance(0.12);
    const built = await q.build(r, { empty });
    const { system, user } = frame.report_digest(built.reports, q.question, day(todayMs), built.people);
    return {
      group: "en",
      kind: `${q.type}${empty ? "_empty" : ""}`,
      lang: "en",
      system,
      user,
      answer: built.answer,
      reports: built.reports,
      case: { name: `${q.type}${empty ? " (nothing in the report)" : ""}`, question: q.question, today: q.today, reports: built.reports, key_numbers: built.key },
    };
  },

  /** Production's check must pass, every figure must be in a report's summary, and the text may hold no other number. */
  check(ex) {
    const unchecked = figures.uncheckedFigures(ex.answer.figures, ex.reports);
    if (unchecked.length) return `figures not found in the reports: ${unchecked.join("; ")}`;
    const meanings = figures.numbersIn(Object.values(ex.reports).map((x) => x.meaning));
    for (const fig of ex.answer.figures) for (const x of figures.numbersInValue(fig.value)) if (!figures.inReports(x, meanings)) return `figure ${fig.label}: ${fig.value} is not in a summary`;
    const all = figures.numbersIn(ex.reports);
    for (const x of figures.numbersInValue(ex.answer.answer.replace(ISO, " "))) if (!figures.inReports(x, all)) return `the answer has a number not in the reports: ${x}`;
    for (const k of ex.case.key_numbers) if (!figures.numbersInValue(`${ex.answer.answer} ${ex.answer.figures.map((f) => f.value).join(" ")}`).some((x) => figures.inReports(x, [k]))) return `key number ${k} is not in the answer`;
    return null;
  },
};
