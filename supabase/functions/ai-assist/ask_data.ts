/**
 * Ask your data (feature ask_data): the AI chooses up to three of RATION's reports, RATION reads
 * them (read-only, with the person's own login), and the AI answers from them. Every figure in the
 * answer is checked against the reports (figures.ts). Riders' names in a report reach the model only
 * as labels ("Rider A"); the answer shown to the person has the names back (names.ts).
 */
import { HttpError } from "../_shared/http.ts";
import { figuresFor } from "./admin.ts";
import { EMPTY_ADMIN_SLOTS } from "./admin_intents.ts";
import { demandSummary, marginSummary, stockSummary } from "./digests.ts";
import { numbersNotIn, uncheckedFigures } from "./figures.ts";
import { NameLabels } from "./names.ts";
import { ASK_ANSWER_SCHEMA, ASK_ANSWER_SYSTEM, ASK_PLAN_SCHEMA, ASK_PLAN_SYSTEM } from "./prompts.ts";
import { ask, type Attempt, type Provider, route } from "./providers.ts";
import type { Call, Outcome } from "./shopping.ts";
import { type Json, redact } from "./util.ts";

export type AskCtx = { call: Call; providers: Provider[]; skipped: Attempt[]; body: Json; today: () => string };

type Plan = { reports: { name: string; from: string | null; to: string | null; days: number | null }[] };
type Answer = { answer: string; figures: { label: string; value: string; report: string }[]; reports_used: string[]; caveats: string | null };

const clampDays = (v: unknown) => Math.max(1, Math.min(365, Math.round(Number(v) || 30)));
const isDay = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export const fetchReport = async (call: Call, r: Plan["reports"][number], people: NameLabels, today: () => string): Promise<unknown> => {
  switch (r.name) {
    case "margin_report": {
      const to = isDay(r.to) ? r.to! : today();
      const from = isDay(r.from) ? r.from! : new Date(Date.parse(to) - 29 * 86400_000).toISOString().slice(0, 10);
      const data = await call<Json>("admin_margin_report", { p_from: from, p_to: to });
      return { meaning: marginSummary(data, from, to), from, to, data };
    }
    case "stock_health": {
      const days = clampDays(r.days);
      const data = await call<Json>("admin_stock_health", { p_days: days });
      return { meaning: stockSummary(data, days), days, data };
    }
    case "unmet_demand": {
      const days = clampDays(r.days);
      const data = await call<Json>("admin_unmet_demand", { p_days: days });
      return { meaning: demandSummary(data, days), days, data };
    }
    case "control_room": {
      // Said in words, so small models do not read an empty list as "no information".
      const data = await call<{ items?: { title: string; count: number }[] }>("admin_control_room");
      return {
        meaning: data.items?.length
          ? `${data.items.length} kind(s) of problem need a person now: ${data.items.map((i) => `${i.title} (${i.count})`).join("; ")}.`
          : "All clear: nothing needs a person right now (no late orders, waiting approvals, stock-outs, expiring batches or other problems).",
        data,
      };
    }
    case "sales":
    case "failed_deliveries":
    case "expiring_batches":
    case "low_stock":
    case "register_mismatches":
    case "rider_performance":
    case "tickets": {
      // The admin assistant's figures (admin.ts), as a report with its meaning in words.
      const slots = { ...EMPTY_ADMIN_SLOTS, from: isDay(r.from) ? r.from : null, to: isDay(r.to) ? r.to : null, days: r.days ? clampDays(r.days) : null,
                      period: isDay(r.from) || isDay(r.to) ? null : ("last_7_days" as const) };
      const { facts } = await figuresFor(call, r.name, { intent: "ask_data", topic: r.name, slots, unclear: [] }, null, today());
      // People's names in a table (the rider report's riders) go to the model as labels: "Rider A".
      const tables = people.tables(facts.tables).map((t) => ({ ...t, rows: t.rows.slice(0, 30) }));
      return people.hide({ meaning: facts.sentences.join(" "), figures: facts.figures, tables });
    }
    default:
      return null;
  }
};

/**
 * The figures, and (console build, R27) the numbers written in the answer and its caveats, that are not
 * in the reports read (or the question asked, or today's date): a model could write a wrong amount in the sentence and
 * still be shown as checked.
 */
const notInReports = (answer: Answer, reports: unknown, question: string): string[] => [
  ...uncheckedFigures(answer.figures, reports),
  // A number that is also one of the figures is checked (and named) with the figure.
  ...numbersNotIn(`${answer.answer}\n${answer.caveats ?? ""}`, { reports, question, figures: answer.figures.map((f) => f.value) }).map((n) => `in the answer: ${n}`),
];

export const askData = async ({ call, providers, skipped, body, today }: AskCtx): Promise<Outcome> => {
  const question = redact(String(body.question ?? "").slice(0, 1000)).trim();
  if (!question) throw new HttpError(400, "BAD_REQUEST");
  const fetched = new Map<string, unknown>();
  // Riders' names become "Rider A", "Rider B"... for the model (this request only); the answer shown gets the names back.
  const people = new NameLabels();

  const r = await route(
    providers,
    skipped,
    async (p) => {
      const plan = await ask<Plan>(p, { system: ASK_PLAN_SYSTEM(today()), text: question }, ASK_PLAN_SCHEMA, 1500);
      const wanted = plan.reports.slice(0, 3).length ? plan.reports.slice(0, 3) : [{ name: "control_room", from: null, to: null, days: null }];
      const reports: Record<string, unknown> = {};
      for (const w of wanted) {
        const key = JSON.stringify(w);
        if (!fetched.has(key)) fetched.set(key, await fetchReport(call, w, people, today));
        reports[w.name] = fetched.get(key);
      }
      // Small models get a shorter extract of each report.
      const share = Math.floor(p.contextChars / Math.max(1, Object.keys(reports).length));
      const text = Object.entries(reports).map(([name, data]) => `<report name="${name}">\n${JSON.stringify(data).slice(0, share)}\n</report>`).join("\n")
        + `\n\n<question>\n${people.hide(question)}\n</question>`;
      const answer = await ask<Answer>(p, { system: ASK_ANSWER_SYSTEM(today()), text }, ASK_ANSWER_SCHEMA, 3000);
      return { answer, reports, text };
    },
    {
      check: ({ answer, reports }) => {
        const unchecked = notInReports(answer, reports, `${question} ${today()}`);
        return unchecked.length ? `figures not found in the reports: ${unchecked.join("; ")}` : null;
      },
    },
  );
  const unchecked = r.problem ? notInReports(r.value.answer, r.value.reports, `${question} ${today()}`) : [];
  const answer = people.show(r.value.answer);
  const output: Json = {
    ...answer,
    // Only real numbers in the figures table; the reports actually read, for the "Open report" links.
    figures: answer.figures.filter((f) => /\d/.test(f.value)),
    reports_used: Object.keys(r.value.reports),
    checked: unchecked.length === 0,
    unchecked_figures: people.show(unchecked),
    caveats: unchecked.length
      ? [answer.caveats, "Some figures could not be matched to the reports. Check them in the report before using them."].filter(Boolean).join(" ")
      : answer.caveats,
  };
  return {
    subjectType: "question",
    subjectId: null,
    inputSummary: { question, reports_fetched: Object.keys(r.value.reports) },
    output,
    provider: r.provider,
    attempts: r.attempts,
    // console build (R28): the answer's request as the model saw it (names as labels), for the training-data switch.
    modelInput: { prompt: "ASK_ANSWER_SYSTEM", params: [today()], user: r.value.text, answer: r.value.answer },
  };
};
