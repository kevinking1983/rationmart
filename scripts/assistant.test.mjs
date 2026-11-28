// The shopping assistant's conversation (packages/api/src/assistant.ts): pure functions shared by
// the app, the website and B2B ordering. Run: node --test scripts/assistant.test.mjs
// Node strips the TypeScript types; this hook lets it find the package's extensionless imports.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning"); // "module type not specified" for the package's .ts files
const A = await import("../packages/api/src/assistant.ts");
const L = await import("../packages/api/src/assistantLanguages.ts");

const cand = (id, name, unit, price, extra = {}) => ({ product_id: id, slug: id, name, brand: null, unit, price, mrp: price, available: true, image: null, is_veg: true, packs: 1, size_match: false, usual: false, ...extra });
const line = (as_said, terms, status, candidates, choice = null) => ({ as_said, quantity: 1, unit: null, search_terms: terms, status, choice, why: choice ? "only" : null, candidates, ai: true });

const ORDER = {
  intent: "add",
  search: null,
  unclear: [],
  lines: [
    line("1 tomato", ["tomato"], "clear", [cand("t", "Tomato", "1 kg", 3900)], "t"),
    line("1 aloo", ["potato", "aloo"], "ask", [cand("p", "Potato", "1 kg", 3000), cand("b", "Baby Potato", "500 g", 4500), cand("x", "Potato", "1 kg", 5500, { brand: "Brand X" })]),
    line("saffron", ["saffron"], "missing", []),
  ],
};

test("asks about the unclear item with the store's real options, then confirms with prices", () => {
  let step = A.received(A.startConversation("en"), ORDER, "rec-1");
  assert.equal(step.conv.stage, "asking");
  assert.equal(step.say, "saffron is not available here. Which potato? 1. Potato, 1 kg, ₹30; 2. Baby Potato, 500 g, ₹45; or 3. Brand X Potato, 1 kg, ₹55.");
  step = A.heard(step.conv, "the baby one");
  assert.equal(step.conv.stage, "confirming");
  assert.equal(step.say, "I understood: 1 × Tomato, 1 kg, ₹39; 1 × Baby Potato, 500 g, ₹45. Total ₹84. Shall I add these to your cart?");
  step = A.heard(step.conv, "yes please");
  assert.deepEqual(step.action, { kind: "add" });
  assert.deepEqual(A.decisions(step.conv), { "rec-1": "accepted" });
  assert.equal(A.added(step.conv).say, "Added to your cart.");
});

test("questions and confirmations in the customer's language; products and prices stay as RATION has them", () => {
  let step = A.received(A.startConversation("hi"), ORDER, "rec-1");
  assert.match(step.say, /^saffron यहाँ उपलब्ध नहीं है। कौन सा aloo\? 1\. Potato, 1 kg, ₹30; 2\. Baby Potato, 500 g, ₹45; या 3\. Brand X Potato, 1 kg, ₹55\.$/);
  step = A.heard(step.conv, "दो");
  assert.equal(step.conv.drafts[1].choice, "b");
  assert.match(step.say, /^मैंने यह समझा: .*कुल ₹84\. क्या मैं इन्हें आपकी कार्ट में जोड़ दूँ\?$/);
  assert.deepEqual(A.heard(step.conv, "हाँ").action, { kind: "add" });
  for (const l of L.ASSISTANT_LANGUAGES) {
    const p = L.phrasesFor(l.code);
    assert.ok(p.confirm && p.which("x", "y").includes("x") && p.offer("N", "₹1").includes("₹1") && p.pair("N", "I").includes("I"), `${l.name} phrases`);
  }
});

test("choices by number in any script, by name, cheapest, or skip", () => {
  const options = ORDER.lines[1].candidates;
  assert.equal(A.pickOption("2", options), 1);
  assert.equal(A.pickOption("రెండు", options), 1);
  assert.equal(A.pickOption("மூன்று", options), 2);
  assert.equal(A.pickOption("३", options), 2, "Devanagari digit");
  assert.equal(A.pickOption("the second one", options), 1);
  assert.equal(A.pickOption("brand x", options), 2);
  assert.equal(A.pickOption("cheapest", options), 0);
  assert.equal(A.pickOption("vaddu", options), "skip");
  assert.equal(A.pickOption("potato", options), null, "a word all options share does not choose");
});

