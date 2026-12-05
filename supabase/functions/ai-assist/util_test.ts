import { assertEquals } from "jsr:@std/assert@1.0.14";

import { LIST_SCHEMA } from "./prompts.ts";
import { asksVeg, documentNumber, hasIndicScript, parseJson, redact, schemaProblem } from "./util.ts";

Deno.test("personal details are removed", () => {
  assertEquals(redact("Call +91 98480 22338 or a.b@example.com, pin 500081"), "Call [number] or [email], pin [pin]");
  for (const [said, sent] of [
    ["call me on 9848022338", "call me on [number]"],
    ["call me on 98480 22338", "call me on [number]"],
    ["call me on 98480-22338", "call me on [number]"],
    ["call me on +919848022338", "call me on [number]"],
    ["call me on +91 98480 22338", "call me on [number]"],
    ["call me on +91-98480-22338", "call me on [number]"],
    ["call me on 09848022338", "call me on [number]"],
    ["call me on 0 98480 22338", "call me on [number]"],
    ["landline 040 2345 6789", "landline [number]"],
    ["mail ravi.k+orders@example.co.in now", "mail [email] now"],
    ["deliver to 500081", "deliver to [pin]"],
    // A bare six-digit number cannot be told from a PIN code: it is removed (say the RT in front).
    ["order 100231", "order [pin]"],
    // Look-alikes of RATION's numbers that are not one stay personal data.
    ["RTT2600000123", "RTT[number]"],
    ["PO2613-00012", "PO[number]"],
    ["art 26 0100001", "art [number]"],
  ]) assertEquals(redact(said), sent, said);
});

Deno.test("RATION's own numbers are kept, written as RATION writes them (letters and digits only)", () => {
  for (const [said, sent] of [
    // Tickets (and invoices, credit notes) per brand and financial year: RTT260000012.
    ["draft a reply for RTT260000012", "draft a reply for RTT260000012"],
    ["draft a reply for RTT26-0000012", "draft a reply for RTT260000012"],
    ["ticket rtt26-0000012", "ticket RTT260000012"],
    ["ticket rtt 26 0000012", "ticket RTT260000012"],
    ["ticket RTT 26 12 ka reply", "ticket RTT260000012 ka reply"],
    ["ticket rtt 2600 00012", "ticket RTT260000012"],
    ["invoice RTI26-0000004 and credit note rtc 26 9", "invoice RTI260000004 and credit note RTC260000009"],
    // Orders: RT, the year and 12 digits, grouped any way.
    ["where is RT26482910365571", "where is RT26482910365571"],
    ["where is RT26-482910365571", "where is RT26482910365571"],
    ["where is rt 26 4829 1036 5571 call 9848022338", "where is RT26482910365571 call [number]"],
    ["where is RT 2648 2910 3655 71?", "where is RT26482910365571?"],
    ["where is rt-26-4829-1036-5571", "where is RT26482910365571"],
    ["#RT26482910365571 · late", "#RT26482910365571 · late"],
    // Purchase orders: PO, YYMM and 5 digits.
    ["slip for PO261100012", "slip for PO261100012"],
    ["slip for PO2611-00012", "slip for PO261100012"],
    ["slip for po 2611 12", "slip for PO261100012"],
    ["slip for PO 26 11 00012", "slip for PO261100012"],
    // Stock arrivals (Influx IDs): IN, the location code, YYMM and the number.
    ["batch INRC0126110001 lost", "batch INRC0126110001 lost"],
    ["batch IN-RC01-2611-0001 lost", "batch INRC0126110001 lost"],
    ["batch in rc 01 2611 12", "batch INRC0126110012"],
    ["batch IN-TESTGD01-2611-12345", "batch INTESTGD01261112345"],
    // A store code with digits stays as it is.
    ["sales at RC01 and RT01 today", "sales at RC01 and RT01 today"],
  ]) assertEquals(redact(said), sent, said);
});

Deno.test("numbers kept next to personal data that is removed", () => {
  assertEquals(redact("RT26482910365571 call 9848022338"), "RT26482910365571 call [number]");
  assertEquals(redact("rt 26 4829 1036 5571, 98480 22338, a@b.in, 500081"), "RT26482910365571, [number], [email], [pin]");
  assertEquals(redact("RTT260000012 9848022338 PO261100012"), "RTT260000012 [number] PO261100012");
  assertEquals(redact("ఆర్డర్ RT26482910365571 రాలేదు, ఫోన్ 9848022338"), "ఆర్డర్ RT26482910365571 రాలేదు, ఫోన్ [number]");
  assertEquals(redact("my number is 98480 22338 and order RT 26 4829 1036 5571"), "my number is [number] and order RT26482910365571");
  // A phone number said after RT is not an order number, and neither is a short number.
  assertEquals(redact("RT 9848022338"), "RT [number]");
  assertEquals(redact("where is RT 100231"), "where is RT [pin]");
  // Two numbers side by side are both kept.
  assertEquals(redact("RT26482910365571RTT260000012"), "RT26482910365571RTT260000012");
  // Characters redact uses for itself cannot be smuggled in.
  assertEquals(redact("a\uE000b RT26482910365571"), "ab RT26482910365571");
});

Deno.test("location codes given are kept and written as RATION writes them", () => {
  const locations = ["RC01", "TESTGD01", "HYD02"];
  assertEquals(redact("sales at rc 01 and testgd01, stock at Hyd-02", { locations }), "sales at RC01 and TESTGD01, stock at HYD02");
  assertEquals(redact("orders at rc 01 call 9848022338", { locations }), "orders at RC01 call [number]");
  // Only the codes given, and only whole codes.
  assertEquals(redact("rc 02 and arc01", { locations }), "rc 02 and arc01");
  assertEquals(redact("rc 01"), "rc 01");
  assertEquals(redact("which shop sold most at hyd 02", { locations: ["SHOP", "HYD02"] }), "which shop sold most at HYD02");
});

