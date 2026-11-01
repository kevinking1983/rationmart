/**
 * The admin assistant's drafts (card "Admin assistant"): a product description, a product's Telugu
 * and Hindi names, an offer text, an announcement or a message to a supplier, for the manager to edit
 * and use, in the ADMIN_DRAFT_SCHEMA shape. The request is captured from production's own admin.ts
 * answering a made-up request with the catalogue's products and a made-up supplier record:
 * ADMIN_DRAFT_SYSTEM(what to draft) and `<request>{asked, details, languages}</request>` plus
 * `<facts>…</facts>`, exactly as admin.ts sends them. (A support reply drafted from the assistant is
 * the support_reply_draft feature's request and is trained there.)
 *
 * English, and Telugu and Hindi in their own scripts where asked (admin.ts sends those to the local
 * model when it is the only provider on the route). The right drafts use no number that is not in
 * the request or the facts, as production checks (admin.ts: "numbers not in the request"); scored
 * with that check plus: one draft per language asked, in that language's script, the product's
 * accepted Telugu and Hindi names, the product or supplier named, the offer's percentage given
 * (score.py "admin_draft"). A native speaker checks the Telugu and Hindi texts
 * (samples_for_review.csv).
 */
import { adminRead, LOCATIONS, productFor, readFunctions, runAdmin, someToday, SUPPLIERS, supplierRecord } from "../lib/admin_world.mjs";
import { fail, figures, prompts } from "../lib/production.mjs";
import { byEn } from "../lib/words.mjs";

const { ADMIN_DRAFT_SCHEMA } = prompts;
const first = (f) => f.split("|")[0];
const rs = (n) => `Rs ${Number(n).toLocaleString("en-IN")}`;

// ---------------------------------------------------------------------------------------------
// Products: what they are used for, in English, Hindi and Telugu
// ---------------------------------------------------------------------------------------------
const USES = [
  [/dal$/, "Cook it for everyday dal, sambar or khichdi.", "रोज़ की दाल, सांभर या खिचड़ी के लिए।", "రోజూ పప్పు, సాంబారు లేదా కిచిడీ కోసం."],
  [/rice$/, "Good for everyday meals, pulao and biryani.", "रोज़ के खाने, पुलाव और बिरयानी के लिए।", "రోజువారీ భోజనం, పులావ్, బిర్యానీ కోసం."],
  [/^atta$/, "For soft rotis, chapatis and parathas.", "नरम रोटी, चपाती और पराठे के लिए।", "మెత్తని చపాతీలు, రోటీల కోసం."],
  [/^(besan|sooji|maida)$/, "Use it for pakodas, upma, halwa and more.", "पकौड़े, उपमा और हलवे के लिए।", "పకోడీలు, ఉప్మా, హల్వా కోసం."],
  [/oil$/, "For everyday cooking, tadka and frying.", "रोज़ के खाने, तड़के और तलने के लिए।", "రోజువారీ వంటకు, తాలింపుకు, వేపుడుకు."],
  [/^ghee$/, "Use it for tadka, sweets and on hot rotis.", "तड़के, मिठाई और गरम रोटी के लिए।", "తాలింపుకు, స్వీట్లకు, వేడి అన్నంలోకి."],
  [/^(turmeric|chilli powder|cumin|mustard seeds|garam masala|coriander powder|tamarind)$/, "Adds flavour to curries, dals and tadka.", "सब्ज़ी, दाल और तड़के में स्वाद के लिए।", "కూరలకు, పప్పుకు, తాలింపుకు రుచి కోసం."],
  [/^(sugar|salt|jaggery)$/, "For everyday cooking, tea and sweets.", "रोज़ के खाने, चाय और मिठाई के लिए।", "రోజువారీ వంటకు, టీకి, స్వీట్లకు."],
  [/^(milk|curd|buttermilk)$/, "For tea, coffee and everyday meals.", "चाय, कॉफ़ी और रोज़ के खाने के लिए।", "టీ, కాఫీకి, రోజువారీ భోజనానికి."],
  [/^(paneer|butter|cheese)$/, "For curries, snacks and sandwiches.", "सब्ज़ी, नाश्ते और सैंडविच के लिए।", "కూరలకు, స్నాక్స్‌కు, శాండ్‌విచ్‌లకు."],
  [/^eggs$/, "For breakfast, omelettes and curries.", "नाश्ते, ऑमलेट और करी के लिए।", "బ్రేక్‌ఫాస్ట్, ఆమ్లెట్, కూరల కోసం."],
  [/^(almonds|cashews|raisins|dates|peanuts)$/, "Eat them as a snack or add them to sweets, kheer and halwa.", "नाश्ते में खाएँ या मिठाई, खीर और हलवे में डालें।", "స్నాక్‌గా తినండి లేదా స్వీట్లు, పాయసంలో వేయండి."],
  [/^tea$/, "For a fresh cup of tea at home.", "घर पर ताज़ी चाय के लिए।", "ఇంట్లో తాజా టీ కోసం."],
  [/^coffee$/, "For a fresh cup of coffee at home.", "घर पर ताज़ी कॉफ़ी के लिए।", "ఇంట్లో తాజా కాఫీ కోసం."],
  [/^poha$/, "For a quick poha breakfast or chivda.", "झटपट पोहे और चिवड़े के लिए।", "త్వరగా అటుకుల ఉప్మా కోసం."],
];
const KIND_USES = {
  veg: ["A fresh vegetable for everyday curries, sabzi and salads.", "रोज़ की सब्ज़ी और सलाद के लिए ताज़ा।", "రోజువారీ కూరలకు, సలాడ్‌లకు తాజాగా."],
  leafy: ["Fresh greens for curries, dal and chutney.", "सब्ज़ी, दाल और चटनी के लिए ताज़ा।", "కూరలు, పప్పు, పచ్చడి కోసం తాజాగా."],
  fruit_count: ["Fresh fruit to eat as it is or in juices and salads.", "ऐसे ही खाने या जूस के लिए ताज़ा फल।", "అలాగే తినడానికి లేదా జ్యూస్‌కి తాజా పండు."],
  fruit_weight: ["Fresh fruit to eat as it is or in juices and salads.", "ऐसे ही खाने या जूस के लिए ताज़ा फल।", "అలాగే తినడానికి లేదా జ్యూస్‌కి తాజా పండు."],
};
const DEFAULT_USE = ["For everyday use at home.", "घर के रोज़ के इस्तेमाल के लिए।", "ఇంటి రోజువారీ వాడకానికి."];
const usesOf = (it) => USES.find(([re]) => re.test(it.en))?.slice(1) ?? KIND_USES[it.kind] ?? DEFAULT_USE;
const STORE = (it) => (/^(milk|curd|buttermilk|paneer|butter|cheese)$/.test(it.en) ? "Keep it refrigerated." : ["grain", "spice", "nuts", "oil", "ghee"].includes(it.kind) ? "Store it in a cool, dry place." : "");

