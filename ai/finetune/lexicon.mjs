/**
 * The words make_data.mjs builds spoken orders from: RATION's everyday items with the English
 * catalogue word the AI must answer with (`en`, checked against supabase/seeds/catalog.sql), the
 * ways people say them in English, Hindi and Telugu (Latin letters and their own script), and the
 * catalogue's own brands for them (checked against catalog.sql too). The Telugu and Hindi words of
 * migration 0041 (search_words) are merged in at run time, so customer words added there are used.
 *
 * Forms: "sg|pl" gives a singular and a plural ("tomato|tomatoes"); a single word is used for both.
 * Fields: en, kind (how it is bought: see QUANTITY_KINDS in make_data.mjs), w (how common, 1-5),
 *   say (English), hi (Hindi, Latin letters), hiD (Devanagari), te (Telugu, Latin letters),
 *   teT (Telugu script), alt (other English first words a scorer accepts), brands, pack (the pack
 *   word: packet, bottle, box, bag, tin), brandItem (brands people say instead of the item).
 * A native speaker checks samples_for_review.csv; correct a word here and run make_data.mjs again.
 */

const e = (en, kind, w, f = {}) => ({ en, kind, w, say: [en], alt: [], hi: [], hiD: [], te: [], teT: [], brands: [], pack: "packet", brandItem: [], ...f });

