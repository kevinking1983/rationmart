/**
 * The packer's and the rider's assistants: the sentences read aloud and shown, fixed per language
 * (no AI phrasing). Product names, quantities, racks, batches, order numbers and amounts come from
 * RATION's database; only these sentences around them are written here. The rider's next stop says
 * the locality only, and the call and message scripts carry the order number only: no address,
 * phone number or name. English is the fallback. Have a native speaker check a language before it
 * is used with customers (docs/TODO.md).
 */
import { offeredLang, type AssistantLang } from "./assistantLanguages";

export interface PickSpoken {
  n: number;
  total: number;
  name: string;
  unit: string;
  quantity: number;
  bin: string | null;
  batch: string | null;
  expiry: string | null;
}

export interface StopSpoken {
  order: string;
  area: string | null;
  items: number;
  /** Rupees as written ("₹450"), or null when prepaid. */
  cash: string | null;
  note: string | null;
}

export interface CashSpoken {
  cash: string;
  upi: string;
  toCollect: string;
  inHand: string;
}

export interface OpsPhrases {
  item: (p: PickSpoken) => string;
  allPicked: string;
  outOfStock: (name: string) => string;
  cantFind: (name: string) => string;
  countDiffers: (name: string, counted: number, expected: number) => string;
  notUnderstood: string;
  confirm: string;
  nextStop: (s: StopSpoken) => string;
  noStop: string;
  cash: (c: CashSpoken) => string;
  /** What the rider says on the phone to a customer who has not come to the door, in the customer's language. */
  callScript: (order: string) => string;
  /** The same as a message (SMS or WhatsApp), which the rider sends themselves. */
  message: (order: string) => string;
}

const at = (area: string | null) => (area ? `, ${area}` : "");

const EN: OpsPhrases = {
  item: (p) => `Item ${p.n} of ${p.total}: ${p.name}, ${p.unit}. Take ${p.quantity}. ${p.bin ? `Rack ${p.bin}.` : "No rack set."}${p.batch ? ` Take batch ${p.batch} first${p.expiry ? `, expires ${p.expiry}` : ""}.` : ""}`,
  allPicked: "All items are picked. Say order ready to mark it ready.",
  outOfStock: (n) => `${n} is out. Substitutes are on the screen.`,
  cantFind: (n) => `${n}: reported as not found. Next item.`,
  countDiffers: (n, c, e) => `You counted ${c} of ${n}; RationMart expects ${e}. A stock check is suggested on the screen.`,
  notUnderstood: "Sorry, say next, repeat, done or out of stock.",
  confirm: "Please confirm on the screen.",
  nextStop: (s) => `Next stop: order ${s.order}${at(s.area)}. ${s.items} items. ${s.cash ? `Cash on delivery: collect ${s.cash}.` : "Prepaid, nothing to collect."}${s.note ? ` Note: ${s.note}` : ""}`,
  noStop: "No orders are assigned to you right now.",
  cash: (c) => `Today you collected ${c.cash} in cash and ${c.upi} by UPI. Still to collect: ${c.toCollect}. Cash in hand: ${c.inHand}.`,
  callScript: (o) => `Hello, I am your RationMart delivery partner with order ${o}. I am at your address. Please come to the door, or tell me how to reach you.`,
  message: (o) => `Hello, this is your RationMart delivery partner with order ${o}. I am at your address and could not reach you. Please call me back or come to the door.`,
};

const HI: OpsPhrases = {
  item: (p) => `आइटम ${p.n}/${p.total}: ${p.name}, ${p.unit}. ${p.quantity} लें. ${p.bin ? `रैक ${p.bin}.` : "रैक तय नहीं."}${p.batch ? ` पहले बैच ${p.batch} लें${p.expiry ? `, एक्सपायरी ${p.expiry}` : ""}.` : ""}`,
  allPicked: "सभी आइटम हो गए. ऑर्डर तैयार करने के लिए ऑर्डर रेडी बोलें.",
  outOfStock: (n) => `${n} खत्म है. बदले के सुझाव स्क्रीन पर हैं.`,
  cantFind: (n) => `${n} नहीं मिला, रिपोर्ट कर दिया. अगला आइटम.`,
  countDiffers: (n, c, e) => `आपने ${n} के ${c} गिने; RationMart में ${e} होने चाहिए. स्टॉक जाँच का सुझाव स्क्रीन पर है.`,
  notUnderstood: "माफ़ कीजिए, अगला, फिर से, हो गया या स्टॉक नहीं है बोलें.",
  confirm: "कृपया स्क्रीन पर पुष्टि करें.",
  nextStop: (s) => `अगला स्टॉप: ऑर्डर ${s.order}${at(s.area)}. ${s.items} आइटम. ${s.cash ? `कैश ऑन डिलीवरी: ${s.cash} लेने हैं.` : "पहले से भुगतान, कुछ नहीं लेना."}${s.note ? ` नोट: ${s.note}` : ""}`,
  noStop: "अभी आपके पास कोई ऑर्डर नहीं है.",
  cash: (c) => `आज आपने ${c.cash} नकद और ${c.upi} UPI से लिए. अभी लेने बाकी: ${c.toCollect}. हाथ में नकद: ${c.inHand}.`,
  callScript: (o) => `नमस्ते, मैं RationMart का डिलीवरी पार्टनर हूँ, आपका ऑर्डर ${o} लेकर आया हूँ. मैं आपके पते पर हूँ. कृपया दरवाज़े पर आइए, या बताइए कैसे पहुँचूँ.`,
  message: (o) => `नमस्ते, मैं RationMart का डिलीवरी पार्टनर हूँ, ऑर्डर ${o} के साथ आपके पते पर हूँ, पर आपसे बात नहीं हो पाई. कृपया मुझे कॉल करें या दरवाज़े पर आएँ.`,
};