const DESCRIBE_ITEMS = ["toor dal", "moong dal", "urad dal", "chana dal", "atta", "sooji", "besan", "sugar", "jaggery", "rice", "basmati rice", "sona masoori rice", "sunflower oil", "groundnut oil", "coconut oil", "mustard oil", "ghee", "milk", "curd", "paneer", "butter", "eggs", "tea", "coffee", "turmeric", "chilli powder", "cumin", "garam masala", "tamarind", "almonds", "cashews", "peanuts", "poha", "onion", "tomato", "potato", "spinach", "lady finger", "banana", "apple", "mango", "coconut"]
  .map((e) => byEn.get(e)).filter((it) => it && it.hiD.length && it.teT.length);

// ---------------------------------------------------------------------------------------------
// What managers ask for, and the right drafts
// ---------------------------------------------------------------------------------------------
const ASK = {
  product_description: {
    en: ["Write a product description for {item}", "draft a description of {item} for the app", "describe {item} for the catalogue", "product text for {item}"],
    hi: ["{item} ka description likho", "{item} ke liye product description banao", "{item} ki details likh do app ke liye"],
    te: ["{item} ki description raayi", "{item} kosam product description raasi ivvu", "{item} gurinchi app lo description raayi"],
  },
  regional_names: {
    en: ["Give Telugu and Hindi names for {item}", "what is {item} called in Telugu and Hindi", "regional names for {item}", "Hindi and Telugu name of {item}"],
    hi: ["{item} ka telugu aur hindi naam batao", "{item} ke regional names do", "{item} ka hindi aur telugu naam"],
    te: ["{item} ki telugu, hindi perlu ivvu", "{item} regional names cheppu", "{item} ni telugu, hindi lo emantaru"],
  },
};
const LANG_ASK = { te: { en: " in English and Telugu", hi: ", Telugu mein bhi", te: ", Telugu lo kuda" }, hi: { en: " in English and Hindi", hi: ", Hindi mein bhi", te: ", Hindi lo kuda" } };

