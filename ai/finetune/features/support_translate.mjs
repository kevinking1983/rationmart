/**
 * Ticket translation (card "Ticket translation", feature support_translate): a customer's message in
 * Hindi or Telugu written in Latin letters (or English) translated into English for the agent, framed
 * as support.ts sends it (<text>…</text>, SUPPORT_TRANSLATE_SYSTEM), with the translation in
 * SUPPORT_TRANSLATE_SCHEMA. RATION's numbers and amounts are kept exactly. Only into English: an
 * agent's reply is not translated for the customer until the language upgrade (support.ts refuses it,
 * 25 Nov 2026), so it is not trained either.
 *
 * Only Latin letters: production sends texts in Indian scripts to Gemini or Claude, never to the local
 * model (support.ts), and eval.ts skips them for it. The phrases are parallel (the same sentence in
 * English, Hindi and Telugu), written for this kit; a native speaker checks them in
 * samples_for_review.csv.
 */
import { EVAL_CASES, frame, prompts, supportTs } from "../lib/production.mjs";
import { ITEMS } from "./support_reply_draft.mjs";

const { SUPPORT_TRANSLATE_SCHEMA } = prompts;

/** What customers write: [en, hi, te], {i} an item, {o} an order number, {n} a number; key: English words the translation must have. */
const FROM_CUSTOMER = [
  [["The {i} did not come in my order.", "Mere order mein {i} nahi aaya.", "Naa order lo {i} raaledu."], ["{i}"]],
  [["My order {o} has not come yet.", "Mera order {o} abhi tak nahi aaya.", "Naa order {o} inka raaledu."], ["order"]],
  [["Money was deducted but the order did not go through.", "Paise kat gaye par order nahi hua.", "Dabbulu cut ayyayi kani order kaaledu."], ["money", "deducted", "charged", "cut"]],
  [["The {i} packet was torn.", "{i} ka packet phata hua tha.", "{i} packet chirigipoyi undi."], ["{i}", "torn"]],
  [["The {i} was stale.", "{i} baasi tha.", "{i} paadaipoyindi."], ["{i}"]],
  [["When will I get my refund?", "Refund kab aayega?", "Naa refund eppudu vastundi?"], ["refund"]],
  [["The delivery came {n} minutes late.", "Delivery {n} minute late aayi.", "Delivery {n} nimishalu late ga vachindi."], ["late", "{n}"]],
  [["I was charged twice for order {o}.", "Order {o} ke liye do baar paise kate.", "Order {o} ki rendu saarlu dabbulu cut ayyayi."], ["twice", "two times"]],
  [["Please send the bill for this order.", "Is order ka bill bhej do.", "Ee order bill pampandi."], ["bill", "invoice"]],
  [["The delivery person was rude.", "Delivery wala badtameezi se baat kar raha tha.", "Delivery abbayi rude ga matladadu."], ["rude", "delivery"]],
  [["I ordered {n} {i} but got only one.", "Maine {n} {i} manga tha par ek hi mila.", "Nenu {n} {i} order chesanu kani okkate vachindi."], ["{i}", "{n}"]],
  [["The {i} expires tomorrow.", "{i} kal expire ho jayega.", "{i} repu expire avutundi."], ["{i}", "tomorrow"]],
  [["Please call me back.", "Mujhe wapas call karo please.", "Naaku malli call cheyyandi please."], ["call"]],
  [["Thank you, the refund came.", "Shukriya, refund aa gaya.", "Thanks, refund vachindi."], ["refund"]],
  // As ai_ticket_message gives them: the customer's name as its label, a phone number redacted.
  [["Hi, this is Customer. My order {o} is missing the {i}. Call me on [number].", "Namaste, main Customer hoon. Mere order {o} mein {i} nahi hai. Mujhe [number] par call karo.", "Namaskaram, nenu Customer. Naa order {o} lo {i} ledu. Naaku [number] ki call cheyyandi."], ["{i}"]],
];
const LANG_IDX = { en: 0, hi: 1, te: 2 };
const pad = (n, w) => String(n).padStart(w, "0");
const SPLIT = (s) => s.split("|")[0];

