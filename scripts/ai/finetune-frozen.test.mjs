// The customer app's three features keep their earlier test cases exactly (ai/finetune/frozen), so scores
// stay comparable with earlier measurements; new targeted cases follow them with their own ids, and no
// training example has the text of a test case.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const FT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../ai/finetune");
const jsonl = (file) => readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const normal = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

for (const feature of ["assistant", "smart_search", "list_to_cart"]) {
  test(`${feature}: earlier test cases kept as they were, targeted ones after them`, () => {
    const kept = jsonl(path.join(FT, "frozen", `${feature}.jsonl`));
    const tests = jsonl(path.join(FT, "data", feature, "test.jsonl"));
    const evals = tests.filter((t) => t.source === "eval");
    assert.deepEqual(tests.slice(0, evals.length), evals, "eval.ts's cases first");
    const after = tests.slice(evals.length);
    assert.ok(kept.length > 0 && after.length > kept.length, "kept cases and new ones");
    for (let i = 0; i < kept.length; i++) {
      const { messages, ...rest } = after[i];
      assert.deepEqual(rest, kept[i], `${kept[i].id} unchanged and in its place`);
      assert.equal(messages.length, 2);
    }
    const added = after.slice(kept.length);
    assert.ok(added.every((t, i) => t.source === "focus" && t.id === `${feature}-focus-${String(i + 1).padStart(4, "0")}`), "new ids after the kept ones");
    assert.ok(added.filter((t) => t.group === "en").length / added.length >= 0.7, "the targeted cases are mostly English");
    const train = new Set(jsonl(path.join(FT, "data", feature, "train.jsonl")).map((r) => normal(r.messages[1].content)));
    for (const t of tests) assert.ok(!train.has(normal(t.messages[1].content)), `${t.id} is not a training example`);
  });
}

test("the manifest's seed is unchanged (ai.measure keeps earlier results by it)", () => {
  assert.equal(JSON.parse(readFileSync(path.join(FT, "data", "manifest.json"), "utf8")).seed, 20261101);
});