const OFFERS = [
  { said: { en: "{p}% off on all dals this weekend", hi: "is weekend sab dal pe {p}% off", te: "ee weekend anni pappulu meeda {p}% off" }, en: "This weekend: {p}% off on all dals at RATION.", hi: "इस वीकेंड सभी दालों पर {p}% की छूट!", te: "ఈ వీకెండ్ అన్ని పప్పులపై {p}% తగ్గింపు!" },
  { said: { en: "{p}% off on cooking oil for Diwali", hi: "Diwali pe tel pe {p}% discount", te: "Diwali ki nune meeda {p}% discount" }, en: "Diwali offer: {p}% off on cooking oil at RATION.", hi: "दिवाली ऑफ़र: खाने के तेल पर {p}% की छूट!", te: "దీపావళి ఆఫర్: వంట నూనెపై {p}% తగ్గింపు!" },
  { said: { en: "Sankranti offer, {p}% off on dry fruits", hi: "Sankranti offer, dry fruits pe {p}% off", te: "Sankranti offer, dry fruits meeda {p}% off" }, en: "Sankranti offer: {p}% off on dry fruits at RATION.", hi: "संक्रांति ऑफ़र: ड्राई फ्रूट्स पर {p}% की छूट!", te: "సంక్రాంతి ఆఫర్: డ్రై ఫ్రూట్స్‌పై {p}% తగ్గింపు!" },
  { said: { en: "{p}% off on fruits and vegetables today", hi: "aaj phal aur sabzi pe {p}% off", te: "ivala pandlu, kuragayala meeda {p}% off" }, en: "Today only: {p}% off on fruits and vegetables at RATION.", hi: "सिर्फ़ आज: फल और सब्ज़ियों पर {p}% की छूट!", te: "ఈరోజు మాత్రమే: పండ్లు, కూరగాయలపై {p}% తగ్గింపు!" },
  { said: { en: "Ugadi special, {p}% off on rice", hi: "Ugadi special, chawal pe {p}% off", te: "Ugadi special, biyyam meeda {p}% off" }, en: "Ugadi special: {p}% off on rice at RATION.", hi: "उगादी स्पेशल: चावल पर {p}% की छूट!", te: "ఉగాది స్పెషల్: బియ్యంపై {p}% తగ్గింపు!" },
  { said: { en: "{p}% off on snacks this week", hi: "is hafte snacks pe {p}% off", te: "ee vaaram snacks meeda {p}% off" }, en: "This week: {p}% off on snacks at RATION.", hi: "इस हफ़्ते स्नैक्स पर {p}% की छूट!", te: "ఈ వారం స్నాక్స్‌పై {p}% తగ్గింపు!" },
  { said: { en: "Dussehra offer, {p}% off on sweets", hi: "Dussehra offer, mithai pe {p}% off", te: "Dasara offer, sweets meeda {p}% off" }, en: "Dussehra offer: {p}% off on sweets at RATION.", hi: "दशहरा ऑफ़र: मिठाइयों पर {p}% की छूट!", te: "దసరా ఆఫర్: స్వీట్లపై {p}% తగ్గింపు!" },
  { said: { en: "{p}% off on tea and coffee this weekend", hi: "is weekend chai aur coffee pe {p}% off", te: "ee weekend tea, coffee meeda {p}% off" }, en: "This weekend: {p}% off on tea and coffee at RATION.", hi: "इस वीकेंड चाय और कॉफ़ी पर {p}% की छूट!", te: "ఈ వీకెండ్ టీ, కాఫీపై {p}% తగ్గింపు!" },
];
const OFFER_TAIL = { en: ["Order now on the RATION app.", "Order on the app today."], hi: ["RATION ऐप पर अभी ऑर्डर करें।"], te: ["RATION యాప్‌లో ఇప్పుడే ఆర్డర్ చేయండి."] };
const OFFER_ASK = { en: ["Write an offer text: {d}", "draft an offer message, {d}", "offer banner text: {d}", "write a short offer, {d}"], hi: ["offer ka message likho, {d}", "{d}, iska offer text banao", "offer banner likh do: {d}"], te: ["offer text raayi, {d}", "{d}, deeniki offer message raayi", "offer banner raasi ivvu: {d}"] };

