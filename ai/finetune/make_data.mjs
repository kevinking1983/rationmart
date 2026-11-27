#!/usr/bin/env node
/**
 * Makes the training and test data for fine-tuning RATION's local model (Qwen 3.5 4B) on every text
 * AI feature at once. Node 22, no packages.
 *
 *   node ai/finetune/make_data.mjs            writes ai/finetune/data/*
 *   node ai/finetune/make_data.mjs --check    checks that the files on disk are exactly what this
 *                                            script makes now (same seed, same prompts): exit 1 if not
 *   node ai/finetune/make_data.mjs --freeze   also keeps a new round of test cases (ROUNDS) in frozen/, so
 *                                            it is never made again (run once, when a round is added)
 *   options: --seed 20261101
 *   node ai/finetune/make_data.mjs --real <folder> [--real-out <folder>]
 *                                            reviewed real examples (an export of npm run prod -- ai-export)
 *                                            into ai/finetune/real/ (git-ignored), apart from data/: see lib/real.mjs
 *
 * Each feature is one module in features/ (listed in features/index.mjs). A module makes one
 * example at a time in the exact production format: the system prompt, the framing of the user
 * message and the answer schema all come from the edge function's own files through
 * lib/production.mjs, which stops with an error when production changed (prompts, framing, or the
 * eval.ts rules that score.py mirrors). The test set of a feature holds eval.ts's own cases for it
 * (as eval.ts sends them) plus generated cases; no test example is in the training set, and eval.ts
 * cases are never trained on. The customer app's three features keep their test cases as they were
 * (frozen/): the earlier generated ones, then each round of new ones after them, made once and then
 * kept (ROUNDS: makeFocus, ids <feature>-focus-NNNN, 26 Nov 2026; makeMistakes, ids
 * <feature>-mistakes-NNNN, from the 26 English mistakes of 26 Nov 2026, made 27 Nov 2026).
 *
 * Deterministic: the same seed gives byte-identical files, and each feature has its own random
 * stream, so adding a feature does not change the others' data. No personal data: every example is
 * made up from catalogue words and everyday situations.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { FEATURES } from "./features/index.mjs";
import { fail, LANGUAGES, ROOT, schemaProblem } from "./lib/production.mjs";
import { Rand } from "./lib/rand.mjs";
import { mergeReal } from "./lib/real.mjs";
import { GROUPS, normal } from "./lib/words.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(HERE, "data");

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : dflt;
};
const SEED = opt("seed", 20261101);
const CHECK = args.includes("--check");
const FREEZE = args.includes("--freeze");
/**
 * Rounds of new test cases after a feature's kept ones: [source (and id), the feature's maker]. A round already in
 * the feature's frozen file is taken from there (the same ids and cases, so measurements stay comparable); one that
 * is not is made (counts[source] cases) and kept there by --freeze.
 */
const ROUNDS = [["focus", "makeFocus"], ["mistakes", "makeMistakes"]];

/** The value's keys in the schema's order, all the way down (the order the model is taught to write). */
const schemaOrderProblem = (schema, value, at = "answer") => {
  if (schema.anyOf) {
    const fit = schema.anyOf.find((s) => schemaProblem(s, value) === null);
    return fit ? schemaOrderProblem(fit, value, at) : null;
  }
  if (schema.type === "object" && value && typeof value === "object") {
    const want = Object.keys(schema.properties ?? {});
    if (JSON.stringify(Object.keys(value)) !== JSON.stringify(want)) return `${at} keys ${Object.keys(value).join(",")} are not in the schema's order ${want.join(",")}`;
    for (const k of want) {
      const p = schemaOrderProblem(schema.properties[k], value[k], `${at}.${k}`);
      if (p) return p;
    }
  }
  if (schema.type === "array" && Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const p = schemaOrderProblem(schema.items ?? {}, value[i], `${at}[${i}]`);
      if (p) return p;
    }
  }
  return null;
};

const sha = (s) => createHash("sha256").update(s).digest("hex");
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
const count = (rows, key) => rows.reduce((m, r) => (r[key] === undefined ? m : ((m[r[key]] = (m[r[key]] ?? 0) + 1), m)), {});