export default {
  name: "support_translate",
  card: "Ticket translation",
  production: "support_translate",
  prompt: "SUPPORT_TRANSLATE_SYSTEM",
  label: "Ticket translation into English (from Hindi and Telugu in Latin letters, and English)",
  schema: SUPPORT_TRANSLATE_SCHEMA,
  maxTokens: 2000,
  scorer: "support_translate",
  counts: { train: 500, test: 50 },
  groups: { en: "English", hi_latn: "Hindi-English (Latin letters)", te_latn: "Telugu-English (Latin letters)" },

  make(r, { split }) {
    const lang = r.weighted([["hi", 45], ["te", 45], ["en", 10]]);
    // Some sentences are kept for the test set only, so the test asks for ones the model never saw.
    const pool = FROM_CUSTOMER.filter((_, i) => (split === "test" ? true : i % 7 !== 3));
    const [texts, key] = r.pick(pool);
    const it = r.pick(ITEMS.filter((x) => x.hi.length && x.te.length));
    const order = r.chance(0.5) ? `RT1${pad(r.int(0, 99999), 5)}` : `RT26-01${pad(r.int(0, 99999), 5)}`;
    const ticket = `RTT26-${pad(r.int(1, 99999), 7)}`;
    const n = r.pick([2, 3, 4, 5, 6]) + (texts[0].includes("minutes late") ? r.pick([20, 30, 40]) : 0);
    const itemIn = { en: it.en, hi: SPLIT(r.pick(it.hi)), te: SPLIT(r.pick(it.te)) };
    const fill = (s, l) => s.split("{i}").join(itemIn[l]).split("{o}").join(order).split("{t}").join(ticket).split("{n}").join(String(n));
    const text = fill(texts[LANG_IDX[lang]], lang);
    const translation = fill(texts[LANG_IDX.en], "en");
    const answer = { translation, source_language: lang, notes: [] };
    const { system, user } = frame.support_translate(text);
    const keep = [...new Set([...(text.includes(order) ? [order] : []), ...(text.includes(ticket) ? [ticket] : []), ...(text.includes("RATION") ? ["RATION"] : []), ...(text.includes("[number]") ? ["[number]"] : [])])];
    const words = key.map((k) => fill(k, "en"));
    return {
      group: lang === "en" ? "en" : `${lang}_latn`,
      kind: "to_agent",
      lang,
      system,
      user,
      answer,
      case: {
        name: `message from ${lang}: ${text.slice(0, 40)}`,
        text,
        keep,
        expect_any: words.length ? [words.map((w) => w.toLowerCase())] : [],
        source_language: lang,
      },
    };
  },

  /** eval.ts's cases that reach the local model (Latin letters). */
  evalCases() {
    return EVAL_CASES.support_translate
      .filter((c) => !supportTs.hasNativeScript(c.text))
      .map((c) => {
        const { system, user } = frame.support_translate(c.text);
        const lang = c.source_language ?? "en";
        return { name: c.name, group: lang === "hi" ? "hi_latn" : lang === "te" ? "te_latn" : "en", kind: "eval", lang, scorer: "support_translate", case: c, system, user };
      });
  },

  check(ex) {
    const c = ex.case;
    const t = ex.answer.translation;
    for (const ph of c.text.match(/\[\[[0-9]+\]\]/g) ?? []) if (!t.includes(ph)) return `placeholder ${ph} left out`;
    for (const k of c.keep) if (!t.includes(k)) return `left out ${k}`;
    if (supportTs.hasNativeScript(t)) return "not Latin letters";
    return null;
  },

  /**
   * A real (reviewed) translation: a customer's message into English (an agent's reply translated for a
   * customer, from before 25 Nov 2026, is not trained: English only), every [[n]] placeholder kept.
   */
  realProblem(a, user, params = []) {
    if (params[2] === true) return "a reply translated for the customer (English only until the language upgrade)";
    if (supportTs.hasNativeScript(a.translation)) return "the translation is not in English";
    const lost = (user.match(/\[\[[0-9]+\]\]/g) ?? []).filter((p) => !a.translation.includes(p));
    return lost.length ? `placeholders left out: ${lost.join(", ")}` : null;
  },

  testProblem(t) {
    const { system, user } = frame.support_translate(t.case.text);
    return system === t.messages[0].content && user === t.messages[1].content ? null : "eval.ts would send a different request for this case";
  },

  review(ex) {
    return { said: ex.case.text, understood: "the customer's message, in English for the agent", written: ex.answer.translation };
  },
};