const ANNOUNCEMENTS = [
  { said: { en: "{loc} will be closed on Sunday", hi: "{loc} Sunday ko band rahega", te: "{loc} Sunday close untundi" }, loc: true,
    en: "Our {loc} store will be closed on Sunday. Please place your orders before then. Thank you for understanding.", hi: "हमारा {loc} स्टोर रविवार को बंद रहेगा। कृपया पहले से ऑर्डर कर लें।", te: "మా {loc} స్టోర్ ఆదివారం మూసి ఉంటుంది. దయచేసి ముందుగానే ఆర్డర్ చేసుకోండి." },
  { said: { en: "deliveries may be late today because of heavy rain", hi: "baarish ki wajah se aaj delivery late ho sakti hai", te: "varsham valla ivala delivery late avvachu" },
    en: "Deliveries may be late today because of heavy rain. Thank you for your patience.", hi: "आज भारी बारिश की वजह से डिलीवरी में देर हो सकती है। धैर्य रखने के लिए धन्यवाद।", te: "ఈరోజు భారీ వర్షం వల్ల డెలివరీ ఆలస్యం కావచ్చు. ఓపికగా ఉన్నందుకు ధన్యవాదాలు." },
  { said: { en: "from tomorrow {loc} opens at 7 am", hi: "kal se {loc} subah 7 baje khulega", te: "repati nundi {loc} udayam 7 ki open avutundi" }, loc: true,
    en: "From tomorrow, our {loc} store opens at 7 am.", hi: "कल से हमारा {loc} स्टोर सुबह 7 बजे खुलेगा।", te: "రేపటి నుంచి మా {loc} స్టోర్ ఉదయం 7 గంటలకు తెరుచుకుంటుంది." },
  { said: { en: "the app will be down for maintenance tonight", hi: "aaj raat app maintenance ke liye band rahega", te: "ee roju raatri app maintenance kosam band untundi" },
    en: "The RATION app will be down for maintenance tonight. Please place your orders before then.", hi: "आज रात RATION ऐप रखरखाव के लिए बंद रहेगा। कृपया उससे पहले ऑर्डर कर लें।", te: "ఈ రాత్రి RATION యాప్ మెయింటెనెన్స్ కోసం పనిచేయదు. దయచేసి ముందుగానే ఆర్డర్ చేసుకోండి." },
  { said: { en: "there is a staff meeting on Monday at 9 am", hi: "Monday subah 9 baje staff meeting hai", te: "Monday udayam 9 ki staff meeting undi" }, staff: true,
    en: "Staff meeting on Monday at 9 am. Please be on time.", hi: "सोमवार सुबह 9 बजे स्टाफ़ मीटिंग है। कृपया समय पर आएँ।", te: "సోమవారం ఉదయం 9 గంటలకు స్టాఫ్ మీటింగ్ ఉంది. దయచేసి సమయానికి రండి." },
  { said: { en: "our new store opens next week", hi: "agle hafte hamara naya store khul raha hai", te: "vachhe vaaram mana kotha store open avutundi" },
    en: "Our new store opens next week. Watch the app for the date.", hi: "अगले हफ़्ते हमारा नया स्टोर खुल रहा है। तारीख़ के लिए ऐप देखते रहें।", te: "వచ్చే వారం మా కొత్త స్టోర్ ప్రారంభమవుతోంది. తేదీ కోసం యాప్ చూస్తూ ఉండండి." },
  { said: { en: "{loc} will close early at 8 pm on Diwali", hi: "Diwali ko {loc} raat 8 baje jaldi band hoga", te: "Diwali roju {loc} raatri 8 ki tondaraga close avutundi" }, loc: true,
    en: "On Diwali, our {loc} store will close early, at 8 pm.", hi: "दिवाली पर हमारा {loc} स्टोर रात 8 बजे जल्दी बंद होगा।", te: "దీపావళి రోజు మా {loc} స్టోర్ రాత్రి 8 గంటలకే మూసివేస్తాం." },
];
const ANNOUNCE_ASK = { en: ["Draft an announcement that {d}", "write an announcement for customers: {d}", "write a notice: {d}", "make an announcement, {d}"], hi: ["announcement likho ki {d}", "customers ke liye announcement likho, {d}", "ek announcement banao: {d}"], te: ["announcement raayi, {d}", "customers ki announcement raayi, {d}", "oka announcement raasi ivvu: {d}"] };

