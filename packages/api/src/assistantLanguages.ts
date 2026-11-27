/**
 * The shopping assistant's languages and the words it uses around the products it found.
 * Product names, sizes and prices always come from RATION's database; only these sentences
 * around them are written here, so they are the same every time (no AI phrasing). English is
 * the fallback for anything missing. Have a native speaker check a language before promoting it.
 */
export type AssistantLang = "en" | "te" | "hi" | "ta" | "kn" | "ml" | "mr" | "bn" | "gu" | "pa" | "or" | "ur";

export interface AssistantLanguage {
  code: AssistantLang;
  /** English name (settings, the AI's prompt). */
  name: string;
  /** Its own name. */
  native: string;
  /** Speech recognition and voice locale. */
  locale: string;
  /** Written right to left (Urdu). */
  rtl?: boolean;
}

export const ASSISTANT_LANGUAGES: AssistantLanguage[] = [
  { code: "en", name: "English", native: "English", locale: "en-IN" },
  { code: "hi", name: "Hindi", native: "हिन्दी", locale: "hi-IN" },
  { code: "te", name: "Telugu", native: "తెలుగు", locale: "te-IN" },
  { code: "ta", name: "Tamil", native: "தமிழ்", locale: "ta-IN" },
  { code: "kn", name: "Kannada", native: "ಕನ್ನಡ", locale: "kn-IN" },
  { code: "ml", name: "Malayalam", native: "മലയാളം", locale: "ml-IN" },
  { code: "mr", name: "Marathi", native: "मराठी", locale: "mr-IN" },
  { code: "bn", name: "Bengali", native: "বাংলা", locale: "bn-IN" },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી", locale: "gu-IN" },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", locale: "pa-IN" },
  { code: "or", name: "Odia", native: "ଓଡ଼ିଆ", locale: "or-IN" },
  { code: "ur", name: "Urdu", native: "اردو", locale: "ur-IN", rtl: true },
];

/**
 * The languages RATION offers on screen and speaks: English only until the language upgrade
 * (decided 25 Nov 2026: Telugu, Hindi and the other languages are not mentioned anywhere until they
 * are perfect; TODO, linked to the language-upgrade items). The others above stay defined for that
 * day, but no picker shows them, no assistant answers in them and no setting chooses them. Search
 * still understands everyday local words for items, without saying so. To bring a language back,
 * add its code here (after a native speaker checked it).
 */
export const OFFERED_LANGUAGES: AssistantLanguage[] = ASSISTANT_LANGUAGES.filter((l) => l.code === "en");

/** Whether a language is offered now (see OFFERED_LANGUAGES). */
export const isOfferedLang = (code: string | null | undefined): code is AssistantLang => OFFERED_LANGUAGES.some((l) => l.code === code);

/** A saved, detected or asked-for language when it is offered; English otherwise. */
export const offeredLang = (code: string | null | undefined): AssistantLang => (isOfferedLang(code) ? code : "en");

/** Whether the screens show a language choice at all (only when more than one language is offered). */
export const LANGUAGE_CHOICE_SHOWN = OFFERED_LANGUAGES.length > 1;

export const assistantLanguage = (code: AssistantLang): AssistantLanguage => ASSISTANT_LANGUAGES.find((l) => l.code === code) ?? ASSISTANT_LANGUAGES[0];

/** The assistant language for a device or browser locale, when it is offered ("te-IN" -> Telugu once Telugu is); English otherwise. */
export const assistantLangFrom = (locale: string | null | undefined): AssistantLang => {
  const base = (locale ?? "").slice(0, 2).toLowerCase();
  return offeredLang(ASSISTANT_LANGUAGES.find((l) => l.code === base)?.code);
};

export interface Phrases {
  greet: string;
  which: (item: string, options: string) => string;
  or: string;
  understood: string;
  total: string;
  confirm: string;
  added: string;
  cancelled: string;
  missing: (item: string) => string;
  again: string;
  offer: (name: string, price: string) => string;
  pair: (name: string, item: string) => string;
  saved: string;
  nothing: string;
  search: (query: string) => string;
  ok: string;
}

