import type { OrderCandidate, OrderLine, VoiceOrder } from "./ai";
import { answersFor } from "./assistantAnswers";
import { type AssistCard, LINE_INTENTS, needsDecision, type Resolution } from "./assistantIntents";
import { type AssistantLang, CHOICE_WORDS, NO_WORDS, phrasesFor, SKIP_WORDS, YES_WORDS } from "./assistantLanguages";

/**
 * The shopping assistant's conversation, the same in the app, the website and B2B ordering.
 * It lives on the device; the server is asked only to read what was said (voice_order) and is
 * stateless. Company rule (CLAUDE.md): the AI only reads words; RATION's search found the products
 * and prices; nothing goes in the cart until the customer says yes or taps Add, and then through
 * the normal add-to-cart path. Every line read by AI is shown labelled AI, with Accept (add),
 * Edit (choose another item or pack count, or remove a line) and Reject (cancel).
 *
 * Pure functions, no platform code: the screens do the listening, speaking, network and cart.
 */

export type Turn = { from: "customer" | "ration"; text: string };

/** A line the customer is deciding on: what was read, and what they chose. */
export interface Draft {
  line: OrderLine;
  /** The product chosen (by the rules when clear, or by the customer); null: not chosen yet or skipped. */
  choice: string | null;
  packs: number;
  /** The customer said to leave this line out. */
  skipped: boolean;
  /** The recommendation this line came from (null: fixed rules, nothing to decide on). */
  recommendationId: string | null;
}

/** An item offered after adding: the customer's own pairing, one the team linked, or often bought together. */
export interface Offer {
  product_id: string;
  name: string;
  unit: string;
  price: number;
  /** The item just added that it goes with. */
  for_product_id: string | null;
  for_name: string | null;
  kind: "mine" | "goes_with" | "together";
  reason: string;
}

/** card: a change (or a help request) is shown and waits for the customer's yes or no. */
export type Stage = "idle" | "asking" | "confirming" | "offering" | "pairing" | "card";

export interface Conversation {
  lang: AssistantLang;
  stage: Stage;
  drafts: Draft[];
  /** The draft being asked about. */
  asking: number | null;
  offer: Offer | null;
  /** The answer to anything beyond adding items (assistantIntents.ts): information, products, or a change to confirm. */
  card: AssistCard | null;
  turns: Turn[];
}

/** What the screen should do next, besides showing and speaking `say`. */
export type Action =
  | { kind: "none" }
  /** Send the words to voice_order (or open search for them). */
  | { kind: "read"; text: string }
  /** The customer said yes: add the chosen lines through the normal add-to-cart path. */
  | { kind: "add" }
  /** The customer said no: nothing is added; record the suggestions as rejected. */
  | { kind: "cancel" }
  | { kind: "add_offer" }
  | { kind: "save_pairing" }
  | { kind: "search"; query: string }
  /** Anything beyond adding items: answer it from RATION's data (Intents.resolve), then call resolved(). */
  | { kind: "resolve"; order: VoiceOrder; recommendationId: string | null }
  /** The customer said yes to the card: make its change through their own function (Intents.applyCard). */
  | { kind: "accept_card" }
  /** The customer said no to the card: nothing changes; record the suggestion as rejected. */
  | { kind: "reject_card" };

export interface Step {
  conv: Conversation;
  /** Shown on screen and spoken, in the customer's language (null: say nothing). */
  say: string | null;
  action: Action;
}

const MAX_PACKS = 50;

export const startConversation = (lang: AssistantLang): Conversation => ({ lang, stage: "idle", drafts: [], asking: null, offer: null, card: null, turns: [] });

/** ₹ amounts as the apps show them (same as formatInr). */
export const rupees = (paise: number): string => {
  const r = paise / 100;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: Number.isInteger(r) ? 0 : 2 }).format(r);
};

/** "Amul Butter", not "Amul Amul Butter". */
export const productLabel = (c: Pick<OrderCandidate, "name" | "brand">): string =>
  c.brand && !c.name.toLowerCase().startsWith(c.brand.toLowerCase()) ? `${c.brand} ${c.name}` : c.name;

/** The item in the customer's own words where the AI gave them, for questions ("Which aloo?"). */
export const itemWord = (line: OrderLine, lang: AssistantLang): string => (lang === "en" ? line.search_terms[0] : line.search_terms[1] ?? line.search_terms[0]) ?? line.as_said;

