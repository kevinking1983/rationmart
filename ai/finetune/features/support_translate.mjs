/**
 * Ticket translation (card "Ticket translation", feature support_translate): a customer's message in
 * Hindi or Telugu written in Latin letters (or English) translated into English for the agent, and an
 * agent's English reply translated into Hindi or Telugu in Latin letters for the customer, framed as
 * support.ts sends them (<text>…</text>, SUPPORT_TRANSLATE_SYSTEM with the target language), with the
 * translation in SUPPORT_TRANSLATE_SCHEMA. RATION's numbers, amounts and [[1]] placeholders (the
 * names and phone numbers support.ts hides) are kept exactly.
 *
 * Only Latin letters: production sends texts in Indian scripts, and replies into them, to Gemini or
 * Claude, never to the local model (support.ts), and eval.ts skips them for it. The phrases are
 * parallel (the same sentence in English, Hindi and Telugu), written for this kit; a native speaker
 * checks them in samples_for_review.csv.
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
/** What agents write: [en, hi, te]; key: words (in any of the three) the translation must have. */
const FROM_AGENT = [
  [["Sorry for the delay. Your order {o} is on its way.", "Der ke liye maaf kijiye. Aapka order {o} raaste mein hai.", "Aalasyaniki kshaminchandi. Mee order {o} daarilo undi."], []],
  [["We have refunded the {i} to your RATION wallet.", "Humne {i} ka refund aapke RATION wallet mein kar diya hai.", "{i} refund mee RATION wallet ki chesamu."], ["refund", "RATION"]],
  [["Could you please share a photo of the {i}?", "Kya aap {i} ki photo bhej sakte hain?", "{i} photo pampagalara?"], ["photo"]],
  [["We are checking your order {o} now.", "Hum aapka order {o} abhi check kar rahe hain.", "Mee order {o} ippude check chestunnamu."], ["check"]],
  [["Your refund will reach your bank in 5 to 7 days.", "Aapka refund 5 se 7 din mein bank mein aa jayega.", "Mee refund 5 nunchi 7 rojullo bank ki vastundi."], ["refund", "5", "7"]],
  [["Thank you for your patience.", "Aapke dhairya ke liye dhanyavaad.", "Mee opikaku dhanyavaadaalu."], []],
  [["Hello [[1]], we are sorry the {i} was missing.", "Namaste [[1]], maaf kijiye ki {i} nahi aaya.", "Namaskaram [[1]], {i} raanandu ki kshaminchandi."], []],
  [["A credit is added to your wallet for the late delivery.", "Late delivery ke liye aapke wallet mein credit de diya hai.", "Late delivery ki mee wallet ki credit ichamu."], ["credit", "wallet"]],
  [["We will call you on [[1]] in 10 minutes.", "Hum aapko 10 minute mein [[1]] par call karenge.", "Memu 10 nimishallo [[1]] ki call chestamu."], ["10"]],
  [["Please keep the wrong item; we will refund the {i}.", "Galat item aap rakh lijiye; hum {i} ka refund kar denge.", "Tappu item meeru unchukondi; {i} refund chestamu."], ["refund"]],
  [["Your ticket {t} is resolved. Write to us if you need anything else.", "Aapka ticket {t} resolve ho gaya hai. Kuch aur chahiye to likhiye.", "Mee ticket {t} resolve ayyindi. Inka emaina kavalante raayandi."], []],
  [["The money taken twice is refunded automatically.", "Do baar kata paisa apne aap refund ho jata hai.", "Rendu saarlu cut ayina dabbulu automatic ga refund avutayi."], ["refund"]],
];
const LANG_IDX = { en: 0, hi: 1, te: 2 };
const pad = (n, w) => String(n).padStart(w, "0");
const SPLIT = (s) => s.split("|")[0];

