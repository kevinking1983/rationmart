/**
 * AI search (card "AI search", feature smart_search): a typed request ("breakfast things under
 * 100", "something for dal tadka", "party ke liye veg snacks") becomes catalogue searches, a price
 * limit, a veg filter and a one-line note in English (English only until the language upgrade, 25
 * Nov 2026, whatever language the request is in), in the SMART_SEARCH_SCHEMA shape, exactly as
 * shopping.ts smartSearch asks the model. Every search word is checked against the catalogue.
 */
import { EVAL_CASES, fail, frame, inCatalogue, prompts, supportTs } from "../lib/production.mjs";
import { applyCase, bareItem, caseStyle, evalGroup, expectTerms, GROUPS, pickItems } from "../lib/words.mjs";

const { SMART_SEARCH_SCHEMA } = prompts;

/**
 * Situations: how people ask (per script), the catalogue searches that answer them, what a scorer
 * accepts (eval.ts expect_any groups), and the topic for the note. The note is English; its Hindi and
 * Telugu wordings are kept for the language upgrade, when a native speaker has checked them.
 */
const S = (key, searches, expect, topic, say, { veg = false } = {}) => ({ key, searches, expect, topic, say, vegOk: veg });
const SITUATIONS = [
  S("breakfast", ["bread", "eggs", "poha", "oats", "corn flakes", "jam", "butter"], [["bread", "egg", "poha", "oats", "corn flakes", "cornflakes", "jam", "butter", "milk", "upma", "idli"]],
    { en: "Breakfast items", hi: "नाश्ते का सामान", te: "అల్పాహారం వస్తువులు" },
    { en: ["breakfast things", "something for breakfast", "quick breakfast ideas", "stuff for a morning breakfast"], hi: ["nashte ka saman", "subah ke nashte ke liye kuch", "breakfast ke liye kya hai"], te: ["tiffin ki kavalsinavi", "breakfast ki emaina", "morning tiffin items"], hiD: ["नाश्ते का सामान", "सुबह के नाश्ते के लिए कुछ"], teT: ["టిఫిన్‌కి కావలసినవి", "బ్రేక్‌ఫాస్ట్ వస్తువులు"] }, { veg: true }),
  S("dal_tadka", ["toor dal", "ghee", "cumin", "garlic", "tomato", "onion", "dry red chilli"], [["dal", "toor", "moong"], ["ghee", "oil"], ["cumin", "jeera", "garlic", "chilli", "tomato", "onion"]],
    { en: "Things for dal tadka", hi: "दाल तड़का का सामान", te: "దాల్ తడ్కా కోసం వస్తువులు" },
    { en: ["something for dal tadka", "what do I need for dal tadka", "dal tadka ingredients"], hi: ["dal tadka ka saman", "dal tadka banane ke liye kya chahiye"], te: ["dal tadka ki kavalsinavi", "dal tadka cheyyadaniki emi kavali"], hiD: ["दाल तड़का का सामान"], teT: ["దాల్ తడ్కా కోసం కావలసినవి"] }),
  S("sambar", ["toor dal", "tamarind", "sambar powder", "drumstick", "tomato", "onion", "curry leaves"], [["sambar", "toor", "dal", "tamarind"]],
    { en: "Things for sambar", hi: "सांभर का सामान", te: "సాంబార్ కోసం వస్తువులు" },
    { en: ["things for sambar", "sambar ingredients", "what do I need to make sambar"], hi: ["sambar ka saman", "sambar banane ke liye kya chahiye"], te: ["sambar ki kavalsinavi", "sambar cheyyali emi kavali"], hiD: ["सांभर का सामान"], teT: ["సాంబార్‌కి కావలసినవి"] }),
  S("biryani", ["basmati rice", "chicken", "biryani masala", "onion", "curd", "mint", "ghee"], [["basmati", "rice"], ["biryani masala", "masala", "chicken", "onion", "curd", "mint", "ghee"]],
    { en: "Things for biryani", hi: "बिरयानी का सामान", te: "బిర్యానీ కోసం వస్తువులు" },
    { en: ["biryani ingredients", "everything for a chicken biryani", "what do I need for biryani"], hi: ["biryani ka saman", "biryani banane ke liye saman"], te: ["biryani ki kavalsinavi", "biryani cheyyadaniki saamaanlu"], hiD: ["बिरयानी का सामान"], teT: ["బిర్యానీకి కావలసినవి"] }),
  S("party_snacks", ["chips", "namkeen", "biscuits", "soft drink", "popcorn"], [["chips", "namkeen", "biscuit", "bhujia", "snack", "cookies", "popcorn", "nachos", "drink"]],
    { en: "Party snacks", hi: "पार्टी के स्नैक्स", te: "పార్టీ స్నాక్స్" },
    { en: ["snacks for a party", "party snacks for kids", "things for a birthday party"], hi: ["party ke liye snacks", "party ka saman", "bacchon ki party ke liye kuch"], te: ["party ki snacks", "birthday party ki emaina", "party kosam tinadaniki"], hiD: ["पार्टी के लिए स्नैक्स"], teT: ["పార్టీకి స్నాక్స్"] }, { veg: true }),
  S("tea_time", ["tea", "milk", "sugar", "biscuits", "rusk"], [["tea", "rusk", "biscuit"], ["milk", "sugar", "biscuit", "rusk"]],
    { en: "Tea-time items", hi: "चाय के साथ का सामान", te: "టీ టైమ్ వస్తువులు" },
    { en: ["tea time snacks", "things for evening tea", "something to have with chai"], hi: ["chai ke saath kuch", "shaam ki chai ka saman"], te: ["tea tho tinadaniki emaina", "saayantram tea ki snacks"], hiD: ["चाय के साथ कुछ"], teT: ["టీతో తినడానికి ఏమైనా"] }, { veg: true }),
  S("tiffin", ["bread", "jam", "cheese", "biscuits", "juice"], [["bread", "jam", "cheese", "biscuit", "juice", "fruit", "cake"]],
    { en: "Lunch box items for kids", hi: "बच्चों के टिफ़िन का सामान", te: "పిల్లల టిఫిన్ వస్తువులు" },
    { en: ["kids lunch box items", "something for my son's tiffin", "school snack box things"], hi: ["bacchon ke tiffin ke liye", "school tiffin ka saman"], te: ["pillala tiffin box ki emaina", "school lunch box items"], hiD: ["बच्चों के टिफ़िन के लिए"], teT: ["పిల్లల టిఫిన్ బాక్స్ కోసం"] }, { veg: true }),
  S("healthy_snacks", ["almonds", "cashews", "dates", "makhana", "peanuts", "oats"], [["almond", "cashew", "date", "makhana", "peanut", "oats", "nut"]],
    { en: "Healthy snacks", hi: "हेल्दी स्नैक्स", te: "ఆరోగ్యకరమైన స్నాక్స్" },
    { en: ["healthy snacks", "something healthy to munch", "protein snacks for the gym"], hi: ["healthy snacks dikhao", "sehat ke liye kuch khane ko"], te: ["healthy snacks emaina", "aarogyaniki manchi snacks"], hiD: ["हेल्दी स्नैक्स"], teT: ["ఆరోగ్యకరమైన స్నాక్స్"] }, { veg: true }),
  S("fasting", ["sabudana", "peanuts", "rock salt", "potato", "dates"], [["sabudana", "sago", "rock salt", "peanut", "makhana", "date", "potato"]],
    { en: "Fasting food", hi: "व्रत का सामान", te: "ఉపవాసం ఆహారం" },
    { en: ["food for my fast", "navratri fasting items", "things I can eat on a vrat"], hi: ["vrat ka saman", "upvas ke liye kya hai", "navratri vrat ka khana"], te: ["upavasam ki emaina", "vratham ki tinadaniki"], hiD: ["व्रत का सामान", "उपवास के लिए कुछ"], teT: ["ఉపవాసానికి ఏమైనా"] }, { veg: true }),
  S("baking", ["maida", "sugar", "butter", "eggs", "baking powder", "cocoa"], [["maida", "flour", "baking powder", "cocoa", "butter", "sugar", "egg", "cake mix"]],
    { en: "Things for baking a cake", hi: "केक बनाने का सामान", te: "కేక్ చేయడానికి వస్తువులు" },
    { en: ["things to bake a cake", "chocolate cake ingredients", "baking stuff"], hi: ["cake banane ka saman", "ghar pe cake banana hai"], te: ["cake cheyyadaniki kavalsinavi", "intlo cake chestanu, emi kavali"], hiD: ["केक बनाने का सामान"], teT: ["కేక్ చేయడానికి కావలసినవి"] }),
  S("cleaning", ["detergent", "dishwash liquid", "floor cleaner", "toilet cleaner", "garbage bag"], [["detergent", "dishwash", "floor cleaner", "toilet cleaner", "cleaner", "phenyl", "garbage"]],
    { en: "Cleaning supplies", hi: "सफ़ाई का सामान", te: "శుభ్రపరిచే వస్తువులు" },
    { en: ["cleaning things for the house", "home cleaning supplies", "stuff to clean the kitchen and bathroom"], hi: ["safai ka saman", "ghar saaf karne ke liye kuch"], te: ["illu clean cheyyadaniki emaina", "cleaning items chupinchu"], hiD: ["सफ़ाई का सामान"], teT: ["ఇల్లు శుభ్రం చేయడానికి"] }),
  S("bath", ["soap", "shampoo", "toothpaste", "handwash"], [["soap", "shampoo", "toothpaste", "handwash", "body wash"]],
    { en: "Bath and personal care", hi: "नहाने का सामान", te: "స్నానం వస్తువులు" },
    { en: ["bathroom essentials", "bath things", "soap shampoo and stuff"], hi: ["nahane ka saman", "bathroom ka saman"], te: ["snanam ki kavalsinavi", "bathroom items"], hiD: ["नहाने का सामान"], teT: ["స్నానానికి కావలసినవి"] }),
  S("festival_sweets", ["sugar", "ghee", "cashews", "raisins", "besan", "cardamom"], [["sugar", "ghee", "cashew", "raisin", "besan", "cardamom", "jaggery"]],
    { en: "Things for festival sweets", hi: "त्योहार की मिठाई का सामान", te: "పండుగ స్వీట్ల కోసం వస్తువులు" },
    { en: ["diwali sweets ingredients", "things to make sweets at home", "stuff for making laddoos"], hi: ["diwali ki mithai ka saman", "ghar pe ladoo banane ka saman"], te: ["pandaga sweets ki kavalsinavi", "laddu cheyyadaniki saamaanlu"], hiD: ["दिवाली की मिठाई का सामान"], teT: ["పండగ స్వీట్లకు కావలసినవి"] }),
  S("cold_remedy", ["ginger", "tea", "honey", "lemon", "turmeric"], [["ginger", "honey", "lemon", "turmeric", "tea", "tulsi"]],
    { en: "Things for a cold", hi: "सर्दी-ज़ुकाम के लिए सामान", te: "జలుబుకు వస్తువులు" },
    { en: ["something for a cold and cough", "things for ginger tea when sick", "home remedy for a sore throat"], hi: ["sardi zukam ke liye kuch", "gale ki kharash ke liye"], te: ["jalubu ki emaina", "daggu ki intlo vaidyam"], hiD: ["सर्दी-ज़ुकाम के लिए कुछ"], teT: ["జలుబుకి ఏమైనా"] }),
  S("summer_drinks", ["lemon", "juice", "buttermilk", "soft drink", "water"], [["lemon", "juice", "buttermilk", "lassi", "drink", "water", "curd"]],
    { en: "Summer drinks", hi: "गर्मी के ड्रिंक्स", te: "వేసవి పానీయాలు" },
    { en: ["cool drinks for summer", "something cold to drink", "summer drinks"], hi: ["garmi ke liye thanda", "kuch thanda peene ko"], te: ["endakalam ki chalani drinks", "challaga taagadaniki emaina"], hiD: ["गर्मी के लिए ठंडा"], teT: ["వేసవికి చల్లని డ్రింక్స్"] }, { veg: true }),
  S("paneer_dinner", ["paneer", "capsicum", "onion", "tomato", "garam masala", "butter"], [["paneer"], ["capsicum", "onion", "tomato", "masala", "butter", "cream"]],
    { en: "Things for a paneer dinner", hi: "पनीर डिनर का सामान", te: "పనీర్ డిన్నర్ కోసం వస్తువులు" },
    { en: ["paneer dinner tonight", "things for paneer butter masala", "something for kadai paneer"], hi: ["aaj raat paneer banana hai", "paneer ki sabzi ka saman"], te: ["paneer curry ki kavalsinavi", "ratri paneer chestanu"], hiD: ["पनीर की सब्ज़ी का सामान"], teT: ["పనీర్ కూరకి కావలసినవి"] }),
  S("chicken_curry", ["chicken", "onion", "tomato", "ginger", "garlic", "chilli powder"], [["chicken"], ["onion", "tomato", "ginger", "garlic", "chilli", "masala"]],
    { en: "Things for chicken curry", hi: "चिकन करी का सामान", te: "చికెన్ కూర కోసం వస్తువులు" },
    { en: ["sunday chicken curry", "what do I need for chicken curry", "chicken curry ingredients"], hi: ["chicken curry ka saman", "aaj chicken banana hai"], te: ["kodi kura ki kavalsinavi", "chicken curry cheyyali"], hiD: ["चिकन करी का सामान"], teT: ["చికెన్ కూరకి కావలసినవి"] }),
  S("weekly_veg", ["tomato", "onion", "potato", "carrot", "beans", "lady finger"], [["tomato", "onion", "potato", "carrot", "bean", "lady finger", "okra", "brinjal", "cabbage"]],
    { en: "Vegetables for the week", hi: "हफ़्ते भर की सब्ज़ियाँ", te: "వారానికి కూరగాయలు" },
    { en: ["vegetables for the week", "weekly veggies", "fresh sabzi for the week"], hi: ["hafte bhar ki sabzi", "taazi sabziyan dikhao"], te: ["vaaraniki kuragayalu", "fresh kuragayalu chupinchu"], hiD: ["हफ़्ते भर की सब्ज़ी"], teT: ["వారానికి కూరగాయలు"] }),
  S("fruits", ["banana", "apple", "orange", "grapes", "papaya"], [["banana", "apple", "orange", "grape", "papaya", "mango", "fruit"]],
    { en: "Fresh fruits", hi: "ताज़े फल", te: "తాజా పండ్లు" },
    { en: ["fresh fruits", "fruits for the kids", "some seasonal fruit"], hi: ["taaze phal", "bacchon ke liye phal"], te: ["fresh pandlu", "pillala kosam pandlu"], hiD: ["ताज़े फल"], teT: ["తాజా పండ్లు"] }),
  S("dry_fruit_gift", ["almonds", "cashews", "raisins", "dates"], [["almond", "cashew", "raisin", "date", "dry fruit", "pista"]],
    { en: "Dry fruits for gifting", hi: "तोहफ़े के लिए ड्राई फ्रूट्स", te: "బహుమతికి డ్రై ఫ్రూట్స్" },
    { en: ["dry fruits to gift", "a dry fruit pack for diwali", "nuts for a gift box"], hi: ["gift ke liye dry fruits", "diwali ke liye meva"], te: ["gift ki dry fruits", "pandaga ki dry fruits"], hiD: ["तोहफ़े के लिए मेवा"], teT: ["బహుమతికి డ్రై ఫ్రూట్స్"] }, { veg: true }),
  S("upma", ["sooji", "onion", "green chilli", "curry leaves", "mustard seeds"], [["sooji", "rava", "semolina", "suji"]],
    { en: "Things for upma", hi: "उपमा का सामान", te: "ఉప్మా కోసం వస్తువులు" },
    { en: ["upma ingredients", "what do I need for upma"], hi: ["upma ka saman", "upma banane ke liye"], te: ["upma ki kavalsinavi", "upma cheyyali"], hiD: ["उपमा का सामान"], teT: ["ఉప్మాకి కావలసినవి"] }),
  S("dosa", ["idli dosa batter", "coconut", "curry leaves", "urad dal"], [["batter", "dosa", "idli", "urad", "rice"]],
    { en: "Things for dosa", hi: "डोसा का सामान", te: "దోశ కోసం వస్తువులు" },
    { en: ["dosa for tomorrow morning", "things for idli and dosa", "dosa batter and chutney stuff"], hi: ["dosa ka saman", "kal subah dosa banana hai"], te: ["dosa ki kavalsinavi", "repu udayam dosalu"], hiD: ["डोसा का सामान"], teT: ["దోశకి కావలసినవి"] }),
  S("pasta", ["pasta", "cheese", "tomato ketchup", "capsicum"], [["pasta", "macaroni", "penne"]],
    { en: "Things for pasta", hi: "पास्ता का सामान", te: "పాస్తా కోసం వస్తువులు" },
    { en: ["pasta night", "things to make pasta", "cheesy pasta for the kids"], hi: ["pasta banane ka saman", "bacchon ke liye pasta"], te: ["pasta cheyyadaniki emi kavali", "pillala kosam pasta"], hiD: ["पास्ता का सामान"], teT: ["పాస్తా కోసం కావలసినవి"] }, { veg: true }),
  S("fish_fry", ["fish", "chilli powder", "turmeric", "lemon"], [["fish"], ["chilli", "turmeric", "lemon", "masala", "oil"]],
    { en: "Things for fish fry", hi: "मछली फ्राई का सामान", te: "చేపల వేపుడు కోసం వస్తువులు" },
    { en: ["fish fry for dinner", "things for fish fry"], hi: ["machli fry ka saman"], te: ["chepala vepudu ki kavalsinavi"], hiD: ["मछली फ्राई का सामान"], teT: ["చేపల వేపుడుకి కావలసినవి"] }),
  S("pooja", ["ghee", "coconut", "jaggery", "dates"], [["ghee", "coconut", "jaggery", "date", "flower", "sugar"]],
    { en: "Things for a pooja", hi: "पूजा का सामान", te: "పూజ కోసం వస్తువులు" },
    { en: ["things for a pooja at home", "pooja items for the festival"], hi: ["pooja ka saman", "ghar pe pooja hai"], te: ["pooja ki kavalsinavi", "intlo vratham undi, pooja saamaanlu"], hiD: ["पूजा का सामान"], teT: ["పూజకి కావలసినవి"] }),
];
for (const s of SITUATIONS) for (const t of s.searches) if (!inCatalogue(t)) fail(`smart_search: "${t}" (${s.key}) is not a word of any catalogue product`);