Deno.test("one document number on its own, in RATION's form", () => {
  assertEquals(documentNumber("rtt 26 12"), "RTT260000012");
  assertEquals(documentNumber("RTT26-0000012"), "RTT260000012");
  assertEquals(documentNumber(" rt26 4829 1036 5571 "), "RT26482910365571");
  assertEquals(documentNumber("RT26482910365571"), "RT26482910365571");
  assertEquals(documentNumber("po 2611 20"), "PO261100020");
  assertEquals(documentNumber("in-rc01-2611-0012"), "INRC0126110012");
  assertEquals(documentNumber("order RT26482910365571"), null);
  assertEquals(documentNumber("RT100231"), null);
  assertEquals(documentNumber("RTNUMBER"), null);
  assertEquals(documentNumber(null), null);
});

Deno.test("Telugu and Hindi script is spotted", () => {
  assertEquals(hasIndicScript("పాలు రాలేదు"), true);
  assertEquals(hasIndicScript("दूध"), true);
  assertEquals(hasIndicScript("paalu raledu"), false);
});

Deno.test("answers are checked against the schema", () => {
  const good = { lines: [{ as_written: "dal 1kg", quantity: 1, unit: "kg", search_terms: ["toor dal"] }], unreadable: [] };
  assertEquals(schemaProblem(LIST_SCHEMA, good), null);
  assertEquals(schemaProblem(LIST_SCHEMA, { lines: [{ as_written: "dal", quantity: "one", unit: null, search_terms: [] }], unreadable: [] }), "answer.lines[0].quantity has the wrong type");
  assertEquals(schemaProblem(LIST_SCHEMA, { lines: [] }), "answer.unreadable is missing");
});

Deno.test("JSON in code fences is read", () => {
  assertEquals(parseJson('```json\n{"a": 1}\n```'), { a: 1 });
});

Deno.test("asksVeg: veg, vegetarian, eggless, Jain and the scripts' words; never non-veg or vegetables", () => {
  for (const t of ["veg snacks", "Pure Veg thali", "vegetarian biryani", "eggless cake", "no egg please", "Jain food", "सिर्फ़ वेज", "వెజ్ మాత్రమే", "shakahari khana"]) assertEquals(asksVeg(t), true, t);
  for (const t of ["things for a birthday party", "fresh vegetables", "non-veg starters", "Non Veg biryani", "नॉन वेज", "good sugar"]) assertEquals(asksVeg(t), false, t);
});

// console build (r4): addresses and names in free text; the same cases as supabase/tests/fix-console.sql (ai_redact).
Deno.test("redact: street addresses and people's names in free text", () => {
  for (const [said, sent] of [
    ["My name is Ravi Kumar, H.No 8-2-293/82/A, Road No. 12, Banjara Hills 500034, call 9848022338", "My name is [name], [address], [address], Banjara Hills [pin], call [number]"],
    ["Flat No. 302 and flat 405, plot 45, flat 20% off, Block C-12, room 4", "[address] and [address], [address], flat 20% off, [address], [address]"],
    ["Mr. Suresh Reddy and my brother Arjun will collect; Lakshmi garu, Sharma ji", "[name] and my brother [name] will collect; [name], [name]"],
    ["Amul Butter 500 g, This is Amul Butter, Dr Oetker, #12-3-45 and item #2", "Amul Butter 500 g, This is Amul Butter, Dr Oetker, [address] and item #2"],
    ["order RT26482910365571, 3rd cross, door no 4-5, D.No 7/12, house 12", "order RT26482910365571, 3rd cross, [address], [address], [address]"],
    // rvconsole (0169): "name:" only at the start of a line ("Brand name: Tata Salt" is product text).
    ["mera naam ravi hai\nname: Sita Devi", "mera naam [name] hai\nname: [name]"],
  ]) assertEquals(redact(said), sent, said);
});

// rvconsole (0169, review of 0165): product and brand names and ordinary text stay; addresses and names
// still go. The same cases as supabase/tests/fix-review-console.sql (ai_redact).
Deno.test("redact: the review's cases", () => {
  for (const [said, sent] of [
    ["The product name is Fortune Rice Bran Oil", "The product name is Fortune Rice Bran Oil"],
    ["Brand name: Tata Salt", "Brand name: Tata Salt"],
    ["Mr Muscle", "Mr Muscle"],
    ["Mr Muscle Kitchen Cleaner and Mrs Bector's cookies", "Mr Muscle Kitchen Cleaner and Mrs Bector's cookies"],
    ["flat 50 off", "flat 50 off"],
    ["Tomatoes 1-2/kg", "Tomatoes 1-2/kg"],
    ["Item #3/4", "Item #3/4"],
    ["cross 5 kg", "cross 5 kg"],
    ["flat 10 rs off, street 5 km", "flat 10 rs off, street 5 km"],
    ["Please Tell Sharma ji", "Please Tell [name]"],
    ["Flat-302", "[address]"],
    ["#302, Sai Residency", "[address]"],
    ["Deliver to Flat 302, Sai Krupa Apartments; Mr Sharma will pay", "Deliver to [address]; [name] will pay"],
    ["#4-5/A near Road 12", "[address] near [address]"],
    ["Lane 4 near #7-1-23/B", "[address] near [address]"],
    ["mera naam ravi hai\nName: Sita Devi", "mera naam [name] hai\nName: [name]"],
    ["Name: Sita Devi", "Name: [name]"],
  ]) assertEquals(redact(said), sent, said);
});