export default {
  name: "support_translate",
  card: "Ticket translation",
  production: "support_translate",
  prompt: "SUPPORT_TRANSLATE_SYSTEM",
  label: "Ticket translation (Hindi and Telugu in Latin letters, English)",
  schema: SUPPORT_TRANSLATE_SCHEMA,
  maxTokens: 2000,
  scorer: "support_translate",
  counts: { train: 500, test: 50 },
  groups: { en: "English", hi_latn: "Hindi-English (Latin letters)", te_latn: "Telugu-English (Latin letters)" },

  make(r, { split }) {
    const toCustomer = r.chance(0.5);
    const lang = toCustomer ? r.pick(["hi", "te"]) : r.weighted([["hi", 45], ["te", 45], ["en", 10]]);
    // Some sentences are kept for the test set only, so the test asks for ones the model never saw.
    const pool = (toCustomer ? FROM_AGENT : FROM_CUSTOMER).filter((_, i) => (split === "test" ? true : i % 7 !== 3));
    const [texts, key] = r.pick(pool);
    const it = r.pick(ITEMS.filter((x) => x.hi.length && x.te.length));
    const order = r.chance(0.5) ? `RT1${pad(r.int(0, 99999), 5)}` : `RT26-01${pad(r.int(0, 99999), 5)}`;
    const ticket = `RTT26-${pad(r.int(1, 99999), 7)}`;
    const n = r.pick([2, 3, 4, 5, 6]) + (texts[0].includes("minutes late") ? r.pick([20, 30, 40]) : 0);
    const itemIn = { en: it.en, hi: SPLIT(r.pick(it.hi)), te: SPLIT(r.pick(it.te)) };
    const fill = (s, l) => s.split("{i}").join(itemIn[l]).split("{o}").join(order).split("{t}").join(ticket).split("{n}").join(String(n));
    const from = toCustomer ? "en" : lang;
    const to = toCustomer ? lang : "en";
    const text = fill(texts[LANG_IDX[from]], from);
    const translation = fill(texts[LANG_IDX[to]], to);
    const answer = { translation, source_language: from, notes: [] };
    const { system, user } = frame.support_translate(text, to, toCustomer, toCustomer);
    const keep = [...new Set([...(text.includes(order) ? [order] : []), ...(text.includes(ticket) ? [ticket] : []), ...(text.includes("RATION") ? ["RATION"] : []), ...(text.includes("[number]") ? ["[number]"] : [])])];
    const words = key.map((k) => fill(k, "en")).filter((k) => toCustomer ? translation.toLowerCase().includes(k.toLowerCase()) : true);
    return {
      group: lang === "en" ? "en" : `${lang}_latn`,
      kind: toCustomer ? "to_customer" : "to_agent",
      lang,
      system,
      user,
      answer,
      case: {
        name: `${toCustomer ? `reply into ${lang}` : `message from ${lang}`}: ${text.slice(0, 40)}`,
        text,
        to,
        latin: toCustomer,
        for_customer: toCustomer,
        keep,
        expect_any: words.length ? [words.map((w) => w.toLowerCase())] : [],
        source_language: from,
      },
    };
  },

  /** eval.ts's cases that reach the local model (Latin letters both ways). */
  evalCases() {
    return EVAL_CASES.support_translate
      .filter((c) => !(supportTs.hasNativeScript(c.text) || (c.for_customer && c.to !== "en" && !c.latin)))
      .map((c) => {
        const to = c.for_customer ? c.to : "en";
        const { system, user } = frame.support_translate(c.text, to, c.latin, c.for_customer);
        const lang = c.for_customer ? c.to : c.source_language ?? "en";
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

  /** A real (reviewed) translation: every [[n]] placeholder of the text kept. */
  realProblem(a, user) {
    const lost = (user.match(/\[\[[0-9]+\]\]/g) ?? []).filter((p) => !a.translation.includes(p));
    return lost.length ? `placeholders left out: ${lost.join(", ")}` : null;
  },

  testProblem(t) {
    const c = t.case;
    const to = c.for_customer ? c.to : "en";
    const { system, user } = frame.support_translate(c.text, to, c.latin, c.for_customer);
    return system === t.messages[0].content && user === t.messages[1].content ? null : "eval.ts would send a different request for this case";
  },

  review(ex) {
    return ex.kind === "to_customer"
      ? { said: ex.case.text, understood: `the agent's reply, into ${ex.lang === "hi" ? "Hindi" : "Telugu"} in Latin letters`, written: ex.answer.translation }
      : { said: ex.case.text, understood: "the customer's message, in English for the agent", written: ex.answer.translation };
  },
};