export const LEXICON = [
  // Vegetables
  e("tomato", "veg", 5, { say: ["tomato|tomatoes"], hi: ["tamatar"], hiD: ["टमाटर"], te: ["tomatolu", "tamata|tamatalu", "tomato|tomatoes"], teT: ["టమాటా|టమాటాలు"] }),
  e("onion", "veg", 5, { say: ["onion|onions"], hi: ["pyaz", "pyaaz", "kanda"], hiD: ["प्याज", "प्याज़"], te: ["ullipaya|ullipayalu", "ullipayalu"], teT: ["ఉల్లిపాయ|ఉల్లిపాయలు", "ఉల్లిపాయలు"] }),
  e("potato", "veg", 5, { say: ["potato|potatoes"], hi: ["aloo", "alu"], hiD: ["आलू"], te: ["alugadda|alugaddalu", "bangaladumpa|bangaladumpalu", "aloo"], teT: ["ఆలుగడ్డ|ఆలుగడ్డలు", "బంగాళదుంప|బంగాళదుంపలు"] }),
  e("green chilli", "veg", 3, { say: ["green chilli|green chillies", "green chili|green chilies"], alt: ["chilli", "chili"], hi: ["hari mirch"], hiD: ["हरी मिर्च"], te: ["pachi mirchi", "pachi mirapakaya|pachi mirapakayalu"], teT: ["పచ్చిమిర్చి", "పచ్చి మిరపకాయ|పచ్చి మిరపకాయలు"] }),
  e("ginger", "veg", 3, { noCount: true, hi: ["adrak"], hiD: ["अदरक"], te: ["allam"], teT: ["అల్లం"] }),
  e("garlic", "veg", 3, { noCount: true, hi: ["lehsun", "lahsun"], hiD: ["लहसुन"], te: ["vellulli"], teT: ["వెల్లుల్లి"] }),
  e("coriander", "leafy", 3, { say: ["coriander", "coriander leaves", "dhania"], hi: ["dhaniya", "hara dhaniya"], hiD: ["धनिया", "हरा धनिया"], te: ["kottimeera"], teT: ["కొత్తిమీర"] }),
  e("mint", "leafy", 1, { say: ["mint", "mint leaves", "pudina"], hi: ["pudina"], hiD: ["पुदीना"], te: ["pudina"], teT: ["పుదీనా"] }),
  e("curry leaves", "leafy", 2, { alt: ["curry leaf"], hi: ["kadi patta", "curry patta"], hiD: ["करी पत्ता"], te: ["karivepaku"], teT: ["కరివేపాకు"] }),
  e("spinach", "leafy", 2, { say: ["spinach", "palak"], hi: ["palak"], hiD: ["पालक"], te: ["palakura"], teT: ["పాలకూర"] }),
  e("lady finger", "veg", 3, { say: ["lady finger|lady fingers", "ladies finger", "okra", "bhindi"], alt: ["okra", "ladies finger", "ladyfinger"], hi: ["bhindi"], hiD: ["भिंडी"], te: ["bendakaya|bendakayalu"], teT: ["బెండకాయ|బెండకాయలు"] }),
  e("brinjal", "veg", 3, { say: ["brinjal|brinjals", "eggplant"], alt: ["eggplant", "aubergine"], hi: ["baingan"], hiD: ["बैंगन"], te: ["vankaya|vankayalu"], teT: ["వంకాయ|వంకాయలు"] }),
  e("carrot", "veg", 3, { say: ["carrot|carrots"], hi: ["gajar"], hiD: ["गाजर"], te: ["carrot|carrots"], teT: ["క్యారెట్"] }),
  e("cabbage", "veg", 2, { hi: ["patta gobhi", "band gobhi"], hiD: ["पत्ता गोभी"], te: ["cabbage"], teT: ["క్యాబేజీ"] }),
  e("cauliflower", "veg", 2, { say: ["cauliflower", "gobi"], hi: ["phool gobhi", "gobhi"], hiD: ["फूल गोभी"], te: ["cauliflower", "gobi puvvu"], teT: ["కాలీఫ్లవర్"] }),
  e("cucumber", "veg", 2, { say: ["cucumber|cucumbers"], hi: ["kheera", "kakdi"], hiD: ["खीरा"], te: ["keera dosakaya", "keera"], teT: ["కీర దోసకాయ"] }),
  e("capsicum", "veg", 2, { say: ["capsicum", "green capsicum", "bell pepper"], alt: ["bell pepper"], hi: ["shimla mirch"], hiD: ["शिमला मिर्च"], te: ["capsicum", "bengaluru mirapakaya"], teT: ["క్యాప్సికం"] }),
  e("beans", "veg", 2, { noCount: true, say: ["beans", "french beans"], alt: ["bean"], hi: ["beans", "phali"], hiD: ["बीन्स"], te: ["beans"], teT: ["బీన్స్"] }),
  e("bottle gourd", "veg", 1, { say: ["bottle gourd", "lauki"], alt: ["gourd"], hi: ["lauki", "ghiya"], hiD: ["लौकी"], te: ["sorakaya"], teT: ["సొరకాయ"] }),
  e("bitter gourd", "veg", 1, { say: ["bitter gourd", "karela"], alt: ["gourd"], hi: ["karela"], hiD: ["करेला"], te: ["kakarakaya|kakarakayalu"], teT: ["కాకరకాయ|కాకరకాయలు"] }),
  e("green peas", "veg", 2, { noCount: true, say: ["green peas", "peas", "matar"], alt: ["peas", "pea"], hi: ["matar", "hari matar"], hiD: ["मटर"], te: ["batani", "pachi batani"], teT: ["బఠాణీలు"] }),
  e("radish", "veg", 1, { hi: ["mooli"], hiD: ["मूली"], te: ["mullangi"], teT: ["ముల్లంగి"] }),
  e("beetroot", "veg", 1, { hi: ["chukandar", "beetroot"], hiD: ["चुकंदर"], te: ["beetroot"], teT: ["బీట్‌రూట్"] }),
  e("drumstick", "veg", 1, { say: ["drumstick|drumsticks"], hi: ["drumstick", "sahjan"], hiD: ["सहजन"], te: ["munagakaya|munagakayalu"], teT: ["మునగకాయ|మునగకాయలు"] }),
  e("lemon", "fruit_count", 3, { say: ["lemon|lemons"], alt: ["lime"], hi: ["nimbu"], hiD: ["नींबू"], te: ["nimmakaya|nimmakayalu"], teT: ["నిమ్మకాయ|నిమ్మకాయలు"], dozen: true }),
  // Fruit
  e("banana", "fruit_count", 4, { say: ["banana|bananas"], hi: ["kela|kele"], hiD: ["केला|केले"], te: ["arati pandu|arati pandlu"], teT: ["అరటిపండు|అరటిపండ్లు"], dozen: true, kg: true }),
  e("apple", "fruit_count", 3, { say: ["apple|apples"], hi: ["seb"], hiD: ["सेब"], te: ["apple|apples"], teT: ["ఆపిల్"], kg: true }),
  e("mango", "fruit_count", 2, { say: ["mango|mangoes"], hi: ["aam"], hiD: ["आम"], te: ["mamidi pandu|mamidi pandlu"], teT: ["మామిడిపండు|మామిడిపండ్లు"], dozen: true, kg: true }),
  e("orange", "fruit_count", 2, { say: ["orange|oranges"], hi: ["santra|santre"], hiD: ["संतरा|संतरे"], te: ["kamala pandu|kamala pandlu", "orange|oranges"], teT: ["కమలాపండు|కమలాపండ్లు"], dozen: true, kg: true }),
  e("coconut", "fruit_count", 2, { say: ["coconut|coconuts"], hi: ["nariyal"], hiD: ["नारियल"], te: ["kobbarikaya|kobbarikayalu", "kobbari kaya"], teT: ["కొబ్బరికాయ|కొబ్బరికాయలు"] }),
  e("papaya", "fruit_count", 1, { hi: ["papita"], hiD: ["पपीता"], te: ["boppayi"], teT: ["బొప్పాయి"], kg: true }),
  e("watermelon", "fruit_count", 1, { hi: ["tarbooz"], hiD: ["तरबूज"], te: ["puchakaya"], teT: ["పుచ్చకాయ"], kg: true }),
  e("grapes", "fruit_weight", 2, { alt: ["grape"], hi: ["angoor"], hiD: ["अंगूर"], te: ["draksha"], teT: ["ద్రాక్ష"] }),
  e("pomegranate", "fruit_weight", 1, { say: ["pomegranate|pomegranates"], hi: ["anaar"], hiD: ["अनार"], te: ["danimma"], teT: ["దానిమ్మ"] }),
  // Rice, dal, flours, sugar, salt
  e("rice", "grain", 4, { hi: ["chawal"], hiD: ["चावल"], te: ["biyyam"], teT: ["బియ్యం"], brands: ["India Gate", "Daawat", "Fortune"], pack: "bag" }),
  e("basmati rice", "grain", 2, { say: ["basmati rice", "basmati"], alt: ["basmati"], hi: ["basmati chawal"], hiD: ["बासमती चावल"], te: ["basmati biyyam"], teT: ["బాస్మతి బియ్యం"], brands: ["India Gate", "Daawat"], pack: "bag" }),
  e("sona masoori rice", "grain", 2, { say: ["sona masoori rice", "sona masoori"], alt: ["sona masoori", "sona masuri"], hi: ["sona masoori chawal"], te: ["sona masoori biyyam"], teT: ["సోనా మసూరి బియ్యం"], brands: ["Fortune", "Daawat"], pack: "bag" }),
  e("toor dal", "grain", 4, { say: ["toor dal", "tur dal", "arhar dal"], alt: ["toor", "tur", "arhar", "pigeon"], hi: ["arhar dal", "toor dal", "arhar ki dal"], hiD: ["अरहर दाल", "तूर दाल"], te: ["kandi pappu"], teT: ["కందిపప్పు", "కంది పప్పు"], brands: ["Tata Sampann", "Fortune"] }),
  e("moong dal", "grain", 2, { alt: ["moong", "mung"], hi: ["moong dal", "moong ki dal"], hiD: ["मूंग दाल"], te: ["pesara pappu"], teT: ["పెసరపప్పు"], brands: ["Tata Sampann", "Fortune"] }),
  e("urad dal", "grain", 2, { alt: ["urad", "black gram"], hi: ["urad dal"], hiD: ["उड़द दाल"], te: ["minapa pappu", "minappappu"], teT: ["మినపప్పు"], brands: ["Tata Sampann", "Fortune"] }),
  e("chana dal", "grain", 2, { alt: ["chana", "bengal gram"], hi: ["chana dal"], hiD: ["चना दाल"], te: ["senaga pappu"], teT: ["శనగపప్పు"], brands: ["Tata Sampann", "Fortune"] }),
  e("masoor dal", "grain", 1, { alt: ["masoor", "red lentil"], hi: ["masoor dal", "masoor ki dal"], hiD: ["मसूर दाल"], te: ["masoor dal"], brands: ["Tata Sampann", "Fortune"] }),
  e("atta", "grain", 4, { say: ["atta", "wheat flour", "whole wheat atta"], alt: ["atta", "wheat flour", "flour"], hi: ["aata", "atta", "gehun ka aata"], hiD: ["आटा", "गेहूं का आटा"], te: ["godhuma pindi", "atta"], teT: ["గోధుమ పిండి"], brands: ["Aashirvaad", "Pillsbury"], pack: "bag" }),
  e("maida", "grain", 1, { say: ["maida", "all purpose flour"], alt: ["maida", "all purpose flour", "refined flour", "flour"], hi: ["maida"], hiD: ["मैदा"], te: ["maida"], teT: ["మైదా"], brands: ["Aashirvaad", "Fortune"] }),
  e("sooji", "grain", 2, { say: ["sooji", "rava", "semolina", "suji"], alt: ["sooji", "suji", "rava", "semolina"], hi: ["suji", "sooji", "rawa"], hiD: ["सूजी"], te: ["ravva", "bombay ravva"], teT: ["రవ్వ"], brands: ["Aashirvaad", "Fortune"] }),
  e("besan", "grain", 2, { say: ["besan", "gram flour"], alt: ["besan", "gram flour", "chickpea flour"], hi: ["besan"], hiD: ["बेसन"], te: ["senaga pindi"], teT: ["శనగపిండి"], brands: ["Aashirvaad", "Fortune"] }),
  e("poha", "grain", 2, { say: ["poha", "flattened rice"], alt: ["poha", "flattened rice", "beaten rice"], hi: ["poha"], hiD: ["पोहा"], te: ["atukulu"], teT: ["అటుకులు"], brands: ["Tata Sampann"] }),
  e("sugar", "grain", 4, { hi: ["cheeni", "chini", "shakkar"], hiD: ["चीनी"], te: ["chakkera", "panchadara"], teT: ["చక్కెర", "పంచదార"] }),
  e("salt", "grain", 3, { hi: ["namak"], hiD: ["नमक"], te: ["uppu"], teT: ["ఉప్పు"], brands: ["Tata Salt", "Aashirvaad Salt"] }),
  e("jaggery", "grain", 1, { say: ["jaggery", "gud"], hi: ["gud", "gur"], hiD: ["गुड़"], te: ["bellam"], teT: ["బెల్లం"] }),
  e("rajma", "grain", 1, { say: ["rajma", "kidney beans"], alt: ["rajma", "kidney bean"], hi: ["rajma"], hiD: ["राजमा"], te: ["rajma"], brands: ["Tata Sampann", "Fortune"] }),
  e("kabuli chana", "grain", 1, { say: ["kabuli chana", "chickpeas", "chole"], alt: ["chana", "chickpea", "chole"], hi: ["kabuli chana", "chole"], hiD: ["काबुली चना", "छोले"], te: ["kabuli chana"], brands: ["Tata Sampann", "Fortune"] }),
  e("sabudana", "grain", 1, { say: ["sabudana", "sago"], alt: ["sabudana", "sago"], hi: ["sabudana"], hiD: ["साबूदाना"], te: ["saggubiyyam"], teT: ["సగ్గుబియ్యం"], brands: ["Tata Sampann"] }),
  // Oil and ghee
  e("oil", "oil", 2, { say: ["oil", "cooking oil"], hi: ["tel"], hiD: ["तेल"], te: ["nune"], teT: ["నూనె"], pack: "bottle" }),
  e("sunflower oil", "oil", 3, { alt: ["sunflower oil", "oil"], hi: ["sunflower tel", "sunflower oil"], hiD: ["सनफ्लावर तेल"], te: ["sunflower nune", "sunflower oil"], teT: ["సన్‌ఫ్లవర్ నూనె"], brands: ["Fortune", "Freedom"], pack: "packet" }),
  e("groundnut oil", "oil", 2, { say: ["groundnut oil", "peanut oil"], alt: ["groundnut", "peanut oil"], hi: ["moongfali ka tel", "mungfali tel"], hiD: ["मूंगफली का तेल"], te: ["palli nune", "verusenaga nune"], teT: ["పల్లీ నూనె"], brands: ["Fortune", "Dhara"], pack: "bottle" }),
  e("mustard oil", "oil", 1, { alt: ["mustard oil"], hi: ["sarson ka tel", "sarson tel"], hiD: ["सरसों का तेल", "सरसों तेल"], te: ["mustard oil"], brands: ["Fortune", "Dhara"], pack: "bottle" }),
  e("coconut oil", "oil", 1, { alt: ["coconut oil"], hi: ["nariyal tel", "nariyal ka tel"], hiD: ["नारियल तेल"], te: ["kobbari nune"], teT: ["కొబ్బరి నూనె"], brands: ["Parachute"], pack: "bottle" }),
  e("ghee", "ghee", 3, { say: ["ghee", "desi ghee"], hi: ["ghee", "desi ghee"], hiD: ["घी", "देसी घी"], te: ["neyyi"], teT: ["నెయ్యి"], brands: ["Amul", "Gowardhan"], pack: "tin" }),
  // Dairy, eggs, bread
  e("milk", "milk", 5, { hi: ["doodh", "dudh"], hiD: ["दूध"], te: ["paalu", "palu", "paal"], teT: ["పాలు"], brands: ["Amul", "Heritage"] }),
  e("curd", "dairy", 3, { say: ["curd", "yogurt", "dahi"], alt: ["curd", "yogurt", "yoghurt", "dahi"], hi: ["dahi"], hiD: ["दही"], te: ["perugu"], teT: ["పెరుగు"], brands: ["Amul", "Heritage"] }),
  e("buttermilk", "milk", 2, { say: ["buttermilk", "chaas"], alt: ["buttermilk"], hi: ["chaas", "chhachh"], hiD: ["छाछ"], te: ["majjiga"], teT: ["మజ్జిగ"], brands: ["Amul", "Heritage"] }),
  e("paneer", "dairy", 3, { say: ["paneer", "cottage cheese"], alt: ["paneer", "cottage cheese"], hi: ["paneer"], hiD: ["पनीर"], te: ["paneer"], teT: ["పనీర్"], brands: ["Amul", "Milky Mist"] }),
  e("butter", "dairy", 3, { hi: ["makhan", "butter"], hiD: ["मक्खन"], te: ["venna", "butter"], teT: ["వెన్న"], brands: ["Amul", "Britannia"] }),
  e("cheese", "cheese", 2, { say: ["cheese", "cheese slices"], hi: ["cheese"], te: ["cheese"], brands: ["Amul", "Britannia"] }),
  e("eggs", "egg", 4, { say: ["egg|eggs"], alt: ["egg"], hi: ["anda|ande"], hiD: ["अंडा|अंडे"], te: ["guddu|gudlu"], teT: ["గుడ్డు|గుడ్లు"], brands: ["Eggoz"], pack: "box" }),
  e("bread", "packaged", 4, { say: ["bread"], hi: ["bread", "double roti"], hiD: ["ब्रेड"], te: ["bread"], teT: ["బ్రెడ్"], brands: ["Britannia", "English Oven", "Harvest Gold"] }),
  e("brown bread", "packaged", 2, { alt: ["brown bread"], hi: ["brown bread"], te: ["brown bread"], brands: ["English Oven"] }),
  e("pav", "packaged", 1, { say: ["pav", "pav buns"], alt: ["pav", "bun"], hi: ["pav", "ladi pav"], te: ["pav"], brands: ["Britannia"] }),
  // Tea, coffee, spices
  e("tea", "spice", 3, { say: ["tea", "tea powder", "tea leaves"], hi: ["chai patti", "chai ki patti"], hiD: ["चाय पत्ती"], te: ["tea podi", "tea powder"], teT: ["టీ పొడి"], brands: ["Tata Tea"], pack: "box" }),
  e("coffee", "spice", 2, { say: ["coffee", "coffee powder"], hi: ["coffee"], hiD: ["कॉफ़ी"], te: ["coffee podi", "coffee powder"], teT: ["కాఫీ పొడి"], brands: ["Nescafe"], pack: "box" }),
  e("turmeric", "spice", 2, { say: ["turmeric", "turmeric powder", "haldi"], alt: ["turmeric"], hi: ["haldi", "haldi powder"], hiD: ["हल्दी"], te: ["pasupu"], teT: ["పసుపు"], brands: ["Everest"] }),
  e("chilli powder", "spice", 2, { say: ["chilli powder", "red chilli powder", "chili powder"], alt: ["chilli powder", "chili powder", "red chilli"], hi: ["lal mirch powder", "mirch powder"], hiD: ["लाल मिर्च पाउडर", "मिर्च पाउडर"], te: ["karam", "karam podi"], teT: ["కారం"], brands: ["MDH"] }),
  e("cumin", "spice", 2, { say: ["cumin", "cumin seeds", "jeera"], alt: ["cumin", "jeera"], hi: ["jeera"], hiD: ["जीरा"], te: ["jeelakarra"], teT: ["జీలకర్ర"], brands: ["Tata Sampann"] }),
  e("mustard seeds", "spice", 1, { say: ["mustard seeds", "rai"], alt: ["mustard"], hi: ["rai", "sarson ke dane"], hiD: ["राई"], te: ["aavalu"], teT: ["ఆవాలు"], brands: ["Catch"] }),
  e("garam masala", "spice", 1, { alt: ["garam masala", "masala"], hi: ["garam masala"], hiD: ["गरम मसाला"], te: ["garam masala"], teT: ["గరం మసాలా"], brands: ["Everest"] }),
  e("tamarind", "spice", 1, { say: ["tamarind", "imli"], hi: ["imli"], hiD: ["इमली"], te: ["chintapandu"], teT: ["చింతపండు"] }),
  e("coriander powder", "spice", 1, { say: ["coriander powder", "dhania powder"], alt: ["coriander powder", "coriander"], hi: ["dhaniya powder"], hiD: ["धनिया पाउडर"], te: ["dhaniyala podi"], teT: ["ధనియాల పొడి"] }),
  // Dry fruit and nuts
  e("almonds", "nuts", 2, { say: ["almonds", "badam"], alt: ["almond"], hi: ["badam"], hiD: ["बादाम"], te: ["badam"], teT: ["బాదం"], brands: ["Happilo", "Farmley"] }),
  e("cashews", "nuts", 2, { say: ["cashews", "cashew nuts", "kaju"], alt: ["cashew"], hi: ["kaju"], hiD: ["काजू"], te: ["jeedipappu", "kaju"], teT: ["జీడిపప్పు"], brands: ["Happilo", "Farmley"] }),
  e("raisins", "nuts", 1, { say: ["raisins", "kishmish"], alt: ["raisin"], hi: ["kishmish"], hiD: ["किशमिश"], te: ["kismis"], brands: ["Happilo"] }),
  e("dates", "nuts", 1, { say: ["dates", "khajoor"], alt: ["date"], hi: ["khajoor"], hiD: ["खजूर"], te: ["kharjuram"], teT: ["ఖర్జూరం"], brands: ["Lion Dates"] }),
  e("peanuts", "nuts", 2, { say: ["peanuts", "groundnuts"], alt: ["peanut", "groundnut"], hi: ["moongfali", "mungfali"], hiD: ["मूंगफली"], te: ["palli", "pallilu"], teT: ["పల్లీలు"] }),
  // Meat and fish
  e("chicken", "meat", 3, { hi: ["chicken"], hiD: ["चिकन"], te: ["chicken", "kodi"], teT: ["చికెన్"], brands: ["Licious"] }),
  e("mutton", "meat", 2, { hi: ["mutton"], hiD: ["मटन"], te: ["mutton"], teT: ["మటన్"] }),
  e("fish", "meat", 2, { hi: ["machli", "machhli"], hiD: ["मछली"], te: ["chepalu"], teT: ["చేపలు"] }),
  // Packaged food
  e("noodles", "packaged", 3, { alt: ["noodle"], hi: ["noodles"], hiD: ["नूडल्स"], te: ["noodles"], teT: ["నూడుల్స్"], brands: ["Maggi"], brandItem: ["Maggi"] }),
  e("biscuits", "packaged", 3, { say: ["biscuits", "biscuit|biscuits"], alt: ["biscuit", "cookie"], hi: ["biscuit"], hiD: ["बिस्कुट"], te: ["biscuits"], teT: ["బిస్కెట్లు"], brands: ["Parle", "Britannia"] }),
  e("chips", "packaged", 2, { alt: ["chip", "crisps"], hi: ["chips"], hiD: ["चिप्स"], te: ["chips"], teT: ["చిప్స్"], brands: ["Bingo!"] }),
  e("oats", "packaged", 1, { alt: ["oat"], hi: ["oats"], hiD: ["ओट्स"], te: ["oats"], brands: ["Quaker", "Saffola"], pack: "box" }),
  e("idli dosa batter", "packaged", 2, { say: ["idli dosa batter", "dosa batter", "idli batter"], alt: ["batter"], hi: ["dosa batter", "idli batter"], te: ["dosa pindi", "idli pindi"], teT: ["దోస పిండి", "ఇడ్లీ పిండి"], brands: ["iD Fresh", "MTR"] }),
  e("vermicelli", "packaged", 1, { say: ["vermicelli", "semiya"], alt: ["vermicelli", "semiya"], hi: ["seviyan", "sewai"], hiD: ["सेवइयां"], te: ["semiya"], teT: ["సేమియా"], brands: ["Bambino"] }),
  e("tomato ketchup", "packaged", 2, { say: ["tomato ketchup", "ketchup", "tomato sauce"], alt: ["ketchup", "tomato sauce"], hi: ["ketchup", "tomato sauce"], te: ["tomato sauce", "ketchup"], brands: ["Kissan", "Maggi"], pack: "bottle" }),
  e("jam", "packaged", 1, { say: ["jam", "fruit jam"], hi: ["jam"], te: ["jam"], brands: ["Kissan"], pack: "bottle" }),
  e("honey", "packaged", 1, { hi: ["shahad"], hiD: ["शहद"], te: ["tene"], teT: ["తేనె"], brands: ["Dabur"], pack: "bottle" }),
  e("mango pickle", "packaged", 1, { say: ["mango pickle", "avakaya"], alt: ["pickle"], hi: ["aam ka achaar"], hiD: ["आम का अचार"], te: ["avakaya"], teT: ["ఆవకాయ"], brands: ["Priya"], pack: "bottle" }),
  e("water", "packaged", 2, { say: ["water", "drinking water"], hi: ["paani"], hiD: ["पानी"], te: ["neellu", "water"], teT: ["నీళ్ళు"], pack: "bottle" }),
  // Household
  e("soap", "packaged", 2, { say: ["soap|soaps", "bathing soap"], hi: ["sabun"], hiD: ["साबुन"], te: ["sabbu", "soap"], teT: ["సబ్బు"], brands: ["Lifebuoy", "Dettol", "Lux"] }),
  e("toothpaste", "packaged", 2, { say: ["toothpaste", "paste"], alt: ["toothpaste", "tooth paste"], hi: ["toothpaste", "manjan"], hiD: ["टूथपेस्ट"], te: ["paste", "toothpaste"], teT: ["టూత్‌పేస్ట్"], brands: ["Colgate", "Pepsodent"], brandItem: ["Colgate"] }),
  e("detergent", "detergent", 2, { say: ["detergent", "washing powder", "detergent powder"], alt: ["detergent", "washing powder"], hi: ["washing powder", "surf"], hiD: ["वाशिंग पाउडर"], te: ["washing powder", "surf"], brands: ["Surf Excel", "Ariel", "Tide"], brandItem: ["Surf Excel"] }),
  e("dishwash bar", "packaged", 1, { say: ["dishwash bar", "vessel soap"], alt: ["dishwash", "dish wash", "vessel"], hi: ["bartan sabun"], te: ["vim bar"], brands: ["Vim", "Pril"], brandItem: ["Vim"] }),
];