const SUPPLIER_TOPICS = [
  { key: "late", said: { en: "their late deliveries", hi: "late delivery ke baare mein", te: "late deliveries gurinchi" } },
  { key: "pending", said: { en: "sending the pending orders quickly", hi: "pending orders jaldi bhejo", te: "pending orders tondaraga pampandi" } },
  { key: "damaged", said: { en: "damaged packets in the last delivery", hi: "pichli delivery mein damaged packets", te: "last delivery lo damaged packets gurinchi" } },
  { key: "prices", said: { en: "why their prices went up", hi: "daam kyun badhe", te: "dharalu enduku perigayi" } },
  { key: "claims", said: { en: "settling the open claims", hi: "pending claims clear karo", te: "pending claims settle cheyyandi" } },
  { key: "short", said: { en: "short supply in the last order", hi: "pichle order mein kam maal aaya", te: "last order lo takkuva saruku vachindi" } },
];
const SUPPLIER_ASK = { en: ["Write a message to {s} about {d}", "draft a WhatsApp to {s}: {d}", "message {s} about {d}", "email {s} regarding {d}"], hi: ["{s} ko message likho, {d}", "{s} ke liye message banao: {d}", "{s} ko WhatsApp likho, {d}"], te: ["{s} ki message pampu, {d}", "{s} ki message raayi: {d}", "{s} ki WhatsApp raayi, {d}"] };

/** The message to a supplier, from the facts admin.ts sent ({ supplier: {...} }). */
const supplierText = (key, s, lang) => {
  const pos = s.open_orders.map((o) => o.po_number);
  const overdue = s.open_orders.find((o) => o.overdue);
  const T = {
    late: {
      en: `Dear ${s.name}, ${s.late_deliveries_90d} of your recent deliveries came late. Please let us know how you will keep to your lead time of ${s.lead_time_days} ${s.lead_time_days === 1 ? "day" : "days"}. Thank you, RATION Buying`,
      hi: `नमस्ते ${s.name}, आपकी हाल की ${s.late_deliveries_90d} डिलीवरी देर से आईं। कृपया बताइए कि आप ${s.lead_time_days} दिन के लीड टाइम का पालन कैसे करेंगे। धन्यवाद, RATION`,
      te: `నమస్తే ${s.name}, మీ ఇటీవలి డెలివరీలలో ${s.late_deliveries_90d} ఆలస్యంగా వచ్చాయి. ${s.lead_time_days} రోజుల లీడ్ టైమ్‌ని ఎలా పాటిస్తారో దయచేసి తెలియజేయండి. ధన్యవాదాలు, RATION`,
    },
    pending: {
      en: `Dear ${s.name}, please send the goods for ${pos.length > 1 ? `${pos.slice(0, -1).join(", ")} and ${pos[pos.length - 1]}` : pos[0]} as soon as possible${overdue ? ` (${overdue.po_number} was expected on ${overdue.expected_at})` : ""}. Kindly confirm the delivery date. Thank you, RATION Buying`,
      hi: `नमस्ते ${s.name}, कृपया ${pos.join(" और ")} का माल जल्द से जल्द भेजें और डिलीवरी की तारीख़ बताएँ। धन्यवाद, RATION`,
      te: `నమస్తే ${s.name}, దయచేసి ${pos.join(", ")} సరుకును వీలైనంత త్వరగా పంపండి, డెలివరీ తేదీ తెలియజేయండి. ధన్యవాదాలు, RATION`,
    },
    damaged: {
      en: `Dear ${s.name}, some packets in your last delivery arrived damaged. Please check the packing and let us know how you will replace them.${s.claims_open ? ` We have ${s.claims_open} open ${s.claims_open === 1 ? "claim" : "claims"} with you for ${rs(s.claims_open_amount_rupees)}.` : ""} Thank you, RATION Buying`,
      hi: `नमस्ते ${s.name}, आपकी पिछली डिलीवरी में कुछ पैकेट खराब आए। कृपया पैकिंग जाँचें और बताएँ कि आप इन्हें कैसे बदलेंगे। धन्यवाद, RATION`,
      te: `నమస్తే ${s.name}, మీ చివరి డెలివరీలో కొన్ని ప్యాకెట్లు పాడైపోయి వచ్చాయి. దయచేసి ప్యాకింగ్ చూసి, వాటిని ఎలా మారుస్తారో తెలియజేయండి. ధన్యవాదాలు, RATION`,
    },
    prices: {
      en: `Dear ${s.name}, we see higher prices on your recent bills. Could you please share the reason and your current price list? Thank you, RATION Buying`,
      hi: `नमस्ते ${s.name}, आपके हाल के बिलों में दाम बढ़े हुए दिख रहे हैं। कृपया वजह और अपनी नई प्राइस लिस्ट भेजें। धन्यवाद, RATION`,
      te: `నమస్తే ${s.name}, మీ ఇటీవలి బిల్లుల్లో ధరలు పెరిగాయి. దయచేసి కారణం, మీ కొత్త ధరల జాబితా పంపండి. ధన్యవాదాలు, RATION`,
    },
    claims: {
      en: `Dear ${s.name}, ${s.claims_open} ${s.claims_open === 1 ? "claim" : "claims"} worth ${rs(s.claims_open_amount_rupees)} ${s.claims_open === 1 ? "is" : "are"} still open with you. Please settle ${s.claims_open === 1 ? "it" : "them"} or send us an update. Thank you, RATION Buying`,
      hi: `नमस्ते ${s.name}, आपके साथ ${s.claims_open} क्लेम (${rs(s.claims_open_amount_rupees)}) अभी खुले हैं। कृपया इन्हें निपटाएँ या हमें अपडेट दें। धन्यवाद, RATION`,
      te: `నమస్తే ${s.name}, మీ దగ్గర ${s.claims_open} క్లెయిమ్‌లు (${rs(s.claims_open_amount_rupees)}) ఇంకా పెండింగ్‌లో ఉన్నాయి. దయచేసి వాటిని సెటిల్ చేయండి లేదా అప్‌డేట్ ఇవ్వండి. ధన్యవాదాలు, RATION`,
    },
    short: {
      en: `Dear ${s.name}, our last order from you came short. Please send the missing quantity or confirm what you can supply. Thank you, RATION Buying`,
      hi: `नमस्ते ${s.name}, हमारे पिछले ऑर्डर में माल कम आया। कृपया बाकी माल भेजें या बताएँ कि आप कितना दे सकते हैं। धन्यवाद, RATION`,
      te: `నమస్తే ${s.name}, మా చివరి ఆర్డర్‌లో సరుకు తక్కువగా వచ్చింది. దయచేసి మిగతా సరుకు పంపండి లేదా ఎంత ఇవ్వగలరో తెలియజేయండి. ధన్యవాదాలు, RATION`,
    },
  };
  return T[key][lang];
};