const TE: OpsPhrases = {
  item: (p) => `ఐటమ్ ${p.n}/${p.total}: ${p.name}, ${p.unit}. ${p.quantity} తీసుకోండి. ${p.bin ? `ర్యాక్ ${p.bin}.` : "ర్యాక్ ఇవ్వలేదు."}${p.batch ? ` ముందు బ్యాచ్ ${p.batch} తీసుకోండి${p.expiry ? `, ఎక్స్‌పైరీ ${p.expiry}` : ""}.` : ""}`,
  allPicked: "అన్ని ఐటమ్స్ అయ్యాయి. ఆర్డర్ రెడీ చేయడానికి ఆర్డర్ రెడీ అనండి.",
  outOfStock: (n) => `${n} స్టాక్ లేదు. బదులు సూచనలు స్క్రీన్ మీద ఉన్నాయి.`,
  cantFind: (n) => `${n} దొరకలేదని రిపోర్ట్ చేశాం. తర్వాతి ఐటమ్.`,
  countDiffers: (n, c, e) => `మీరు ${n} ${c} లెక్కపెట్టారు; RationMart ప్రకారం ${e} ఉండాలి. స్టాక్ చెక్ సూచన స్క్రీన్ మీద ఉంది.`,
  notUnderstood: "క్షమించండి, తర్వాత, మళ్ళీ, అయింది లేదా స్టాక్ లేదు అనండి.",
  confirm: "దయచేసి స్క్రీన్ మీద నిర్ధారించండి.",
  nextStop: (s) => `తర్వాతి స్టాప్: ఆర్డర్ ${s.order}${at(s.area)}. ${s.items} ఐటమ్స్. ${s.cash ? `క్యాష్ ఆన్ డెలివరీ: ${s.cash} తీసుకోవాలి.` : "ముందే చెల్లించారు, ఏమీ తీసుకోనక్కర్లేదు."}${s.note ? ` నోట్: ${s.note}` : ""}`,
  noStop: "ప్రస్తుతం మీకు ఏ ఆర్డర్ లేదు.",
  cash: (c) => `ఈరోజు మీరు ${c.cash} నగదు, ${c.upi} UPI ద్వారా తీసుకున్నారు. ఇంకా తీసుకోవాల్సింది: ${c.toCollect}. చేతిలో నగదు: ${c.inHand}.`,
  callScript: (o) => `నమస్కారం, నేను RationMart డెలివరీ పార్ట్‌నర్‌ని, మీ ఆర్డర్ ${o} తీసుకొచ్చాను. మీ అడ్రస్ దగ్గర ఉన్నాను. దయచేసి డోర్ దగ్గరికి రండి, లేదా ఎలా రావాలో చెప్పండి.`,
  message: (o) => `నమస్కారం, నేను RationMart డెలివరీ పార్ట్‌నర్‌ని, ఆర్డర్ ${o} తో మీ అడ్రస్ దగ్గర ఉన్నాను, కానీ మిమ్మల్ని కలవలేకపోయాను. దయచేసి నాకు కాల్ చేయండి లేదా డోర్ దగ్గరికి రండి.`,
};

const TA: OpsPhrases = {
  item: (p) => `பொருள் ${p.n}/${p.total}: ${p.name}, ${p.unit}. ${p.quantity} எடுக்கவும். ${p.bin ? `ரேக் ${p.bin}.` : "ரேக் இல்லை."}${p.batch ? ` முதலில் பேட்ச் ${p.batch} எடுக்கவும்${p.expiry ? `, காலாவதி ${p.expiry}` : ""}.` : ""}`,
  allPicked: "எல்லா பொருட்களும் எடுக்கப்பட்டன. ஆர்டர் ரெடி என்று சொல்லுங்கள்.",
  outOfStock: (n) => `${n} ஸ்டாக் இல்லை. மாற்று பரிந்துரைகள் திரையில் உள்ளன.`,
  cantFind: (n) => `${n} கிடைக்கவில்லை என்று தெரிவிக்கப்பட்டது. அடுத்த பொருள்.`,
  countDiffers: (n, c, e) => `நீங்கள் ${n} ${c} எண்ணினீர்கள்; RationMart படி ${e} இருக்க வேண்டும். ஸ்டாக் சரிபார்ப்பு பரிந்துரை திரையில் உள்ளது.`,
  notUnderstood: "மன்னிக்கவும், அடுத்தது, மீண்டும், முடிந்தது அல்லது ஸ்டாக் இல்லை என்று சொல்லுங்கள்.",
  confirm: "திரையில் உறுதிப்படுத்தவும்.",
  nextStop: (s) => `அடுத்த நிறுத்தம்: ஆர்டர் ${s.order}${at(s.area)}. ${s.items} பொருட்கள். ${s.cash ? `கேஷ் ஆன் டெலிவரி: ${s.cash} வசூலிக்கவும்.` : "முன்பே செலுத்தப்பட்டது, வசூலிக்க ஒன்றும் இல்லை."}${s.note ? ` குறிப்பு: ${s.note}` : ""}`,
  noStop: "இப்போது உங்களுக்கு ஆர்டர் எதுவும் இல்லை.",
  cash: (c) => `இன்று ${c.cash} ரொக்கமாகவும் ${c.upi} UPI மூலமும் வசூலித்தீர்கள். இன்னும் வசூலிக்க வேண்டியது: ${c.toCollect}. கையில் ரொக்கம்: ${c.inHand}.`,
  callScript: (o) => `வணக்கம், நான் RationMart டெலிவரி பார்ட்னர், உங்கள் ஆர்டர் ${o} கொண்டு வந்துள்ளேன். உங்கள் முகவரியில் இருக்கிறேன். தயவுசெய்து வாசலுக்கு வாருங்கள், அல்லது எப்படி வருவது என்று சொல்லுங்கள்.`,
  message: (o) => `வணக்கம், நான் RationMart டெலிவரி பார்ட்னர், ஆர்டர் ${o} உடன் உங்கள் முகவரியில் இருக்கிறேன், ஆனால் உங்களைத் தொடர்பு கொள்ள முடியவில்லை. தயவுசெய்து என்னை அழையுங்கள் அல்லது வாசலுக்கு வாருங்கள்.`,
};