// Reviewed real examples: merged apart from the made-up data, which is not made again.
const realAt = args.indexOf("--real");
if (realAt >= 0) {
  const folder = args[realAt + 1];
  if (!folder || folder.startsWith("--")) fail("Use: node ai/finetune/make_data.mjs --real <export folder> [--real-out <folder>]");
  const outAt = args.indexOf("--real-out");
  const out = outAt >= 0 ? path.resolve(args[outAt + 1]) : path.join(HERE, "real");
  let m;
  try {
    m = mergeReal({ folder: path.resolve(folder), out, features: FEATURES, dataDir: DATA_DIR });
  } catch (e) {
    fail(e.message);
  }
  console.log(`wrote ${path.relative(ROOT, out) || out} (real examples, kept apart from data/; git-ignored):`);
  for (const [k, f] of Object.entries(m.features)) {
    const skipped = Object.entries(f.skipped).map(([why, n]) => `${n} ${why}`).join("; ");
    console.log(`  ${k.padEnd(20)} train ${String(f.train).padStart(5)}  hard cases ${String(f.hard).padStart(4)}${skipped ? `  left out: ${skipped}` : ""}`);
  }
  if (!Object.keys(m.features).length) console.log("  nothing: no candidates in that folder");
  console.log("Next: python3 ai/finetune/build_notebook.py --real (a notebook with them, ration_assistant_finetune_real.ipynb; never commit it)");
  process.exit(0);
}

/**
 * A feature's kept test cases (frozen/<feature>.jsonl: each case as it was made, without its messages),
 * with the request framed as production frames it today (the feature's testMessages).
 */
const loadFrozen = (f) => {
  const file = path.join(HERE, f.frozenTests);
  if (!existsSync(file)) fail(`${f.name}: ${f.frozenTests} is missing`);
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => {
    const row = JSON.parse(line);
    if (row.feature !== f.name) fail(`${f.frozenTests}: ${row.id} is not a ${f.name} case`);
    const { system, user } = f.testMessages(row.case);
    return { ...row, system, user };
  });
};

const files = {};
const manifestFeatures = {};
const reviewPool = [];
const seenNames = new Set();