const candidateOf = (d: Draft): OrderCandidate | undefined => d.line.candidates.find((c) => c.product_id === d.choice);

/** The lines that will go in the cart. */
export const chosenDrafts = (conv: Conversation): Draft[] => conv.drafts.filter((d) => d.choice && !d.skipped && candidateOf(d)?.available);

/** Total at the prices RATION found (the cart refreshes them when adding). */
export const draftTotal = (conv: Conversation): number => chosenDrafts(conv).reduce((n, d) => n + (candidateOf(d)?.price ?? 0) * d.packs, 0);

const say = (conv: Conversation, text: string | null, action: Action = { kind: "none" }): Step => ({
  conv: text ? { ...conv, turns: [...conv.turns, { from: "ration", text }] } : conv,
  say: text,
  action,
});

/** The question for an unclear line: up to three in-stock options, numbered, with size and price. */
export const questionFor = (draft: Draft, lang: AssistantLang): string => {
  const p = phrasesFor(lang);
  const options = draft.line.candidates.filter((c) => c.available).slice(0, 3);
  const parts = options.map((c, i) => `${i + 1}. ${productLabel(c)}, ${c.unit}, ${rupees(c.price)}`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join("; ")}; ${p.or} ${parts[parts.length - 1]}.` : `${parts[0] ?? ""}.`;
  return p.which(itemWord(draft.line, lang), list);
};

/** "I understood: 2 × Potato, 1 kg, ₹78; ... Total ₹117. Shall I add these to your cart?" */
export const summaryFor = (conv: Conversation): string => {
  const p = phrasesFor(conv.lang);
  const lines = chosenDrafts(conv).map((d) => {
    const c = candidateOf(d)!;
    return `${d.packs} × ${productLabel(c)}, ${c.unit}, ${rupees(c.price * d.packs)}`;
  });
  return `${p.understood} ${lines.join("; ")}. ${p.total} ${rupees(draftTotal(conv))}. ${p.confirm}`;
};

/** Moves on: the next unclear line, or the summary to confirm, or back to listening. */
export const next = (conv: Conversation, prefix: string[] = []): Step => {
  const p = phrasesFor(conv.lang);
  const ask = conv.drafts.findIndex((d) => !d.skipped && d.choice === null && d.line.status === "ask" && d.line.candidates.some((c) => c.available));
  const lead = prefix.length ? `${prefix.join(" ")} ` : "";
  if (ask >= 0) return say({ ...conv, stage: "asking", asking: ask }, lead + questionFor(conv.drafts[ask], conv.lang));
  if (chosenDrafts(conv).length) return say({ ...conv, stage: "confirming", asking: null }, lead + summaryFor(conv));
  return say({ ...conv, stage: "idle", asking: null }, lead + p.nothing);
};

/** Lines to decide on (said, a past order, a basket...) join the conversation, after an optional lead sentence. */
const withLines = (conv: Conversation, order: VoiceOrder, recommendationId: string | null, lead: string[] = []): Step => {
  const p = phrasesFor(conv.lang);
  const drafts: Draft[] = order.lines.map((line) => {
    const c = line.choice ? line.candidates.find((x) => x.product_id === line.choice) : undefined;
    return { line, choice: c ? c.product_id : null, packs: c?.packs ?? 1, skipped: false, recommendationId };
  });
  const missing = order.lines.filter((l) => l.status === "missing").map((l) => p.missing(itemWord(l, conv.lang)));
  return next({ ...conv, drafts: [...conv.drafts, ...drafts], offer: null, card: null }, [...lead, ...missing]);
};

/**
 * The server read what was said (voice, typed or a list photo). Adding items (and a dish's
 * ingredients) joins the add-to-cart flow; a search opens search; anything else is answered from
 * RATION's data by the screen (action "resolve", then resolved()).
 */
export const received = (conv: Conversation, order: VoiceOrder, recommendationId: string | null): Step => {
  const p = phrasesFor(conv.lang);
  const kind = order.kind ?? (order.intent === "search" ? "search" : "add_items");
  if (kind === "search" || (order.intent === "search" && order.search && !order.lines.length)) {
    const query = order.search ?? "";
    if (query) return say({ ...conv, stage: "idle", card: null }, p.search(query), { kind: "search", query });
  }
  if (!LINE_INTENTS.has(kind) && kind !== "search") return say(conv, null, { kind: "resolve", order, recommendationId });
  const lead = kind === "recipe" && order.slots?.dish ? [answersFor(conv.lang).recipe(order.slots.dish, order.slots.servings ?? order.slots.people)] : [];
  return withLines(conv, order, recommendationId, lead);
};

/** The screen answered an intent from RATION's data: lines join the add-to-cart flow, or a card is shown. */
export const resolved = (conv: Conversation, r: Resolution): Step => {
  if (r.kind === "lines") return withLines(conv, r.order, r.recommendationId, r.lead);
  return say({ ...conv, stage: needsDecision(r.card) ? "card" : "idle", card: r.card, drafts: [], asking: null, offer: null }, r.say);
};

/** The card's change was made (or the help request sent): say so; the card goes. */
export const cardDone = (conv: Conversation, said: string): Step => say({ ...conv, stage: "idle", card: null }, said || null);

/** The customer pressed Reject on the card, or said no: nothing changed. */
export const cardRejected = (conv: Conversation): Step => say({ ...conv, stage: "idle", card: null }, answersFor(conv.lang).rejected);

/** The customer edited the card on screen (a choice, a quantity, the items of a help request). */
export const editCard = (conv: Conversation, card: AssistCard): Conversation => ({ ...conv, card });

const normalise = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFC")
    .replace(/[.,!?;:।॥؟،"'()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const DIGIT_ZEROS = [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66];
/** Indian digits (०-९, ౦-౯, ...) as 0-9. */
const asciiDigits = (s: string) =>
  s.replace(/\p{Nd}/gu, (ch) => {
    const code = ch.codePointAt(0)!;
    const zero = DIGIT_ZEROS.find((z) => code >= z && code <= z + 9);
    return zero === undefined ? ch : String(code - zero);
  });

const hasPhrase = (text: string, phrases: string[]) => {
  const t = ` ${normalise(text)} `;
  return phrases.some((w) => t.includes(` ${normalise(w)} `));
};

/** Yes or no in any of the assistant's languages, for short answers only; null when unclear. */
export const yesNo = (text: string): "yes" | "no" | null => {
  const t = normalise(text);
  if (!t || t.split(" ").length > 5) return null;
  const yes = hasPhrase(t, YES_WORDS);
  const no = hasPhrase(t, NO_WORDS);
  return yes === no ? null : yes ? "yes" : "no";
};

/**
 * Which option the customer meant: a number or ordinal ("2", "the second", "do", "రెండు"), words
 * of one option's name or brand ("baby"), "cheapest", or skip ("none", "vaddu"). Null when unclear.
 */
export const pickOption = (text: string, options: OrderCandidate[]): number | "skip" | null => {
  const t = asciiDigits(normalise(text));
  if (!t) return null;
  if (hasPhrase(t, SKIP_WORDS) || (yesNo(t) === "no" && t.split(" ").length <= 2)) return "skip";
  const tokens = t.split(" ");
  // Words that tell the options apart ("baby", "red", "brand x", "500"), not the ones they share.
  const optionWords = options.map((c) => new Set(normalise(`${c.brand ?? ""} ${c.name} ${c.unit}`).split(" ").filter((w) => w.length > 1 || /\d/.test(w))));
  const shared = new Set([...(optionWords[0] ?? [])].filter((w) => optionWords.every((o) => o.has(w))));
  const scores = optionWords.map((o) => tokens.filter((w) => o.has(w) && !shared.has(w) && !/^\d$/.test(w)).length);
  const top = Math.max(0, ...scores);
  if (top > 0 && scores.filter((x) => x === top).length === 1) return scores.indexOf(top);
  for (const tok of tokens) {
    const n = /^\d$/.test(tok) ? Number(tok) : CHOICE_WORDS[tok];
    if (n && n <= options.length) return n - 1;
  }
  if (/\b(cheapest|lowest|sasta|sabse sasta|cheap)\b/.test(t)) {
    let best = 0;
    options.forEach((c, i) => (c.price < options[best].price ? (best = i) : null));
    return best;
  }
  if (/\b(last)\b/.test(t)) return options.length - 1;
  return null;
};

/** The customer chose (by tapping or saying) an option for a line, or removed it (Edit). */
export const choose = (conv: Conversation, index: number, productId: string | null): Conversation => {
  const drafts = conv.drafts.map((d, i) => {
    if (i !== index) return d;
    if (productId === null) return { ...d, skipped: true };
    const c = d.line.candidates.find((x) => x.product_id === productId && x.available);
    return c ? { ...d, choice: c.product_id, packs: c.packs, skipped: false } : d;
  });
  return { ...conv, drafts };
};

export const setPacks = (conv: Conversation, index: number, packs: number): Conversation => ({
  ...conv,
  drafts: conv.drafts.map((d, i) => (i === index ? { ...d, packs: Math.max(1, Math.min(MAX_PACKS, Math.round(packs))) } : d)),
});

/** After the customer tapped a choice for the line being asked about: carry on. */
export const afterTap = (conv: Conversation): Step => (conv.stage === "asking" || conv.stage === "confirming" ? next(conv) : say(conv, null));

/** What the customer said or typed, at whatever point the conversation is. */
export const heard = (conv0: Conversation, text: string): Step => {
  const words = text.trim();
  if (!words) return say(conv0, null);
  const conv = { ...conv0, turns: [...conv0.turns, { from: "customer" as const, text: words }] };
  const p = phrasesFor(conv.lang);
  switch (conv.stage) {
    case "asking": {
      const i = conv.asking ?? -1;
      const draft = conv.drafts[i];
      if (!draft) return next(conv);
      const options = draft.line.candidates.filter((c) => c.available).slice(0, 3);
      const pick = pickOption(words, options);
      if (pick === "skip") return next(choose(conv, i, null));
      if (pick !== null) return next(choose(conv, i, options[pick].product_id));
      // Not an answer: more items? ("also add milk"); otherwise ask again.
      if (words.split(/\s+/).length >= 3) return say(conv, null, { kind: "read", text: words });
      return say(conv, `${p.again} ${questionFor(draft, conv.lang)}`);
    }
    case "confirming": {
      const yn = yesNo(words);
      if (yn === "yes") return say({ ...conv, stage: "idle" }, null, { kind: "add" });
      if (yn === "no") return say({ ...conv, stage: "idle", drafts: [], asking: null }, p.cancelled, { kind: "cancel" });
      return say(conv, null, { kind: "read", text: words });
    }
    case "offering": {
      const yn = yesNo(words);
      if (yn === "yes") return say(conv, null, { kind: "add_offer" });
      if (yn === "no") return say({ ...conv, stage: "idle", offer: null }, p.ok);
      return say({ ...conv, stage: "idle", offer: null }, null, { kind: "read", text: words });
    }
    case "pairing": {
      const yn = yesNo(words);
      if (yn === "yes") return say(conv, null, { kind: "save_pairing" });
      if (yn === "no") return say({ ...conv, stage: "idle", offer: null }, p.ok);
      return say({ ...conv, stage: "idle", offer: null }, null, { kind: "read", text: words });
    }
    case "card": {
      const yn = yesNo(words);
      if (yn === "yes") return say(conv, null, { kind: "accept_card" });
      if (yn === "no") return say(conv, null, { kind: "reject_card" });
      return say({ ...conv, stage: "idle" }, null, { kind: "read", text: words });
    }
    default:
      return say(conv, null, { kind: "read", text: words });
  }
};

/** The customer pressed Reject: nothing is added, the lines are cleared (record the suggestions as rejected first). */
export const cancel = (conv: Conversation): Step => say({ ...conv, stage: "idle", drafts: [], asking: null, offer: null, card: null }, phrasesFor(conv.lang).cancelled);

/** The items went in the cart: say so, and clear the lines. */
export const added = (conv: Conversation): Step => say({ ...conv, stage: "idle", drafts: [], asking: null }, phrasesFor(conv.lang).added);

/** Offer one related item (its name and price from the database). */
export const offerItem = (conv: Conversation, offer: Offer, lead: string | null = null): Step => {
  const p = phrasesFor(conv.lang);
  return say({ ...conv, stage: "offering", offer }, `${lead ? `${lead} ` : ""}${p.offer(`${offer.name}, ${offer.unit}`, rupees(offer.price))}`);
};

/** The offered item was added: ask whether to suggest it every time (not for the customer's own pairings). */
export const offerAdded = (conv: Conversation): Step => {
  const p = phrasesFor(conv.lang);
  const o = conv.offer;
  if (!o || o.kind === "mine" || !o.for_product_id || !o.for_name) return say({ ...conv, stage: "idle", offer: null }, p.added);
  return say({ ...conv, stage: "pairing" }, `${p.added} ${p.pair(o.name, o.for_name)}`);
};

export const pairingSaved = (conv: Conversation): Step => say({ ...conv, stage: "idle", offer: null }, phrasesFor(conv.lang).saved);

/**
 * The decision to record on each suggestion when the customer adds: accepted when every line from
 * it went in as the rules chose it (or as the customer picked from the options asked about),
 * edited when a line was changed, removed or its packs changed.
 */
export const decisions = (conv: Conversation): Record<string, "accepted" | "edited"> => {
  const out: Record<string, "accepted" | "edited"> = {};
  for (const d of conv.drafts) {
    if (!d.recommendationId || d.line.status === "missing") continue;
    const suggested = d.line.choice ? d.line.candidates.find((c) => c.product_id === d.line.choice) : undefined;
    const picked = d.line.candidates.find((c) => c.product_id === d.choice);
    const changed = d.skipped || !d.choice || (suggested ? d.choice !== suggested.product_id : false) || (picked ? d.packs !== picked.packs : false);
    out[d.recommendationId] = changed || out[d.recommendationId] === "edited" ? "edited" : "accepted";
  }
  return out;
};

/** Recommendation ids in the conversation (to reject them all on cancel). */
export const recommendationIds = (conv: Conversation): string[] => [...new Set(conv.drafts.map((d) => d.recommendationId).filter((x): x is string => !!x))];

/**
 * The AI suggestion behind what the assistant shows now (the card, else the latest lines read), for
 * a Report of its answer (0112). Null when fixed rules answered.
 */
export const latestRecommendationId = (conv: Conversation): string | null =>
  conv.card?.recommendationId ?? [...conv.drafts].reverse().find((d) => d.recommendationId)?.recommendationId ?? null;

/** What the customer said just before a turn of RATION's (index into turns), for a Report (0112). */
export const askedBefore = (conv: Conversation, turnIndex: number): string | null => {
  for (let i = Math.min(turnIndex, conv.turns.length) - 1; i >= 0; i--) if (conv.turns[i].from === "customer") return conv.turns[i].text;
  return null;
};

// ---------------------------------------------------------------------------------------------
// The wake phrase "Mira" (decided 28 Nov 2026; it replaced "Hey RationMart"), after a greeting
// ("Hey Mira", "OK Meera") anywhere in what was heard, or alone at the start of it or of a new
// sentence ("Mira, add milk"), never in the middle of a sentence ("my friend Meera said"), so talk
// around the phone or the screen does not open the assistant. Speech services in India write the name
// "Meera", "Myra", "Mirah" and in Devanagari and the other Indian scripts as it is spelt there. In
// Telugu ("మీరా?", "is it you?") and Urdu ("میرا", "my") the same sounds are everyday words, so there
// only after a greeting. The old "Hey RATION" no longer wakes the assistant ("ration" is an everyday
// word too). One detector for the app and the website.
// ---------------------------------------------------------------------------------------------
/** The wake phrase as the screens say it. */
export const WAKE_WORD = "Mira";
const HELLO = "hey|hi|ok|okay|hello|हे|हाय|ए|హే|హాయ్|ఏయ్|ஹே|ಹೇ|ഹേ|হেই|હે|ਹੇ|ହେ|ہے";
/** The name in the scripts where it is not an everyday word. */
const NAME = "mira+h?|meera+h?|myra|meira|मीरा|मिरा|மீரா|ಮೀರಾ|മീര|মীরা|મીરા|ਮੀਰਾ|ମୀରା";
/** Only after a greeting: Telugu and Urdu, where it is also a word. */
const NAME_GREETED = `${NAME}|మీరా|మిరా|میرا`;
const END = "(?=$|[\\s,.!:?।])";
const GREETED = new RegExp(`(?:^|[\\s,.!?।])(?:${HELLO})[\\s,]*(?:${NAME_GREETED})${END}`, "iu");
const ALONE = new RegExp(`(?:^|[.!?।]\\s*)(?:${NAME})${END}`, "iu");

/** Whether the wake phrase was heard, and anything said after it ("Mira, add milk" -> "add milk"). */
export const wakePhrase = (text: string): { heard: boolean; rest: string } => {
  const t = text.trim();
  const m = GREETED.exec(t) ?? ALONE.exec(t);
  if (!m) return { heard: false, rest: "" };
  return { heard: true, rest: t.slice(m.index + m[0].length).replace(/^[\s,.!:।]+/, "").trim() };
};
