// A first monthly list in one minute (packages/api/src/firstList.ts, firstlist build, 0149): the questions' rules,
// which list the screen opens, the 2-day add, the cart's line and the words (design guide section 8).
// Run: node --test scripts/first-list.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) { try { return await n(s + ".ts", c); } catch { return n(s + "/index.ts", c); } } throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const F = await import("../packages/api/src/firstList.ts");

const full = { people: 4, grain: "rice", food: "veg", budget: "" };

test("the people chips: 1 to 5, then 6+ asks the number up to 20", () => {
  assert.deepEqual(F.PEOPLE_CHIPS.map(F.peopleChipLabel), ["1", "2", "3", "4", "5", "6+"]);
  assert.equal(F.peopleChipFor(4), 4);
  assert.equal(F.peopleChipFor(9), 6);
  assert.equal(F.peopleChipFor(null), null);
  assert.equal(F.peopleFromTyped("8"), 8);
  assert.equal(F.peopleFromTyped("25"), 20);
  assert.equal(F.peopleFromTyped("120"), 12, "two digits at most");
  assert.equal(F.peopleFromTyped("x"), null);
  assert.equal(F.peopleFromTyped(""), null);
});

test("Make my list needs the three answers; the budget is optional", () => {
  assert.equal(F.answersProblem(full), null);
  assert.equal(F.answersProblem({ ...full, people: null }), "Choose how many people eat at home.");
  assert.equal(F.answersProblem({ ...full, grain: null }), "Choose rice, wheat or both.");
  assert.equal(F.answersProblem({ ...full, food: null }), "Choose veg, egg or non-veg.");
  assert.equal(F.answersProblem({ ...full, budget: "4500" }), null);
  assert.match(F.answersProblem({ ...full, budget: "50" }), /at least ₹100, or leave it empty/);
  assert.equal(F.budgetPaise(""), null);
  assert.equal(F.budgetPaise("4,500"), 450000);
  assert.equal(F.budgetPaise("0"), null);
  assert.equal(F.budgetText(450000), "4500");
  assert.equal(F.budgetText(null), "");
});

test("a saved list's answers come back; older lists start with empty chips", () => {
  assert.deepEqual(F.answersFromSaved({ monthly_budget: 450000, people: 4, grain: "wheat", food: "egg" }), { people: 4, grain: "wheat", food: "egg", budget: "4500" });
  assert.deepEqual(F.answersFromSaved({ monthly_budget: null, people: 3 }), { people: 3, grain: null, food: null, budget: "" });
  assert.deepEqual(F.answersFromSaved({ monthly_budget: 100000, people: 2, grain: "millet", food: null }).grain, null);
});

test("which list opens: asked, else the section's own, else the newest, else a first list for 2-day", () => {
  assert.equal(F.planSection("b2b", "ten_min", ["ten_min"]), "b2b");
  assert.equal(F.planSection(null, "ten_min", ["two_day", "ten_min"]), "ten_min");
  assert.equal(F.planSection(null, "ten_min", ["b2b", "two_day"]), "b2b");
  assert.equal(F.planSection(null, "ten_min", []), "two_day", "the first list is always 2-day");
  assert.equal(F.planSection(null, "b2b", []), "two_day");
});

test("the questions show while no list is saved, and before a login", () => {
  assert.equal(F.showQuestions({ signedIn: false, savedCount: 2, answered: false, asked: null }), true);
  assert.equal(F.showQuestions({ signedIn: true, savedCount: 0, answered: false, asked: null }), true);
  assert.equal(F.showQuestions({ signedIn: true, savedCount: 0, answered: true, asked: null }), false, "answered: the list is being made");
  assert.equal(F.showQuestions({ signedIn: true, savedCount: 1, answered: false, asked: null }), false, "a saved list opens as today");
  assert.equal(F.showQuestions({ signedIn: true, savedCount: 0, answered: false, asked: "ten_min" }), false);
});

test("Add all to the 2-day cart moves to 2-day; other sections keep asking to switch", () => {
  assert.equal(F.addAllLabel("two_day"), "Add all to the 2-day cart");
  assert.equal(F.addAllLabel("ten_min"), "Add all to the 10-minute cart");
  assert.equal(F.addAllSwitches("two_day"), true);
  assert.equal(F.addAllSwitches("ten_min"), false);
});

