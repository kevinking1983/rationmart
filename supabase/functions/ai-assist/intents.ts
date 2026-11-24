/**
 * The shopping assistant's intents (fixed rules, not AI). The AI says WHAT the customer wants (one
 * intent from ASSIST_INTENTS) and pulls out the words (items, an order number, a dish, a budget);
 * these rules clean that answer, and for intents about products match the items to the location's
 * real products (ai_store_candidates). Everything about the customer (orders, wallet, tickets,
 * addresses, cart) is read by the app with the customer's own session and never reaches the AI or
 * this function. Nothing here changes anything: the app shows a card, and the customer confirms
 * any change, which then goes through the same function the customer would use themselves.
 */
import { ASSIST_INTENTS, ASSIST_LANGUAGE_CODES } from "./prompts.ts";
import { cleanItems, type ParsedItem, parseSpoken } from "./order.ts";

export type AssistIntent = keyof typeof ASSIST_INTENTS;
export const INTENTS = Object.keys(ASSIST_INTENTS) as AssistIntent[];

export type Slots = {
  cart_action: "set" | "remove" | null;
  order_ref: "last" | "number" | "monthly_list" | null;
  order_number: string | null;
  dish: string | null;
  servings: number | null;
  amount_rupees: number | null;
  period: "day" | "week" | "month" | null;
  people: number | null;
  problem: "missing" | "damaged" | "wrong_item" | "late" | "quality" | "other" | null;
  rating: number | null;
  coupon_code: string | null;
  address_hint: string | null;
  payment_method: "online" | "cod" | "wallet" | null;
  substitution: "call_me" | "replace_similar" | "remove" | null;
  help_topic: "how_to_pay" | "cash_on_delivery" | "returns" | "delivery_time" | "contact" | "assistant" | null;
  language: string | null;
};

export type AssistRead = { intent: AssistIntent; items: ParsedItem[]; search: string | null; slots: Slots; unclear: string[] };

export const EMPTY_SLOTS: Slots = {
  cart_action: null, order_ref: null, order_number: null, dish: null, servings: null, amount_rupees: null, period: null, people: null,
  problem: null, rating: null, coupon_code: null, address_hint: null, payment_method: null, substitution: null, help_topic: null, language: null,
};

/** Intents whose items are matched to the location's products. */
export const PRODUCT_INTENTS = new Set<AssistIntent>([
  "add_items", "change_cart", "recipe", "substitute", "price", "availability", "cheaper_option", "brands_sizes", "veg_check", "freshness", "notify_me", "pairing",
]);
/** Product questions: more options are looked at, and their price per kg, litre or piece is given. */
export const QUESTION_INTENTS = new Set<AssistIntent>(["price", "availability", "cheaper_option", "brands_sizes", "veg_check", "freshness", "substitute", "notify_me"]);

const oneOf = <T extends string>(v: unknown, options: readonly T[]): T | null => (typeof v === "string" && (options as readonly string[]).includes(v) ? (v as T) : null);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const whole = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && Math.round(v) >= min && Math.round(v) <= max ? Math.round(v) : null);

/** Cleans the AI's slots: known values only, sensible numbers, short texts. Anything else is null. */
export const cleanSlots = (raw: unknown): Slots => {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const amount = typeof s.amount_rupees === "number" && s.amount_rupees > 0 && s.amount_rupees <= 1_000_000 ? Math.round(s.amount_rupees) : null;
  const code = text(s.coupon_code, 30)?.toUpperCase().replace(/[^A-Z0-9]/g, "") || null;
  const orderNumber = text(s.order_number, 30)?.toUpperCase().replace(/[^A-Z0-9-]/g, "") || null;
  return {
    cart_action: oneOf(s.cart_action, ["set", "remove"] as const),
    order_ref: oneOf(s.order_ref, ["last", "number", "monthly_list"] as const) ?? (orderNumber ? "number" : null),
    order_number: orderNumber,
    dish: text(s.dish, 60),
    servings: whole(s.servings, 1, 50),
    amount_rupees: amount,
    period: oneOf(s.period, ["day", "week", "month"] as const),
    people: whole(s.people, 1, 50),
    problem: oneOf(s.problem, ["missing", "damaged", "wrong_item", "late", "quality", "other"] as const),
    rating: whole(s.rating, 1, 5),
    coupon_code: code,
    address_hint: text(s.address_hint, 40),
    payment_method: oneOf(s.payment_method, ["online", "cod", "wallet"] as const),
    substitution: oneOf(s.substitution, ["call_me", "replace_similar", "remove"] as const),
    help_topic: oneOf(s.help_topic, ["how_to_pay", "cash_on_delivery", "returns", "delivery_time", "contact", "assistant"] as const),
    language: oneOf(s.language, ASSIST_LANGUAGE_CODES),
  };
};

