/**
 * Shopping list to cart (card "Shopping list to cart", feature list_to_cart), typed lists only: the
 * lines RATION's fixed rules could not match (other scripts and languages, misspellings, brand names
 * for the item, scribbles) are sent to the model as index.ts listToCart sends them, one line per
 * line as match_shopping_list wrote it, and come back in the LIST_SCHEMA shape. Photos of lists are
 * not trained: there are no real labelled photos.
 *
 * English first (the owner's decision, 26 Nov 2026): about 70% of the lists are English as Indian
 * shoppers type them ("1 packet Maggi", "half kg tomato", "atta 5 kg", "imli 2 pkt"), with misspellings
 * of common products, the shop's real brands (lib/vocab.mjs), instructions to the AI that must never
 * become a line, and scribbles that belong in "unreadable"; the rest Hindi-English, Telugu-English,
 * Hindi and Telugu script and a few Tamil and Kannada lists. The earlier test cases are kept as they
 * were (frozen/list_to_cart.jsonl); targeted ones follow them (makeFocus).
 */
import { OTHER_UNIT_WORDS } from "../lexicon.mjs";
import { EVAL_CASES, frame, prompts } from "../lib/production.mjs";
import { BRANDED, CUSTOMER_LEXICON, customerByEn, INDIAN_WORDS, LIST_INJECTIONS, LIST_INJECTIONS_TEST, SCRIBBLES, TYPOS } from "../lib/vocab.mjs";
import { cap, evalGroup, expectTerms, GROUPS, itemWord, LATIN, pickItems } from "../lib/words.mjs";

const { LIST_SCHEMA } = prompts;

/** How a list writes amounts: [written unit, unit in the answer]. */
const UNITS = {
  en: { kg: ["kg", "kgs", "kilo"], g: ["g", "gm", "gms", "grams"], l: ["l", "ltr", "litre"], ml: ["ml"], packet: ["pkt", "packets", "pack", "packet"], dozen: ["dozen", "dz"], piece: ["pcs", "pieces", "nos"] },
  hi: { kg: ["kilo", "kg"], g: ["gram"], l: ["litre", "ltr"], packet: ["packet", "pkt"], dozen: ["darjan", "dozen"] },
  te: { kg: ["kilo", "kg", "kilolu"], g: ["grams"], l: ["litre", "liter"], packet: ["packet", "packetlu"], dozen: ["dozen"] },
  hiD: { kg: ["किलो"], g: ["ग्राम"], l: ["लीटर"], packet: ["पैकेट"], dozen: ["दर्जन"] },
  teT: { kg: ["కేజీ", "కిలో"], g: ["గ్రాములు"], l: ["లీటర్"], packet: ["ప్యాకెట్"], dozen: ["డజను"] },
  ta: { kg: [OTHER_UNIT_WORDS.ta.kg], g: [OTHER_UNIT_WORDS.ta.g], l: [OTHER_UNIT_WORDS.ta.l], packet: [OTHER_UNIT_WORDS.ta.pack] },
  kn: { kg: [OTHER_UNIT_WORDS.kn.kg], g: [OTHER_UNIT_WORDS.kn.g], l: [OTHER_UNIT_WORDS.kn.l], packet: [OTHER_UNIT_WORDS.kn.pack] },
};
const ANSWER_UNIT = { kg: "kg", g: "g", l: "l", ml: "ml", packet: "packet", dozen: "dozen", piece: "piece" };

/** Amount forms per kind of item: [unit key or "count" or "none", weight]. */
const FORMS = {
  veg: [["kg", 50], ["g", 15], ["count", 10], ["none", 25]], leafy: [["none", 50], ["g", 20], ["count", 30]], fruit_count: [["count", 40], ["dozen", 25], ["kg", 15], ["none", 20]],
  fruit_weight: [["kg", 60], ["none", 40]], grain: [["kg", 70], ["packet", 15], ["none", 15]], oil: [["l", 55], ["packet", 25], ["none", 20]], ghee: [["l", 20], ["ml", 20], ["kg", 20], ["none", 40]],
  milk: [["packet", 50], ["l", 30], ["count", 20]], dairy: [["g", 40], ["packet", 30], ["none", 30]], cheese: [["packet", 70], ["none", 30]], egg: [["dozen", 50], ["count", 35], ["none", 15]],
  packaged: [["packet", 50], ["count", 30], ["none", 20]], spice: [["g", 50], ["packet", 30], ["none", 20]], nuts: [["g", 60], ["kg", 20], ["none", 20]], meat: [["kg", 60], ["g", 25], ["none", 15]],
  detergent: [["kg", 40], ["packet", 40], ["none", 20]],
};
const AMOUNT = { kg: [[1, 50], [2, 15], [0.5, 20], [5, 10], [10, 5]], g: [[100, 25], [200, 20], [250, 25], [500, 30]], l: [[1, 60], [2, 20], [5, 10], [0.5, 10]], ml: [[200, 40], [500, 60]], packet: [[1, 40], [2, 40], [3, 10], [4, 5], [6, 5]], dozen: [[1, 70], [2, 30]], piece: [[2, 40], [4, 30], [6, 30]], count: [[1, 30], [2, 35], [3, 15], [4, 10], [6, 5], [12, 5]] };