test("the cart's line says exactly what happened, and names what was out of stock", () => {
  assert.deepEqual(F.addedFromListNote(14, "two_day"), ["14 items from your monthly list are in your 2-day cart."]);
  assert.deepEqual(F.addedFromListNote(1, "two_day"), ["1 item from your monthly list is in your 2-day cart."]);
  assert.deepEqual(F.addedFromListNote(13, "two_day", ["Moong Dal"]), [
    "13 items from your monthly list are in your 2-day cart.",
    "Moong Dal is out of stock, so it was not added.",
  ]);
  assert.deepEqual(F.addedFromListNote(11, "two_day", ["Moong Dal", "Tea", "Ghee"])[1], "Moong Dal, Tea and Ghee are out of stock, so they were not added.");
  assert.deepEqual(F.addedFromListNote(0, "two_day", ["Tea"])[0], "Nothing from your monthly list could go in your 2-day cart just now.");
});

test("the words follow the boards and section 8", () => {
  assert.equal(F.FIRST_LIST_WORDS.homeCard, "A month's ration, planned in a minute.");
  assert.equal(F.FIRST_LIST_WORDS.answersSub, "Change an answer and tap Suggest again.");
  assert.equal(F.FIRST_LIST_WORDS.listSub, "A month of staples within your budget, ready when you are. You choose what stays.");
  assert.equal(F.FIRST_LIST_PATH, "/monthly-list");
  const all = [...Object.values(F.FIRST_LIST_WORDS), ...F.GRAIN_CHOICES.flatMap((c) => [c.label, c.sub]), ...F.FOOD_CHOICES.flatMap((c) => [c.label, c.sub])];
  for (const w of all) {
    assert.doesNotMatch(w, /!|usually|we noticed|running low|order again|your list is ready|top-up|hurry|don't miss/i, w);
  }
});

test("the screens use the shared words and no longer say \"from the brands you usually buy\"", () => {
  const files = ["apps/mobile/src/app/account/plan.tsx", "apps/mobile/src/app/monthly-list.tsx", "apps/web/src/app/account/plan/page.tsx", "apps/web/src/components/plan/FirstListQuestions.tsx"];
  for (const f of files) {
    const src = fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /brands you usually buy/, f);
    assert.doesNotMatch(src, /Add all to cart"/, f);
  }
  // Both apps open the first list at /monthly-list (the Home card's Start a list).
  assert.ok(fs.existsSync(new URL("../apps/mobile/src/app/monthly-list.tsx", import.meta.url)));
  assert.ok(fs.existsSync(new URL("../apps/web/src/app/monthly-list/page.tsx", import.meta.url)));
  // The answers wait in memory; leftovers build: a visitor's answers alone are also kept on the phone through the login
  // (one key, a day at most, removed once the list is saved; never the safe, never the whole store persisted).
  const store = fs.readFileSync(new URL("../apps/mobile/src/stores/firstList.ts", import.meta.url), "utf8");
  assert.doesNotMatch(store, /persist\(|SecureStore/);
  assert.match(store, /AsyncStorage\.setItem\(FIRST_LIST_KEY, JSON\.stringify\(\{ answers, at: Date\.now\(\) \}\)\)/);
  assert.match(store, /done: \(\) => \{[\s\S]*?AsyncStorage\.removeItem\(FIRST_LIST_KEY\)/);
  assert.match(store, /FIRST_LIST_KEEP_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(fs.readFileSync(new URL("../apps/mobile/src/app/monthly-list.tsx", import.meta.url), "utf8"), /make\(answers, !signedIn\)/);
  assert.match(fs.readFileSync(new URL("../apps/mobile/src/app/_layout.tsx", import.meta.url), "utf8"), /restoreFirstList\(\)/);
});

test("the database reasons talk about the food, not the person's habits", () => {
  const sql = fs.readFileSync(new URL("../supabase/migrations/0149_first_list.sql", import.meta.url), "utf8");
  const fn = sql.slice(sql.indexOf("create or replace function public.ration_plan_suggest"));
  assert.doesNotMatch(fn.slice(0, fn.indexOf("$$;")), /'[^']*usually[^']*'|You buy this/);
});