const PRICE = {
  en: ["under {p}", "below {p} rupees", "under ₹{p}", "less than {p} rupees", "within {p}"],
  hi: ["{p} se kam", "{p} rupaye tak", "{p} ke andar"],
  te: ["{p} lopu", "{p} rupayala lopala", "{p} lopala"],
  hiD: ["{p} से कम", "{p} रुपये तक"],
  teT: ["{p} లోపు", "{p} రూపాయల లోపు"],
};
const VEG = { en: ["veg only", "only vegetarian", "pure veg"], hi: ["sirf veg", "veg wale hi"], te: ["veg matrame", "veg vi matrame"], hiD: ["सिर्फ़ वेज"], teT: ["వెజ్ మాత్రమే"] };
const ITEM_ASK = {
  en: ["cheap {x}", "{x}", "good {x}", "best {x} for daily use", "{x} for the family"],
  hi: ["sasta {x}", "{x} chahiye", "accha {x}", "roz ke liye {x}"],
  te: ["cheap {x}", "manchi {x}", "{x} kavali", "roju vaadaka ki {x}"],
  hiD: ["सस्ता {x}", "अच्छा {x}"],
  teT: ["మంచి {x}", "చౌక {x}"],
};
const NOTE = {
  en: { price: (p) => ` under ₹${p}`, veg: " (veg)" },
  hi: { price: (p) => `, ₹${p} से कम`, veg: " (शाकाहारी)" },
  te: { price: (p) => `, ₹${p} లోపు`, veg: " (శాకాహారం)" },
};
const NOTE_ITEM = { en: (x) => `${x[0].toUpperCase()}${x.slice(1)}` };