/** Cleans the whole answer. An unknown intent becomes add_items when items were read, else unknown. */
export const cleanRead = (raw: Partial<AssistRead> & Record<string, unknown>): AssistRead => {
  const items = cleanItems(Array.isArray(raw.items) ? raw.items : []);
  const intent = oneOf(raw.intent, INTENTS) ?? (items.length ? "add_items" : "unknown");
  return {
    intent,
    items: intent === "recipe" ? items.slice(0, 15) : items,
    search: text(raw.search, 120),
    slots: cleanSlots(raw.slots),
    unclear: (Array.isArray(raw.unclear) ? raw.unclear : []).map((u) => String(u).slice(0, 80)).slice(0, 10),
  };
};

/** The first assistant's answer (intent add / search / other), kept for app builds that know only that. */
export const legacyIntent = (intent: AssistIntent, lines: number): "add" | "search" | "other" =>
  intent === "search" ? "search" : (intent === "add_items" || intent === "recipe") && lines > 0 ? "add" : "other";

// ---------------------------------------------------------------------------------------------
// When no AI can answer: a few fixed phrases (English and Hindi/Telugu in Latin letters) choose
// the intent; anything else is read as items to add, as before.
// ---------------------------------------------------------------------------------------------
const RULES: [AssistIntent, RegExp, Partial<Slots>?][] = [
  ["cancel_order", /\bcancel\b|\bradd\b|\bcancel karo\b/],
  ["track_order", /\b(where is my order|track|order status|kab aayega|kab ayega|ekkada undi|when will (it|my order) (come|arrive))\b/],
  ["order_history", /\b(my orders|past orders|order history|previous orders)\b/],
  ["reorder", /\b(reorder|order again|same as last time|repeat (my )?(last )?order|last order again)\b/, { order_ref: "last" }],
  ["wallet_balance", /\b(wallet|balance)\b/],
  ["refund_status", /\brefund\b/],
  ["offers", /\b(offers?|coupons?|discounts?|deals?)\b/],
  ["delivery_fee", /\b(delivery (fee|charge)|minimum order|min order)\b/],
  ["checkout", /\b(checkout|place (the |my )?order|pay now)\b/],
  ["store_hours", /\b(open|close|closing|timings?|hours)\b/],
  ["delivery_area", /\b(deliver (to|in|here)|serviceable|my area)\b/],
  ["report_problem", /\b(missing|damaged|broken|wrong item|not delivered|late)\b/],
  ["help", /\b(how (do|can) i pay|cash on delivery|\bcod\b|return policy|returns?)\b/],
  ["small_talk", /^(hi|hello|hey|thanks|thank you|namaste|dhanyavaad|dhanyavad)\b/],
];

/** An order number in what was said, as redact writes it (RT26-0100231, or RT100231 from before 2026). */
export const ORDER_NUMBER = /\b(RT\d{2}-\d{12}|RT\d{2}-\d{7}|RT\d{6,7})\b/i;

/**
 * The intent by fixed phrases, or add_items with the items read by the fixed rules (parseSpoken).
 * An order number said goes in the slots; said with no phrase the rules know, it is a question about
 * that order (track_order).
 */
export const ruleRead = (said: string): AssistRead => {
  const t = said.toLowerCase();
  const order_number = ORDER_NUMBER.exec(said)?.[1]?.toUpperCase() ?? null;
  const numbered: Partial<Slots> = order_number ? { order_ref: "number", order_number } : {};
  for (const [intent, re, slots] of RULES) {
    if (re.test(t)) {
      const help_topic = intent === "help" ? (/cash on delivery|\bcod\b/.test(t) ? "cash_on_delivery" : /return/.test(t) ? "returns" : "how_to_pay") : null;
      const problem = intent === "report_problem" ? (/missing|not delivered/.test(t) ? "missing" : /damaged|broken/.test(t) ? "damaged" : /wrong/.test(t) ? "wrong_item" : "late") : null;
      return { intent, items: [], search: null, slots: { ...EMPTY_SLOTS, ...slots, ...numbered, help_topic, problem }, unclear: [] };
    }
  }
  if (order_number) return { intent: "track_order", items: [], search: null, slots: { ...EMPTY_SLOTS, ...numbered }, unclear: [] };
  return { intent: "add_items", items: parseSpoken(said), search: null, slots: EMPTY_SLOTS, unclear: [] };
};

/** Paise per 1 kg, 1 litre or 1 piece, when the pack size is known (to compare options). */
export const unitPrice = (price: number, amount: number | null, base: "g" | "ml" | "pc" | null): number | null => {
  if (!amount || amount <= 0 || !base) return null;
  return Math.round((price * (base === "pc" ? 1 : 1000)) / amount);
};