const KN: OpsPhrases = {
  item: (p) => `ಐಟಂ ${p.n}/${p.total}: ${p.name}, ${p.unit}. ${p.quantity} ತೆಗೆದುಕೊಳ್ಳಿ. ${p.bin ? `ರ್ಯಾಕ್ ${p.bin}.` : "ರ್ಯಾಕ್ ಇಲ್ಲ."}${p.batch ? ` ಮೊದಲು ಬ್ಯಾಚ್ ${p.batch} ತೆಗೆದುಕೊಳ್ಳಿ${p.expiry ? `, ಅವಧಿ ${p.expiry}` : ""}.` : ""}`,
  allPicked: "ಎಲ್ಲಾ ಐಟಂಗಳು ಆಯಿತು. ಆರ್ಡರ್ ರೆಡಿ ಎಂದು ಹೇಳಿ.",
  outOfStock: (n) => `${n} ಸ್ಟಾಕ್ ಇಲ್ಲ. ಬದಲಿ ಸಲಹೆಗಳು ಪರದೆಯ ಮೇಲೆ ಇವೆ.`,
  cantFind: (n) => `${n} ಸಿಗಲಿಲ್ಲ ಎಂದು ವರದಿ ಮಾಡಲಾಗಿದೆ. ಮುಂದಿನ ಐಟಂ.`,
  countDiffers: (n, c, e) => `ನೀವು ${n} ${c} ಎಣಿಸಿದಿರಿ; RationMart ಪ್ರಕಾರ ${e} ಇರಬೇಕು. ಸ್ಟಾಕ್ ಪರಿಶೀಲನೆ ಸಲಹೆ ಪರದೆಯ ಮೇಲೆ ಇದೆ.`,
  notUnderstood: "ಕ್ಷಮಿಸಿ, ಮುಂದಿನ, ಮತ್ತೆ, ಆಯಿತು ಅಥವಾ ಸ್ಟಾಕ್ ಇಲ್ಲ ಎಂದು ಹೇಳಿ.",
  confirm: "ದಯವಿಟ್ಟು ಪರದೆಯ ಮೇಲೆ ಖಚಿತಪಡಿಸಿ.",
  nextStop: (s) => `ಮುಂದಿನ ನಿಲ್ದಾಣ: ಆರ್ಡರ್ ${s.order}${at(s.area)}. ${s.items} ಐಟಂಗಳು. ${s.cash ? `ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿ: ${s.cash} ಪಡೆಯಿರಿ.` : "ಮೊದಲೇ ಪಾವತಿಸಲಾಗಿದೆ, ಏನೂ ಪಡೆಯಬೇಕಿಲ್ಲ."}${s.note ? ` ಸೂಚನೆ: ${s.note}` : ""}`,
  noStop: "ಈಗ ನಿಮಗೆ ಯಾವುದೇ ಆರ್ಡರ್ ಇಲ್ಲ.",
  cash: (c) => `ಇಂದು ನೀವು ${c.cash} ನಗದು ಮತ್ತು ${c.upi} UPI ಮೂಲಕ ಪಡೆದಿದ್ದೀರಿ. ಇನ್ನೂ ಪಡೆಯಬೇಕಾದದ್ದು: ${c.toCollect}. ಕೈಯಲ್ಲಿ ನಗದು: ${c.inHand}.`,
  callScript: (o) => `ನಮಸ್ಕಾರ, ನಾನು RationMart ಡೆಲಿವರಿ ಪಾರ್ಟ್ನರ್, ನಿಮ್ಮ ಆರ್ಡರ್ ${o} ತಂದಿದ್ದೇನೆ. ನಿಮ್ಮ ವಿಳಾಸದಲ್ಲಿ ಇದ್ದೇನೆ. ದಯವಿಟ್ಟು ಬಾಗಿಲಿಗೆ ಬನ್ನಿ, ಅಥವಾ ಹೇಗೆ ಬರಬೇಕು ಎಂದು ತಿಳಿಸಿ.`,
  message: (o) => `ನಮಸ್ಕಾರ, ನಾನು RationMart ಡೆಲಿವರಿ ಪಾರ್ಟ್ನರ್, ಆರ್ಡರ್ ${o} ಜೊತೆ ನಿಮ್ಮ ವಿಳಾಸದಲ್ಲಿ ಇದ್ದೇನೆ, ಆದರೆ ನಿಮ್ಮನ್ನು ಸಂಪರ್ಕಿಸಲು ಆಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನನಗೆ ಕರೆ ಮಾಡಿ ಅಥವಾ ಬಾಗಿಲಿಗೆ ಬನ್ನಿ.`,
};