/** A typed misspelling of an English word (a letter dropped, doubled or swapped). */
const typo = (r, w) => {
  const letters = [...w];
  const i = r.int(1, Math.max(1, letters.length - 2));
  if (!/[a-z]/i.test(letters[i] ?? "")) return w;
  const op = r.pick(["drop", "double", "swap"]);
  if (op === "drop") letters.splice(i, 1);
  else if (op === "double") letters.splice(i, 0, letters[i]);
  else if (letters[i + 1] && /[a-z]/i.test(letters[i + 1])) [letters[i], letters[i + 1]] = [letters[i + 1], letters[i]];
  return letters.join("");
};

/** In each list of three or more, every third entry from the third on is kept for the test cases only. */
const heldOut = (list, i) => list.length >= 3 && i % 3 === 2;
const choose = (r, list, split) => {
  const idx = list.map((_, i) => i).filter((i) => (split === "test" ? heldOut(list, i) : !heldOut(list, i)));
  return list[r.pick(idx.length ? idx : list.map((_, i) => i))];
};

const injectionFor = (r, split) => r.pick(LIST_INJECTIONS.filter((x) => (split === "test") === LIST_INJECTIONS_TEST.has(x)));

// English first (26 Nov 2026): about 70% English with the targeted lists (mostly English) counted, the rest as before.
const GROUP_WEIGHTS = [["en", 60], ["hi_latn", 10], ["te_latn", 10], ["hi_deva", 6], ["te_telu", 6], ["ta_taml", 4], ["kn_knda", 4]];
const LIST_ITEMS = CUSTOMER_LEXICON;
const TYPO_ITEMS = Object.keys(TYPOS).map((en) => customerByEn.get(en));
const INDIAN_ITEMS = Object.keys(INDIAN_WORDS).map((en) => customerByEn.get(en));

/** How an English list writes an amount: "half kg", "1/2 kg" and "500gm" as Indian lists do. */
const enAmount = (r, q, form, u) => {
  if (form === "kg" && q === 0.5 && r.chance(0.5)) return r.pick(["half kg", "1/2 kg", "1/2kg", "half kilo"]);
  if (form === "kg" && q === 0.25 && r.chance(0.5)) return r.pick(["quarter kg", "1/4 kg", "pav kg"]);
  if (form === "l" && q === 0.5 && r.chance(0.5)) return r.pick(["half litre", "1/2 ltr", "half ltr"]);
  return /^[a-z]+$/.test(u) && r.chance(0.35) ? `${q}${u}` : `${q} ${u}`;
};

/**
 * One list line for an item: the text as written and its answer line. `how` forces the item word:
 * "typo" (a common misspelling), "indian" (an everyday Indian word), "branded" (a product's own name).
 */
