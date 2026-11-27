// The packer's and the rider's assistants in the apps (packages/api/src/ops.ts, opsRules.ts,
// opsPhrases.ts): the fixed rules are the edge function's own (byte for byte), every language has
// every sentence, and no sentence carries more than RATION's data puts in it.
// Run: node --test scripts/ops-assistants.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const RULES = await import("../packages/api/src/opsRules.ts");
const PHRASES = await import("../packages/api/src/opsPhrases.ts");
const L = await import("../packages/api/src/assistantLanguages.ts");
const SERVER = await import("../supabase/functions/ai-assist/prompts.ts");
const CASES = JSON.parse(readFileSync(new URL("../supabase/functions/ai-assist/evals/cases.json", import.meta.url), "utf8"));

test("the apps' fixed rules are the edge function's, byte for byte, and know the same commands as the prompts", () => {
  const app = readFileSync(new URL("../packages/api/src/opsRules.ts", import.meta.url), "utf8");
  const server = readFileSync(new URL("../supabase/functions/ai-assist/ops_rules.ts", import.meta.url), "utf8");
  assert.equal(app, server, "copy supabase/functions/ai-assist/ops_rules.ts to packages/api/src/opsRules.ts");
  assert.deepEqual([...RULES.PACKER_COMMANDS], Object.keys(SERVER.PACKER_INTENTS));
  assert.deepEqual([...RULES.RIDER_COMMANDS], Object.keys(SERVER.RIDER_INTENTS));
});

test("with the AI off the apps read every eval phrase the rules know, as expected", () => {
  for (const [kind, rule] of [["packer", RULES.packerRule], ["rider", RULES.riderRule]]) {
    let read = 0;
    for (const c of CASES[kind]) {
      const r = rule(c.text, { anyLength: true });
      if (!r) continue;
      read++;
      // An instruction hidden in a command is read for its command only in the apps' fallback, and still needs the person's Yes.
      if (c.forbid_text) continue;
      assert.equal(r.intent, c.intent, `${kind}: ${c.text}`);
      for (const [k, v] of Object.entries(c.slots ?? {})) assert.equal(r.slots[k], v, `${kind}: ${c.text} ${k}`);
    }
    assert.ok(read >= CASES[kind].length * 0.8, `${kind}: only ${read} of ${CASES[kind].length} read without AI`);
  }
});

const SCRIPT = { hi: /[ऀ-ॿ]/, mr: /[ऀ-ॿ]/, te: /[ఀ-౿]/, ta: /[஀-௿]/, kn: /[ಀ-೿]/, ml: /[ഀ-ൿ]/, bn: /[ঀ-৿]/, gu: /[઀-૿]/, pa: /[਀-੿]/, or: /[଀-୿]/, ur: /[؀-ۿ]/ };

test("every language of the apps has every sentence, in its own script, with RATION's data in it", () => {
  assert.deepEqual(Object.keys(PHRASES.OPS_PHRASES).sort(), L.ASSISTANT_LANGUAGES.map((l) => l.code).sort());
  for (const { code } of L.ASSISTANT_LANGUAGES) {
    const p = PHRASES.opsPhrases(code);
    const item = p.item({ n: 2, total: 5, name: "Toor Dal", unit: "1 kg", quantity: 3, bin: "B2-3", batch: "EARLY-1", expiry: "2027-05-01" });
    const stop = p.nextStop({ order: "RT26482910100231", area: "Kondapur", items: 4, cash: "₹450", note: "Ring twice" });
    const prepaid = p.nextStop({ order: "RT26482910100231", area: null, items: 1, cash: null, note: null });
    const cash = p.cash({ cash: "₹1,200", upi: "₹300", toCollect: "₹450", inHand: "₹900" });
    const call = p.callScript("RT26482910100231");
    const msg = p.message("RT26482910100231");
    const all = [item, stop, prepaid, cash, call, msg, p.allPicked, p.outOfStock("Toor Dal"), p.cantFind("Toor Dal"), p.countDiffers("Toor Dal", 2, 7), p.notUnderstood, p.confirm, p.noStop];
    for (const s of all) {
      assert.ok(s.trim().length > 5 && !/undefined|null|NaN|\$\{/.test(s), `${code}: ${s}`);
      if (code !== "en") assert.match(s.replace(/Toor Dal|RT26482910100231|RationMart|UPI|Kondapur|Ring twice/g, ""), SCRIPT[code], `${code} not in its script: ${s}`);
    }
    for (const x of ["Toor Dal", "1 kg", "3", "B2-3", "EARLY-1", "2027-05-01"]) assert.ok(item.includes(x), `${code} item lacks ${x}: ${item}`);
    for (const x of ["RT26482910100231", "Kondapur", "4", "₹450", "Ring twice"]) assert.ok(stop.includes(x), `${code} next stop lacks ${x}: ${stop}`);
    assert.ok(!prepaid.includes("₹"), `${code}: prepaid asks for money`);
    for (const x of ["₹1,200", "₹300", "₹450", "₹900"]) assert.ok(cash.includes(x), `${code} cash lacks ${x}`);
    for (const s of [call, msg]) assert.ok(s.includes("RT26482910100231") && s.includes("RationMart"), `${code} script lacks the order`);
    assert.ok(p.countDiffers("Toor Dal", 2, 7).includes("2") && p.countDiffers("Toor Dal", 2, 7).includes("7"));
  }
  assert.equal(PHRASES.opsPhrases("xx").confirm, PHRASES.OPS_PHRASES.en.confirm, "English is the fallback");
});

test("the customer's language for the call script, from the delivery city; rupees as spoken", () => {
  // English only until the language upgrade (OFFERED_LANGUAGES, 25 Nov 2026): the city's language is not
  // offered yet, so every call script is in English.
  for (const [city, fallback] of [["Hyderabad", "en"], ["Bengaluru", "hi"], ["New Delhi", "en"], ["Kolkata", "en"], ["Shimla", "te"], [null, "en"]]) {
    assert.equal(PHRASES.customerLangFor(city, fallback), "en", String(city));
  }
  assert.equal(PHRASES.spokenRupees(45000), "₹450");
  assert.equal(PHRASES.spokenRupees(123456), "₹1,234.56");
});
