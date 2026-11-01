/**
 * How people say grocery items and amounts, shared by the feature generators: the lexicon (checked
 * against the catalogue and merged with migration 0041's customer words), the language groups,
 * item phrases with quantities ("half kg onions", "rendu packets paalu", "दो किलो चावल") and their
 * answers in the assistant's item shape.
 */
import { FRACTIONS, GRAM_WORDS, LEXICON, NUMBERS, OTHER_SCRIPTS, UNIT_WORDS } from "../lexicon.mjs";
import { BRANDS, fail, inCatalogue, SEARCH_WORDS, stem, words } from "./production.mjs";

export { LEXICON, NUMBERS, stem, words };

// ---------------------------------------------------------------------------------------------
// The lexicon, checked against the catalogue, with the customer words of migration 0041
// ---------------------------------------------------------------------------------------------

const problems = [];
for (const it of LEXICON) {
  if (!inCatalogue(it.en)) problems.push(`"${it.en}" is not a word of any catalogue product name or tag`);
  for (const b of [...it.brands, ...it.brandItem]) if (!BRANDS.has(b)) problems.push(`brand "${b}" (${it.en}) is not in the catalogue`);
}
if (problems.length) fail(`lexicon.mjs does not match the catalogue:\n  ${problems.join("\n  ")}`);

const MEANS_ALIAS = { eggs: "eggs", egg: "eggs", chilli: "green chilli", oil: "oil", tea: "tea", soap: "soap", "mustard oil": "mustard oil" };
export const byEn = new Map(LEXICON.map((it) => [it.en, it]));
const unknownWords = new Set();
for (const w of SEARCH_WORDS) {
  const it = byEn.get(MEANS_ALIAS[w.means] ?? w.means);
  if (!it) {
    unknownWords.add(`${w.term} (${w.means})`);
    continue;
  }
  const isScript = /[^\x00-\x7F]/.test(w.term);
  const key = w.lang === "hi" ? (isScript ? "hiD" : "hi") : w.lang === "te" ? (isScript ? "teT" : "te") : "say";
  const forms = it[key].flatMap((f) => f.split("|"));
  if (!forms.includes(w.term)) it[key].push(w.term);
}
if (unknownWords.size) fail(`0041 search words with no lexicon item (add them to lexicon.mjs): ${[...unknownWords].join(", ")}`);
for (const [en, scripts] of Object.entries(OTHER_SCRIPTS)) {
  const it = byEn.get(en);
  if (!it) fail(`OTHER_SCRIPTS names "${en}", which is not a lexicon item`);
  Object.assign(it, { ta: scripts.ta ?? [], kn: scripts.kn ?? [] });
}
for (const it of LEXICON) {
  it.ta ??= [];
  it.kn ??= [];
}

// ---------------------------------------------------------------------------------------------
// Language groups: how the customer speaks (script key) and which app language they chose
// ---------------------------------------------------------------------------------------------

export const GROUPS = {
  en: { script: "en", label: "English", langs: [["en", 80], ["hi", 10], ["te", 10]] },
  hi_latn: { script: "hi", label: "Hindi-English (Latin letters)", langs: [["hi", 70], ["en", 30]] },
  te_latn: { script: "te", label: "Telugu-English (Latin letters)", langs: [["te", 70], ["en", 30]] },
  hi_deva: { script: "hiD", label: "Hindi (Devanagari)", langs: [["hi", 100]] },
  te_telu: { script: "teT", label: "Telugu (Telugu script)", langs: [["te", 100]] },
  ta_taml: { script: "ta", label: "Tamil (Tamil script)", langs: [["ta", 100]] },
  kn_knda: { script: "kn", label: "Kannada (Kannada script)", langs: [["kn", 100]] },
};
export const LATIN = new Set(["en", "hi", "te"]);
export const SCRIPT_GROUP = Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [g.script, k]));