test("yes and no in many languages; long sentences are not taken as yes", () => {
  for (const y of ["yes", "Haan", "ji haan", "అవును", "சரி", "ಹೌದು", "ശരി", "होय", "হ্যাঁ", "હા", "ਹਾਂ", "ହଁ", "ہاں"]) assert.equal(A.yesNo(y), "yes", y);
  for (const n of ["no", "nahi", "వద్దు", "வேண்டாம்", "ಬೇಡ", "വേണ്ട", "नको", "না", "ના", "ਨਹੀਂ", "ନା", "نہیں"]) assert.equal(A.yesNo(n), "no", n);
  assert.equal(A.yesNo("yes and also add two packets of milk to it please"), null);
});

test("saying no cancels and nothing is added; edits are recorded as edited", () => {
  let step = A.received(A.startConversation("en"), ORDER, "rec-1");
  step = A.heard(step.conv, "1");
  const conv = A.setPacks(step.conv, 0, 3);
  assert.deepEqual(A.decisions(conv), { "rec-1": "edited" });
  const no = A.heard(conv, "no");
  assert.deepEqual(no.action, { kind: "cancel" });
  assert.equal(no.say, "OK, nothing was added.");
  assert.deepEqual(A.recommendationIds(conv), ["rec-1"]);
  assert.equal(A.chosenDrafts(no.conv).length, 0);
  const rejected = A.cancel(conv);
  assert.equal(rejected.say, "OK, nothing was added.");
  assert.equal(rejected.conv.turns.at(-1).text, "OK, nothing was added.");
  assert.equal(rejected.conv.drafts.length, 0);
});

test("more words while confirming are read as more items; a search request opens search", () => {
  let step = A.received(A.startConversation("en"), { ...ORDER, lines: [ORDER.lines[0]] }, null);
  assert.equal(step.conv.stage, "confirming");
  assert.deepEqual(A.heard(step.conv, "also add two packets of milk").action, { kind: "read", text: "also add two packets of milk" });
  step = A.received(A.startConversation("en"), { intent: "search", search: "cold drinks", lines: [], unclear: [] }, "r");
  assert.deepEqual(step.action, { kind: "search", query: "cold drinks" });
});

test("after adding: offer a related item, then ask to suggest it every time", () => {
  const conv = A.startConversation("en");
  let step = A.offerItem(conv, { product_id: "o", name: "Onion", unit: "1 kg", price: 4000, for_product_id: "t", for_name: "Tomato", kind: "together", reason: "Often bought with Tomato" });
  assert.equal(step.say, "Add Onion, 1 kg for ₹40?");
  step = A.heard(step.conv, "yes");
  assert.deepEqual(step.action, { kind: "add_offer" });
  step = A.offerAdded(step.conv);
  assert.equal(step.say, "Added to your cart. Suggest Onion every time you add Tomato?");
  step = A.heard(step.conv, "yes");
  assert.deepEqual(step.action, { kind: "save_pairing" });
  assert.equal(A.pairingSaved(step.conv).say, "Saved. You can remove it in What RationMart remembers.");
});

test("the wake phrase Mira in several scripts; the rest of the sentence is kept", () => {
  // "Mira" (decided 28 Nov 2026), alone or after a greeting; speech services also write it Meera or Myra.
  assert.deepEqual(A.wakePhrase("Mira, add milk"), { heard: true, rest: "add milk" });
  assert.deepEqual(A.wakePhrase("Hey Mira, add milk"), { heard: true, rest: "add milk" });
  assert.deepEqual(A.wakePhrase("ok meera 2 kg sugar"), { heard: true, rest: "2 kg sugar" });
  assert.deepEqual(A.wakePhrase("Myra?"), { heard: true, rest: "?" });
  assert.deepEqual(A.wakePhrase("मीरा एक किलो चीनी"), { heard: true, rest: "एक किलो चीनी" });
  // Telugu: "మీరా?" is "is it you?", so only after a greeting.
  assert.equal(A.wakePhrase("హే మీరా").heard, true);
  assert.equal(A.wakePhrase("మీరా వస్తున్నారు").heard, false);
  // The old wake phrase and words that only start like the name do not wake it.
  assert.equal(A.wakePhrase("Hey RationMart, add milk").heard, false);
  assert.equal(A.wakePhrase("my ration card").heard, false);
  assert.equal(A.wakePhrase("miracle cream").heard, false);
  // English only until the language upgrade (OFFERED_LANGUAGES, 25 Nov 2026): a Telugu phone still gets English.
  assert.equal(L.assistantLangFrom("te-IN"), "en");
  assert.equal(L.assistantLangFrom("fr-FR"), "en");
  assert.deepEqual(L.OFFERED_LANGUAGES.map((l) => l.code), ["en"]);
  assert.equal(L.LANGUAGE_CHOICE_SHOWN, false);
  assert.equal(L.offeredLang("te"), "en");
  assert.equal(L.offeredLang("en"), "en");
});