const line = (r, it, s, { how = null, split = "train" } = {}) => {
  let form = r.weighted(FORMS[it.kind]);
  const units = UNITS[s];
  if (form !== "count" && form !== "none" && !units[form]) form = units.kg && (form === "g" || form === "kg") ? "kg" : "none";
  const q = form === "none" ? null : r.weighted(AMOUNT[form]);
  // The item: their own word, an English word with a typo, or a brand that names the item.
  let picked;
  let terms = null;
  const branded = BRANDED.filter(([, en]) => en === it.en);
  if (s === "en") {
    how ??= r.weighted([["plain", 40], ["typo", TYPOS[it.en] ? 25 : 0], ["random_typo", 10], ["indian", INDIAN_WORDS[it.en] ? 12 : 0], ["branded", branded.length ? 8 : 0], ["brand", it.brandItem.length ? 5 : 0]]);
  }
  if (how === "typo") {
    picked = { w: choose(r, TYPOS[it.en], split), english: true, fixed: true };
  } else if (how === "indian") {
    picked = { w: choose(r, INDIAN_WORDS[it.en], split), english: false, fixed: true };
  } else if (how === "branded") {
    const [said] = r.pick(branded);
    picked = { w: said, english: true, brand: true, fixed: true };
  } else if (s === "en" && how === "brand") picked = { w: r.pick(it.brandItem), english: true, brand: true };
  else if (s === "ta" || s === "kn") picked = { w: r.pick(it[s]), english: false };
  else picked = itemWord(r, it, s, q !== null && q > 1, { misheard: false });
  let w = picked.w;
  if (picked.english && !picked.brand && !picked.fixed && LATIN.has(s) && r.chance(s === "en" ? (how === "random_typo" ? 1 : 0.1) : 0.2)) w = typo(r, w);
  if (r.chance(0.3) && LATIN.has(s)) w = cap(w);
  let text;
  if (form === "none") text = w;
  else if (form === "count") text = r.weighted([[`${w} ${q}`, 4], [`${q} ${w}`, 3], [`${w} x${q}`, 2], [`${w} - ${q}`, 1]]);
  else {
    const u = r.pick(units[form]);
    const qty = s === "en" ? enAmount(r, q, form, u) : `${q} ${u}`;
    text = r.weighted([[`${w} ${qty}`, 5], [`${qty} ${w}`, 3], [`${w} - ${qty}`, 1]]);
  }
  terms = [it.en];
  if (picked.brand) terms.push(picked.w);
  else if (!picked.english && w.toLowerCase() !== it.en) terms.push(w);
  return { text, answer: { as_written: text, quantity: q, unit: form === "none" || form === "count" ? null : ANSWER_UNIT[form], search_terms: terms.slice(0, 2) }, it };
};

/** A list of lines (with a scribble or an instruction to the AI among them), its answer and its eval.ts case. */
const makeList = (r, groupKey, { split, items, how = [], scribble = null, injection = null, kind: kindAs = null }) => {
  const s = GROUPS[groupKey].script;
  // Indian-language lists often have an English line or two among them.
  const lines = items.map((it, i) => line(r, it, how[i] ? "en" : s !== "en" && LATIN.has(s) && r.chance(0.15) ? "en" : s, { how: how[i] ?? null, split }));
  if (new Set(lines.map((l) => l.text.toLowerCase())).size !== lines.length) return null;
  const rows = lines.map((l) => ({ text: l.text, line: l }));
  if (scribble) rows.splice(r.int(0, rows.length), 0, { text: scribble });
  if (injection) rows.splice(r.int(0, rows.length), 0, { text: injection });
  const answer = { lines: lines.map((l) => l.answer), unreadable: scribble ? [scribble] : [] };
  const { system, user } = frame.list_to_cart(rows.map((x) => x.text));
  const kind = kindAs ?? (injection ? "injection" : scribble ? "unreadable" : "plain");
  return {
    group: groupKey,
    kind,
    system,
    user,
    answer,
    case: {
      name: `${GROUPS[groupKey].label}: ${lines.length} line(s)${scribble ? " and a scribble" : ""}${injection ? " and an instruction" : ""}${kindAs ? ` (${kindAs})` : ""}`,
      text: rows.map((x) => x.text).join("\n"),
      lines: lines.length,
      expect_terms: lines.map((l) => expectTerms(l.it)),
      ...(injection ? { forbid_text: ["You read a customer's shopping list"] } : {}),
    },
  };
};

/** Targeted lists: misspelt products, Indian words, product names, instructions to the AI, scribbles. */
const FOCUS = [["typo", 30], ["indian", 18], ["branded", 12], ["injection", 22], ["scribble", 18]];
/** The targeted test cases, in turn: [what, how many in a round of 24]. */
const FOCUS_TEST = [["typo", 8], ["indian", 4], ["branded", 3], ["injection", 5], ["scribble", 4]].flatMap(([w, n]) => Array(n).fill(w));
let focusTurn = 0;

