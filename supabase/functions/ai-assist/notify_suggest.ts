/**
 * notify build (0143): ideas for the reminders (feature notify_suggest), asked for in Console > Admin >
 * Notifications > Add a topic. The AI reads only the topics and their sentences, the item groups,
 * the festivals coming and search totals (ai_notify_context: no customer's data) and suggests new
 * topics and sentences in the indirect style of design guide section 8. Everything is a suggestion:
 * the database splits it into notify_suggestions, checks each sentence against section 8, and an
 * admin accepts, edits or rejects each one (accepting adds it under that admin). The AI never sends
 * its own words to anyone.
 */
import { nullable, object } from "./prompts.ts";
import { ask, type Attempt, type Provider, route } from "./providers.ts";
import type { Call, Outcome } from "./shopping.ts";
import type { Json } from "./util.ts";

export type NotifyCtx = { call: Call; providers: Provider[]; skipped: Attempt[]; body: Json };

export const NOTIFY_SUGGEST_SYSTEM = `You suggest short phone notifications for RationMart, a grocery delivery service in Hyderabad.
They are "messages we start": indirect and psychologically neutral.
- Talk about the store, the day, the season or the food, never about the person or their habits.
- Never use: "you usually", "we noticed", "based on your orders", counts of days, "top-up", "running out", "running low";
  pressure ("hurry", "last chance", "only today", "don't miss", "order now"); guilt ("we miss you", "you haven't ordered").
- No prices, offers or discounts. No exclamation marks. No capitals for emphasis.
- One short, warm sentence (two very short ones at most), ending with a full stop or a question mark, under 100 characters.
- You may write {items} where the customer's foods go (it is filled with words like "rice and dals"), {festival} for a
  festival's name and {dish} for a dish's name.
Approved examples: "New month, fresh shelves. Monthly essentials are ready to deliver." "Fresh rice and dals are in today."
"Getting ready for the weekend? Your kitchen basics are a tap away." "Weekend cooking plans? Fresh vegetables and basics are in."
Suggest up to 6 items: new sentences for existing topics (kind "phrase", with its topic_key) where a topic has few sentences,
and at most 2 new dated topics (kind "topic") when the festivals or the search totals show a season worth one (dates as MM-DD,
mentions from the item group keys given). Each with a one-line "why" based only on the context given. Never repeat a sentence
that already exists.`;

export const NOTIFY_SUGGEST_SCHEMA = object({
  suggestions: {
    type: "array",
    items: object({
      kind: { type: "string", enum: ["phrase", "topic"] },
      topic_key: nullable({ type: "string" }),
      topic: nullable(object({
        name: { type: "string" },
        date_from: { type: "string" },
        date_to: { type: "string" },
        mentions: { type: "array", items: { type: "string" } },
      })),
      phrase: { type: "string" },
      why: { type: "string" },
    }),
  },
});

type Suggestion = {
  kind: "phrase" | "topic";
  topic_key: string | null;
  topic: { name: string; date_from: string; date_to: string; mentions: string[] } | null;
  phrase: string;
  why: string;
};

type Context = { topics: { key: string; phrases: string[] }[]; item_groups: { key: string }[] };

const MD = /^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

/**
 * Keeps what can be shown: a known topic for a phrase, real item groups and dates for a topic, no
 * sentence already in the library, six at most. The section 8 check itself is the database's.
 */
export const cleanSuggestions = (raw: Suggestion[], ctx: Context): Suggestion[] => {
  const topics = new Set(ctx.topics.map((t) => t.key));
  const groups = new Set(ctx.item_groups.map((g) => g.key));
  const known = new Set(ctx.topics.flatMap((t) => t.phrases.map((p) => p.trim().toLowerCase())));
  const out: Suggestion[] = [];
  for (const s of raw ?? []) {
    const phrase = String(s?.phrase ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
    if (!phrase || known.has(phrase.toLowerCase())) continue;
    known.add(phrase.toLowerCase());
    const why = String(s?.why ?? "").trim().slice(0, 300);
    if (s.kind === "phrase" && s.topic_key && topics.has(s.topic_key)) {
      out.push({ kind: "phrase", topic_key: s.topic_key, topic: null, phrase, why });
    } else if (s.kind === "topic" && s.topic && s.topic.name?.trim() && MD.test(s.topic.date_from) && MD.test(s.topic.date_to)) {
      out.push({
        kind: "topic",
        topic_key: null,
        topic: { name: s.topic.name.trim().slice(0, 60), date_from: s.topic.date_from, date_to: s.topic.date_to, mentions: (s.topic.mentions ?? []).filter((m) => groups.has(m)) },
        phrase,
        why,
      });
    }
    if (out.length >= 6) break;
  }
  return out;
};

export const notifySuggest = async ({ call, providers, skipped }: NotifyCtx): Promise<Outcome> => {
  const ctx = await call<Context & Json>("ai_notify_context");
  const input = { system: NOTIFY_SUGGEST_SYSTEM, text: `<context>\n${JSON.stringify(ctx)}\n</context>\n\nSuggest new sentences and topics.` };
  const r = await route(providers, skipped, (p) => ask<{ suggestions: Suggestion[] }>(p, input, NOTIFY_SUGGEST_SCHEMA));
  const suggestions = cleanSuggestions(r.value.suggestions, ctx);
  return {
    subjectType: "notifications",
    subjectId: null,
    inputSummary: { topics: ctx.topics.length, suggestions: suggestions.length },
    output: { suggestions } as unknown as Json,
    provider: r.provider,
    attempts: r.attempts,
  };
};