/** Number words. Keys are the numbers; values the ways to say them. */
export const NUMBERS = {
  en: { 1: ["one", "a"], 2: ["two"], 3: ["three"], 4: ["four"], 5: ["five"], 6: ["six"], 7: ["seven"], 8: ["eight"], 10: ["ten"], 12: ["twelve"], 20: ["twenty"], 25: ["twenty five"], 30: ["thirty"], 50: ["fifty"] },
  hi: { 1: ["ek"], 2: ["do"], 3: ["teen"], 4: ["char", "chaar"], 5: ["paanch"], 6: ["chhe"], 7: ["saat"], 8: ["aath"], 10: ["das"], 12: ["barah"], 20: ["bees"], 25: ["pachees"], 30: ["tees"], 50: ["pachaas"] },
  hiD: { 1: ["एक"], 2: ["दो"], 3: ["तीन"], 4: ["चार"], 5: ["पाँच"], 6: ["छह"], 10: ["दस"], 12: ["बारह"], 20: ["बीस"] },
  te: { 1: ["oka", "okka"], 2: ["rendu"], 3: ["moodu", "mudu"], 4: ["naalugu"], 5: ["aidu"], 6: ["aaru"], 7: ["edu"], 8: ["enimidi"], 10: ["padi"], 12: ["pannendu"], 20: ["iravai"], 30: ["muppai"], 50: ["yabhai"] },
  teT: { 1: ["ఒక"], 2: ["రెండు"], 3: ["మూడు"], 4: ["నాలుగు"], 5: ["ఐదు"], 6: ["ఆరు"], 10: ["పది"], 12: ["పన్నెండు"] },
};