const LABEL = { en: "English", te: "Telugu", hi: "Hindi" };
const heldOut = (list, i) => list.length >= 3 && i % 4 === 2;
const choose = (r, list, split) => {
  const idx = list.map((_, i) => i).filter((i) => (split === "test" ? heldOut(list, i) : !heldOut(list, i)));
  return list[r.pick(idx.length ? idx : list.map((_, i) => i))];
};
const sayItem = (r, it, lang) => first(r.pick(lang === "en" ? it.say : [...(it[lang] ?? []), ...it.say]));
const TOPIC_WEIGHTS = [["product_description", 3], ["regional_names", 2.5], ["offer_text", 2.5], ["announcement", 2.5], ["supplier_message", 3]];

/** A request for a draft: what is said, the reading, the scenario the right drafts are written from. */
const scenario = (r, split, today) => {
  const topic = split === "test" ? r.pick(TOPIC_WEIGHTS.map(([k]) => k)) : r.weighted(TOPIC_WEIGHTS);
  const lang = r.weighted([["en", 60], ["hi", 20], ["te", 20]]);
  const slots = {};
  const sc = { topic, lang };
  let said;
  if (topic === "product_description" || topic === "regional_names") {
    const it = r.pick(DESCRIBE_ITEMS);
    sc.item = it;
    slots.product = it.en;
    said = choose(r, ASK[topic][lang], split).replace("{item}", sayItem(r, it, lang));
    if (topic === "product_description" && r.chance(0.35)) {
      slots.language = r.pick(["te", "hi"]);
      said += LANG_ASK[slots.language][lang];
    }
  } else if (topic === "offer_text") {
    const o = r.pick(OFFERS);
    const p = r.pick([5, 10, 15, 20, 25, 30]);
    sc.offer = o;
    sc.percent = p;
    slots.percent = p;
    slots.details = o.said[lang].replace("{p}", p);
    said = choose(r, OFFER_ASK[lang], split).replace("{d}", slots.details);
    if (r.chance(0.4)) {
      slots.language = r.pick(["te", "hi"]);
      said += LANG_ASK[slots.language][lang];
    }
  } else if (topic === "announcement") {
    const a = r.pick(ANNOUNCEMENTS);
    sc.announcement = a;
    let d = a.said[lang];
    if (a.loc) {
      const s = r.pick(LOCATIONS);
      sc.loc = s.code;
      slots.location = s.code;
      d = d.replace("{loc}", s.code);
    }
    slots.details = d;
    said = choose(r, ANNOUNCE_ASK[lang], split).replace("{d}", d);
    if (!a.staff && r.chance(0.4)) {
      slots.language = r.pick(["te", "hi"]);
      said += LANG_ASK[slots.language][lang];
    }
  } else {
    const t = r.pick(SUPPLIER_TOPICS);
    const name = r.pick(SUPPLIERS);
    sc.supplierTopic = t.key;
    slots.supplier = name;
    slots.details = t.said[lang];
    said = choose(r, SUPPLIER_ASK[lang], split).replace("{s}", name).replace("{d}", slots.details);
    if (r.chance(0.25)) {
      slots.language = r.pick(["te", "hi"]);
      said += LANG_ASK[slots.language][lang];
    }
    const rec = supplierRecord(r, today);
    if (t.key === "late") rec.late_90d = Math.max(2, rec.late_90d);
    if (t.key === "claims") (rec.claims_open = Math.max(1, rec.claims_open)), (rec.claims_open_amount = Math.max(50000, rec.claims_open_amount));
    if (t.key === "pending" && !rec.open_orders.length) rec.open_orders = [{ purchase_order_id: "00000000-0000-4000-8000-000000000042", po_number: `PO${today.slice(2, 4)}${today.slice(5, 7)}-${String(r.int(1, 400)).padStart(5, "0")}`, status: "sent", expected_at: today, overdue: false, lines: r.int(1, 9) }];
    sc.supplierRecord = rec;
  }
  return { said, read: adminRead("draft", topic, slots), sc };
};

