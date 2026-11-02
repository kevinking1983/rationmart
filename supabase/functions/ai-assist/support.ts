/**
 * Support AI for agents (Console 1's ticket page), under the company rule (CLAUDE.md): AI
 * recommends and serves; the agent decides.
 *
 *   { feature: "support_triage", ticket_id }          category, urgency and queue for a new ticket (a
 *                                                     recommendation: Accept sets them through
 *                                                     support_update_ticket as the agent)
 *   { feature: "support_summary", ticket_id }         a short summary of the thread (served)
 *   { feature: "support_translate", message_id }      a customer's message into English for the agent
 *   { feature: "support_translate", ticket_id, text, to, latin? }
 *                                                     the agent's reply into the customer's language;
 *                                                     the agent sees both and sends it themselves
 *   { feature: "support_reply_draft", ticket_id, situation }   a reply draft for a situation (index.ts)
 *
 * What the model sees comes from the AI role's read functions (migration 0057): messages redacted
 * and people's names as labels ("Customer", "Agent A"). An agent's own reply is masked here before it
 * is translated: phone numbers, e-mail addresses, PIN codes and the ticket's people's names become
 * [[1]], [[2]]... and are put back afterwards, so they never reach a model.
 */
import { HttpError } from "../_shared/http.ts";
import { LANGUAGES } from "./order.ts";
import {
  ASSIST_LANGUAGE_CODES,
  SUPPORT_SITUATION_KEYS,
  SUPPORT_SITUATION_SYSTEM,
  SUPPORT_SCHEMA,
  SUPPORT_SUMMARY_SCHEMA,
  SUPPORT_SUMMARY_SYSTEM,
  SUPPORT_TRANSLATE_SCHEMA,
  SUPPORT_TRANSLATE_SYSTEM,
  SUPPORT_TRIAGE_SCHEMA,
  SUPPORT_TRIAGE_SYSTEM,
  SUPPORT_URGENCIES,
} from "./prompts.ts";
import { ask, type Attempt, NoProviderAnswered, type Provider, route } from "./providers.ts";
import type { Outcome } from "./shopping.ts";
import { DOCUMENT_NUMBERS, hasIndicScript, type Json } from "./util.ts";

export type Call = <T>(fn: string, args: Json) => Promise<T>;
export type SupportCtx = { call: Call; providers: Provider[]; skipped: Attempt[]; body: Json };

/**
 * The request as the model saw it (its prompt's name in prompts.ts and the prompt's parameters, and
 * the user message), with the model's own answer before RATION cleaned or filled it in (answer),
 * kept with the suggestion when the feature keeps training data (0057).
 */
export type ModelInput = { prompt: string; params: unknown[]; user: string; answer?: unknown };

/** Telugu, Hindi or another Indian (or Urdu) script: small local models write and read those poorly. */
export const hasNativeScript = (text: string): boolean => /[ऀ-෿؀-ۿ]/.test(text);

const indicSkip = (indic: boolean) => (p: Provider) => (indic && p.name === "local" ? "Telugu or Hindi ticket" : null);
const ticketIdOf = (body: Json) => {
  const id = String(body.ticket_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "BAD_REQUEST");
  return id;
};

// ---------------------------------------------------------------------------------------------
// Triage
// ---------------------------------------------------------------------------------------------

export type TriageContext = Json & {
  ticket_number: string;
  kind: "customer" | "store";
  category: string;
  priority: string;
  order: { status: string; section: string; late_minutes: number | null } | null;
  history: { tickets_30d: number; refunded_30d: number };
  messages: { from: string; text: string }[];
  categories: { category: string; kind: string; title: string }[];
};
export type Triage = { category: string; queue: "customer" | "store"; urgency: "normal" | "high" | "urgent"; language: string; reason: string };

export const triageFrame = (ctx: Json) => `<ticket>\n${JSON.stringify(ctx)}\n</ticket>\n\nTriage this ticket.`;

/**
 * The AI's triage made safe to show: a category the ticket has (else the current one), the queue of
 * that category, an urgency of the three. The agent still decides.
 */