const EN: Phrases = {
  greet: "What would you like to add?",
  which: (item, options) => `Which ${item}? ${options}`,
  or: "or",
  understood: "I understood:",
  total: "Total",
  confirm: "Shall I add these to your cart?",
  added: "Added to your cart.",
  cancelled: "OK, nothing was added.",
  missing: (item) => `${item} is not available here.`,
  again: "Sorry, I did not catch that. Please say it again, or tap your choice.",
  offer: (name, price) => `Add ${name} for ${price}?`,
  pair: (name, item) => `Suggest ${name} every time you add ${item}?`,
  saved: "Saved. You can remove it in What RationMart remembers.",
  nothing: "I did not find any items in that. Try: 1 kg tomatoes and 2 packets of milk.",
  search: (q) => `Showing results for ${q}.`,
  ok: "OK.",
};

export const PHRASES: Record<AssistantLang, Phrases> = {
  en: EN,
  hi: {
    greet: "आप क्या जोड़ना चाहेंगे?",
    which: (item, options) => `कौन सा ${item}? ${options}`,
    or: "या",
    understood: "मैंने यह समझा:",
    total: "कुल",
    confirm: "क्या मैं इन्हें आपकी कार्ट में जोड़ दूँ?",
    added: "आपकी कार्ट में जोड़ दिया गया।",
    cancelled: "ठीक है, कुछ नहीं जोड़ा गया।",
    missing: (item) => `${item} यहाँ उपलब्ध नहीं है।`,
    again: "माफ़ कीजिए, मैं समझ नहीं पाया। कृपया फिर से बोलें, या अपनी पसंद पर टैप करें।",
    offer: (name, price) => `${price} में ${name} भी जोड़ूँ?`,
    pair: (name, item) => `जब भी आप ${item} जोड़ें, क्या मैं ${name} सुझाऊँ?`,
    saved: "सहेज लिया। आप इसे What RationMart remembers में हटा सकते हैं।",
    nothing: "मुझे इसमें कोई सामान नहीं मिला। ऐसे बोलें: एक किलो टमाटर और दो पैकेट दूध।",
    search: (q) => `${q} के नतीजे दिखा रहा हूँ।`,
    ok: "ठीक है।",
  },
  te: {
    greet: "మీరు ఏమి జోడించాలనుకుంటున్నారు?",
    which: (item, options) => `ఏ ${item}? ${options}`,
    or: "లేదా",
    understood: "నేను అర్థం చేసుకున్నది:",
    total: "మొత్తం",
    confirm: "వీటిని మీ కార్ట్‌లో జోడించమంటారా?",
    added: "మీ కార్ట్‌లో జోడించాను.",
    cancelled: "సరే, ఏమీ జోడించలేదు.",
    missing: (item) => `${item} ఇక్కడ అందుబాటులో లేదు.`,
    again: "క్షమించండి, నాకు అర్థం కాలేదు. దయచేసి మళ్ళీ చెప్పండి, లేదా మీ ఎంపికను నొక్కండి.",
    offer: (name, price) => `${name} ${price}కి జోడించమంటారా?`,
    pair: (name, item) => `మీరు ${item} జోడించిన ప్రతిసారీ ${name} సూచించమంటారా?`,
    saved: "సేవ్ చేశాను. What RationMart remembers లో దీన్ని తీసివేయవచ్చు.",
    nothing: "ఇందులో నాకు ఏ వస్తువులూ దొరకలేదు. ఇలా చెప్పండి: ఒక కిలో టమాటాలు, రెండు ప్యాకెట్ల పాలు.",
    search: (q) => `${q} కోసం ఫలితాలు చూపిస్తున్నాను.`,
    ok: "సరే.",
  },
  ta: {
    greet: "எதைச் சேர்க்க வேண்டும்?",
    which: (item, options) => `எந்த ${item}? ${options}`,
    or: "அல்லது",
    understood: "நான் புரிந்துகொண்டது:",
    total: "மொத்தம்",
    confirm: "இவற்றை உங்கள் கார்ட்டில் சேர்க்கட்டுமா?",
    added: "உங்கள் கார்ட்டில் சேர்த்துவிட்டேன்.",
    cancelled: "சரி, எதுவும் சேர்க்கவில்லை.",
    missing: (item) => `${item} இங்கே கிடைக்கவில்லை.`,
    again: "மன்னிக்கவும், எனக்குப் புரியவில்லை. மீண்டும் சொல்லுங்கள், அல்லது உங்கள் தேர்வைத் தட்டுங்கள்.",
    offer: (name, price) => `${name} ${price}க்கு சேர்க்கட்டுமா?`,
    pair: (name, item) => `நீங்கள் ${item} சேர்க்கும் ஒவ்வொரு முறையும் ${name} பரிந்துரைக்கட்டுமா?`,
    saved: "சேமித்தேன். What RationMart remembers பகுதியில் இதை நீக்கலாம்.",
    nothing: "இதில் எந்தப் பொருளும் கிடைக்கவில்லை. இப்படிச் சொல்லுங்கள்: ஒரு கிலோ தக்காளி, இரண்டு பாக்கெட் பால்.",
    search: (q) => `${q} க்கான முடிவுகள்.`,
    ok: "சரி.",
  },
  kn: {
    greet: "ಏನು ಸೇರಿಸಬೇಕು?",
    which: (item, options) => `ಯಾವ ${item}? ${options}`,
    or: "ಅಥವಾ",
    understood: "ನಾನು ಅರ್ಥಮಾಡಿಕೊಂಡದ್ದು:",
    total: "ಒಟ್ಟು",
    confirm: "ಇವುಗಳನ್ನು ನಿಮ್ಮ ಕಾರ್ಟ್‌ಗೆ ಸೇರಿಸಲೇ?",
    added: "ನಿಮ್ಮ ಕಾರ್ಟ್‌ಗೆ ಸೇರಿಸಿದ್ದೇನೆ.",
    cancelled: "ಸರಿ, ಏನನ್ನೂ ಸೇರಿಸಿಲ್ಲ.",
    missing: (item) => `${item} ಇಲ್ಲಿ ಲಭ್ಯವಿಲ್ಲ.`,
    again: "ಕ್ಷಮಿಸಿ, ನನಗೆ ಅರ್ಥವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಹೇಳಿ, ಅಥವಾ ನಿಮ್ಮ ಆಯ್ಕೆಯನ್ನು ಒತ್ತಿ.",
    offer: (name, price) => `${name} ಅನ್ನು ${price}ಗೆ ಸೇರಿಸಲೇ?`,
    pair: (name, item) => `ನೀವು ${item} ಸೇರಿಸಿದಾಗಲೆಲ್ಲಾ ${name} ಸೂಚಿಸಲೇ?`,
    saved: "ಉಳಿಸಿದ್ದೇನೆ. What RationMart remembers ನಲ್ಲಿ ಇದನ್ನು ತೆಗೆಯಬಹುದು.",
    nothing: "ಇದರಲ್ಲಿ ಯಾವುದೇ ವಸ್ತು ಸಿಗಲಿಲ್ಲ. ಹೀಗೆ ಹೇಳಿ: ಒಂದು ಕೆಜಿ ಟೊಮೇಟೊ, ಎರಡು ಪ್ಯಾಕೆಟ್ ಹಾಲು.",
    search: (q) => `${q} ಗಾಗಿ ಫಲಿತಾಂಶಗಳು.`,
    ok: "ಸರಿ.",
  },
  ml: {
    greet: "എന്താണ് ചേർക്കേണ്ടത്?",
    which: (item, options) => `ഏത് ${item}? ${options}`,
    or: "അല്ലെങ്കിൽ",
    understood: "ഞാൻ മനസ്സിലാക്കിയത്:",
    total: "ആകെ",
    confirm: "ഇവ നിങ്ങളുടെ കാർട്ടിൽ ചേർക്കട്ടെ?",
    added: "നിങ്ങളുടെ കാർട്ടിൽ ചേർത്തു.",
    cancelled: "ശരി, ഒന്നും ചേർത്തില്ല.",
    missing: (item) => `${item} ഇവിടെ ലഭ്യമല്ല.`,
    again: "ക്ഷമിക്കണം, എനിക്ക് മനസ്സിലായില്ല. ദയവായി വീണ്ടും പറയൂ, അല്ലെങ്കിൽ നിങ്ങളുടെ തിരഞ്ഞെടുപ്പിൽ തൊടൂ.",
    offer: (name, price) => `${name} ${price}ന് ചേർക്കട്ടെ?`,
    pair: (name, item) => `നിങ്ങൾ ${item} ചേർക്കുമ്പോഴെല്ലാം ${name} നിർദ്ദേശിക്കട്ടെ?`,
    saved: "സേവ് ചെയ്തു. What RationMart remembers ൽ ഇത് നീക്കാം.",
    nothing: "ഇതിൽ സാധനങ്ങളൊന്നും കണ്ടെത്തിയില്ല. ഇങ്ങനെ പറയൂ: ഒരു കിലോ തക്കാളി, രണ്ട് പാക്കറ്റ് പാൽ.",
    search: (q) => `${q} നുള്ള ഫലങ്ങൾ.`,
    ok: "ശരി.",
  },
  mr: {
    greet: "काय जोडायचे आहे?",
    which: (item, options) => `कोणता ${item}? ${options}`,
    or: "किंवा",
    understood: "मला हे समजले:",
    total: "एकूण",
    confirm: "हे तुमच्या कार्टमध्ये जोडू का?",
    added: "तुमच्या कार्टमध्ये जोडले.",
    cancelled: "ठीक आहे, काहीही जोडले नाही.",
    missing: (item) => `${item} इथे उपलब्ध नाही.`,
    again: "माफ करा, मला समजले नाही. कृपया पुन्हा सांगा, किंवा तुमच्या निवडीवर टॅप करा.",
    offer: (name, price) => `${name} ${price} ला जोडू का?`,
    pair: (name, item) => `तुम्ही ${item} जोडाल तेव्हा प्रत्येक वेळी ${name} सुचवू का?`,
    saved: "जतन केले. What RationMart remembers मध्ये तुम्ही हे काढू शकता.",
    nothing: "यात मला कोणत्याही वस्तू सापडल्या नाहीत. असे सांगा: एक किलो टोमॅटो आणि दोन पाकिटे दूध.",
    search: (q) => `${q} साठी निकाल.`,
    ok: "ठीक आहे.",
  },
  bn: {
    greet: "কী যোগ করতে চান?",
    which: (item, options) => `কোন ${item}? ${options}`,
    or: "অথবা",
    understood: "আমি যা বুঝেছি:",
    total: "মোট",
    confirm: "এগুলো কি আপনার কার্টে যোগ করব?",
    added: "আপনার কার্টে যোগ করা হয়েছে।",
    cancelled: "ঠিক আছে, কিছু যোগ করা হয়নি।",
    missing: (item) => `${item} এখানে পাওয়া যাচ্ছে না।`,
    again: "দুঃখিত, বুঝতে পারিনি। আবার বলুন, অথবা আপনার পছন্দে ট্যাপ করুন।",
    offer: (name, price) => `${price} দামে ${name} যোগ করব?`,
    pair: (name, item) => `যখনই ${item} যোগ করবেন, ${name} মনে করিয়ে দেব?`,
    saved: "সেভ করা হয়েছে। What RationMart remembers-এ গিয়ে এটি সরাতে পারবেন।",
    nothing: "এতে কোনো জিনিস পাইনি। এভাবে বলুন: এক কেজি টমেটো আর দুই প্যাকেট দুধ।",
    search: (q) => `${q}-এর ফলাফল দেখাচ্ছি।`,
    ok: "ঠিক আছে।",
  },
  gu: {
    greet: "શું ઉમેરવું છે?",
    which: (item, options) => `કયું ${item}? ${options}`,
    or: "અથવા",
    understood: "મને આ સમજાયું:",
    total: "કુલ",
    confirm: "શું આ તમારા કાર્ટમાં ઉમેરું?",
    added: "તમારા કાર્ટમાં ઉમેર્યું.",
    cancelled: "ઠીક છે, કંઈ ઉમેર્યું નથી.",
    missing: (item) => `${item} અહીં ઉપલબ્ધ નથી.`,
    again: "માફ કરશો, મને સમજાયું નહીં. ફરી કહો, અથવા તમારી પસંદગી પર ટેપ કરો.",
    offer: (name, price) => `${price} માં ${name} ઉમેરું?`,
    pair: (name, item) => `તમે ${item} ઉમેરો ત્યારે દર વખતે ${name} સૂચવું?`,
    saved: "સાચવ્યું. What RationMart remembers માં તેને દૂર કરી શકો છો.",
    nothing: "આમાં કોઈ વસ્તુ મળી નહીં. આમ કહો: એક કિલો ટામેટાં અને બે પેકેટ દૂધ.",
    search: (q) => `${q} માટેનાં પરિણામો.`,
    ok: "ઠીક છે.",
  },
  pa: {
    greet: "ਤੁਸੀਂ ਕੀ ਜੋੜਨਾ ਚਾਹੁੰਦੇ ਹੋ?",
    which: (item, options) => `ਕਿਹੜਾ ${item}? ${options}`,
    or: "ਜਾਂ",
    understood: "ਮੈਂ ਇਹ ਸਮਝਿਆ:",
    total: "ਕੁੱਲ",
    confirm: "ਕੀ ਮੈਂ ਇਹ ਤੁਹਾਡੀ ਕਾਰਟ ਵਿੱਚ ਜੋੜ ਦਿਆਂ?",
    added: "ਤੁਹਾਡੀ ਕਾਰਟ ਵਿੱਚ ਜੋੜ ਦਿੱਤਾ।",
    cancelled: "ਠੀਕ ਹੈ, ਕੁਝ ਨਹੀਂ ਜੋੜਿਆ।",
    missing: (item) => `${item} ਇੱਥੇ ਉਪਲਬਧ ਨਹੀਂ ਹੈ।`,
    again: "ਮਾਫ਼ ਕਰਨਾ, ਮੈਨੂੰ ਸਮਝ ਨਹੀਂ ਆਇਆ। ਦੁਬਾਰਾ ਬੋਲੋ, ਜਾਂ ਆਪਣੀ ਚੋਣ 'ਤੇ ਟੈਪ ਕਰੋ।",
    offer: (name, price) => `${price} ਵਿੱਚ ${name} ਜੋੜਾਂ?`,
    pair: (name, item) => `ਜਦੋਂ ਵੀ ਤੁਸੀਂ ${item} ਜੋੜੋ, ਕੀ ਮੈਂ ${name} ਸੁਝਾਵਾਂ?`,
    saved: "ਸੰਭਾਲ ਲਿਆ। What RationMart remembers ਵਿੱਚ ਤੁਸੀਂ ਇਸਨੂੰ ਹਟਾ ਸਕਦੇ ਹੋ।",
    nothing: "ਇਸ ਵਿੱਚ ਕੋਈ ਚੀਜ਼ ਨਹੀਂ ਮਿਲੀ। ਇੰਝ ਬੋਲੋ: ਇੱਕ ਕਿਲੋ ਟਮਾਟਰ ਅਤੇ ਦੋ ਪੈਕਟ ਦੁੱਧ।",
    search: (q) => `${q} ਦੇ ਨਤੀਜੇ।`,
    ok: "ਠੀਕ ਹੈ।",
  },
  or: {
    greet: "କଣ ଯୋଡ଼ିବାକୁ ଚାହୁଁଛନ୍ତି?",
    which: (item, options) => `କେଉଁ ${item}? ${options}`,
    or: "କିମ୍ବା",
    understood: "ମୁଁ ଏହା ବୁଝିଲି:",
    total: "ମୋଟ",
    confirm: "ଏଗୁଡ଼ିକ ଆପଣଙ୍କ କାର୍ଟରେ ଯୋଡ଼ିବି କି?",
    added: "ଆପଣଙ୍କ କାର୍ଟରେ ଯୋଡ଼ାଗଲା।",
    cancelled: "ଠିକ ଅଛି, କିଛି ଯୋଡ଼ାଗଲା ନାହିଁ।",
    missing: (item) => `${item} ଏଠାରେ ମିଳୁନାହିଁ।`,
    again: "କ୍ଷମା କରନ୍ତୁ, ମୁଁ ବୁଝିପାରିଲି ନାହିଁ। ଦୟାକରି ପୁଣି କୁହନ୍ତୁ, କିମ୍ବା ଆପଣଙ୍କ ପସନ୍ଦରେ ଟ୍ୟାପ୍ କରନ୍ତୁ।",
    offer: (name, price) => `${price}ରେ ${name} ଯୋଡ଼ିବି କି?`,
    pair: (name, item) => `ଆପଣ ${item} ଯୋଡ଼ିଲେ ପ୍ରତିଥର ${name} ପରାମର୍ଶ ଦେବି କି?`,
    saved: "ସେଭ୍ ହେଲା। What RationMart remembers ରେ ଏହାକୁ ହଟାଇପାରିବେ।",
    nothing: "ଏଥିରେ କୌଣସି ଜିନିଷ ମିଳିଲା ନାହିଁ। ଏମିତି କୁହନ୍ତୁ: ଏକ କିଲୋ ଟମାଟୋ ଓ ଦୁଇ ପ୍ୟାକେଟ କ୍ଷୀର।",
    search: (q) => `${q} ପାଇଁ ଫଳାଫଳ।`,
    ok: "ଠିକ ଅଛି।",
  },
  ur: {
    greet: "آپ کیا شامل کرنا چاہیں گے؟",
    which: (item, options) => `کون سا ${item}؟ ${options}`,
    or: "یا",
    understood: "میں نے یہ سمجھا:",
    total: "کل",
    confirm: "کیا میں انہیں آپ کی کارٹ میں شامل کر دوں؟",
    added: "آپ کی کارٹ میں شامل کر دیا گیا۔",
    cancelled: "ٹھیک ہے، کچھ شامل نہیں کیا گیا۔",
    missing: (item) => `${item} یہاں دستیاب نہیں ہے۔`,
    again: "معاف کیجیے، میں سمجھ نہیں سکا۔ براہ کرم دوبارہ کہیں، یا اپنی پسند پر ٹیپ کریں۔",
    offer: (name, price) => `${price} میں ${name} بھی شامل کروں؟`,
    pair: (name, item) => `جب بھی آپ ${item} شامل کریں، کیا میں ${name} تجویز کروں؟`,
    saved: "محفوظ کر لیا۔ آپ اسے What RationMart remembers میں ہٹا سکتے ہیں۔",
    nothing: "مجھے اس میں کوئی چیز نہیں ملی۔ ایسے کہیں: ایک کلو ٹماٹر اور دو پیکٹ دودھ۔",
    search: (q) => `${q} کے نتائج۔`,
    ok: "ٹھیک ہے۔",
  },
};

