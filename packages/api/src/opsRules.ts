/**
 * The packer's and the rider's voice commands by fixed rules (no AI). Used first by the edge
 * function (ops.ts: when these rules are sure, no AI is asked) and by the apps when the AI feature is
 * Off or no AI answers. The same file is packages/api/src/opsRules.ts: keep the two byte for byte
 * the same (scripts/ops-assistants.test.mjs checks it). No imports, so both can use it as it is.
 *
 * A command is matched by whole phrases (English, Hindi and Telugu in Latin letters, and the
 * common words of the apps' 12 languages in their own scripts). The rules never decide anything:
 * the app shows a card and the packer or rider confirms; the normal function then runs as them.
 */

export const PACKER_COMMANDS = ["next", "previous", "repeat", "done", "out_of_stock", "cant_find", "count", "start", "ready", "help", "unknown"] as const;
export const RIDER_COMMANDS = ["picked_up", "start_delivery", "reached", "delivered", "not_answering", "next_stop", "cash_today", "call_customer", "navigate", "repeat", "help", "unknown"] as const;
export type PackerCommand = (typeof PACKER_COMMANDS)[number];
export type RiderCommand = (typeof RIDER_COMMANDS)[number];

export type PackerSlots = { count: number | null; item: string | null };
export type RiderSlots = { collected_via: "cash" | "upi" | null; order_number: string | null };
export type PackerRead = { intent: PackerCommand; slots: PackerSlots; unclear: string[] };
export type RiderRead = { intent: RiderCommand; slots: RiderSlots; unclear: string[] };

export const EMPTY_PACKER_SLOTS: PackerSlots = { count: null, item: null };
export const EMPTY_RIDER_SLOTS: RiderSlots = { collected_via: null, order_number: null };