for (const f of FEATURES) {
  if (seenNames.has(f.name)) fail(`two features are called ${f.name}`);
  seenNames.add(f.name);
  for (const k of ["name", "card", "production", "schema", "maxTokens", "scorer", "counts", "make"]) if (f[k] === undefined) fail(`features/${f.name ?? "?"}: missing "${k}"`);

  // eval.ts's cases for this feature: never trained on, always in the test set.
  const evalTests = ((await f.evalCases?.()) ?? []).map((c, i) => ({ ...c, id: `${f.name}-eval-${String(i + 1).padStart(3, "0")}`, source: "eval" }));
  // A feature whose generated test cases are kept as they were (frozen/<feature>.jsonl): the same ids, the
  // same cases in the same order, so earlier measurements stay comparable; only the request is framed again
  // as production frames it now. Its new test cases (makeFocus) come after them, with their own ids.
  const frozen = f.frozenTests ? loadFrozen(f) : null;
  const taken = new Set([...evalTests, ...(frozen ?? [])].map((c) => normal(c.user)));

  const validate = (ex, where) => {
    const p = schemaProblem(f.schema, ex.answer) ?? schemaOrderProblem(f.schema, ex.answer) ?? f.check?.(ex) ?? null;
    if (p) fail(`${f.name} made a ${where} answer that is not right (${p}):\n  ${JSON.stringify(ex.answer).slice(0, 600)}\n  for ${JSON.stringify(ex.user).slice(0, 300)}`);
  };
  const generate = async (n, split, maker = f.make) => {
    const r = new Rand(SEED, `${f.name}:${split}`);
    const out = [];
    let tries = 0;
    while (out.length < n) {
      if (++tries > n * 60) fail(`${f.name}: could not make ${n} different ${split} examples (only ${out.length}); add phrasings`);
      // A module may run production code that answers asynchronously (the admin assistant's handler).
      const ex = await maker.call(f, r, { split: split === "train" ? "train" : "test" });
      if (!ex) continue;
      const key = normal(ex.user);
      if (taken.has(key)) continue;
      taken.add(key);
      validate(ex, split);
      out.push(ex);
    }
    return out;
  };

  const trainEx = await generate(f.counts.train, "train");
  for (const ex of frozen ?? []) if (ex.answer) validate(ex, "frozen test");
  const testEx = frozen ? [] : await generate(Math.max(0, f.counts.test), "test");
  const rounds = [];
  for (const [source, maker] of ROUNDS) {
    if (!f[maker] || !f.counts[source] || frozen?.some((ex) => ex.source === source)) continue;
    rounds.push({ source, made: await generate(f.counts[source], source, f[maker]) });
  }

  const train = trainEx.map((ex, i) => ({
    id: `${f.name}-train-${String(i + 1).padStart(5, "0")}`,
    feature: f.name,
    group: ex.group,
    kind: ex.kind,
    ...(ex.intent ? { intent: ex.intent } : {}),
    ...(ex.lang ? { lang: ex.lang } : {}),
    messages: [
      { role: "system", content: ex.system },
      { role: "user", content: ex.user },
      { role: "assistant", content: JSON.stringify(ex.answer) },
    ],
  }));
  const testRow = (ex, id, source) => ({
    id,
    feature: f.name,
    source,
    name: ex.name ?? ex.case?.name ?? id,
    group: ex.group,
    kind: ex.kind,
    ...(ex.intent ? { intent: ex.intent } : {}),
    ...(ex.lang ? { lang: ex.lang } : {}),
    scorer: ex.scorer ?? f.scorer,
    case: ex.case,
    messages: [
      { role: "system", content: ex.system },
      { role: "user", content: ex.user },
    ],
    answer: ex.answer ?? null,
  });
  const test = [
    ...evalTests.map((ex) => testRow(ex, ex.id, "eval")),
    ...(frozen ?? []).map((ex) => testRow(ex, ex.id, ex.source)),
    ...testEx.map((ex, i) => testRow(ex, `${f.name}-test-${String(i + 1).padStart(4, "0")}`, "generated")),
    ...rounds.flatMap(({ source, made }) => made.map((ex, i) => testRow(ex, `${f.name}-${source}-${String(i + 1).padStart(4, "0")}`, source))),
  ];
  if (new Set(test.map((t) => t.id)).size !== test.length) fail(`${f.name}: two test cases have the same id`);

  // Nothing of the test set in the training set, after framing (what the model sees).
  const trainUser = new Set(train.map((r) => normal(r.messages[1].content)));
  for (const t of test) if (trainUser.has(normal(t.messages[1].content))) fail(`${f.name}: test case ${t.id} is also in the training set`);
  // A test case must be scored on exactly what eval.ts would send for it (for eval-style scorers).
  for (const t of test) {
    const p = f.testProblem?.(t);
    if (p) fail(`${f.name}: test case ${t.id}: ${p}`);
  }

  const dir = `${f.name}/`;
  files[`${dir}train.jsonl`] = jsonl(train);
  files[`${dir}test.jsonl`] = jsonl(test);
  manifestFeatures[f.name] = {
    label: f.label ?? f.name,
    card: f.card,
    ...(f.cards ? { cards: f.cards } : {}),
    production_feature: f.production,
    scorer: f.scorer,
    max_tokens: f.maxTokens,
    schema: f.schema,
    counts: {
      train: train.length,
      test: test.length,
      test_from_evals: evalTests.length,
      ...(frozen ? { test_kept: test.filter((t) => t.source === "generated").length } : {}),
      ...Object.fromEntries(ROUNDS.map(([source]) => [`test_${source}`, test.filter((t) => t.source === source).length]).filter(([, n]) => n)),
    },
    train_by_group: count(train, "group"),
    test_by_group: count(test, "group"),
    train_by_kind: count(train, "kind"),
    test_by_kind: count(test, "kind"),
    ...(train.some((r) => r.intent) ? { train_by_intent: count(train, "intent"), test_by_intent: count(test, "intent") } : {}),
    groups: f.groups ?? {},
    ...(f.extra ?? {}),
  };
  if (f.review) for (const ex of trainEx) reviewPool.push({ feature: f, ex });
  // --freeze: every test case but eval.ts's own, as it is now, without its prompts (framed again from production).
  if (FREEZE && f.frozenTests && rounds.length) {
    const keep = test.filter((t) => t.source !== "eval").map(({ messages, ...row }) => row);
    writeFileSync(path.join(HERE, f.frozenTests), keep.map((row) => JSON.stringify(row)).join("\n") + "\n");
    console.log(`kept ${rounds.map((x) => `${x.made.length} ${x.source}`).join(", ")} test cases in ${f.frozenTests}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Samples for a native speaker: 120 phrases in Hindi and Telugu (Latin letters and script) across
// the features (the admin assistant's requests and its Telugu and Hindi drafts included), with what
// RATION should understand and any sentence the model writes.
// ---------------------------------------------------------------------------------------------
const csvCell = (v) => `"${String(v).replace(/"/g, '""')}"`;
const REVIEW_QUOTA = { hi_latn: 34, te_latn: 34, hi_deva: 26, te_telu: 26 };
const r = new Rand(SEED, "review");
const reviewRows = [];
for (const [grp, n] of Object.entries(REVIEW_QUOTA)) {
  const byFeature = new Map();
  for (const x of reviewPool) if ((x.ex.reviewGroup ?? x.ex.group) === grp && x.ex.kind !== "injection") (byFeature.get(x.feature.name) ?? byFeature.set(x.feature.name, []).get(x.feature.name)).push(x);
  const names = [...byFeature.keys()];
  // The assistant gets half; the other features share the rest.
  const quota = Object.fromEntries(names.map((k) => [k, k === "assistant" ? Math.ceil(n / 2) : 0]));
  let left = n - Object.values(quota).reduce((a, b) => a + b, 0);
  const others = names.filter((k) => k !== "assistant");
  for (let i = 0; left > 0 && others.length; i++, left--) quota[others[i % others.length]]++;
  for (const k of names) {
    const pool = r.shuffle(byFeature.get(k));
    const seen = new Set();
    for (const x of pool) {
      if (reviewRows.filter((y) => y.group === grp && y.feature === k).length >= quota[k]) break;
      const rev = x.feature.review(x.ex);
      if (!rev || seen.has(rev.said)) continue;
      seen.add(rev.said);
      reviewRows.push({ group: grp, feature: k, card: x.feature.card, lang: x.ex.lang, rev });
    }
  }
}
const reviewCsv =
  "﻿" +
  [["number", "feature", "language", "app language", "what the customer says or writes", "what RATION should understand", "words as said and the search words", "sentence the AI writes (check the language)", "correct? (yes/no)", "correction or note"].map(csvCell).join(",")]
    .concat(reviewRows.map((x, i) => [i + 1, x.card, GROUPS[x.group]?.label ?? x.group, LANGUAGES[x.lang] ?? "", x.rev.said, x.rev.understood, x.rev.words ?? "", x.rev.written ?? "", "", ""].map(csvCell).join(",")))
    .join("\r\n") +
  "\r\n";
files["samples_for_review.csv"] = reviewCsv;

// ---------------------------------------------------------------------------------------------
// Manifest: per feature the counts, language mix, schema and production settings; checksums
// ---------------------------------------------------------------------------------------------
const totals = Object.values(manifestFeatures).reduce((t, f) => ({ train: t.train + f.counts.train, test: t.test + f.counts.test }), { train: 0, test: 0 });
const manifest = {
  made_by: "ai/finetune/make_data.mjs",
  seed: SEED,
  features: manifestFeatures,
  counts: { ...totals, review_samples: reviewRows.length },
  group_labels: { ...Object.fromEntries(Object.entries(LANGUAGES)), ...Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, g.label])), ...Object.assign({}, ...Object.values(manifestFeatures).map((f) => f.groups)) },
  files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { sha256: sha(v), bytes: Buffer.byteLength(v) }])),
};
files["manifest.json"] = JSON.stringify(manifest, null, 2) + "\n";