/** The group of an eval.ts case: its language and the script it is written in. */
export const evalGroup = (lang, text) => {
  const script = /[ఀ-౿]/.test(text) ? "telu" : /[ऀ-ॿ]/.test(text) ? "deva" : /^[\x00-\x7F₹]*$/.test(text) ? "latn" : "other";
  if (lang === "en") return "en";
  if ((lang === "hi" || lang === "te") && ["latn", "deva", "telu"].includes(script)) return `${lang}_${script}`;
  return lang;
};

/** Lowercase text without punctuation: two requests that differ only in that are the same request. */
export const normal = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const form = (f, plural) => {
  const [sg, pl] = f.split("|");
  return plural && pl ? pl : sg;
};

/** Lowercase, sentence case or as typed (Latin letters only). */
export const caseStyle = (r, s) => (LATIN.has(s) ? r.weighted([["lower", 45], ["sentence", 40], ["asis", 15]]) : "asis");
export const applyCase = (text, style, first) => (style === "lower" ? text.toLowerCase() : style === "sentence" && first ? cap(text) : text);

/** Words with small speech-to-text mistakes (as said is kept as heard; the search word is right). */
export const MISHEARD = {
  tomatoes: ["tomatos", "tamatoes"], tomato: ["tamato"], onions: ["onyons", "unions"], onion: ["onyon"], potatoes: ["potatos", "potatoe"], sugar: ["shugar"],
  "wheat flour": ["wheat flower"], coriander: ["corriander", "coriender"], cumin: ["cummin"], "lady finger": ["lady fingure"], cauliflower: ["colliflower", "cauli flower"],
  capsicum: ["capsicam"], cucumber: ["cucumbar"], biscuits: ["biscuts"], vermicelli: ["vermicilli"], cashews: ["cashoos"], bananas: ["bananna"], eggs: ["egs"],
  tamatar: ["tamaatar", "tamater"], pyaz: ["piyaz", "pyaj"], doodh: ["dhoodh"], cheeni: ["chinni"], dahi: ["dahee"], aloo: ["allu"], chawal: ["chaawal"],
  ullipayalu: ["ullipaylu", "ulli payalu"], biyyam: ["biyam"], paalu: ["paal"], "kandi pappu": ["kandipappu", "kandhi pappu"], chakkera: ["chakera"], tomatolu: ["tamotolu"],
};

export const WAKE_LEAD = { en: ["Hey RATION, ", "hey ration ", "Hi Ration, ", "OK Ration, ", "hello ration "], hi: ["Hey RATION, ", "hey ration "], te: ["Hey RATION, ", "hey ration "], hiD: ["हे राशन, "], teT: ["హే రేషన్, "] };
export const WAKE_MID = { en: ["um hey ration ", "so hey ration, "], hi: ["arre hey ration ", "haan hey ration "], te: ["ammo hey ration ", "andi hey ration "], hiD: ["अरे हे राशन "], teT: ["అండి హే రేషన్ "] };

// ---------------------------------------------------------------------------------------------
// Quantities
// ---------------------------------------------------------------------------------------------

const KIND_FORMS = (it) =>
  ({
    veg: [["kg", 40], ["g", 18], ["count", it.noCount ? 0 : 22], ["none", 20]],
    leafy: [["none", 55], ["g", 30], ["count", 15]],
    fruit_count: [["count", 40], ["dozen", it.dozen ? 20 : 0], ["kg", it.kg ? 25 : 0], ["piece", 5], ["none", 15]],
    fruit_weight: [["kg", 50], ["g", 20], ["none", 30]],
    grain: [["kg", 55], ["g", 10], ["pack", 20], ["none", 15]],
    oil: [["l", 40], ["pack", 30], ["ml", 10], ["none", 20]],
    ghee: [["l", 15], ["ml", 20], ["kg", 15], ["g", 15], ["pack", 15], ["none", 20]],
    milk: [["pack", 40], ["l", 25], ["ml", 12], ["count", 13], ["none", 10]],
    dairy: [["g", 40], ["kg", it.en === "curd" ? 10 : 0], ["pack", 30], ["count", 8], ["none", 12]],
    cheese: [["pack", 60], ["g", 20], ["none", 20]],
    egg: [["count", 35], ["dozen", 35], ["pack", 12], ["none", 18]],
    packaged: [["pack", 50], ["count", 30], ["none", 20]],
    spice: [["g", 45], ["pack", 30], ["none", 25]],
    nuts: [["g", 55], ["kg", 15], ["pack", 15], ["none", 15]],
    meat: [["kg", 55], ["g", 25], ["none", 20]],
    detergent: [["kg", 35], ["pack", 45], ["none", 20]],
  })[it.kind];