/** Fractions said with kg or litre (Hindi "aadha kilo", Telugu "ara kilo"). */
export const FRACTIONS = {
  en: { 0.5: ["half", "half a"], 0.25: ["quarter", "a quarter"], 1.5: ["one and a half", "1.5", "one and half"], 2.5: ["two and a half", "2.5"] },
  hi: { 0.5: ["aadha", "adha"], 0.25: ["paav", "pav"], 1.5: ["dedh", "derh"], 2.5: ["dhai", "dhaai"] },
  hiD: { 0.5: ["आधा"], 0.25: ["पाव"], 1.5: ["डेढ़"], 2.5: ["ढाई"] },
  te: { 0.5: ["ara"], 0.25: ["pavu"], 1.5: ["okatinnara"], 2.5: ["rendunnara"] },
  teT: { 0.5: ["అర"], 0.25: ["పావు"], 1.5: ["ఒకటిన్నర"], 2.5: ["రెండున్నర"] },
};

/** Grams said in words (hundreds). */
export const GRAM_WORDS = {
  hi: { 100: ["sau gram"], 200: ["do sau gram"], 250: ["dhai sau gram"], 500: ["paanch sau gram"] },
  hiD: { 100: ["सौ ग्राम"], 200: ["दो सौ ग्राम"], 250: ["ढाई सौ ग्राम"], 500: ["पाँच सौ ग्राम"] },
  te: { 100: ["vanda grams"], 200: ["rendu vandala grams"], 500: ["aidu vandala grams"] },
  teT: { 100: ["వంద గ్రాములు"], 200: ["రెండు వందల గ్రాములు"], 500: ["ఐదు వందల గ్రాములు"] },
};