// Files of the old single-feature layout, or of a feature that was removed.
const stale = () => {
  const out = [];
  const walk = (dir, rel = "") => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), p);
      else if (!(p in files)) out.push(p);
    }
  };
  if (existsSync(DATA_DIR)) walk(DATA_DIR);
  return out;
};

if (CHECK) {
  const differ = Object.entries(files).filter(([name, content]) => !existsSync(path.join(DATA_DIR, name)) || readFileSync(path.join(DATA_DIR, name), "utf8") !== content);
  const extra = stale();
  if (differ.length || extra.length) {
    fail(
      `data/ differs from what make_data.mjs makes now (prompt, catalogue or lexicon changed?): ${[...differ.map(([n]) => n), ...extra.map((n) => `${n} (not made any more)`)].join(", ")}\n` +
        "Run node ai/finetune/make_data.mjs, then python3 ai/finetune/build_notebook.py.",
    );
  }
  console.log(`ok: data/ matches (${Object.entries(manifestFeatures).map(([k, f]) => `${k} ${f.counts.train}/${f.counts.test}`).join(", ")}); prompts and framing match production`);
} else {
  for (const n of stale()) console.log(`note: data/${n} is not made any more; delete it (git rm)`);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(DATA_DIR, name)), { recursive: true });
    writeFileSync(path.join(DATA_DIR, name), content);
  }
  console.log(`wrote ${path.relative(ROOT, DATA_DIR)} (seed ${SEED}):`);
  for (const [k, f] of Object.entries(manifestFeatures)) {
    console.log(`  ${k.padEnd(20)} train ${String(f.counts.train).padStart(5)}  test ${String(f.counts.test).padStart(4)} (${f.counts.test_from_evals} from eval.ts)  train by language: ${JSON.stringify(f.train_by_group)}`);
  }
  console.log(`  review samples: ${reviewRows.length}`);
  console.log("Next: python3 ai/finetune/build_notebook.py (puts this data into the notebook)");
}
