/**
 * The shopping assistant's fixed rules (not AI): what the AI read ("1 kg tomato", "a dozen eggs")
 * is matched to the location's real products here. Prices, stock and pack sizes come only from
 * the database (ai_store_candidates); the AI's words only choose what to search for.
 *
 * Also the rules that read a spoken order when no AI can answer (English and common Hindi and
 * Telugu number words in Latin letters), so the customer is never left with nothing.
 */
// The wake phrase rule lives with the assistant (shopping.ts, where the fine-tuning script reads it).
// shopping.ts imports this file too; both only call each other inside functions, so the cycle is safe.
import { stripWake } from "./shopping.ts";

/** Units the AI may give. pack: packets, bottles, boxes, bags, cases (one of whatever the shop sells). */
export const UNITS = ["kg", "g", "l", "ml", "piece", "dozen", "pack"] as const;
export type Unit = (typeof UNITS)[number];

/** The languages of the assistant (BCP 47 base codes), with their English names for prompts. */
export const LANGUAGES: Record<string, string> = {
  en: "English",
  te: "Telugu",
  hi: "Hindi",
  ta: "Tamil",
  kn: "Kannada",
  ml: "Malayalam",
  mr: "Marathi",
  bn: "Bengali",
  gu: "Gujarati",
  pa: "Punjabi",
  or: "Odia",
  ur: "Urdu",
};
export const languageOf = (code: unknown): string => (typeof code === "string" && code.slice(0, 2).toLowerCase() in LANGUAGES ? code.slice(0, 2).toLowerCase() : "en");

/** One item as the AI (or the fallback rules) read it. */
export type ParsedItem = { as_said: string; quantity: number | null; unit: Unit | null; search_terms: string[] };

/** A product at the location, from ai_store_candidates. */
export type StoreCandidate = {
  product_id: string;
  slug: string;
  name: string;
  brand: string | null;
  unit: string;
  price: number;
  mrp: number;
  available: boolean;
  image: string | null;
  is_veg: boolean | null;
  /** The pack size as an amount in base units (1 kg -> 1000 g), when the label says it. */
  amount: number | null;
  base: "g" | "ml" | "pc" | null;
  /** This customer bought it here before. */
  usual: boolean;
  /** Product questions: paise per 1 kg, 1 litre or 1 piece, when the pack size is known. */
  unit_price?: number | null;
};

export type OrderCandidate = Omit<StoreCandidate, "amount" | "base"> & {
  /** Packs of this product for the quantity asked (1 when no quantity was said). */
  packs: number;
  /** This pack size is what was asked for, or adds up to it. */
  size_match: boolean;
};

export type OrderLine = {
  as_said: string;
  quantity: number | null;
  unit: Unit | null;
  search_terms: string[];
  /** clear: one product fits; ask: several fit, ask which; missing: none at this location. */
  status: "clear" | "ask" | "missing";
  /** The product chosen by these rules when clear. */
  choice: string | null;
  /** Why it was chosen: "usual", "only", "size", "brand". */
  why: "usual" | "only" | "size" | "brand" | null;
  /** Up to 5, in stock first. */
  candidates: OrderCandidate[];
  /** Read by AI (labelled AI on screen). */
  ai: boolean;
};

const MAX_PACKS = 50;

/** How much was asked for, in base units ("half kg" -> 500 g, "a dozen" -> 12 pieces). */
export const wantedAmount = (quantity: number | null, unit: Unit | null): { amount: number; base: "g" | "ml" | "pc" } | null => {
  if (unit === null || unit === "pack") return null;
  const q = quantity !== null && quantity > 0 ? quantity : 1;
  switch (unit) {
    case "kg":
      return { amount: q * 1000, base: "g" };
    case "g":
      return { amount: q, base: "g" };
    case "l":
      return { amount: q * 1000, base: "ml" };
    case "ml":
      return { amount: q, base: "ml" };
    case "piece":
      return { amount: q, base: "pc" };
    case "dozen":
      return { amount: q * 12, base: "pc" };
  }
};

/** Packs of a product for the quantity asked, and whether its size fits exactly. */
export const packsFor = (item: Pick<ParsedItem, "quantity" | "unit">, c: Pick<StoreCandidate, "amount" | "base">): { packs: number; size_match: boolean } => {
  const wanted = wantedAmount(item.quantity, item.unit);
  const whole = (n: number) => Math.max(1, Math.min(MAX_PACKS, Math.round(n)));
  const q = item.quantity;
  if (!wanted && item.unit === null && q !== null && c.base === "pc" && c.amount && c.amount > 1 && q >= c.amount) {
    // "12 eggs" with eggs sold 6 to a pack: twelve eggs, not twelve packs.
    const packs = whole(q / c.amount);
    return { packs, size_match: packs * c.amount === q };
  }
  if (!wanted) {
    // "2 milk", "3 packets": that many packs. A fraction without a unit means one.
    return { packs: q !== null && q >= 1 ? whole(q) : 1, size_match: false };
  }
  if (!c.amount || c.base !== wanted.base) {
    // Sold by the piece or bunch with no weight on the label: "2 kg" cannot be counted; "3 pieces" can.
    return { packs: wanted.base === "pc" ? whole(wanted.amount) : 1, size_match: false };
  }
  const packs = whole(wanted.amount / c.amount);
  return { packs, size_match: Math.abs(packs * c.amount - wanted.amount) < 0.001 };
};