/** Unit words per language: [singular, plural] lists. */
export const UNIT_WORDS = {
  en: {
    kg: [["kg", "kilo"], ["kg", "kgs", "kilos", "kilo"]], g: [["g", "gram", "gm"], ["grams", "g", "gm", "gms"]], l: [["litre", "liter", "ltr"], ["litres", "liters", "ltr"]],
    ml: [["ml"], ["ml"]], dozen: [["dozen"], ["dozen"]], piece: [["piece", "pc"], ["pieces", "pcs"]],
    packet: [["packet", "pack"], ["packets", "packs"]], bottle: [["bottle"], ["bottles"]], box: [["box"], ["boxes"]], bag: [["bag"], ["bags"]], tin: [["tin"], ["tins"]],
    case: [["case"], ["cases"]], carton: [["carton"], ["cartons"]],
  },
  hi: {
    kg: [["kilo", "kg"], ["kilo", "kg"]], g: [["gram"], ["gram", "grams"]], l: [["litre", "liter"], ["litre", "liter"]], ml: [["ml"], ["ml"]],
    dozen: [["darjan", "dozen"], ["darjan", "dozen"]], piece: [["piece"], ["piece"]], packet: [["packet"], ["packet", "packets"]], bottle: [["bottle"], ["bottle"]],
    box: [["dabba", "box"], ["dabbe", "box"]], bag: [["bag", "bori"], ["bag", "bori"]], tin: [["tin", "dabba"], ["tin", "dabbe"]], case: [["peti", "case"], ["peti", "case"]], carton: [["carton", "peti"], ["carton", "peti"]],
  },
  hiD: {
    kg: [["किलो"], ["किलो"]], g: [["ग्राम"], ["ग्राम"]], l: [["लीटर"], ["लीटर"]], ml: [["ml"], ["ml"]], dozen: [["दर्जन"], ["दर्जन"]], piece: [["पीस"], ["पीस"]],
    packet: [["पैकेट"], ["पैकेट"]], bottle: [["बोतल"], ["बोतल"]], box: [["डिब्बा"], ["डिब्बे"]], bag: [["बोरी"], ["बोरी"]], tin: [["डिब्बा"], ["डिब्बे"]],
  },
  te: {
    kg: [["kilo", "kg"], ["kilolu", "kilo", "kg"]], g: [["gram", "grams"], ["grams", "gramulu"]], l: [["litre", "liter"], ["litres", "liters"]], ml: [["ml"], ["ml"]],
    dozen: [["dozen", "dazanu"], ["dozen", "dazanlu"]], piece: [["piece"], ["pieces"]], packet: [["packet"], ["packets", "packetlu"]], bottle: [["bottle"], ["bottles"]],
    box: [["box", "dabba"], ["boxes", "dabbalu"]], bag: [["bag", "bastha"], ["bags", "basthalu"]], tin: [["tin", "dabba"], ["tins", "dabbalu"]], case: [["case"], ["cases"]], carton: [["carton"], ["cartons"]],
  },
  teT: {
    kg: [["కిలో", "కేజీ"], ["కిలోలు", "కేజీలు"]], g: [["గ్రాము"], ["గ్రాములు"]], l: [["లీటర్"], ["లీటర్లు"]], ml: [["ml"], ["ml"]], dozen: [["డజను"], ["డజన్లు"]],
    piece: [["పీస్"], ["పీసులు"]], packet: [["ప్యాకెట్"], ["ప్యాకెట్లు"]], bottle: [["బాటిల్"], ["బాటిల్స్"]], box: [["డబ్బా"], ["డబ్బాలు"]], bag: [["బస్తా"], ["బస్తాలు"]], tin: [["డబ్బా"], ["డబ్బాలు"]],
  },
};

