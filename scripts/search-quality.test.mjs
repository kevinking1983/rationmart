// The search build (0191, review point 148): every add to cart says where it came from (search words and the
// result's position, the Home place, Mira, a dish, a list) in the app and the website; Reports > Search quality
// reads those adds (plain counts, no AI); the AI's customer words for the searches that find nothing wait in
// Rules > Words, marked AI with Accept / Edit / Reject, and Accept goes through admin_save_word (the same function
// the Customer words form uses). The database side is supabase/tests/search.sql.
// Run: node --test scripts/search-quality.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const A = await import("../packages/api/src/analytics.ts");
const Q = await import("../packages/api/src/searchQuality.ts");

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const code = (p) => read(p).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

test("each source becomes the add_to_cart payload the report reads", () => {
  assert.deepEqual(A.addSourcePayload({ from: "search", query: "  Kandi Pappu ", position: 3 }), { source: { from: "search", query: "kandi pappu", position: 3 } });
  assert.deepEqual(A.addSourcePayload({ from: "search", query: "dal", position: 0 }).source.position, 1);
  assert.equal(A.addSourcePayload({ from: "search", query: "d", position: 1 }), null, "a one-letter search is not a search the report counts");
  assert.equal(A.addSourcePayload({ from: "search", query: "dal", position: Number.NaN }), null);
  assert.deepEqual(A.addSourcePayload({ from: "home", place: "deals" }), { source: { from: "home", place: "deals" } });
  assert.deepEqual(A.addSourcePayload({ from: "mira" }), { source: { from: "mira" } });
  assert.deepEqual(A.addSourcePayload({ from: "dish", dish: "Sambar" }), { source: { from: "dish", dish: "Sambar" } });
  assert.deepEqual(A.addSourcePayload({ from: "dish" }), { source: { from: "dish" } });
  assert.deepEqual(A.addSourcePayload({ from: "list", list: "monthly" }), { source: { from: "list", list: "monthly" } });
  assert.equal(A.addSourcePayload(null), null);
  assert.equal(A.addSourcePayload(undefined), null);
  assert.ok(A.addSourcePayload({ from: "search", query: "x".repeat(400), position: 1 }).source.query.length <= 120);
});

test("the carts in the app and the website send the source with an add, and every Add button reads it", () => {
  for (const app of ["mobile", "web"]) {
    const cart = code(`apps/${app}/src/stores/cart.ts`);
    assert.match(cart, /addSourcePayload\(source\)/, `${app}: the cart sends the source`);
    assert.match(cart, /add: \(product[^)]*source\?/, `${app}: add takes a source`);
    assert.match(cart, /increment: \(productId[^)]*source\?/, `${app}: increment takes a source`);
    assert.match(code(`apps/${app}/src/lib/addSource.tsx`), /export function AddSourceProvider/);
  }
  assert.match(code("apps/mobile/src/components/catalog/AddButton.tsx"), /useAddSource\(\)/);
  assert.match(code("apps/web/src/components/catalog/ProductCard.tsx"), /useAddSource\(\)/);
});

test("search results, Home, Mira, dishes and lists each name their source in the app and the website", () => {
  const sources = (files) => files.map(code).join("\n");
  const mobile = sources([
    "apps/mobile/src/app/search.tsx", "apps/mobile/src/components/home/next/HomeNext.tsx", "apps/mobile/src/app/assistant.tsx",
    "apps/mobile/src/components/home/DishesClose.tsx", "apps/mobile/src/app/list.tsx",
  ]);
  const web = sources([
    "apps/web/src/app/search/page.tsx", "apps/web/src/components/home/next/HomeNext.tsx", "apps/web/src/components/ai/Assistant.tsx",
    "apps/web/src/app/list/page.tsx", "apps/web/src/app/monthly/page.tsx",
  ]);
  for (const [app, text] of [["app", mobile], ["website", web]]) {
    assert.match(text, /from: "search", query[^}]*position/, `${app}: search results carry the words and position`);
    for (const from of ["home", "mira", "list"]) assert.match(text, new RegExp(`from: "${from}"`), `${app}: ${from}`);
  }
  assert.match(mobile, /from: "dish"/);
});