const ML: OpsPhrases = {
  item: (p) => `ഇനം ${p.n}/${p.total}: ${p.name}, ${p.unit}. ${p.quantity} എടുക്കുക. ${p.bin ? `റാക്ക് ${p.bin}.` : "റാക്ക് ഇല്ല."}${p.batch ? ` ആദ്യം ബാച്ച് ${p.batch} എടുക്കുക${p.expiry ? `, കാലാവധി ${p.expiry}` : ""}.` : ""}`,
  allPicked: "എല്ലാ ഇനങ്ങളും എടുത്തു. ഓർഡർ റെഡി എന്ന് പറയുക.",
  outOfStock: (n) => `${n} സ്റ്റോക്കില്ല. പകരം നിർദ്ദേശങ്ങൾ സ്ക്രീനിൽ ഉണ്ട്.`,
  cantFind: (n) => `${n} കണ്ടെത്താനായില്ലെന്ന് റിപ്പോർട്ട് ചെയ്തു. അടുത്ത ഇനം.`,
  countDiffers: (n, c, e) => `നിങ്ങൾ ${n} ${c} എണ്ണി; RationMart പ്രകാരം ${e} വേണം. സ്റ്റോക്ക് പരിശോധനാ നിർദ്ദേശം സ്ക്രീനിൽ ഉണ്ട്.`,
  notUnderstood: "ക്ഷമിക്കണം, അടുത്തത്, വീണ്ടും, കഴിഞ്ഞു അല്ലെങ്കിൽ സ്റ്റോക്കില്ല എന്ന് പറയുക.",
  confirm: "ദയവായി സ്ക്രീനിൽ സ്ഥിരീകരിക്കുക.",
  nextStop: (s) => `അടുത്ത സ്റ്റോപ്പ്: ഓർഡർ ${s.order}${at(s.area)}. ${s.items} ഇനങ്ങൾ. ${s.cash ? `ക്യാഷ് ഓൺ ഡെലിവറി: ${s.cash} വാങ്ങുക.` : "മുൻകൂട്ടി പണമടച്ചു, ഒന്നും വാങ്ങേണ്ട."}${s.note ? ` കുറിപ്പ്: ${s.note}` : ""}`,
  noStop: "ഇപ്പോൾ നിങ്ങൾക്ക് ഓർഡറുകളൊന്നുമില്ല.",
  cash: (c) => `ഇന്ന് നിങ്ങൾ ${c.cash} പണമായും ${c.upi} UPI വഴിയും വാങ്ങി. ഇനി വാങ്ങാനുള്ളത്: ${c.toCollect}. കയ്യിലുള്ള പണം: ${c.inHand}.`,
  callScript: (o) => `നമസ്കാരം, ഞാൻ RationMart ഡെലിവറി പാർട്ണർ ആണ്, നിങ്ങളുടെ ഓർഡർ ${o} കൊണ്ടുവന്നിട്ടുണ്ട്. ഞാൻ നിങ്ങളുടെ വിലാസത്തിലുണ്ട്. ദയവായി വാതിൽക്കൽ വരിക, അല്ലെങ്കിൽ എങ്ങനെ എത്താം എന്ന് പറയുക.`,
  message: (o) => `നമസ്കാരം, ഞാൻ RationMart ഡെലിവറി പാർട്ണർ ആണ്, ഓർഡർ ${o} ആയി നിങ്ങളുടെ വിലാസത്തിലുണ്ട്, പക്ഷേ നിങ്ങളെ ബന്ധപ്പെടാനായില്ല. ദയവായി എന്നെ തിരികെ വിളിക്കുക അല്ലെങ്കിൽ വാതിൽക്കൽ വരിക.`,
};

