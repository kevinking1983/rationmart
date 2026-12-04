/**
 * The shopping assistant's AI features: voice ordering (what a customer says or types), AI search
 * (a typed request) and product photos, plus photos of written lists for the assistant.
 *
 * The AI reads words only. Every product, price and stock figure comes from the database
 * (ai_store_candidates) after the AI answered; nothing is added to a cart here. The customer
 * confirms in the app, which adds the items through the normal add-to-cart path and records the
 * decision (ai_decide). Prompts carry the customer's words (phone numbers, e-mail addresses and PIN
 * codes removed), nothing else about the person. The AI writes English only (its notes and
 * descriptions; prompts.ts); the app's language still picks the route (languageSkip).
 */
import { HttpError } from "../_shared/http.ts";
import { type OrderLine, type ParsedItem, buildLine, cleanItems, interleave, languageOf, type StoreCandidate, toUnit } from "./order.ts";
import { ask, type Attempt, NoProviderAnswered, type Provider, route } from "./providers.ts";
import { type AssistRead, cleanRead, legacyIntent, PRODUCT_INTENTS, QUESTION_INTENTS, ruleRead, unitPrice } from "./intents.ts";
import { ASSIST_SCHEMA, ASSIST_SYSTEM, PHOTO_SEARCH_SCHEMA, PHOTO_SEARCH_SYSTEM, SMART_SEARCH_SCHEMA, SMART_SEARCH_SYSTEM } from "./prompts.ts";
import { asksVeg, documentNumber, type Json, redact } from "./util.ts";

/** A read-only database function, run as the AI service's role. */
export type Call = <T>(fn: string, args?: Json) => Promise<T>;
export type ShopCtx = { call: Call; providers: Provider[]; skipped: Attempt[]; body: Json };
export type Outcome = {
  subjectType: string;
  subjectId: string | null;
  inputSummary: Json;
  output: Json;
  /** The provider that answered; null when fixed rules answered on their own (nothing is recorded). */
  provider: Provider | null;
  attempts: Attempt[];
  /** Recorded under this feature instead of the one asked for (a suggestion with its own owner and budget). */
  feature?: string;
  /** Recorded even when fixed rules answered (a suggestion a person must decide on). */
  keep?: boolean;
  /** The request as the model saw it, kept only where the owner keeps training data (0057; console build, R28). */
  modelInput?: ModelInput;
};

/**
 * The request as the model saw it (its prompt's name in prompts.ts and the prompt's parameters, and
 * the user message), with the model's own answer before RATION cleaned or filled it in (answer),
 * kept with the suggestion when the feature keeps training data (0057).
 */
export type ModelInput = { prompt: string; params: unknown[]; user: string; answer?: unknown };

export const MAX_IMAGE_BASE64 = 6_000_000; // about 4.5 MB
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

export const readImage = (value: unknown): { media_type: ImageType; data: string } | null => {
  if (!value) return null;
  const img = value as { media_type?: string; data?: string };
  if (!img.data || typeof img.data !== "string" || !IMAGE_TYPES.includes(img.media_type as ImageType)) {
    throw new HttpError(400, "BAD_IMAGE", "Send a JPEG, PNG, WebP or GIF photo.");
  }
  if (img.data.length > MAX_IMAGE_BASE64) throw new HttpError(413, "IMAGE_TOO_LARGE", "The photo is too large. Try a smaller one.");
  return { media_type: img.media_type as ImageType, data: img.data.replace(/^data:[^,]*,/, "") };
};

type Groups = { term: string; candidates: StoreCandidate[] }[];

/**
 * The small model on RATION's computer is weak at Indian languages: for them it is skipped when a
 * stronger provider is set up on the route, and used only when it is the only one (test systems).
 */
const languageSkip = (providers: Provider[], lang: string) => {
  const stronger = providers.some((p) => p.name !== "local");
  return (p: Provider) => (lang !== "en" && p.name === "local" && stronger ? "weaker at Indian languages" : null);
};

/**
 * Matches items to the location's products: each item's first search term, then its next ones for
 * items with no match. For product questions more options are read and each gets its price per kg,
 * litre or piece; "cheaper" puts the lowest price per kg (or per pack) first.
 */
export const matchItems = async (call: Call, storeId: string, items: ParsedItem[], ai: boolean, opts: { question?: boolean; cheapest?: boolean } = {}): Promise<OrderLine[]> => {
  if (!items.length) return [];
  const found: StoreCandidate[][] = items.map(() => []);
  const used: number[] = items.map(() => 0);
  for (let k = 0; k < 3; k++) {
    const todo = items.map((it, i) => (found[i].length === 0 && it.search_terms[k] ? i : -1)).filter((i) => i >= 0);
    if (!todo.length) break;
    const groups = await call<Groups>("ai_store_candidates", { p_store_id: storeId, p_terms: todo.map((i) => items[i].search_terms[k]), p_per_term: opts.question ? 10 : 8 });
    todo.forEach((i, j) => {
      found[i] = groups[j]?.candidates ?? [];
      used[i] = k;
    });
  }
  return items.map((it, i) => {
    // The term that found the products leads (it decides which products are variants of the item).
    const terms = [it.search_terms[used[i]], ...it.search_terms.filter((_, j) => j !== used[i])].filter(Boolean);
    let products = found[i];
    if (opts.question) products = products.map((c) => ({ ...c, unit_price: unitPrice(c.price, c.amount, c.base) }));
    if (opts.cheapest) {
      products = [...products].sort((a, b) => Number(b.available) - Number(a.available) || (a.unit_price ?? a.price) - (b.unit_price ?? b.price) || a.price - b.price);
    }
    return buildLine({ ...it, search_terms: terms }, products, ai);
  });
};