/** The right drafts for the request admin.ts sent ({ request, facts } from its text). */
const writeDrafts = (sc, request, facts, r) => {
  const langs = request.languages;
  if (sc.topic === "regional_names") {
    return { drafts: [{ label: "Telugu name", language: "te", text: first(sc.item.teT[0]) }, { label: "Hindi name", language: "hi", text: first(sc.item.hiD[0]) }], check_before_using: ["Ask a Telugu and a Hindi speaker to confirm the names before saving them"] };
  }
  if (sc.topic === "product_description") {
    const p = facts.product;
    const [en, hi, te] = usesOf(sc.item);
    const brand = p.brand && !p.name.includes(p.brand) ? ` from ${p.brand}` : "";
    const text = {
      en: `${p.name}, ${p.unit_label} pack${brand}. ${en}${STORE(sc.item) ? ` ${STORE(sc.item)}` : ""}`,
      hi: `${first(sc.item.hiD[0])} (${p.name}), ${p.unit_label}। ${hi}`,
      te: `${first(sc.item.teT[0])} (${p.name}), ${p.unit_label}. ${te}`,
    };
    return {
      drafts: langs.map((l) => ({ label: `Description (${LABEL[l]})`, language: l, text: text[l] })),
      check_before_using: ["The pack size and brand against the product page", ...(langs.length > 1 ? [`Have a ${LABEL[langs[1]]} speaker read the ${LABEL[langs[1]]} text`] : [])],
    };
  }
  if (sc.topic === "offer_text") {
    return {
      drafts: langs.map((l) => ({ label: `Offer (${LABEL[l]})`, language: l, text: `${sc.offer[l].replace("{p}", sc.percent)} ${r.pick(OFFER_TAIL[l])}` })),
      check_before_using: ["Set up the discount (a coupon or the prices) before you publish this", "Which items and dates the offer covers"],
    };
  }
  if (sc.topic === "announcement") {
    return {
      drafts: langs.map((l) => ({ label: `Announcement (${LABEL[l]})`, language: l, text: sc.announcement[l].replace("{loc}", sc.loc ?? "") })),
      check_before_using: ["The day, time and location before you send it"],
    };
  }
  return {
    drafts: langs.map((l) => ({ label: l === "en" ? "Message to the supplier" : `Message (${LABEL[l]})`, language: l, text: supplierText(sc.supplierTopic, facts.supplier, l) })),
    check_before_using: ["The order numbers and amounts against Buying > Purchase orders and Claims", "Send it from the supplier's usual contact"],
  };
};

const SCRIPT = { te: /[ఀ-౿]/, hi: /[ऀ-ॿ]/ };