const singular = (w: string) => (w.length > 4 && w.endsWith("es") && !w.endsWith("ses") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
const words = (s: string) =>
  s.toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean).map(singular);

/**
 * A product is a variant of what was asked when every word of the term is in its name and the
 * name ends with the term's last word: "Baby Potato" and "Potato" for "potato", but not "Potato
 * Crisps"; "Tata Toor Dal" for "toor dal".
 */
export const isVariant = (term: string, name: string): boolean => {
  const t = words(term);
  const n = words(name);
  if (!t.length || !n.length) return false;
  return t.every((w) => n.includes(w)) && n[n.length - 1] === t[t.length - 1];
};

/**
 * Builds a line: the candidates with packs for the quantity, and whether one clearly fits.
 * Clear when exactly one in-stock variant fits after, in turn: the brand said, the size said,
 * the customer's usual, being the only one. Otherwise the assistant asks which.
 */
export const buildLine = (item: ParsedItem, found: StoreCandidate[], ai: boolean): OrderLine => {
  const candidates: OrderCandidate[] = found.slice(0, 5).map(({ amount, base, ...c }) => ({ ...c, ...packsFor(item, { amount, base }) }));
  const base = { as_said: item.as_said, quantity: item.quantity, unit: item.unit, search_terms: item.search_terms, candidates, ai };
  const inStock = candidates.filter((c) => c.available);
  if (!inStock.length) return { ...base, status: "missing", choice: null, why: null };

  const term = item.search_terms[0] ?? item.as_said;
  const variants = inStock.filter((c) => isVariant(term, c.name) || (c.brand !== null && isVariant(term, `${c.brand} ${c.name}`)));
  let pool = variants.length ? variants : inStock;
  let why: OrderLine["why"] = null;
  const narrow = (keep: (c: OrderCandidate) => boolean, reason: NonNullable<OrderLine["why"]>) => {
    const next = pool.filter(keep);
    if (next.length && next.length < pool.length) {
      pool = next;
      why = reason;
    }
  };
  // A brand the customer said (a search term naming a brand of one of the candidates).
  const said = words(item.search_terms.join(" ") + " " + item.as_said);
  narrow((c) => c.brand !== null && words(c.brand).every((w) => said.includes(w)), "brand");
  if (wantedAmount(item.quantity, item.unit)) narrow((c) => c.size_match, "size");
  narrow((c) => c.usual, "usual");
  if (pool.length === 1 && (variants.length > 0 || inStock.length === 1)) {
    return { ...base, status: "clear", choice: pool[0].product_id, why: why ?? "only" };
  }
  // Ask, offering the best fits first.
  const first = new Set(pool.map((c) => c.product_id));
  return { ...base, candidates: [...candidates.filter((c) => first.has(c.product_id)), ...candidates.filter((c) => !first.has(c.product_id))], status: "ask", choice: null, why: null };
};

/** Product ids from several searches, taking turns between them (variety first), without repeats. */
export const interleave = (groups: { candidates: { product_id: string }[] }[], limit: number): string[] => {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let round = 0; out.length < limit; round++) {
    let any = false;
    for (const g of groups) {
      const c = g.candidates[round];
      if (!c) continue;
      any = true;
      if (!seen.has(c.product_id)) {
        seen.add(c.product_id);
        out.push(c.product_id);
        if (out.length >= limit) break;
      }
    }
    if (!any) break;
  }
  return out;
};

// ---------------------------------------------------------------------------------------------
// Fallback: reading a spoken order with fixed rules (used only when no AI could answer)
// ---------------------------------------------------------------------------------------------

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, half: 0.5, quarter: 0.25,
  // Hindi and Telugu in Latin letters
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, aadha: 0.5, adha: 0.5, aadhi: 0.5, pav: 0.25, paav: 0.25,
  oka: 1, okati: 1, rendu: 2, moodu: 3, mudu: 3, naalugu: 4, aidu: 5, ara: 0.5, arakilo: 0.5,
};
const UNIT_WORDS: Record<string, Unit> = {
  kg: "kg", kgs: "kg", kilo: "kg", kilos: "kg", kilogram: "kg", kilograms: "kg", kilogramme: "kg",
  g: "g", gm: "g", gms: "g", gram: "g", grams: "g",
  l: "l", ltr: "l", litre: "l", litres: "l", liter: "l", liters: "l",
  ml: "ml",
  piece: "piece", pieces: "piece", pc: "piece", pcs: "piece",
  dozen: "dozen", dozens: "dozen", darjan: "dozen",
  packet: "pack", packets: "pack", pack: "pack", packs: "pack", pkt: "pack", bottle: "pack", bottles: "pack", box: "pack", boxes: "pack",
  bag: "pack", bags: "pack", case: "pack", cases: "pack", carton: "pack", cartons: "pack", tin: "pack", tins: "pack",
};
const FILLER = /\b(please|pls|add|put|get|give|send|order|buy|i want|i need|we need|me|also|some|of|to|my|the|cart|basket|chahiye|chaiye|dalo|daalo|kavali|kaavali|ivvandi|in)\b/g;