/** The phrases for a language, with English for anything missing. */
export const phrasesFor = (lang: AssistantLang): Phrases => ({ ...EN, ...(PHRASES[lang] ?? {}) });

// Words for answering the assistant, in each language's script and in Latin letters.
export const YES_WORDS = [
  "yes", "yeah", "yep", "yup", "ok", "okay", "sure", "correct", "right", "confirm", "go ahead", "add them", "add it", "do it", "please do",
  "haan", "haa", "ha", "han", "ji", "ji haan", "theek hai", "thik hai", "kar do", "हाँ", "हां", "जी", "ठीक है", "ہاں", "جی", "ٹھیک ہے",
  "avunu", "sare", "అవును", "సరే", "aama", "aamaa", "sari", "ஆமா", "ஆமாம்", "சரி", "houdu", "ಹೌದು", "ಸರಿ", "athe", "sheri", "അതെ", "ശരി",
  "ho", "hoy", "हो", "होय", "ठीक आहे", "hyan", "হ্যাঁ", "হাঁ", "ঠিক আছে", "હા", "બરાબર", "ਹਾਂ", "ਠੀਕ ਹੈ", "ହଁ", "ଠିକ ଅଛି",
];
export const NO_WORDS = [
  "no", "nope", "nah", "cancel", "stop", "don't", "do not", "not now", "no thanks", "no thank you",
  "nahi", "nahin", "na", "mat", "नहीं", "ना", "मत", "نہیں", "نا", "vaddu", "kaadu", "ledu", "వద్దు", "కాదు", "లేదు",
  "venda", "vendam", "illa", "வேண்டாம்", "இல்லை", "beda", "ಬೇಡ", "ಇಲ್ಲ", "വേണ്ട", "ഇല്ല", "nako", "नको", "नाही", "না", "নয়", "চাই না",
  "ના", "નથી", "ਨਹੀਂ", "ਨਾ", "ନା", "ନାହିଁ",
];
export const SKIP_WORDS = ["skip", "none", "leave it", "leave", "chhodo", "chodo", "छोड़ो", "छोड़ दो", "vadilei", "వదిలేయ్", "விடு", "ಬಿಡಿ", "വിട്", "সরিয়ে দাও"];