const MR: OpsPhrases = {
  item: (p) => `वस्तू ${p.n}/${p.total}: ${p.name}, ${p.unit}. ${p.quantity} घ्या. ${p.bin ? `रॅक ${p.bin}.` : "रॅक ठरलेला नाही."}${p.batch ? ` आधी बॅच ${p.batch} घ्या${p.expiry ? `, एक्सपायरी ${p.expiry}` : ""}.` : ""}`,
  allPicked: "सर्व वस्तू घेतल्या. ऑर्डर रेडी म्हणा.",
  outOfStock: (n) => `${n} संपले आहे. पर्याय स्क्रीनवर सुचवले आहेत.`,
  cantFind: (n) => `${n} सापडले नाही असे कळवले. पुढची वस्तू.`,
  countDiffers: (n, c, e) => `तुम्ही ${n} ${c} मोजले; RationMart नुसार ${e} असायला हवेत. स्टॉक तपासणीची सूचना स्क्रीनवर आहे.`,
  notUnderstood: "माफ करा, पुढचा, पुन्हा, झाले किंवा स्टॉक नाही असे म्हणा.",
  confirm: "कृपया स्क्रीनवर खात्री करा.",
  nextStop: (s) => `पुढचा थांबा: ऑर्डर ${s.order}${at(s.area)}. ${s.items} वस्तू. ${s.cash ? `कॅश ऑन डिलिव्हरी: ${s.cash} घ्यायचे आहेत.` : "आधीच पैसे भरले आहेत, काही घ्यायचे नाही."}${s.note ? ` टीप: ${s.note}` : ""}`,
  noStop: "सध्या तुमच्याकडे कोणतीही ऑर्डर नाही.",
  cash: (c) => `आज तुम्ही ${c.cash} रोख आणि ${c.upi} UPI ने घेतले. अजून घ्यायचे: ${c.toCollect}. हातातील रोख: ${c.inHand}.`,
  callScript: (o) => `नमस्कार, मी RationMart चा डिलिव्हरी पार्टनर आहे, तुमची ऑर्डर ${o} घेऊन आलो आहे. मी तुमच्या पत्त्यावर आहे. कृपया दारापाशी या, किंवा कसे यायचे ते सांगा.`,
  message: (o) => `नमस्कार, मी RationMart चा डिलिव्हरी पार्टनर आहे, ऑर्डर ${o} घेऊन तुमच्या पत्त्यावर आहे, पण तुमच्याशी संपर्क झाला नाही. कृपया मला परत कॉल करा किंवा दारापाशी या.`,
};

const BN: OpsPhrases = {
  item: (p) => `আইটেম ${p.n}/${p.total}: ${p.name}, ${p.unit}. ${p.quantity}টি নিন. ${p.bin ? `র‍্যাক ${p.bin}.` : "র‍্যাক ঠিক করা নেই."}${p.batch ? ` আগে ব্যাচ ${p.batch} নিন${p.expiry ? `, মেয়াদ ${p.expiry}` : ""}.` : ""}`,
  allPicked: "সব আইটেম নেওয়া হয়েছে. অর্ডার রেডি বলুন.",
  outOfStock: (n) => `${n} স্টকে নেই. বিকল্পের পরামর্শ স্ক্রিনে আছে.`,
  cantFind: (n) => `${n} পাওয়া যায়নি বলে জানানো হয়েছে. পরের আইটেম.`,
  countDiffers: (n, c, e) => `আপনি ${n} ${c}টি গুনেছেন; RationMart অনুযায়ী ${e}টি থাকার কথা. স্টক যাচাইয়ের পরামর্শ স্ক্রিনে আছে.`,
  notUnderstood: "দুঃখিত, পরের, আবার, হয়ে গেছে বা স্টকে নেই বলুন.",
  confirm: "অনুগ্রহ করে স্ক্রিনে নিশ্চিত করুন.",
  nextStop: (s) => `পরের স্টপ: অর্ডার ${s.order}${at(s.area)}. ${s.items}টি আইটেম. ${s.cash ? `ক্যাশ অন ডেলিভারি: ${s.cash} নিতে হবে.` : "আগেই পেমেন্ট হয়েছে, কিছু নিতে হবে না."}${s.note ? ` নোট: ${s.note}` : ""}`,
  noStop: "এখন আপনার কোনো অর্ডার নেই.",
  cash: (c) => `আজ আপনি ${c.cash} নগদে এবং ${c.upi} UPI-তে নিয়েছেন. এখনও নিতে বাকি: ${c.toCollect}. হাতে নগদ: ${c.inHand}.`,
  callScript: (o) => `নমস্কার, আমি RationMart-এর ডেলিভারি পার্টনার, আপনার অর্ডার ${o} নিয়ে এসেছি. আমি আপনার ঠিকানায় আছি. অনুগ্রহ করে দরজায় আসুন, বা কীভাবে পৌঁছব বলুন.`,
  message: (o) => `নমস্কার, আমি RationMart-এর ডেলিভারি পার্টনার, অর্ডার ${o} নিয়ে আপনার ঠিকানায় আছি, কিন্তু আপনার সঙ্গে যোগাযোগ করতে পারিনি. অনুগ্রহ করে আমাকে কল করুন বা দরজায় আসুন.`,
};

