// English only until the language upgrade (25 Nov 2026, packages/api OFFERED_LANGUAGES): every text the
// AI writes for people is English, and no prompt names a language for it to write in. The AI still reads
// the everyday Indian words customers and staff use (examples such as "kandi pappu" stay in the prompts).
import { assert, assertStringIncludes } from "jsr:@std/assert@1.0.14";
import * as P from "./prompts.ts";

const LANGUAGE_NAMES = /Telugu|Hindi|Tamil|Kannada|Malayalam|Marathi|Bengali|Gujarati|Punjabi|Odia|Urdu/;
const TODAY = "2026-11-25";

/** Every system prompt, as the server sends it. */
const PROMPTS: Record<string, string> = {
  SUPPORT_SYSTEM: P.SUPPORT_SYSTEM,
  LIST_SYSTEM: P.LIST_SYSTEM,
  // photocall build (0121): Fix with AI chat.
  PHOTO_FIX_SYSTEM: P.PHOTO_FIX_SYSTEM,
  BILL_SYSTEM: P.BILL_SYSTEM,
  ASK_PLAN_SYSTEM: P.ASK_PLAN_SYSTEM(TODAY),
  ASK_ANSWER_SYSTEM: P.ASK_ANSWER_SYSTEM(TODAY),
  ASSIST_SYSTEM: P.ASSIST_SYSTEM(false),
  ASSIST_SYSTEM_B2B: P.ASSIST_SYSTEM(true),
  SMART_SEARCH_SYSTEM: P.SMART_SEARCH_SYSTEM,
  PHOTO_SEARCH_SYSTEM: P.PHOTO_SEARCH_SYSTEM,
  ADMIN_SYSTEM: P.ADMIN_SYSTEM(TODAY),
  ADMIN_SUMMARY_SYSTEM: P.ADMIN_SUMMARY_SYSTEM,
  ADMIN_THEMES_SYSTEM: P.ADMIN_THEMES_SYSTEM,
  ADMIN_DRAFT_SYSTEM: P.ADMIN_DRAFT_SYSTEM("a short announcement"),
  SLIP_SYSTEM: P.SLIP_SYSTEM,
  PRICE_LIST_SYSTEM: P.PRICE_LIST_SYSTEM,
  SUPPORT_TRIAGE_SYSTEM: P.SUPPORT_TRIAGE_SYSTEM,
  SUPPORT_SUMMARY_SYSTEM: P.SUPPORT_SUMMARY_SYSTEM,
  SUPPORT_TRANSLATE_SYSTEM: P.SUPPORT_TRANSLATE_SYSTEM,
  ...Object.fromEntries(P.SUPPORT_SITUATION_KEYS.map((k) => [`SUPPORT_SITUATION_SYSTEM ${k}`, P.SUPPORT_SITUATION_SYSTEM(k)])),
  PACKER_SYSTEM: P.PACKER_SYSTEM,
  RIDER_SYSTEM: P.RIDER_SYSTEM,
};

Deno.test("English only: no prompt names a language or asks for the customer's language", () => {
  for (const [name, text] of Object.entries(PROMPTS)) {
    assert(!LANGUAGE_NAMES.test(text), `${name} names a language: ${text.match(LANGUAGE_NAMES)?.[0]}`);
    assert(!/customer chose|They chose|Reply in the language|in that language/.test(text), `${name} asks for another language`);
  }
});

Deno.test("English only: what the AI writes for people is in English", () => {
  assertStringIncludes(P.SUPPORT_SYSTEM, "Write the reply in plain, simple English");
  assertStringIncludes(P.SUPPORT_SYSTEM, "always reply in English");
  for (const k of P.SUPPORT_SITUATION_KEYS) assertStringIncludes(P.SUPPORT_SITUATION_SYSTEM(k), "always reply in English");
  assertStringIncludes(P.SMART_SEARCH_SYSTEM, "note: one short sentence in English");
  assertStringIncludes(P.PHOTO_SEARCH_SYSTEM, "what: one short sentence in English");
  assertStringIncludes(P.ADMIN_DRAFT_SYSTEM("x"), 'one draft in plain English (language "en")');
  assertStringIncludes(P.SUPPORT_TRANSLATE_SYSTEM, "into plain English");
  assertStringIncludes(P.SUPPORT_SUMMARY_SYSTEM, "Write plain English");
});

Deno.test("English only: customers' and staff's everyday words are still read", () => {
  assertStringIncludes(P.LIST_SYSTEM, '"kandi pappu" is toor dal');
  assertStringIncludes(P.ASSIST_SYSTEM(false), "ek kilo tamatar");
  assertStringIncludes(P.ASSIST_SYSTEM(false), '"tomato" for tamatar');
  assertStringIncludes(P.SMART_SEARCH_SYSTEM, "everyday Indian words");
  assertStringIncludes(P.ADMIN_SYSTEM(TODAY), "aaj ke failed deliveries dikhao");
  assertStringIncludes(P.PACKER_SYSTEM, "stock ledu");
  assertStringIncludes(P.RIDER_SYSTEM, "phone ettatledu");
  // The answer schemas still accept the language codes the server sends and reads.
  assert(JSON.stringify(P.ASSIST_SCHEMA).includes('"te"') && JSON.stringify(P.SUPPORT_TRIAGE_SCHEMA).includes('"hi"'));
});