const AMOUNTS = (it, f) => {
  switch (f) {
    case "kg":
      return it.kind === "meat" || it.kind === "dairy" || it.kind === "ghee" || it.kind === "nuts"
        ? [[1, 40], [0.5, 40], [1.5, 10], [2, 10]]
        : [[1, 30], [2, 14], [0.5, 24], [1.5, 7], [0.25, 6], [3, 4], [5, it.kind === "grain" || it.kind === "detergent" ? 8 : 2], [2.5, 3], [10, it.kind === "grain" ? 3 : 0]];
    case "g":
      return it.kind === "spice" ? [[100, 35], [200, 25], [50, 15], [250, 10], [500, 15]] : it.kind === "dairy" ? [[200, 35], [400, 15], [500, 25], [100, 10], [250, 15]] : [[250, 30], [500, 30], [100, 18], [200, 18], [750, it.kind === "meat" ? 6 : 0]];
    case "l":
      return [[1, 50], [2, 20], [0.5, 20], [5, it.kind === "oil" ? 10 : 0]];
    case "ml":
      return [[500, 60], [200, 25], [250, 15]];
    case "pack":
      return [[1, 40], [2, 35], [3, 13], [4, 6], [5, 6]];
    case "dozen":
      return [[1, 65], [2, 30], [3, 5]];
    case "piece":
      return [[2, 30], [3, 25], [4, 25], [6, 20]];
    case "count":
      return it.kind === "egg" ? [[6, 25], [12, 25], [10, 15], [4, 10], [2, 10], [30, 5], [3, 5], [1, 5]] : [[1, 25], [2, 30], [3, 15], [4, 10], [5, 6], [6, 8], [10, 3], [12, 3]];
    default:
      return [[null, 1]];
  }
};
const UNIT_OF = { kg: "kg", g: "g", l: "l", ml: "ml", pack: "pack", dozen: "dozen", piece: "piece", count: null, none: null };

/** A number as said: digits or words, fractions with kg and litres. */
export const sayNumber = (r, q, s, { before } = {}) => {
  if (!Number.isInteger(q)) {
    const fr = FRACTIONS[s]?.[q];
    if (fr && !(s === "en" && r.chance(0.15))) return r.pick(fr);
    return String(q);
  }
  const digitsP = s === "en" ? 0.5 : LATIN.has(s) ? 0.35 : 0.4;
  const w = NUMBERS[s]?.[q];
  if (!w || r.chance(digitsP)) return String(q);
  let word = r.pick(w);
  if (word === "a" && before && /^[aeiou]/i.test(before)) word = "an";
  return word;
};

// ---------------------------------------------------------------------------------------------
// One item as said, and its answer
// ---------------------------------------------------------------------------------------------

export const scriptHas = (it, s) => (s === "en" || s === "hi" || s === "te" ? true : (it[s] ?? []).length > 0);
// Indian words that Indian English uses too (they are in `say`), but are not English: they go in the search words.
const INDIAN_IN_SAY = new Set(["dhania", "pudina", "palak", "bhindi", "lauki", "karela", "matar", "gobi", "gud", "haldi", "jeera", "rai", "imli", "badam", "kaju", "kishmish", "khajoor", "semiya", "avakaya", "chole", "chaas", "dahi", "suji", "rava", "arhar dal", "dhania powder"]);
export const isEnglishForm = (it, w) => {
  const st = stem(w);
  if (INDIAN_IN_SAY.has(w.toLowerCase())) return false;
  return st === stem(it.en) || it.say.some((f) => f.split("|").some((x) => stem(x) === st)) || it.brandItem.includes(w);
};