export const cleanTriage = (raw: Json, ctx: TriageContext): Triage & { category_title: string; same_queue: boolean } => {
  const known = ctx.categories.find((c) => c.category === String(raw.category ?? "").trim()) ?? ctx.categories.find((c) => c.category === ctx.category);
  const category = known?.category ?? ctx.category;
  const queue = (known?.kind === "store" ? "store" : "customer") as Triage["queue"];
  const urgency = (SUPPORT_URGENCIES as readonly string[]).includes(String(raw.urgency)) ? (raw.urgency as Triage["urgency"]) : "normal";
  return {
    category,
    queue,
    urgency,
    language: ["en", "te", "hi", "other"].includes(String(raw.language)) ? String(raw.language) : "other",
    reason: String(raw.reason ?? "").trim().slice(0, 300),
    category_title: known?.title ?? category,
    same_queue: queue === ctx.kind,
  };
};

/** Fixed rules when no AI answers: the category stays; urgency from lateness, repeat contact and the topic. */
export const triageRules = (ctx: TriageContext) => {
  const late = ctx.order?.late_minutes ?? 0;
  const urgency: Triage["urgency"] = ctx.category === "payment" || late > 60 || ctx.history.tickets_30d >= 2 ? "high" : "normal";
  const known = ctx.categories.find((c) => c.category === ctx.category);
  return {
    category: ctx.category,
    queue: (known?.kind === "store" ? "store" : "customer") as Triage["queue"],
    urgency,
    language: "other",
    reason: late > 60 ? `The order was ${late} minutes late.` : ctx.history.tickets_30d >= 2 ? "The customer wrote several times in the last 30 days." : ctx.category === "payment" ? "Payment problems are handled first." : "No AI: fixed rules kept the category.",
    category_title: known?.title ?? ctx.category,
    same_queue: (known?.kind ?? "customer") === ctx.kind,
    ai_unavailable: true,
  };
};

export const supportTriage = async ({ call, providers, skipped, body }: SupportCtx): Promise<Outcome & { modelInput?: ModelInput }> => {
  const ticketId = ticketIdOf(body);
  const ctx = await call<TriageContext>("ai_ticket_triage_context", { p_ticket_id: ticketId });
  const indic = ctx.messages.some((m) => hasIndicScript(m.text ?? ""));
  const input = { system: SUPPORT_TRIAGE_SYSTEM, text: triageFrame(ctx) };
  const subject = { subjectType: "ticket", subjectId: ticketId, inputSummary: { ticket_number: ctx.ticket_number, messages: ctx.messages.length } };
  let r;
  try {
    r = await route(providers, skipped, (p) => ask<Json>(p, input, SUPPORT_TRIAGE_SCHEMA, 800), { skip: indicSkip(indic) });
  } catch (e) {
    if (!(e instanceof NoProviderAnswered)) throw e;
    // No AI: the fixed rules' suggestion (nothing recorded; the agent sets the fields by hand).
    return { ...subject, output: triageRules(ctx), provider: null, attempts: e.attempts };
  }
  return {
    ...subject,
    output: { ...cleanTriage(r.value, ctx), current: { category: ctx.category, priority: ctx.priority, kind: ctx.kind } },
    provider: r.provider,
    attempts: r.attempts,
    modelInput: { prompt: "SUPPORT_TRIAGE_SYSTEM", params: [], user: input.text, answer: r.value },
  };
};

// ---------------------------------------------------------------------------------------------
// Thread summary
// ---------------------------------------------------------------------------------------------

export const summaryFrame = (thread: Json) => `<conversation>\n${JSON.stringify(thread)}\n</conversation>\n\nSummarise this ticket for the agent.`;

/** Numbers in a text ("Rs 1,250", "2", "RT100231" gives 100231), commas between digits removed. */
export const numbersOf = (text: string): string[] => (text.replace(/([0-9]),(?=[0-9])/g, "$1").match(/[0-9]+(?:\.[0-9]+)?/g) ?? []);

/** Numbers of a text that are not written anywhere in the source (the summary may only copy numbers). */
export const strayNumbers = (text: string, source: string): string[] => {
  const src = source.replace(/([0-9]),(?=[0-9])/g, "$1");
  return [...new Set(numbersOf(text).filter((n) => !src.includes(n)))];
};

type Summary = { summary: string; customer_wants: string; done_so_far: string[]; open_points: string[]; mood: string };