// ---------------------------------------------------------------------------------------------
// Voice ordering (spoken or typed)
// ---------------------------------------------------------------------------------------------

/**
 * Strips a leading wake phrase in any script: "Mira, add milk" (the wake phrase since 28 Nov 2026;
 * after a greeting also as written Meera or Myra, which alone are names and a brand), and the older
 * "Hey RationMart" / "Hey RATION" from older app builds. One regular expression: the fine-tuning data
 * script reads it from this file (ai/finetune/lib/production.mjs).
 */
export const stripWake = (text: string) =>
  text.replace(/^\s*(?:(?:hey|hi|ok|okay|hello|हे|ए|హే|ఏయ్|ஹே|ಹೇ|ഹേ|হেই|હે|ਹੇ|ହେ|ہے)[\s,]*(?:ration(?:[\s-]?mart)?|राशन|रेशन|రేషన్|ரேஷன்|ರೇಷನ್|റേഷൻ|রেশন|રેશન|ਰਾਸ਼ਨ|ରାସନ|ରାଶନ|راشن|mira|meera|myra|मीरा)|(?:ration(?:[\s-]?mart)?|राशन|रेशन|రేషన్|ரேஷன்|ರೇಷನ್|റേഷൻ|রেশন|રેશન|ਰਾਸ਼ਨ|ରାସନ|ରାଶନ|راشن|mira))(?=$|[\s,.!:?])[\s,.!:?]*/iu, "");

/**
 * The shopping assistant: what the customer said or typed becomes an intent and its slots (the AI),
 * and for intents about products, lines of real products at the location (these rules). The output
 * keeps the first assistant's shape (intent add/search/other, lines, search, unclear) and adds
 * `kind` (the intent) and `slots`. Nothing about the customer is read or sent here.
 */
export const voiceOrder = async ({ call, providers, skipped, body }: ShopCtx): Promise<Outcome> => {
  const storeId = String(body.store_id ?? "");
  const lang = languageOf(body.lang);
  const wholesale = body.section === "b2b";
  const text = stripWake(redact(String(body.text ?? "").slice(0, 600))).trim();
  if (!storeId || !text) throw new HttpError(400, "BAD_REQUEST");
  const subject = { subjectType: "cart", subjectId: storeId };
  const input = { system: ASSIST_SYSTEM(wholesale), text: `<said>\n${text}\n</said>` };
  let read: AssistRead;
  let r;
  try {
    r = await route(providers, skipped, (p) => ask<AssistRead>(p, input, ASSIST_SCHEMA, 2000), { skip: languageSkip(providers, lang) });
    read = cleanRead(r.value as AssistRead & Record<string, unknown>);
  } catch (e) {
    if (!(e instanceof NoProviderAnswered)) throw e;
    // No AI: fixed phrases choose a few intents, and fixed rules read items, so the customer still gets an answer.
    const rules = ruleRead(text);
    const lines = PRODUCT_INTENTS.has(rules.intent) ? await matchItems(call, storeId, rules.items, false) : [];
    return {
      ...subject,
      inputSummary: {},
      output: { intent: legacyIntent(rules.intent, lines.length), kind: rules.intent, slots: rules.slots, search: null, lines, unclear: [], ai_unavailable: true },
      provider: null,
      attempts: e.attempts,
    };
  }
  // "unknown" with items read is an order ("tomatoes 2 kg").
  const kind = read.intent === "unknown" && read.items.length ? "add_items" : read.intent;
  const lines = PRODUCT_INTENTS.has(kind)
    ? await matchItems(call, storeId, read.items, true, { question: QUESTION_INTENTS.has(kind), cheapest: kind === "cheaper_option" || kind === "substitute" })
    : [];
  return {
    ...subject,
    inputSummary: { characters: text.length, lines: lines.length, language: lang, intent: kind, ...(wholesale ? { wholesale: true } : {}) },
    output: {
      intent: legacyIntent(kind, lines.length),
      kind,
      // The order number as RATION writes it, however the AI wrote it; the app finds it among the customer's own orders.
      slots: { ...read.slots, order_number: documentNumber(read.slots.order_number) ?? read.slots.order_number },
      search: kind === "search" ? (read.search ?? text).slice(0, 120) : null,
      lines,
      unclear: read.unclear,
    },
    provider: r.provider,
    attempts: r.attempts,
    // console build (R28): the request as the model saw it, for the owner's training-data switch.
    modelInput: { prompt: "ASSIST_SYSTEM", params: [wholesale], user: input.text, answer: r.value },
  };
};