const GROUP_WEIGHTS = [["en", 34], ["hi_latn", 22], ["te_latn", 22], ["hi_deva", 11], ["te_telu", 11]];
const heldOut = (list, i) => list.length >= 3 && i % 3 === 2;
const choose = (r, list, split) => {
  const idx = list.map((_, i) => i).filter((i) => (split === "test" ? heldOut(list, i) : !heldOut(list, i)));
  return list[r.pick(idx.length ? idx : list.map((_, i) => i))];
};

export default {
  name: "smart_search",
  card: "AI search",
  production: "smart_search",
  label: "AI search: a request becomes catalogue searches",
  schema: SMART_SEARCH_SCHEMA,
  maxTokens: 1000,
  scorer: "smart_search",
  counts: { train: 500, test: 45 },
  groups: Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, g.label])),

  make(r, { split }) {
    const groupKey = r.weighted(GROUP_WEIGHTS);
    const s = GROUPS[groupKey].script;
    const lang = r.weighted(GROUPS[groupKey].langs);
    // The note is English whatever the request's language (English only until the language upgrade).
    const noteLang = "en";
    let query;
    let searches;
    let expect;
    let topic;
    let vegOk;
    let kind;
    if (r.chance(0.3)) {
      // One kind of product, often with a price limit ("sasta atta 300 se kam").
      const [it] = pickItems(r, 1, s);
      const b = bareItem(r, it, s, { brandP: 0.1 });
      query = choose(r, ITEM_ASK[s], split).replace("{x}", b.said);
      const brand = b.answer.search_terms.find((x) => it.brands.includes(x));
      searches = [brand ? `${brand} ${it.en}` : it.en];
      expect = [expectTerms(it)];
      topic = { en: NOTE_ITEM.en(it.en), hi: `${it.hiD[0]?.split("|")[0] ?? it.en} की खोज`, te: `${it.teT[0]?.split("|")[0] ?? it.en} కోసం శోధన` };
      vegOk = false;
      kind = "one_item";
    } else {
      const sit = r.pick(SITUATIONS);
      query = choose(r, sit.say[s], split);
      searches = [...sit.searches];
      expect = sit.expect;
      topic = sit.topic;
      vegOk = sit.vegOk;
      kind = sit.key;
    }
    const price = r.chance(0.35) ? r.pick([50, 100, 150, 200, 250, 300, 500]) : null;
    const veg = vegOk && r.chance(0.3);
    if (veg) searches = searches.filter((x) => !["eggs", "chicken", "fish", "mutton"].includes(x));
    if (veg) query = r.chance(0.5) ? `${query}, ${r.pick(VEG[s])}` : `${r.pick(VEG[s])} ${query}`;
    if (price) query = `${query}${r.chance(0.3) ? ", " : " "}${r.pick(PRICE[s]).replace("{p}", price)}`;
    query = applyCase(query, caseStyle(r, s), true);
    const note = `${topic[noteLang]}${veg ? NOTE[noteLang].veg : ""}${price ? NOTE[noteLang].price(price) : ""}`;
    const answer = { searches, max_price_rupees: price, veg_only: veg, note };
    const { system, user } = frame.smart_search(query);
    const q = user.replace(/^<request>\n|\n<\/request>$/g, "");
    return {
      group: groupKey,
      kind,
      lang,
      system,
      user,
      answer,
      case: { name: `${GROUPS[groupKey].label}: ${kind}`, query: q, lang, expect_any: expect, max_price_rupees: price, veg_only: veg, ...(searches.length >= 3 ? { min_searches: 2 } : {}) },
    };
  },

  evalCases() {
    return EVAL_CASES.smart_search.map((c) => {
      const { system, user } = frame.smartSearchEval(c.query);
      return { name: c.name, group: evalGroup(c.lang, c.query), kind: "eval", lang: c.lang, scorer: "smart_search", case: c, system, user };
    });
  },

  check(ex) {
    if (supportTs.hasNativeScript(ex.answer.note)) return `note not in English: ${ex.answer.note}`;
    if (!ex.answer.searches.length || ex.answer.searches.length > 8) return "one to eight searches";
    return null;
  },

  testProblem(t) {
    const { system, user } = frame.smartSearchEval(t.case.query);
    return system === t.messages[0].content && user === t.messages[1].content ? null : "eval.ts would send a different request for this case";
  },

  review(ex) {
    const a = ex.answer;
    return {
      said: ex.user.replace(/^<request>\n|\n<\/request>$/g, ""),
      understood: `searches: ${a.searches.join(", ")}${a.max_price_rupees ? ` | under Rs ${a.max_price_rupees}` : ""}${a.veg_only ? " | veg only" : ""}`,
      written: a.note,
    };
  },
};