export const supportSummary = async ({ call, providers, skipped, body }: SupportCtx): Promise<Outcome & { modelInput?: ModelInput }> => {
  const ticketId = ticketIdOf(body);
  const thread = await call<Json & { ticket_number: string; messages: { text: string }[] }>("ai_ticket_thread", { p_ticket_id: ticketId });
  const indic = thread.messages.some((m) => hasIndicScript(m.text ?? ""));
  const input = { system: SUPPORT_SUMMARY_SYSTEM, text: summaryFrame(thread) };
  const source = JSON.stringify(thread);
  const r = await route(providers, skipped, (p) => ask<Summary>(p, input, SUPPORT_SUMMARY_SCHEMA, 1200), {
    skip: indicSkip(indic),
    check: (v) => {
      const stray = strayNumbers([v.summary, v.customer_wants, ...v.done_so_far, ...v.open_points].join("\n"), source);
      return !v.summary.trim() ? "empty summary" : stray.length ? `numbers not in the conversation: ${stray.join(", ")}` : null;
    },
  });
  const v = r.value;
  const lines = (xs: string[]) => xs.map((x) => x.trim().slice(0, 200)).filter(Boolean).slice(0, 8);
  return {
    subjectType: "ticket",
    subjectId: ticketId,
    inputSummary: { ticket_number: thread.ticket_number, messages: thread.messages.length },
    output: {
      summary: v.summary.trim().slice(0, 1200),
      customer_wants: v.customer_wants.trim().slice(0, 300),
      done_so_far: lines(v.done_so_far),
      open_points: lines(v.open_points),
      mood: v.mood,
      // Every number in it is in the conversation (false: the best answer had one that is not; shown with a warning).
      checked: r.problem === null,
    },
    provider: r.provider,
    attempts: r.attempts,
    modelInput: { prompt: "SUPPORT_SUMMARY_SYSTEM", params: [], user: input.text, answer: r.value },
  };
};

// ---------------------------------------------------------------------------------------------
// Translation
// ---------------------------------------------------------------------------------------------

export const translateFrame = (text: string) => `<text>\n${text}\n</text>`;

/**
 * An agent's text with personal details masked: e-mail addresses, phone numbers, six-digit PIN codes
 * and the given names become [[1]], [[2]]...; RATION's own document numbers are kept as they are.
 * restore() puts the originals back into a translation.
 */