// ---------------------------------------------------------------------------------------------
// AI search: a typed request becomes catalogue searches and filters
// ---------------------------------------------------------------------------------------------

type SearchPlan = { searches: string[]; max_price_rupees: number | null; veg_only: boolean; note: string };

export const smartSearch = async ({ call, providers, skipped, body }: ShopCtx): Promise<Outcome> => {
  const storeId = String(body.store_id ?? "");
  const lang = languageOf(body.lang);
  const query = redact(String(body.query ?? "").slice(0, 300)).trim();
  if (!storeId || !query) throw new HttpError(400, "BAD_REQUEST");
  const input = { system: SMART_SEARCH_SYSTEM, text: `<request>\n${query}\n</request>` };
  const r = await route(providers, skipped, (p) => ask<SearchPlan>(p, input, SMART_SEARCH_SCHEMA, 1000), { skip: languageSkip(providers, lang) });
  // The veg filter only when the request asks for veg (a fixed rule; util.ts asksVeg).
  const plan = { ...r.value, veg_only: r.value.veg_only && asksVeg(query) };
  const searches = [...new Set(plan.searches.map((s) => s.trim().toLowerCase().slice(0, 60)).filter((s) => s.length >= 2))].slice(0, 8);
  const maxPrice = plan.max_price_rupees !== null && plan.max_price_rupees > 0 ? Math.round(plan.max_price_rupees * 100) : null;
  const groups = searches.length
    ? await call<Groups>("ai_store_candidates", { p_store_id: storeId, p_terms: searches, p_per_term: 6, p_max_price: maxPrice, p_veg_only: plan.veg_only })
    : [];
  return {
    subjectType: "search",
    subjectId: storeId,
    inputSummary: { characters: query.length, lines: searches.length, language: lang },
    output: {
      note: plan.note.slice(0, 200),
      searches,
      max_price: maxPrice,
      veg_only: plan.veg_only,
      groups: groups.map((g) => ({ term: g.term, product_ids: g.candidates.map((c) => c.product_id) })),
      product_ids: interleave(groups, 30),
    },
    provider: r.provider,
    attempts: r.attempts,
    modelInput: { prompt: "SMART_SEARCH_SYSTEM", params: [], user: input.text, answer: r.value },
  };
};

// ---------------------------------------------------------------------------------------------
// Product photo: what it is, then the same or closest products at the location. Not kept.
// ---------------------------------------------------------------------------------------------

type PhotoRead = { what: string; product_name: string | null; brand: string | null; size: string | null; search_terms: string[] };

export const photoSearch = async ({ call, providers, skipped, body }: ShopCtx): Promise<Outcome> => {
  const storeId = String(body.store_id ?? "");
  const lang = languageOf(body.lang);
  const image = readImage(body.image);
  if (!storeId || !image) throw new HttpError(400, "BAD_REQUEST");
  const input = { system: PHOTO_SEARCH_SYSTEM, text: "The product is in the photo.", image };
  const r = await route(providers, skipped, (p) => ask<PhotoRead>(p, input, PHOTO_SEARCH_SCHEMA, 800), { needsImage: true, skip: languageSkip(providers, lang) });
  const read = r.value;
  const named = [read.brand && read.product_name ? `${read.brand} ${read.product_name}` : null, read.product_name];
  const terms = [...new Set([...named, ...read.search_terms].filter((t): t is string => !!t && t.trim().length >= 2).map((t) => t.trim().slice(0, 60)))].slice(0, 4);
  const groups = terms.length ? await call<Groups>("ai_store_candidates", { p_store_id: storeId, p_terms: terms, p_per_term: 6 }) : [];
  // The most specific search first, then the wider ones.
  const ids: string[] = [];
  for (const g of groups) for (const c of g.candidates) if (!ids.includes(c.product_id) && ids.length < 12) ids.push(c.product_id);
  return {
    subjectType: "search",
    subjectId: storeId,
    inputSummary: { photo: true, photo_bytes: Math.round((image.data.length * 3) / 4), lines: terms.length },
    output: { what: read.what.slice(0, 200), product_name: read.product_name, brand: read.brand, size: read.size, search_terms: terms, product_ids: ids },
    provider: r.provider,
    attempts: r.attempts,
  };
};

// ---------------------------------------------------------------------------------------------
// A photo of a written list, for the assistant: list_to_cart's reading, matched like a voice order
// ---------------------------------------------------------------------------------------------

type ListLine = { as_written: string; quantity: number | null; unit: string | null; search_terms: string[] };

export const listToOrder = async (call: Call, storeId: string, read: { lines: ListLine[]; unreadable: string[] }): Promise<Json> => {
  const items = cleanItems(read.lines.slice(0, 25).map((l) => ({ as_said: l.as_written, quantity: l.quantity, unit: toUnit(l.unit), search_terms: l.search_terms })));
  return { intent: "add", kind: "add_items", slots: null, search: null, lines: await matchItems(call, storeId, items, true), unclear: read.unreadable.slice(0, 10) };
};