const GU: OpsPhrases = {
  item: (p) => `વસ્તુ ${p.n}/${p.total}: ${p.name}, ${p.unit}. ${p.quantity} લો. ${p.bin ? `રેક ${p.bin}.` : "રેક નક્કી નથી."}${p.batch ? ` પહેલા બેચ ${p.batch} લો${p.expiry ? `, એક્સપાયરી ${p.expiry}` : ""}.` : ""}`,
  allPicked: "બધી વસ્તુઓ લેવાઈ ગઈ. ઓર્ડર રેડી બોલો.",
  outOfStock: (n) => `${n} સ્ટોકમાં નથી. બદલાના સૂચનો સ્ક્રીન પર છે.`,
  cantFind: (n) => `${n} મળ્યું નથી એવું જણાવ્યું. આગળની વસ્તુ.`,
  countDiffers: (n, c, e) => `તમે ${n} ${c} ગણ્યા; RationMart મુજબ ${e} હોવા જોઈએ. સ્ટોક તપાસનું સૂચન સ્ક્રીન પર છે.`,
  notUnderstood: "માફ કરશો, આગળ, ફરી, થઈ ગયું અથવા સ્ટોક નથી બોલો.",
  confirm: "કૃપા કરીને સ્ક્રીન પર પુષ્ટિ કરો.",
  nextStop: (s) => `આગળનો સ્ટોપ: ઓર્ડર ${s.order}${at(s.area)}. ${s.items} વસ્તુઓ. ${s.cash ? `કેશ ઓન ડિલિવરી: ${s.cash} લેવાના છે.` : "પહેલેથી ચુકવણી થઈ ગઈ છે, કંઈ લેવાનું નથી."}${s.note ? ` નોંધ: ${s.note}` : ""}`,
  noStop: "અત્યારે તમારી પાસે કોઈ ઓર્ડર નથી.",
  cash: (c) => `આજે તમે ${c.cash} રોકડા અને ${c.upi} UPI થી લીધા. હજુ લેવાના બાકી: ${c.toCollect}. હાથમાં રોકડ: ${c.inHand}.`,
  callScript: (o) => `નમસ્તે, હું RationMart નો ડિલિવરી પાર્ટનર છું, તમારો ઓર્ડર ${o} લઈને આવ્યો છું. હું તમારા સરનામે છું. કૃપા કરીને દરવાજે આવો, અથવા કેવી રીતે પહોંચવું તે કહો.`,
  message: (o) => `નમસ્તે, હું RationMart નો ડિલિવરી પાર્ટનર છું, ઓર્ડર ${o} સાથે તમારા સરનામે છું, પણ તમારો સંપર્ક થઈ શક્યો નથી. કૃપા કરીને મને ફોન કરો અથવા દરવાજે આવો.`,
};

const PA: OpsPhrases = {
  item: (p) => `ਆਈਟਮ ${p.n}/${p.total}: ${p.name}, ${p.unit}. ${p.quantity} ਲਓ. ${p.bin ? `ਰੈਕ ${p.bin}.` : "ਰੈਕ ਤੈਅ ਨਹੀਂ."}${p.batch ? ` ਪਹਿਲਾਂ ਬੈਚ ${p.batch} ਲਓ${p.expiry ? `, ਮਿਆਦ ${p.expiry}` : ""}.` : ""}`,
  allPicked: "ਸਾਰੀਆਂ ਆਈਟਮਾਂ ਹੋ ਗਈਆਂ. ਆਰਡਰ ਰੈਡੀ ਬੋਲੋ.",
  outOfStock: (n) => `${n} ਸਟਾਕ ਵਿੱਚ ਨਹੀਂ ਹੈ. ਬਦਲ ਦੇ ਸੁਝਾਅ ਸਕ੍ਰੀਨ ਤੇ ਹਨ.`,
  cantFind: (n) => `${n} ਨਹੀਂ ਮਿਲਿਆ, ਰਿਪੋਰਟ ਕਰ ਦਿੱਤਾ. ਅਗਲੀ ਆਈਟਮ.`,
  countDiffers: (n, c, e) => `ਤੁਸੀਂ ${n} ${c} ਗਿਣੇ; RationMart ਮੁਤਾਬਕ ${e} ਹੋਣੇ ਚਾਹੀਦੇ ਹਨ. ਸਟਾਕ ਜਾਂਚ ਦਾ ਸੁਝਾਅ ਸਕ੍ਰੀਨ ਤੇ ਹੈ.`,
  notUnderstood: "ਮਾਫ਼ ਕਰਨਾ, ਅਗਲਾ, ਫਿਰ ਤੋਂ, ਹੋ ਗਿਆ ਜਾਂ ਸਟਾਕ ਨਹੀਂ ਬੋਲੋ.",
  confirm: "ਕਿਰਪਾ ਕਰਕੇ ਸਕ੍ਰੀਨ ਤੇ ਪੁਸ਼ਟੀ ਕਰੋ.",
  nextStop: (s) => `ਅਗਲਾ ਸਟਾਪ: ਆਰਡਰ ${s.order}${at(s.area)}. ${s.items} ਆਈਟਮਾਂ. ${s.cash ? `ਕੈਸ਼ ਆਨ ਡਿਲੀਵਰੀ: ${s.cash} ਲੈਣੇ ਹਨ.` : "ਪਹਿਲਾਂ ਹੀ ਭੁਗਤਾਨ ਹੋ ਗਿਆ, ਕੁਝ ਨਹੀਂ ਲੈਣਾ."}${s.note ? ` ਨੋਟ: ${s.note}` : ""}`,
  noStop: "ਹੁਣ ਤੁਹਾਡੇ ਕੋਲ ਕੋਈ ਆਰਡਰ ਨਹੀਂ ਹੈ.",
  cash: (c) => `ਅੱਜ ਤੁਸੀਂ ${c.cash} ਨਕਦ ਅਤੇ ${c.upi} UPI ਰਾਹੀਂ ਲਏ. ਅਜੇ ਲੈਣੇ ਬਾਕੀ: ${c.toCollect}. ਹੱਥ ਵਿੱਚ ਨਕਦ: ${c.inHand}.`,
  callScript: (o) => `ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ RationMart ਦਾ ਡਿਲੀਵਰੀ ਪਾਰਟਨਰ ਹਾਂ, ਤੁਹਾਡਾ ਆਰਡਰ ${o} ਲੈ ਕੇ ਆਇਆ ਹਾਂ. ਮੈਂ ਤੁਹਾਡੇ ਪਤੇ ਤੇ ਹਾਂ. ਕਿਰਪਾ ਕਰਕੇ ਦਰਵਾਜ਼ੇ ਤੇ ਆਓ, ਜਾਂ ਦੱਸੋ ਕਿਵੇਂ ਪਹੁੰਚਾਂ.`,
  message: (o) => `ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ RationMart ਦਾ ਡਿਲੀਵਰੀ ਪਾਰਟਨਰ ਹਾਂ, ਆਰਡਰ ${o} ਨਾਲ ਤੁਹਾਡੇ ਪਤੇ ਤੇ ਹਾਂ, ਪਰ ਤੁਹਾਡੇ ਨਾਲ ਗੱਲ ਨਹੀਂ ਹੋ ਸਕੀ. ਕਿਰਪਾ ਕਰਕੇ ਮੈਨੂੰ ਫ਼ੋਨ ਕਰੋ ਜਾਂ ਦਰਵਾਜ਼ੇ ਤੇ ਆਓ.`,
};