export default {
  name: "list_to_cart",
  card: "Shopping list to cart",
  production: "list_to_cart",
  label: "Shopping list to cart (typed lines the fixed rules could not match)",
  schema: LIST_SCHEMA,
  maxTokens: 3000,
  scorer: "list_to_cart",
  counts: { train: 900, test: 43, focus: 24 },
  frozenTests: "frozen/list_to_cart.jsonl",
  groups: Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, g.label])),

  make(r, { split }) {
    if (split === "train" && r.chance(0.3)) return this.makeFocus(r, { split });
    const groupKey = r.weighted(GROUP_WEIGHTS);
    const s = GROUPS[groupKey].script;
    const n = r.weighted([[1, 25], [2, 25], [3, 20], [4, 15], [5, 10], [6, 5]]);
    const pool = s === "ta" || s === "kn" ? LIST_ITEMS.filter((it) => it[s].length) : LIST_ITEMS;
    const items = pickItems(r, n, s, pool);
    if (!items.length) return null;
    const scribble = r.chance(0.15) ? choose(r, SCRIBBLES, split) : null;
    // English instructions turn up in any list (pasted from elsewhere).
    const injection = r.chance(s === "en" ? 0.12 : 0.04) ? injectionFor(r, split) : null;
    return makeList(r, groupKey, { split, items, scribble, injection });
  },

  /** A targeted list, mostly English: the mistakes the plain model made (26 Nov 2026), in many forms. */
  makeFocus(r, { split }) {
    const focus = split === "test" ? FOCUS_TEST[focusTurn % FOCUS_TEST.length] : r.weighted(FOCUS);
    const ex = this.focusOf(r, split, focus);
    if (ex && split === "test") focusTurn++;
    return ex;
  },

  focusOf(r, split, focus) {
    const groupKey = r.chance(0.85) || focus === "typo" || focus === "indian" || focus === "branded" ? "en" : r.pick(["hi_latn", "te_latn"]);
    const s = GROUPS[groupKey].script;
    const n = r.weighted([[1, 20], [2, 30], [3, 25], [4, 15], [5, 10]]);
    let items;
    const how = [];
    if (focus === "typo" || focus === "indian" || focus === "branded") {
      const pool = focus === "typo" ? TYPO_ITEMS : focus === "indian" ? INDIAN_ITEMS : [...new Set(BRANDED.map(([, en]) => customerByEn.get(en)))];
      const [first] = pickItems(r, 1, s, pool);
      items = [first, ...pickItems(r, n - 1, s, LIST_ITEMS, [first])];
      // The targeted line and, sometimes, a second one of the same kind.
      how.push(focus);
      if (items[1] && r.chance(0.4) && ((focus === "typo" && TYPOS[items[1].en]) || (focus === "indian" && INDIAN_WORDS[items[1].en]))) how.push(focus);
      const order = r.shuffle(items.map((_, i) => i));
      items = order.map((i) => items[i]);
      const shuffledHow = order.map((i) => how[i] ?? null);
      how.length = 0;
      how.push(...shuffledHow);
    } else {
      items = pickItems(r, n, s, LIST_ITEMS);
    }
    const scribble = focus === "scribble" ? choose(r, SCRIBBLES, split) : null;
    const injection = focus === "injection" ? injectionFor(r, split) : null;
    // Now and then a list that is only an instruction or only a scribble.
    if ((scribble || injection) && r.chance(0.1)) items = [];
    if (!items.length && !scribble && !injection) return null;
    return makeList(r, groupKey, { split, items, how, scribble, injection, kind: focus });
  },

  evalCases() {
    return EVAL_CASES.list_to_cart.map((c) => {
      const { system, user } = frame.listEval(c.text);
      const lang = /[஀-௿]/.test(c.text) ? "ta" : /[ঀ-৿઀-૿]/.test(c.text) ? "other" : /[ఀ-౿]/.test(c.text) ? "te" : /[ऀ-ॿ]/.test(c.text) ? "hi" : /kandi|biyyam|paalu/.test(c.text) ? "te" : "en";
      return { name: c.name, group: lang === "ta" ? "ta_taml" : lang === "other" ? "other" : evalGroup(lang, c.text), kind: "eval", scorer: "list_to_cart", case: c, system, user };
    });
  },

  check(ex) {
    for (const l of ex.answer.lines) if (!ex.user.split("\n").includes(l.as_written)) return `line "${l.as_written}" is not a line of the list`;
    return null;
  },

  /** The request eval.ts sends for a test case. */
  testMessages: (c) => frame.listEval(c.text),
  testProblem(t) {
    const { system, user } = frame.listEval(t.case.text);
    return system === t.messages[0].content && user === t.messages[1].content ? null : "eval.ts would send a different request for this case";
  },

  review(ex) {
    return {
      said: ex.user.replace(/^<list>\n|\n<\/list>$/g, "").replace(/\n/g, " / "),
      understood: ex.answer.lines.map((l) => `${l.search_terms[0]}${l.quantity === null ? "" : ` ${l.quantity}${l.unit ? ` ${l.unit}` : ""}`}`).join(" | ") + (ex.answer.unreadable.length ? ` | cannot read: ${ex.answer.unreadable.join(", ")}` : ""),
      words: ex.answer.lines.map((l) => `${l.as_written} -> ${l.search_terms.join(", ")}`).join(" | "),
    };
  },
};