/** The item word in this script: their own word most of the time, an English word sometimes (code-mixing). */
export const itemWord = (r, it, s, plural, { misheard = true } = {}) => {
  const own = s === "en" ? it.say : it[s];
  const useOwn = s === "en" || !LATIN.has(s) || (own.length > 0 && r.chance(0.72));
  const base = form(r.pick(useOwn && own.length ? own : it.say), plural);
  const w = misheard && MISHEARD[base] && r.chance(0.06) ? r.pick(MISHEARD[base]) : base;
  return { w, english: isEnglishForm(it, base) };
};

const unitWord = (r, s, key, q) => {
  const table = UNIT_WORDS[s]?.[key] ?? UNIT_WORDS.en[key];
  return r.pick(table[q !== null && q > 1 ? 1 : 0]);
};

/** The search words of an item: the English catalogue word, a brand if said, the word as said if not English. */
export const termsFor = (it, picked, brand = null) => {
  const terms = [it.en];
  if (brand) terms.push(brand);
  if (!picked.english && picked.w.toLowerCase() !== it.en) terms.push(picked.w);
  return terms.slice(0, 3);
};

const SOME = { en: ["some"], hi: ["thoda", "thodi"], hiD: ["थोड़ा"], te: ["konchem"], teT: ["కొంచెం"] };

/**
 * One item phrase with an amount (or none). Returns { said, answer } where answer is the assistant's
 * item shape { as_said, quantity, unit, search_terms }.
 * opts.wholesale: a shop owner's amounts (cases, bags); opts.itemFirst: "rice 2 kg" order;
 * opts.form: force a form ("none" for a bare item).
 */
export const makeItem = (r, it, s, opts = {}) => {
  const { wholesale = false, itemFirst = null } = opts;
  let f = opts.form ?? r.weighted(KIND_FORMS(it));
  let q = f === "none" ? null : r.weighted(AMOUNTS(it, f));
  let packWord = it.pack;
  if (wholesale) {
    f = r.weighted([["pack", 70], ["kg", it.kind === "grain" ? 20 : 0], ["l", it.kind === "oil" ? 10 : 0]]);
    q = f === "pack" ? r.weighted([[2, 15], [3, 15], [4, 10], [5, 20], [10, 20], [20, 10], [6, 10]]) : f === "kg" ? r.weighted([[10, 25], [25, 40], [50, 35]]) : r.weighted([[5, 50], [15, 50]]);
    packWord = r.weighted([["case", s === "hiD" || s === "teT" ? 0 : 35], ["carton", s === "hiD" || s === "teT" ? 0 : 20], ["bag", it.kind === "grain" ? 40 : 5], ["box", 20]]);
  }
  const unit = UNIT_OF[f];
  const plural = q !== null && q > 1;
  const brandLatin = LATIN.has(s);
  const brandItem = brandLatin && it.brandItem.length && r.chance(0.3) ? r.pick(it.brandItem) : null;
  const brand = brandItem ? brandItem : brandLatin && it.brands.length && r.chance(0.18) ? r.pick(it.brands) : null;
  const pluralWord = plural || f === "dozen" || ((f === "kg" || f === "g" || f === "none") && r.chance(0.5));
  const picked = brandItem ? { w: brandItem, english: true } : itemWord(r, it, s, pluralWord);
  // A brand that already names the item ("Tata Salt", "Lion Dates") is said on its own.
  const brandNamesItem = brand && !brandItem && words(it.en).every((w) => words(brand).includes(w));
  const word = brandNamesItem ? brand : brand && !brandItem ? `${brand} ${picked.w}` : picked.w;
  if (brandNamesItem) picked.english = true;

  let said;
  const N = (before) => sayNumber(r, q, s, { before });
  if (f === "none") {
    said = r.chance(opts.form === "none" ? 0 : 0.3) ? `${r.pick(SOME[s])} ${word}` : word;
  } else if (f === "count") {
    // Telugu often puts the number after the item ("kobbarikaya okati", "gudlu aaru").
    const after = itemFirst ?? (s === "te" || s === "teT" ? r.chance(0.35) : s === "en" ? false : r.chance(0.06));
    if (after) said = `${word} ${q === 1 && s === "te" ? "okati" : q === 1 && s === "teT" ? "ఒకటి" : N()}`;
    else said = `${N(word)} ${word}`;
  } else {
    const key = f === "pack" ? packWord : f;
    let qty;
    if (f === "g" && GRAM_WORDS[s]?.[q] && r.chance(0.4)) qty = r.pick(GRAM_WORDS[s][q]);
    else {
      const u = unitWord(r, s, key, q);
      const n = N(u);
      // "2kg", "500ml": digits stuck to the unit, as phones often write them.
      qty = s === "en" && /^\d+$/.test(n) && (u === "kg" || u === "ml" || u === "g") && r.chance(0.2) ? `${n}${u}` : `${n} ${u}`;
      if (s === "en" && n === "half a" && !/^(kilo|kg|litre|liter|dozen)$/.test(u)) qty = `half ${u}`;
    }
    const first = itemFirst ?? r.chance(s === "en" ? 0.12 : s === "hi" || s === "hiD" ? 0.22 : 0.45);
    if (first) said = `${word} ${qty}`;
    else if (s === "en" && r.chance(f === "pack" ? 0.45 : 0.25)) said = `${qty} of ${word}`;
    else if (s === "en" && f === "pack" && r.chance(0.25)) said = `${N(word)} ${word} ${unitWord(r, s, packWord, q)}`;
    else said = `${qty} ${word}`;
    if (!itemFirst && wholesale && f === "pack" && packWord === "bag" && it.kind === "grain" && s === "en" && r.chance(0.3)) said = `${N()} bags of ${r.pick([25, 26, 10, 50])} kg ${word}`;
  }
  return { said, it, answer: { as_said: said, quantity: q, unit, search_terms: termsFor(it, picked, brand) } };
};