export const maskPersonal = (text: string, names: string[] = []): { masked: string; tokens: string[]; restore: (s: string) => string } => {
  const kept: string[] = [];
  const tokens: string[] = [];
  let s = text.replace(/[-]/g, "");
  // Document numbers aside first, so the phone rule never cuts one up.
  for (const d of DOCUMENT_NUMBERS) {
    const re = new RegExp(d.re.source, d.re.flags.includes("g") ? d.re.flags : `${d.re.flags}g`);
    s = s.replace(re, (m) => {
      kept.push(m);
      return String.fromCharCode(0xe000 + kept.length - 1);
    });
  }
  const token = (m: string) => {
    tokens.push(m);
    return `[[${tokens.length}]]`;
  };
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, token).replace(/\+?\d[\d\s-]{8,}\d/g, token).replace(/\b\d{6}\b/g, token);
  const words = [...new Set(names.flatMap((n) => [n.trim(), ...n.trim().split(/\s+/).filter((w) => w.length >= 3)]).filter((w) => w.length >= 2))]
    .sort((a, b) => b.length - a.length);
  if (words.length) {
    const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}])(${words.map(esc).join("|")})(?![\\p{L}\\p{N}])`, "giu"), token);
  }
  const masked = s.replace(/[-]/g, (c) => kept[c.charCodeAt(0) - 0xe000] ?? "");
  return { masked, tokens, restore: (out: string) => out.replace(/\[\[(\d+)\]\]/g, (m, n) => tokens[Number(n) - 1] ?? m) };
};

/** Every [[n]] placeholder and every RATION document number of the source is in the translation. */
export const translationProblem = (source: string, translation: string): string | null => {
  if (!translation.trim()) return "empty translation";
  const placeholders = source.match(/\[\[\d+\]\]/g) ?? [];
  const missing = placeholders.filter((p) => !translation.includes(p));
  if (missing.length) return `placeholders left out: ${missing.join(", ")}`;
  for (const d of DOCUMENT_NUMBERS) {
    const re = new RegExp(d.re.source, d.re.flags.includes("g") ? d.re.flags : `${d.re.flags}g`);
    for (const m of source.match(re) ?? []) if (!translation.toUpperCase().includes(m.toUpperCase())) return `number left out: ${m}`;
  }
  return null;
};

type Translation = { translation: string; source_language: string; notes: string[] };

export const supportTranslate = async ({ call, providers, skipped, body }: SupportCtx): Promise<Outcome & { modelInput?: ModelInput }> => {
  let text: string;
  let ticketId: string;
  let restore = (s: string) => s;
  let to = "en";
  let latin = false;
  const forCustomer = body.message_id === undefined;
  if (!forCustomer) {
    // A customer's message for the agent, read through the AI role (redacted, names as labels).
    const messageId = String(body.message_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(messageId)) throw new HttpError(400, "BAD_REQUEST");
    const m = await call<{ ticket_id: string; text: string }>("ai_ticket_message", { p_message_id: messageId });
    ticketId = m.ticket_id;
    text = m.text;
  } else {
    // The agent's reply for the customer: masked here, put back after.
    ticketId = ticketIdOf(body);
    to = typeof body.to === "string" && (ASSIST_LANGUAGE_CODES as string[]).includes(body.to) ? body.to : "";
    if (!to) throw new HttpError(400, "BAD_REQUEST");
    latin = body.latin === true && to !== "en";
    const typed = String(body.text ?? "").slice(0, 2000).trim();
    if (!typed) throw new HttpError(400, "BAD_REQUEST");
    const names = await call<{ name: string; label: string }[]>("ai_ticket_names", { p_ticket_id: ticketId });
    const m = maskPersonal(typed, (names ?? []).map((n) => n.name));
    text = m.masked;
    restore = m.restore;
  }
  const native = hasNativeScript(text) || (forCustomer && to !== "en" && !latin);
  const input = { system: SUPPORT_TRANSLATE_SYSTEM(LANGUAGES[to], latin, forCustomer), text: translateFrame(text) };
  const r = await route(providers, skipped, (p) => ask<Translation>(p, input, SUPPORT_TRANSLATE_SCHEMA, 2000), {
    skip: (p) => (native && p.name === "local" ? "Indian-language script" : null),
    check: (v) => translationProblem(text, v.translation),
  });
  return {
    subjectType: "ticket",
    subjectId: ticketId,
    inputSummary: { characters: text.length, direction: forCustomer ? "to_customer" : "to_agent", to, latin },
    output: {
      translation: restore(r.value.translation.trim()).slice(0, 4000),
      source_language: r.value.source_language,
      notes: r.value.notes.map((n) => n.trim().slice(0, 200)).filter(Boolean).slice(0, 6),
      to,
      latin,
      direction: forCustomer ? "to_customer" : "to_agent",
      checked: r.problem === null,
    },
    provider: r.provider,
    attempts: r.attempts,
    // The answer as the model wrote it: names and numbers still as [[1]], [[2]] (never put back here).
    modelInput: { prompt: "SUPPORT_TRANSLATE_SYSTEM", params: [LANGUAGES[to], latin, forCustomer], user: input.text, answer: r.value },
  };
};

// ---------------------------------------------------------------------------------------------
// Reply drafts for a situation (support_reply_draft with a situation)
// ---------------------------------------------------------------------------------------------

export const situationFrame = (ctx: Json) => `<ticket>\n${JSON.stringify(ctx)}\n</ticket>\n\nDraft the agent's next reply to the customer.`;

export const supportSituationReply = async ({ call, providers, skipped, body }: SupportCtx): Promise<Outcome & { modelInput?: ModelInput }> => {
  const ticketId = ticketIdOf(body);
  const situation = String(body.situation ?? "");
  if (!SUPPORT_SITUATION_KEYS.includes(situation)) throw new HttpError(400, "BAD_REQUEST");
  const ctx = await call<Json & { ticket_number: string; messages: { text: string }[] }>("ai_ticket_context", { p_ticket_id: ticketId });
  const indic = ctx.messages.some((m) => hasIndicScript(m.text ?? ""));
  const input = { system: SUPPORT_SITUATION_SYSTEM(situation), text: situationFrame(ctx) };
  const r = await route(providers, skipped, (p) => ask<Json>(p, input, SUPPORT_SCHEMA), { skip: indicSkip(indic) });
  return {
    subjectType: "ticket",
    subjectId: ticketId,
    inputSummary: { ticket_number: ctx.ticket_number, messages: ctx.messages.length, situation },
    output: { ...r.value, situation },
    provider: r.provider,
    attempts: r.attempts,
    modelInput: { prompt: "SUPPORT_SITUATION_SYSTEM", params: [situation], user: input.text, answer: r.value },
  };
};