/**
 * "add 1 tomato and half kg onions, 2 packets milk" -> items, without AI. A leading wake phrase goes
 * by the assistant's own rule (stripWake): "Meera" or "Myra" alone is a name and a brand ("Meera
 * shampoo"), so only after a greeting.
 */
export const parseSpoken = (text: string): ParsedItem[] => {
  const parts = stripWake(text)
    .toLowerCase()
    .split(/,|;|\n|\band\b|\baur\b|\bmariyu\b|\binka\b|\bplus\b|\bthen\b/)
    .map((p) => p.trim())
    .filter(Boolean);
  const items: ParsedItem[] = [];
  for (const part of parts) {
    let quantity: number | null = null;
    let unit: Unit | null = null;
    const rest: string[] = [];
    // "half a kg", "1.5 kg", "2kg", "a dozen"
    const tokens = part.replace(/(\d)([a-z])/g, "$1 $2").split(/\s+/).filter(Boolean);
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if ((t === "a" || t === "an") && quantity !== null) continue; // "half a kg"
      const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : NUMBER_WORDS[t];
      if (n !== undefined && quantity === null && !(t === "a" && !(tokens[i + 1] in UNIT_WORDS) && !(tokens[i + 1] in NUMBER_WORDS))) {
        quantity = n;
        continue;
      }
      if (n !== undefined && quantity !== null && (t === "half" || t === "quarter") && quantity >= 1) {
        quantity += n; // "one and a half" never reaches here (split on "and"); "1 half kg" does
        continue;
      }
      if (t in UNIT_WORDS && unit === null) {
        unit = UNIT_WORDS[t];
        if (quantity === null) quantity = 1;
        continue;
      }
      rest.push(t);
    }
    const item = rest.join(" ").replace(FILLER, " ").replace(/\s+/g, " ").trim();
    if (item.length < 2) continue;
    items.push({ as_said: part, quantity, unit, search_terms: [item] });
  }
  return items.slice(0, 25);
};

/** Cleans what the AI returned: known units only, sensible quantities, at most 25 items. */
export const cleanItems = (items: ParsedItem[]): ParsedItem[] =>
  items
    .map((i) => ({
      as_said: String(i.as_said ?? "").slice(0, 120),
      quantity: typeof i.quantity === "number" && i.quantity > 0 && i.quantity <= 1000 ? i.quantity : null,
      unit: UNITS.includes(i.unit as Unit) ? (i.unit as Unit) : null,
      search_terms: (i.search_terms ?? []).map((t) => String(t).trim().slice(0, 60)).filter(Boolean).slice(0, 3),
    }))
    .filter((i) => i.search_terms.length > 0 || i.as_said.trim())
    .map((i) => (i.search_terms.length ? i : { ...i, search_terms: [i.as_said] }))
    .slice(0, 25);

/** A unit as a shopping list writes it ("kgs", "packets", "కేజీ", "किलो") as one the assistant knows. */
export const toUnit = (unit: string | null): Unit | null => {
  if (!unit) return null;
  const u = unit.trim().toLowerCase().replace(/\.$/, "");
  if (u in UNIT_WORDS) return UNIT_WORDS[u];
  if (/^(కేజీ|కిలో|किलो|किलोग्राम|கிலோ|ಕೆಜಿ|ಕಿಲೋ|കിലോ|কেজি|કિલો|ਕਿਲੋ|କିଲୋ|کلو)$/.test(u)) return "kg";
  if (/^(గ్రాములు|ग्राम|கிராம்|ಗ್ರಾಂ|ഗ്രാം|গ্রাম|ગ્રામ|ਗ੍ਰਾਮ|ଗ୍ରାମ|گرام)$/.test(u)) return "g";
  if (/^(లీటర్|लीटर|லிட்டர்|ಲೀಟರ್|ലിറ്റർ|লিটার|લિટર|ਲੀਟਰ|ଲିଟର|لیٹر)$/.test(u)) return "l";
  if (/^(డజను|दर्जन|டஜன்|ಡಜನ್|ഡസൻ|ডজন|ડઝન|ਦਰਜਨ|ଡଜନ|درجن)$/.test(u)) return "dozen";
  return "pack";
};
