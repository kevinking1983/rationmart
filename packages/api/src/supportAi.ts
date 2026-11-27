/**
 * Support AI for agents (Console 1's ticket page), under the company rule: AI recommends and serves;
 * the agent decides. Shared with supabase/functions/ai-assist (prompts.ts SUPPORT_* and support.ts):
 * keep in step.
 *
 * - Triage (support_triage): a category, an urgency and the queue for a new ticket. A recommendation:
 *   Accept sets the category and priority through desk.update (support_update_ticket) as the agent,
 *   then ai.decideFinal records the decision with what was set.
 * - Thread summary (support_summary) and translation (support_translate): served, labelled AI.
 * - Suggested replies by situation (support_reply_draft with a situation): drafts the agent edits and
 *   sends. With the AI off or failing, RATION's fixed template for the situation (no AI) is offered.
 */
import { ASSISTANT_LANGUAGES, OFFERED_LANGUAGES, type AssistantLang } from "./assistantLanguages";

export type TriageUrgency = "normal" | "high" | "urgent";

export interface SupportTriage {
  category: string;
  category_title: string;
  /** The queue of the suggested category: customer support or store support. */
  queue: "customer" | "store";
  urgency: TriageUrgency;
  language: "en" | "te" | "hi" | "other";
  reason: string;
  /** The suggested category is in the ticket's own queue (tickets never move between queues). */
  same_queue: boolean;
  current?: { category: string; priority: TriageUrgency; kind: "customer" | "store" };
  /** No AI answered: fixed rules (labelled as such, nothing recorded). */
  ai_unavailable?: boolean;
}

export interface SupportSummary {
  summary: string;
  customer_wants: string;
  done_so_far: string[];
  open_points: string[];
  mood: "calm" | "upset" | "angry";
  /** Every number in it is in the conversation (false: shown with a warning). */
  checked: boolean;
}

export interface SupportTranslation {
  translation: string;
  source_language: AssistantLang | "other";
  notes: string[];
  to: AssistantLang;
  latin: boolean;
  direction: "to_agent" | "to_customer";
  /** RATION's numbers and the hidden details were kept (false: check before sending). */
  checked: boolean;
}

/** The situations an agent can ask a reply for (support playbook categories). */
export type SituationKey = "missing_item" | "late_delivery" | "damaged_item" | "refund_status" | "payment" | "shop_issue";
export const SITUATIONS: { key: SituationKey; title: string }[] = [
  { key: "missing_item", title: "Item missing from the order" },
  { key: "late_delivery", title: "Late delivery" },
  { key: "damaged_item", title: "Damaged item" },
  { key: "refund_status", title: "Refund status" },
  { key: "payment", title: "Payment problem" },
  { key: "shop_issue", title: "B2B shop issue" },
];

/** The languages the agent's reply can be translated into: the offered ones (English only for now, OFFERED_LANGUAGES). */
export const TRANSLATE_LANGUAGES = OFFERED_LANGUAGES.map((l) => ({ code: l.code, name: l.name, native: l.native }));

const SCRIPT_OF: [RegExp, AssistantLang][] = [
  [/[ఀ-౿]/, "te"], [/[ऀ-ॿ]/, "hi"], [/[஀-௿]/, "ta"], [/[ಀ-೿]/, "kn"], [/[ഀ-ൿ]/, "ml"],
  [/[ঀ-৿]/, "bn"], [/[઀-૿]/, "gu"], [/[਀-੿]/, "pa"], [/[଀-୿]/, "or"], [/[؀-ۿ]/, "ur"],
];
/** The language a text's script shows (Devanagari counts as Hindi), or null for Latin letters. */
export const scriptLanguage = (text: string): AssistantLang | null => SCRIPT_OF.find(([re]) => re.test(text))?.[1] ?? null;

/**
 * RATION's fixed reply templates per situation (no AI), in English, Hindi and Telugu in Latin
 * letters; {order} is the order number. Offered when the AI is off or does not answer.
 */