export default {
  name: "admin_drafts",
  card: "Admin assistant",
  production: "admin_assistant",
  label: "Admin assistant: drafts (product texts, names, offers, announcements, supplier messages)",
  schema: ADMIN_DRAFT_SCHEMA,
  maxTokens: 1500,
  scorer: "admin_draft",
  counts: { train: 350, test: 40 },
  groups: { draft_en: "English", draft_te: "English and Telugu", draft_hi: "English and Hindi", draft_te_hi: "Telugu and Hindi names" },

  async make(r, { split }) {
    const today = someToday(r, split);
    const { said, read, sc } = scenario(r, split, today);
    const world = readFunctions(r, today);
    if (sc.item) world.memo.productFacts = productFor(r, sc.item.en, { named: true });
    if (sc.supplierRecord) world.memo.supplier = sc.supplierRecord;
    let parsed = null;
    const run = await runAdmin({
      said, today, read, call: world.call,
      answer: async (kind, input) => {
        if (kind !== "draft") fail(`admin.ts asked an unexpected ${kind} request for a draft`);
        const m = input.text.match(/^<request>\n(.*)\n<\/request>\n<facts>\n(.*)\n<\/facts>$/s);
        if (!m) fail(`a draft request is not <request>…</request><facts>…</facts>: ${input.text.slice(0, 120)}`);
        parsed = { request: JSON.parse(m[1]), facts: JSON.parse(m[2]) };
        return writeDrafts(sc, parsed.request, parsed.facts, r);
      },
    });
    const req = run.requests.find((x) => x.kind === "draft");
    if (!req) fail(`admin.ts sent no draft request for ${sc.topic}: ${run.output.reply}`);
    if (req.maxTokens !== this.maxTokens || JSON.stringify(req.schema) !== JSON.stringify(ADMIN_DRAFT_SCHEMA)) fail("admin.ts asks for drafts with another schema or answer limit; update features/admin_drafts.mjs");
    if (run.output.notes.length) fail(`production flagged the right draft: ${run.output.notes.join(" ")}\n  ${JSON.stringify(req.answer).slice(0, 400)}`);
    const langs = parsed.request.languages;
    const group = sc.topic === "regional_names" ? "draft_te_hi" : langs.includes("te") ? "draft_te" : langs.includes("hi") ? "draft_hi" : "draft_en";
    const mention = sc.topic === "product_description" ? [sc.item.en, parsed.facts.product.name.toLowerCase()] : sc.topic === "supplier_message" ? [parsed.facts.supplier.name.toLowerCase()] : sc.loc ? [sc.loc.toLowerCase()] : [];
    return {
      group, reviewGroup: langs.includes("te") && (langs.length === 1 || sc.topic !== "regional_names" || r.chance(0.5)) ? "te_telu" : langs.includes("hi") ? "hi_deva" : "en",
      kind: sc.topic, intent: sc.topic, lang: sc.lang, system: req.system, user: req.user, answer: req.answer,
      case: {
        name: `draft/${sc.topic} (${langs.join(", ")})`, topic: sc.topic, languages: langs, allowed: parsed,
        ...(sc.topic === "regional_names" ? { accept: { te: sc.item.teT.flatMap((f) => f.split("|")), hi: sc.item.hiD.flatMap((f) => f.split("|")) } } : {}),
        ...(mention.length ? { mention } : {}),
        ...(sc.percent ? { key_numbers: [sc.percent] } : {}),
      },
    };
  },

  /** No number outside the request and the facts (production's check), one draft per language in its script. */
  check(ex) {
    const allowed = figures.numbersIn(ex.case.allowed);
    const stray = ex.answer.drafts.flatMap((d) => figures.numbersInValue(d.text).filter((x) => !figures.inReports(x, allowed)));
    if (stray.length) return `numbers not in the request: ${stray.join(", ")}`;
    if (JSON.stringify(ex.answer.drafts.map((d) => d.language)) !== JSON.stringify(ex.case.languages)) return "languages differ from those asked";
    for (const d of ex.answer.drafts) if (d.language !== "en" && !SCRIPT[d.language].test(d.text)) return `the ${d.language} draft is not in its script`;
    return null;
  },

  review(ex) {
    const d = ex.answer.drafts.find((x) => x.language !== "en");
    if (!d) return null;
    const req = JSON.parse(ex.user.match(/^<request>\n(.*)\n<\/request>/s)[1]);
    return { said: req.asked, understood: `draft: ${ex.kind} (${ex.case.languages.join(", ")})`, written: ex.answer.drafts.filter((x) => x.language !== "en").map((x) => `${LABEL[x.language]}: ${x.text}`).join(" | ") };
  },
};