/** Ordinals and numbers 1-5 people say when choosing ("the second", "do", "రెండు", "இரண்டு"). */
export const CHOICE_WORDS: Record<string, number> = {
  one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5,
  ek: 1, pehla: 1, pahla: 1, do: 2, dusra: 2, doosra: 2, teen: 3, tisra: 3, teesra: 3, char: 4, chaar: 4, paanch: 5, panch: 5,
  "एक": 1, "पहला": 1, "पहली": 1, "दो": 2, "दूसरा": 2, "दूसरी": 2, "तीन": 3, "तीसरा": 3, "तीसरी": 3, "चार": 4, "पांच": 5, "पाँच": 5,
  "ایک": 1, "پہلا": 1, "دو": 2, "دوسرا": 2, "تین": 3, "تیسرا": 3, "چار": 4, "پانچ": 5,
  oka: 1, okati: 1, modati: 1, rendu: 2, moodu: 3, mudu: 3, naalugu: 4, aidu: 5,
  "ఒకటి": 1, "ఒక": 1, "మొదటి": 1, "మొదటిది": 1, "రెండు": 2, "రెండవ": 2, "రెండోది": 2, "మూడు": 3, "మూడవ": 3, "నాలుగు": 4, "ఐదు": 5,
  onnu: 1, ondru: 1, irandu: 2, moonu: 3, naalu: 4, anju: 5,
  "ஒன்று": 1, "முதல்": 1, "இரண்டு": 2, "இரண்டாவது": 2, "மூன்று": 3, "மூன்றாவது": 3, "நான்கு": 4, "ஐந்து": 5,
  ondu: 1, eradu: 2, mooru: 3, naalku: 4,
  "ಒಂದು": 1, "ಮೊದಲ": 1, "ಮೊದಲನೆಯದು": 1, "ಎರಡು": 2, "ಎರಡನೆಯದು": 2, "ಮೂರು": 3, "ನಾಲ್ಕು": 4, "ಐದು": 5,
  randu: 2, moonnu: 3, anchu: 5,
  "ഒന്ന്": 1, "ആദ്യ": 1, "ആദ്യത്തേത്": 1, "രണ്ട്": 2, "രണ്ടാമത്തേത്": 2, "മൂന്ന്": 3, "നാല്": 4, "അഞ്ച്": 5,
  don: 2, paach: 5, "दोन": 2, "पहिला": 1, "दुसरा": 2, "तिसरा": 3, "पाच": 5,
  dui: 2, tin: 3, "এক": 1, "প্রথম": 1, "দুই": 2, "দ্বিতীয়": 2, "তিন": 3, "তৃতীয়": 3, "চার": 4, "পাঁচ": 5,
  be: 2, tran: 3, "એક": 1, "પહેલું": 1, "બે": 2, "બીજું": 2, "ત્રણ": 3, "ત્રીજું": 3, "ચાર": 4, "પાંચ": 5,
  ikk: 1, tinn: 3, panj: 5, "ਇੱਕ": 1, "ਪਹਿਲਾ": 1, "ਦੋ": 2, "ਦੂਜਾ": 2, "ਤਿੰਨ": 3, "ਤੀਜਾ": 3, "ਚਾਰ": 4, "ਪੰਜ": 5,
  eka: 1, tini: 3, "ଏକ": 1, "ପ୍ରଥମ": 1, "ଦୁଇ": 2, "ଦ୍ୱିତୀୟ": 2, "ତିନି": 3, "ତୃତୀୟ": 3, "ଚାରି": 4, "ପାଞ୍ଚ": 5,
};