export const SITUATION_TEMPLATES: Record<SituationKey, Record<"en" | "hi" | "te", string>> = {
  missing_item: {
    en: "Sorry that an item was missing from your order {order}. We are checking the order and the packing record now, and once it is confirmed we will refund the missing item; the team will confirm the amount.",
    hi: "Maaf kijiye, aapke order {order} mein ek item nahi aaya. Hum order aur packing record check kar rahe hain. Confirm hote hi missing item ka refund kar denge; amount team confirm karegi.",
    te: "Kshaminchandi, mee order {order} lo oka item raaledu. Memu order mariyu packing record check chestunnamu. Confirm ayyaka refund chestamu; amount team confirm chestundi.",
  },
  late_delivery: {
    en: "Sorry your order {order} reached you late. We are checking the delivery time against the time we promised, and if it qualifies we will add a credit to your RationMart wallet; the team will confirm the amount.",
    hi: "Maaf kijiye, aapka order {order} der se pahuncha. Hum delivery ka time promise kiye gaye time se check kar rahe hain, aur agar banta hai to aapke RationMart wallet mein credit denge; amount team confirm karegi.",
    te: "Kshaminchandi, mee order {order} late ga vachindi. Delivery time ni memu promise chesina time tho check chestunnamu, varthiste mee RationMart wallet ki credit istamu; amount team confirm chestundi.",
  },
  damaged_item: {
    en: "Sorry an item in your order {order} reached you damaged. Could you please share a photo of it here? Once we have checked it, we will refund the damaged quantity.",
    hi: "Maaf kijiye, aapke order {order} ka ek item kharab haalat mein pahuncha. Kya aap yahan uski photo bhej sakte hain? Check karne ke baad hum damaged quantity ka refund kar denge.",
    te: "Kshaminchandi, mee order {order} lo oka item damage ayyi vachindi. Daani photo ikkada pampagalara? Check chesaka damaged quantity refund chestamu.",
  },
  refund_status: {
    en: "We are checking the refund for your order {order} now, and we will tell you its status and when it reaches you shortly.",
    hi: "Hum aapke order {order} ka refund abhi check kar rahe hain, aur jaldi batayenge ki uska status kya hai aur kab tak milega.",
    te: "Mee order {order} refund ippude check chestunnamu, daani status mariyu eppudu vastundo twaraga cheptamu.",
  },
  payment: {
    en: "Sorry for the trouble with the payment on order {order}. We are checking the payments on this order. A payment taken twice or after a cancellation is refunded automatically, and we will tell you its status shortly.",
    hi: "Order {order} ke payment mein pareshani ke liye maaf kijiye. Hum is order ke payments check kar rahe hain. Do baar ya cancel ke baad kata paisa apne aap refund hota hai, hum jaldi aapko status batayenge.",
    te: "Order {order} payment lo ibbandi ki kshaminchandi. Ee order payments memu check chestunnamu. Rendu saarlu leda cancel tarvatha cut ayina dabbulu automatic ga refund avutayi, status twaraga cheptamu.",
  },
  shop_issue: {
    en: "Sorry about the problem with your shop's order {order}. We are checking the order and the shop's changes on its timeline, and we will call your shop to sort it out.",
    hi: "Aapki dukaan ke order {order} ki pareshani ke liye maaf kijiye. Hum order aur timeline check kar rahe hain, aur aapki dukaan ko call karke sulja denge.",
    te: "Mee shop order {order} samasya ki kshaminchandi. Order mariyu timeline check chestunnamu, mee shop ki call chesi parishkaristamu.",
  },
};

/** The fixed template for a situation, with the order number (or "your order" words when there is none). */
export const situationTemplate = (key: SituationKey, lang: "en" | "hi" | "te", orderNumber: string | null): string => {
  const t = SITUATION_TEMPLATES[key][lang] ?? SITUATION_TEMPLATES[key].en;
  return orderNumber ? t.split("{order}").join(orderNumber) : t.split(" {order}").join("").split("{order}").join("");
};