test("the Console's API calls the database functions by name", async () => {
  const calls = [];
  const client = { rpc: async (fn, args) => { calls.push([fn, args]); return { data: { ok: true }, error: null }; } };
  const api = Q.createSearchQualityApi(client);
  await api.report(7, null);
  await api.suggestions();
  await api.decide("r1", "edit", { term: "kandi papu", lang: "te", means: "toor dal", show_as_name: false });
  await api.decide("r2", "reject", null, "not a word");
  await api.settings();
  await api.saveSettings({ every_days: 14 });
  assert.deepEqual(calls.map((c) => c[0]), [
    "admin_search_quality", "admin_search_word_suggestions", "admin_search_word_decide", "admin_search_word_decide",
    "admin_search_word_settings", "admin_set_search_word_settings",
  ]);
  assert.deepEqual(calls[0][1], { p_days: 7, p_store_id: null, p_section: "customer" });
  assert.equal(calls[2][1].p_action, "edit");
  assert.equal(calls[3][1].p_note, "not a word");
  const failing = Q.createSearchQualityApi({ rpc: async () => ({ data: null, error: new Error("WORD_EXISTS") }) });
  await assert.rejects(failing.decide("r1", "accept"), /WORD_EXISTS/);
  for (const c of ["WORD_EXISTS", "NO_SUGGESTION", "INVALID_TRANSITION", "INVALID_SETTING"]) assert.ok(Q.describeSearchWordError(c), c);
  assert.equal(Q.pctText(null), "–");
  assert.equal(Q.pctText(12.5), "12.5%");
  assert.deepEqual(Object.keys(Q.ADD_SOURCE_LABEL).sort(), ["dish", "home", "list", "mira", "other", "search"]);
});

test("Reports > Search quality is in the menu, and the AI's words are marked AI with Accept / Edit / Reject (Console 1 = Console 2)", () => {
  assert.match(read("apps/admin/src/components/shell.tsx"), /\["\/reports\/search-quality", "Search quality"\]/);
  const page = code("apps/admin/src/app/reports/search-quality/page.tsx");
  assert.match(page, /searchQuality\.report\(/);
  assert.doesNotMatch(page, /AiBadge|AiSuggestion/, "the report is plain counts, not AI");
  const words = code("apps/admin/src/components/search-words.tsx");
  assert.match(words, /<AiSuggestion/);
  for (const b of [">Accept<", ">Edit<", ">Reject<"]) assert.ok(words.includes(b), b);
  assert.match(words, /searchQuality\.decide\(/, "Accept and Edit go through the database's decide, which calls admin_save_word");
  assert.match(code("apps/admin/src/app/rules/page.tsx"), /<WordSuggestionsCard \/>/);
  assert.match(code("apps/admin/src/app/settings/page.tsx"), /<SearchWordSettingsCard \/>/);
  assert.match(words, /<SettingChanges setting="search_word_ai" \/>/);
  assert.match(code("apps/admin/src/app/rules/page.tsx"), /<SettingChanges setting="customer_words" \/>/);
  const labels = read("apps/admin/src/lib/settings-log.ts");
  assert.match(labels, /customer_words: "/);
  assert.match(labels, /search_word_ai: "/);
  // The Words form adds a word through the same database function the AI's Accept uses.
  assert.match(code("packages/api/src/usp.ts"), /rpc\("admin_save_word"/);
  // Console 2 is its own build of Console 1: nothing of this lives in the owner's extension.
  assert.ok(!fs.existsSync(new URL("../apps/admin/src/extension/search-quality.tsx", import.meta.url)));
});