const OR: OpsPhrases = {
  item: (p) => `ଜିନିଷ ${p.n}/${p.total}: ${p.name}, ${p.unit}. ${p.quantity} ନିଅନ୍ତୁ. ${p.bin ? `ର୍ୟାକ ${p.bin}.` : "ର୍ୟାକ ସ୍ଥିର ହୋଇନାହିଁ."}${p.batch ? ` ପ୍ରଥମେ ବ୍ୟାଚ ${p.batch} ନିଅନ୍ତୁ${p.expiry ? `, ମିଆଦ ${p.expiry}` : ""}.` : ""}`,
  allPicked: "ସବୁ ଜିନିଷ ନିଆଗଲା. ଅର୍ଡର ରେଡି କୁହନ୍ତୁ.",
  outOfStock: (n) => `${n} ଷ୍ଟକରେ ନାହିଁ. ବଦଳର ପରାମର୍ଶ ସ୍କ୍ରିନରେ ଅଛି.`,
  cantFind: (n) => `${n} ମିଳିଲା ନାହିଁ ବୋଲି ଜଣାଗଲା. ପରବର୍ତ୍ତୀ ଜିନିଷ.`,
  countDiffers: (n, c, e) => `ଆପଣ ${n} ${c} ଗଣିଲେ; RationMart ଅନୁସାରେ ${e} ରହିବା କଥା. ଷ୍ଟକ ଯାଞ୍ଚର ପରାମର୍ଶ ସ୍କ୍ରିନରେ ଅଛି.`,
  notUnderstood: "କ୍ଷମା କରନ୍ତୁ, ପରବର୍ତ୍ତୀ, ପୁଣି, ହେଇଗଲା କିମ୍ବା ଷ୍ଟକ ନାହିଁ କୁହନ୍ତୁ.",
  confirm: "ଦୟାକରି ସ୍କ୍ରିନରେ ନିଶ୍ଚିତ କରନ୍ତୁ.",
  nextStop: (s) => `ପରବର୍ତ୍ତୀ ଷ୍ଟପ: ଅର୍ଡର ${s.order}${at(s.area)}. ${s.items}ଟି ଜିନିଷ. ${s.cash ? `କ୍ୟାଶ ଅନ ଡେଲିଭରି: ${s.cash} ନେବାକୁ ହେବ.` : "ପୂର୍ବରୁ ଦେୟ ହୋଇଛି, କିଛି ନେବାକୁ ନାହିଁ."}${s.note ? ` ନୋଟ: ${s.note}` : ""}`,
  noStop: "ଏବେ ଆପଣଙ୍କ ପାଖରେ କୌଣସି ଅର୍ଡର ନାହିଁ.",
  cash: (c) => `ଆଜି ଆପଣ ${c.cash} ନଗଦ ଓ ${c.upi} UPI ରେ ନେଇଛନ୍ତି. ଆଉ ନେବାକୁ ବାକି: ${c.toCollect}. ହାତରେ ନଗଦ: ${c.inHand}.`,
  callScript: (o) => `ନମସ୍କାର, ମୁଁ RationMart ର ଡେଲିଭରି ପାର୍ଟନର, ଆପଣଙ୍କ ଅର୍ଡର ${o} ଆଣିଛି. ମୁଁ ଆପଣଙ୍କ ଠିକଣାରେ ଅଛି. ଦୟାକରି ଦ୍ୱାରକୁ ଆସନ୍ତୁ, କିମ୍ବା କିପରି ପହଞ୍ଚିବି କୁହନ୍ତୁ.`,
  message: (o) => `ନମସ୍କାର, ମୁଁ RationMart ର ଡେଲିଭରି ପାର୍ଟନର, ଅର୍ଡର ${o} ସହ ଆପଣଙ୍କ ଠିକଣାରେ ଅଛି, କିନ୍ତୁ ଆପଣଙ୍କ ସହ ଯୋଗାଯୋଗ ହୋଇପାରିଲା ନାହିଁ. ଦୟାକରି ମୋତେ କଲ କରନ୍ତୁ କିମ୍ବା ଦ୍ୱାରକୁ ଆସନ୍ତୁ.`,
};