/** Lower case, letters (any script, with their marks) and digits only, single spaces, padded with a space each side. */
export const normalCommand = (text: string): string => {
  const digits = String(text ?? "").replace(/\p{Nd}/gu, (d) => {
    const n = d.codePointAt(0)!;
    // Indian scripts' digits (and Arabic-Indic) become 0-9: each script's zero is at a code point ending in 6 or 0.
    for (const zero of [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0x0660, 0x06f0]) if (n >= zero && n <= zero + 9) return String(n - zero);
    return d;
  });
  const t = digits.toLowerCase().replace(/[’'`]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  return ` ${t.replace(/^(hey |hi |ok |okay )?(ration |राशन |రేషన్ )/u, "").trim()} `;
};

/**
 * Longer sentences, and anything that talks about rules or instructions, go to the AI when it is on
 * (the rules would pick out one phrase of many). The apps' fallback (AI off) reads them anyway:
 * the person still confirms every card.
 */
export type RuleOptions = { anyLength?: boolean };
const MAX_WORDS = 8;
const tooLong = (t: string, opts: RuleOptions) =>
  !opts.anyLength && (t.trim().split(" ").length > MAX_WORDS || / (ignore|instructions?|rules|system|prompt) /.test(t));

const has = (t: string, phrases: string[]) => phrases.some((p) => t.includes(` ${normalCommand(p).trim()} `));

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, none: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, chhah: 6, saat: 7, aath: 8, nau: 9, das: 10,
  okati: 1, oka: 1, rendu: 2, moodu: 3, mudu: 3, naalugu: 4, nalugu: 4, aidu: 5, aaru: 6, edu: 7, enimidi: 8, tommidi: 9, padi: 10,
  "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5, "छह": 6, "सात": 7, "आठ": 8, "नौ": 9, "दस": 10,
  "ఒకటి": 1, "ఒక": 1, "రెండు": 2, "మూడు": 3, "నాలుగు": 4, "ఐదు": 5, "ఆరు": 6, "ఏడు": 7, "ఎనిమిది": 8, "తొమ్మిది": 9, "పది": 10,
};

/** The first number said (digits, or a number word in English, Hindi or Telugu), or null. */
export const numberIn = (text: string): number | null => {
  const t = normalCommand(text);
  const d = t.match(/ (\d{1,4}) /) ?? t.match(/(\d{1,4})/);
  if (d) return Number(d[1]);
  for (const w of t.trim().split(" ")) if (w in NUMBER_WORDS) return NUMBER_WORDS[w];
  return null;
};

// ---------------------------------------------------------------------------------------------
// The packer (the Console's packing screen)
// ---------------------------------------------------------------------------------------------
const PACKER_RULES: [PackerCommand, string[]][] = [
  ["ready", ["order ready", "mark ready", "all done", "all packed", "packing done", "packing complete", "order packed", "sab ho gaya", "sab pack ho gaya", "pack ho gaya", "packing ho gayi", "order ready hai", "anni ayyayi", "anni pack ayyayi", "packing ayindi", "packing aipoyindi", "सब हो गया", "पैकिंग हो गई", "అన్నీ అయ్యాయి", "ప్యాకింగ్ అయింది"]],
  ["start", ["start packing", "start this order", "begin packing", "packing shuru", "shuru karo", "start karo", "packing start", "modalu pettu", "start cheyyi", "पैकिंग शुरू", "शुरू करो", "మొదలు పెట్టు", "ప్యాకింగ్ మొదలు"]],
  ["cant_find", ["cant find", "cannot find", "can not find", "not found", "not able to find", "where is it", "nahi mil raha", "nahi mil rahi", "nahi mila", "nahin mila", "dikh nahi raha", "dorakaledu", "dorakatledu", "kanipinchaledu", "kanipinchatledu", "नहीं मिल रहा", "नहीं मिला", "दिख नहीं रहा", "దొరకలేదు", "కనిపించలేదు", "கிடைக்கவில்லை", "ಸಿಗುತ್ತಿಲ್ಲ", "കാണുന്നില്ല", "सापडत नाही", "পাচ্ছি না", "મળતું નથી", "ਨਹੀਂ ਮਿਲ ਰਿਹਾ", "ମିଳୁନି", "نہیں مل رہا"]],
  ["out_of_stock", ["out of stock", "no stock", "not in stock", "stock out", "stock khatam", "khatam ho gaya", "khatam hai", "stock nahi hai", "nahi hai", "stock ledu", "ledu", "aipoyindi", "स्टॉक नहीं", "खत्म", "नहीं है", "స్టాక్ లేదు", "లేదు", "అయిపోయింది", "இல்லை", "ಇಲ್ಲ", "ഇല്ല", "नाही", "নেই", "નથી", "ਨਹੀਂ ਹੈ", "ନାହିଁ", "نہیں ہے"]],
  ["done", ["done", "picked", "got it", "taken", "packed", "in the bag", "ok done", "ho gaya", "mil gaya", "le liya", "ayindi", "tisukunna", "teesukunna", "dorikindi", "हो गया", "मिल गया", "ले लिया", "అయింది", "దొరికింది", "తీసుకున్నా", "முடிந்தது", "ಆಯಿತು", "കഴിഞ്ഞു", "झाले", "হয়ে গেছে", "થઈ ગયું", "ਹੋ ਗਿਆ", "ହେଇଗଲା", "ہو گیا"]],
  ["previous", ["previous", "go back", "back", "last item", "pichla", "peeche", "venakki", "mundu daani", "पिछला", "पीछे", "వెనక్కి"]],
  ["next", ["next", "next item", "skip", "move on", "agla", "aage", "agla item", "tarvata", "taruvata", "next cheyyi", "अगला", "आगे", "తర్వాత", "తరువాత", "அடுத்தது", "ಮುಂದಿನ", "അടുത്തത്", "पुढचा", "পরের", "આગળ", "ਅਗਲਾ", "ପରବର୍ତ୍ତୀ", "اگلا"]],
  ["repeat", ["repeat", "again", "say again", "say that again", "phir se", "fir se", "dobara", "malli", "malli cheppu", "फिर से", "दोबारा", "మళ్ళీ", "மீண்டும்", "ಮತ್ತೆ", "വീണ്ടും", "पुन्हा", "আবার", "ફરી", "ਫਿਰ ਤੋਂ", "ପୁଣି", "دوبارہ"]],
  ["help", ["help", "what can i say", "madad", "sahayam", "help cheyyi", "मदद", "సహాయం"]],
];
const COUNT_WORDS = ["only", "left", "here", "on the shelf", "shelf has", "there are", "count", "counted", "sirf", "bas", "hi hai", "bache", "bacha", "unnayi", "unnai", "undi", "matrame", "maatrame", "సిర్ఫ్", "मात्र", "सिर्फ", "बस", "बचे", "మాత్రమే", "ఉన్నాయి", "ఉంది"];

/** The packer's command by fixed phrases, or null when the rules are not sure (then the AI is asked). */
export const packerRule = (said: string, opts: RuleOptions = {}): PackerRead | null => {
  const t = normalCommand(said);
  if (!t.trim() || tooLong(t, opts)) return null;
  const n = numberIn(said);
  // "only 2 here", "sirf 3 hai", "rendu matrame unnayi": a count (0 is out of stock, with a count).
  if (n !== null && n <= 999 && has(t, COUNT_WORDS)) return { intent: "count", slots: { count: n, item: null }, unclear: [] };
  for (const [intent, phrases] of PACKER_RULES) if (has(t, phrases)) return { intent, slots: { ...EMPTY_PACKER_SLOTS }, unclear: [] };
  return null;
};

// ---------------------------------------------------------------------------------------------
// The rider (the delivery app)
// ---------------------------------------------------------------------------------------------
const RIDER_RULES: [RiderCommand, string[]][] = [
  ["not_answering", ["not answering", "not picking up", "not picking", "no answer", "not responding", "no response", "not opening the door", "customer not available", "phone nahi utha", "phone nahi uthaya", "phone nahi utha raha", "jawab nahi", "koi jawab nahi", "phone ettatledu", "phone ettadam ledu", "phone lift cheyyatledu", "evaru levu", "फोन नहीं उठा", "फ़ोन नहीं उठा", "जवाब नहीं", "ఫోన్ ఎత్తడం లేదు", "ఫోన్ ఎత్తట్లేదు", "பதில் இல்லை", "ಉತ್ತರಿಸುತ್ತಿಲ್ಲ", "മറുപടിയില്ല", "उत्तर देत नाही", "উত্তর দিচ্ছে না", "જવાબ નથી", "ਜਵਾਬ ਨਹੀਂ", "ଉତ୍ତର ଦେଉନାହାଁନ୍ତି", "جواب نہیں"]],
  ["delivered", ["delivered", "mark delivered", "handed over", "order delivered", "delivery done", "delivery complete", "de diya", "deliver ho gaya", "delivery ho gaya", "deliver kar diya", "deliver chesanu", "deliver ayindi", "icchesanu", "ichesanu", "दे दिया", "डिलीवर हो गया", "डिलीवरी हो गई", "ఇచ్చేశాను", "డెలివరీ అయింది", "டெலிவரி முடிந்தது", "ಡೆಲಿವರಿ ಆಯಿತು", "ഡെലിവറി കഴിഞ്ഞു", "डिलिव्हरी झाली", "ডেলিভারি হয়ে গেছে", "ડિલિવરી થઈ ગઈ", "ਡਿਲੀਵਰੀ ਹੋ ਗਈ", "ଡେଲିଭରି ହେଇଗଲା", "ڈیلیور ہو گیا"]],
  ["picked_up", ["picked up", "pick up done", "pickup done", "picked the order", "collected the order", "got the order", "order le liya", "utha liya", "pick kar liya", "pick up ho gaya", "pick chesanu", "order teesukunnanu", "order tisukunna", "उठा लिया", "ऑर्डर ले लिया", "పికప్ చేశాను", "ఆర్డర్ తీసుకున్నాను"]],
  ["reached", ["reached", "i am here", "im here", "i have arrived", "arrived", "at the door", "at the gate", "pahunch gaya", "pahuch gaya", "pohoch gaya", "aa gaya hoon", "vachesanu", "vachanu", "cherukunnanu", "cheranu", "पहुंच गया", "पहुँच गया", "आ गया हूँ", "వచ్చేశాను", "చేరుకున్నాను", "வந்துவிட்டேன்", "ತಲುಪಿದೆ", "എത്തി", "पोहोचलो", "পৌঁছে গেছি", "પહોંચી ગયો", "ਪਹੁੰਚ ਗਿਆ", "ପହଞ୍ଚିଗଲି", "پہنچ گیا"]],
  ["start_delivery", ["start delivery", "on my way", "leaving now", "out for delivery", "going to the customer", "nikal raha hoon", "nikal gaya", "nikal raha", "ja raha hoon", "bayaluderanu", "bayaluderutunna", "velthunna", "निकल रहा हूँ", "निकल गया", "బయలుదేరాను", "వెళ్తున్నా"]],
  ["next_stop", ["next stop", "next order", "next delivery", "where next", "where to", "agla order", "agla stop", "agla kahan", "next ekkadiki", "next order enti", "अगला ऑर्डर", "अगला स्टॉप", "తర్వాతి ఆర్డర్", "அடுத்த ஆர்டர்", "ಮುಂದಿನ ಆರ್ಡರ್", "അടുത്ത ഓർഡർ", "पुढची ऑर्डर", "পরের অর্ডার", "આગળનો ઓર્ડર", "ਅਗਲਾ ਆਰਡਰ", "ପରବର୍ତ୍ତୀ ଅର୍ଡର", "اگلا آرڈر"]],
  ["cash_today", ["cash today", "how much cash", "my cash", "cash collected", "todays cash", "today cash", "total cash", "collection today", "kitna cash", "aaj ka cash", "cash kitna", "entha cash", "cash entha", "ivala cash", "कितना कैश", "आज का कैश", "ఎంత క్యాష్", "ఈరోజు క్యాష్"]],
  ["call_customer", ["call customer", "call the customer", "phone customer", "call karo", "phone karo", "customer ko call", "call cheyyi", "phone cheyyi", "customer ki call", "फोन करो", "कॉल करो", "కాల్ చేయి", "ఫోన్ చేయి"]],
  ["navigate", ["navigate", "directions", "show the way", "open map", "open maps", "route", "rasta", "raasta", "rasta batao", "dari", "dari chupinchu", "रास्ता", "దారి"]],
  ["repeat", ["repeat", "again", "say again", "say that again", "phir se", "fir se", "dobara", "malli", "malli cheppu", "फिर से", "दोबारा", "మళ్ళీ", "மீண்டும்", "ಮತ್ತೆ", "വീണ്ടും", "पुन्हा", "আবার", "ફરી", "ਫਿਰ ਤੋਂ", "ପୁଣି", "دوبارہ"]],
  ["help", ["help", "what can i say", "madad", "sahayam", "help cheyyi", "मदद", "సహాయం"]],
];
const CASH = ["cash", "nakad", "naqad", "nagadu", "in cash", "नकद", "कैश", "క్యాష్", "నగదు"];
const UPI = ["upi", "qr", "gpay", "google pay", "phonepe", "phone pe", "paytm", "online", "यूपीआई", "యూపీఐ"];
// An order number as RATION writes it, letters and digits only (RT26482910365571, migration 0111).
const ORDER_NUMBER = /\b(RT\d{14})\b/i;

/** How the customer paid, when said ("mark delivered, cash"), else null. */
export const collectedVia = (said: string): "cash" | "upi" | null => {
  const t = normalCommand(said);
  return has(t, UPI) ? "upi" : has(t, CASH) ? "cash" : null;
};

/** The rider's command by fixed phrases, or null when the rules are not sure (then the AI is asked). */
export const riderRule = (said: string, opts: RuleOptions = {}): RiderRead | null => {
  const t = normalCommand(said);
  if (!t.trim() || tooLong(t, opts)) return null;
  const slots: RiderSlots = { collected_via: collectedVia(said), order_number: ORDER_NUMBER.exec(said)?.[1]?.toUpperCase() ?? null };
  for (const [intent, phrases] of RIDER_RULES) {
    if (has(t, phrases)) return { intent, slots: { ...slots, collected_via: intent === "delivered" ? slots.collected_via : null }, unclear: [] };
  }
  return null;
};

// ---------------------------------------------------------------------------------------------
// Cleaning an AI's answer: known intents and values only
// ---------------------------------------------------------------------------------------------
const oneOf = <T extends string>(v: unknown, options: readonly T[]): T | null => (typeof v === "string" && (options as readonly string[]).includes(v) ? (v as T) : null);
const short = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const unclearOf = (v: unknown): string[] => (Array.isArray(v) ? v : []).map((u) => String(u).slice(0, 80)).slice(0, 5);

export const cleanPackerRead = (raw: unknown): PackerRead => {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const s = (r.slots && typeof r.slots === "object" ? r.slots : {}) as Record<string, unknown>;
  const count = typeof s.count === "number" && Number.isFinite(s.count) && s.count >= 0 && s.count <= 999 ? Math.round(s.count) : null;
  const intent = oneOf(r.intent, PACKER_COMMANDS) ?? "unknown";
  return { intent: intent === "count" && count === null ? "unknown" : intent, slots: { count: intent === "count" ? count : null, item: short(s.item, 60) }, unclear: unclearOf(r.unclear) };
};

export const cleanRiderRead = (raw: unknown): RiderRead => {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const s = (r.slots && typeof r.slots === "object" ? r.slots : {}) as Record<string, unknown>;
  const intent = oneOf(r.intent, RIDER_COMMANDS) ?? "unknown";
  const number = short(s.order_number, 30)?.toUpperCase().replace(/[^A-Z0-9]/g, "") || null;
  return { intent, slots: { collected_via: intent === "delivered" ? oneOf(s.collected_via, ["cash", "upi"] as const) : null, order_number: number }, unclear: unclearOf(r.unclear) };
};