/**
 * A few everyday items in Tamil and Kannada script, for typed shopping lists (list_to_cart reads
 * lists in any Indian language). Only for list lines; the assistant's other languages come from
 * eval.ts's own cases. Keys are LEXICON `en` words.
 */
export const OTHER_SCRIPTS = {
  rice: { ta: ["அரிசி"], kn: ["ಅಕ್ಕಿ"] },
  milk: { ta: ["பால்"], kn: ["ಹಾಲು"] },
  sugar: { ta: ["சர்க்கரை"], kn: ["ಸಕ್ಕರೆ"] },
  tomato: { ta: ["தக்காளி"], kn: ["ಟೊಮೆಟೊ"] },
  onion: { ta: ["வெங்காயம்"], kn: ["ಈರುಳ್ಳಿ"] },
  potato: { ta: ["உருளைக்கிழங்கு"], kn: ["ಆಲೂಗಡ್ಡೆ"] },
  "toor dal": { ta: ["துவரம் பருப்பு"], kn: ["ತೊಗರಿ ಬೇಳೆ"] },
  "urad dal": { ta: ["உளுத்தம் பருப்பு"], kn: ["ಉದ್ದಿನ ಬೇಳೆ"] },
  oil: { ta: ["எண்ணெய்"], kn: ["ಎಣ್ಣೆ"] },
  eggs: { ta: ["முட்டை"], kn: ["ಮೊಟ್ಟೆ"] },
  salt: { ta: ["உப்பு"], kn: ["ಉಪ್ಪು"] },
  curd: { ta: ["தயிர்"], kn: ["ಮೊಸರು"] },
  coconut: { ta: ["தேங்காய்"], kn: ["ತೆಂಗಿನಕಾಯಿ"] },
  ghee: { ta: ["நெய்"], kn: ["ತುಪ್ಪ"] },
  banana: { ta: ["வாழைப்பழம்"], kn: ["ಬಾಳೆಹಣ್ಣು"] },
  coriander: { ta: ["கொத்தமல்லி"], kn: ["ಕೊತ್ತಂಬರಿ"] },
  tamarind: { ta: ["புளி"], kn: ["ಹುಣಸೆಹಣ್ಣು"] },
  "curry leaves": { ta: ["கறிவேப்பிலை"], kn: ["ಕರಿಬೇವು"] },
};
export const OTHER_UNIT_WORDS = {
  ta: { kg: "கிலோ", l: "லிட்டர்", pack: "பாக்கெட்", g: "கிராம்" },
  kn: { kg: "ಕೆಜಿ", l: "ಲೀಟರ್", pack: "ಪ್ಯಾಕೆಟ್", g: "ಗ್ರಾಂ" },
};