const UR: OpsPhrases = {
  item: (p) => `آئٹم ${p.n}/${p.total}: ${p.name}، ${p.unit}۔ ${p.quantity} لیں۔ ${p.bin ? `ریک ${p.bin}۔` : "ریک طے نہیں۔"}${p.batch ? ` پہلے بیچ ${p.batch} لیں${p.expiry ? `، میعاد ${p.expiry}` : ""}۔` : ""}`,
  allPicked: "سب آئٹم ہو گئے۔ آرڈر ریڈی بولیں۔",
  outOfStock: (n) => `${n} اسٹاک میں نہیں ہے۔ متبادل کی تجاویز اسکرین پر ہیں۔`,
  cantFind: (n) => `${n} نہیں ملا، رپورٹ کر دیا۔ اگلا آئٹم۔`,
  countDiffers: (n, c, e) => `آپ نے ${n} کے ${c} گنے؛ RationMart کے مطابق ${e} ہونے چاہئیں۔ اسٹاک جانچ کی تجویز اسکرین پر ہے۔`,
  notUnderstood: "معاف کیجیے، اگلا، دوبارہ، ہو گیا یا اسٹاک نہیں بولیں۔",
  confirm: "براہ کرم اسکرین پر تصدیق کریں۔",
  nextStop: (s) => `اگلا اسٹاپ: آرڈر ${s.order}${s.area ? `، ${s.area}` : ""}۔ ${s.items} آئٹم۔ ${s.cash ? `کیش آن ڈیلیوری: ${s.cash} لینے ہیں۔` : "پہلے سے ادائیگی ہو چکی، کچھ نہیں لینا۔"}${s.note ? ` نوٹ: ${s.note}` : ""}`,
  noStop: "ابھی آپ کے پاس کوئی آرڈر نہیں ہے۔",
  cash: (c) => `آج آپ نے ${c.cash} نقد اور ${c.upi} UPI سے لیے۔ ابھی لینے باقی: ${c.toCollect}۔ ہاتھ میں نقد: ${c.inHand}۔`,
  callScript: (o) => `السلام علیکم، میں RationMart کا ڈیلیوری پارٹنر ہوں، آپ کا آرڈر ${o} لے کر آیا ہوں۔ میں آپ کے پتے پر ہوں۔ براہ کرم دروازے پر آئیں، یا بتائیں کیسے پہنچوں۔`,
  message: (o) => `السلام علیکم، میں RationMart کا ڈیلیوری پارٹنر ہوں، آرڈر ${o} کے ساتھ آپ کے پتے پر ہوں، لیکن آپ سے رابطہ نہیں ہو سکا۔ براہ کرم مجھے کال کریں یا دروازے پر آئیں۔`,
};

export const OPS_PHRASES: Record<AssistantLang, OpsPhrases> = { en: EN, hi: HI, te: TE, ta: TA, kn: KN, ml: ML, mr: MR, bn: BN, gu: GU, pa: PA, or: OR, ur: UR };

export const opsPhrases = (lang: AssistantLang): OpsPhrases => OPS_PHRASES[lang] ?? EN;

/** Paise as spoken: "₹450" or "₹450.50". */
export const spokenRupees = (paise: number): string => {
  const r = Math.round(paise) / 100;
  return `₹${Number.isInteger(r) ? r.toLocaleString("en-IN") : r.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/**
 * The customer's language for the call script, guessed from the delivery city (RATION does not keep
 * the customer's app language); the rider can change it. Unknown cities: the rider's own language.
 */
const CITY_LANG: [AssistantLang, RegExp][] = [
  ["te", /hyderabad|secunderabad|vijayawada|visakhapatnam|vizag|warangal|guntur|tirupati|nellore|karimnagar|kurnool/],
  ["kn", /bengaluru|bangalore|mysuru|mysore|mangaluru|mangalore|hubli|hubballi|belagavi|davanagere/],
  ["ta", /chennai|coimbatore|madurai|tiruchirappalli|trichy|salem|tirunelveli|vellore/],
  ["ml", /kochi|cochin|thiruvananthapuram|trivandrum|kozhikode|calicut|thrissur/],
  ["mr", /mumbai|pune|nagpur|nashik|thane|aurangabad|kolhapur/],
  ["bn", /kolkata|calcutta|howrah|siliguri|durgapur|asansol/],
  ["gu", /ahmedabad|surat|vadodara|baroda|rajkot|gandhinagar|bhavnagar/],
  ["pa", /amritsar|ludhiana|jalandhar|patiala|mohali|chandigarh/],
  ["or", /bhubaneswar|cuttack|rourkela|puri|sambalpur/],
  ["hi", /delhi|noida|gurugram|gurgaon|lucknow|jaipur|kanpur|patna|bhopal|indore|varanasi|agra|ghaziabad|faridabad|dehradun|ranchi/],
];
export const customerLangFor = (city: string | null | undefined, fallback: AssistantLang): AssistantLang => {
  const c = (city ?? "").toLowerCase();
  // Only an offered language (English only for now, OFFERED_LANGUAGES).
  return offeredLang(CITY_LANG.find(([, re]) => re.test(c))?.[0] ?? fallback);
};
