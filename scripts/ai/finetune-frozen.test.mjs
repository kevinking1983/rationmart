// The customer app's three features keep every test case exactly (ai/finetune/frozen), so scores stay
// comparable with earlier measurements: the earlier generated ones, then each round with its own ids (the
// targeted ones of 26 Nov 2026, then those from the 26 English mistakes, 27 Nov 2026, all English); no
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
  test(`${feature}: every test case kept as it was, each round after the earlier ones`, () => {
    const kept = jsonl(path.join(FT, "frozen", `${feature}.jsonl`));
    const tests = jsonl(path.join(FT, "data", feature, "test.jsonl"));
    const evals = tests.filter((t) => t.source === "eval");
    assert.deepEqual(tests.slice(0, evals.length), evals, "eval.ts's cases first");
    const after = tests.slice(evals.length);
    assert.equal(after.length, kept.length, "every case but eval.ts's is kept");
    for (let i = 0; i < kept.length; i++) {
      const { messages, ...rest } = after[i];
      assert.deepEqual(rest, kept[i], `${kept[i].id} unchanged and in its place`);
      assert.equal(messages.length, 2);
    }
    // The sources in order (earlier, focus, mistakes), each round numbered from 1.
    const order = ["generated", "focus", "mistakes"];
    assert.deepEqual([...new Set(after.map((t) => t.source))], order, "the earlier cases, then the rounds");
    for (const source of ["focus", "mistakes"]) {
      const round = after.filter((t) => t.source === source);
      assert.ok(round.every((t, i) => t.id === `${feature}-${source}-${String(i + 1).padStart(4, "0")}`), `${source}: its own ids`);
    }
    const focus = after.filter((t) => t.source === "focus");
    assert.ok(focus.filter((t) => t.group === "en").length / focus.length >= 0.7, "the targeted cases are mostly English");
    assert.ok(after.filter((t) => t.source === "mistakes").every((t) => t.group === "en"), "the cases from the mistakes are English");
    const train = new Set(jsonl(path.join(FT, "data", feature, "train.jsonl")).map((r) => normal(r.messages[1].content)));
    for (const t of tests) assert.ok(!train.has(normal(t.messages[1].content)), `${t.id} is not a training example`);
  });
}

test("the manifest's seed is unchanged (ai.measure keeps earlier results by it)", () => {
  assert.equal(JSON.parse(readFileSync(path.join(FT, "data", "manifest.json"), "utf8")).seed, 20261101);
});