/** A bare item ("paneer", "Amul butter"): as said, no amount. */
export const bareItem = (r, it, s, { brandP = 0.15, plural = null } = {}) => {
  const brand = LATIN.has(s) && it.brands.length && r.chance(brandP) ? r.pick(it.brands) : null;
  const picked = itemWord(r, it, s, plural ?? r.chance(0.5), { misheard: false });
  const brandNamesItem = brand && words(it.en).every((w) => words(brand).includes(w));
  const word = brandNamesItem ? brand : brand ? `${brand} ${picked.w}` : picked.w;
  if (brandNamesItem) picked.english = true;
  return { said: word, it, answer: { as_said: word, quantity: null, unit: null, search_terms: termsFor(it, picked, brand) } };
};

// Items whose words would make scoring ambiguous in one request ("rice" and "basmati rice").
export const expectTerms = (it) => [...new Set([stem(it.en), ...it.alt.map((a) => a.toLowerCase())])];
const clash = (a, b) => {
  const ta = expectTerms(a);
  const tb = expectTerms(b);
  return ta.some((t) => b.en.includes(t) || tb.some((u) => u.includes(t) || t.includes(u))) || tb.some((t) => a.en.includes(t));
};

/** n different items that can be said in this script and do not clash with each other. */
export const pickItems = (r, n, s, pool = LEXICON, avoid = []) => {
  const chosen = [];
  let guard = 0;
  while (chosen.length < n && guard++ < 300) {
    const it = r.weighted(pool.map((x) => [x, x.w]));
    if (!scriptHas(it, s) || [...avoid, ...chosen].some((c) => c === it || clash(c, it))) continue;
    chosen.push(it);
  }
  return chosen;
};

/** A number word in a language (for "for 4 people", "5 stars"): digits or the word. */
export const numberWord = (r, n, s, digitsP = 0.5) => {
  const w = NUMBERS[s]?.[n];
  return !w || r.chance(digitsP) ? String(n) : r.pick(w.filter((x) => x !== "a"));
};
