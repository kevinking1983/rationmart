/**
 * Real examples from RATION's own use (make_data.mjs --real <folder>): the training candidates a
 * system exported (npm run prod -- ai-export: decided AI suggestions, redacted, names as labels),
 * once a person reviewed them, become training examples kept apart from the made-up data:
 *
 *   ai/finetune/real/<feature>/train.jsonl   accepted (the model's answer) and edited (the person's
 *                                            version) examples, in the made-up data's format, source "real"
 *   ai/finetune/real/<feature>/hard.jsonl    rejected suggestions: hard cases for people to look at
 *                                            (and to write eval.ts cases from), never training answers
 *   ai/finetune/real/manifest.json           counts per feature, what was left out and why, checksums
 *
 * The folder is git-ignored and the committed data/ and notebook never change: build_notebook.py
 * --real puts these into a separate notebook. A candidate is used only when "reviewed" is true, and
 * one in Hindi, Telugu or another Indian language only when "native_checked" is true as well. Its
 * system prompt is today's (prompts.ts, the prompt and parameters the request was made with), its
 * answer must fit the feature's schema (put in the schema's key order) and pass the feature's own
 * check of real answers (given the request's parameters too: what the AI writes for people must be
 * English since 25 Nov 2026, so an older reply in Hindi or Telugu, or one translated for a customer, is
 * left out); a request that is also a test case (made-up or eval.ts's) is left out, so
 * real examples never enter what eval.ts and the notebook compare; duplicates keep the latest decision.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { EVAL_CASES, hasIndicScript, prompts, schemaProblem } from "./production.mjs";
import { normal } from "./words.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");

/** Every *.jsonl file under a folder (an export, or a folder of exports). */
const jsonlFiles = (dir) => {
  if (!existsSync(dir)) throw new Error(`${dir} does not exist`);
  if (statSync(dir).isFile()) return [dir];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? jsonlFiles(path.join(dir, e.name)) : e.name.endsWith(".jsonl") ? [path.join(dir, e.name)] : [])).sort();
};

/** A value with its object keys in the schema's order (the order the model is taught to write); keys the schema lacks are dropped. */
export const inSchemaOrder = (schema, value) => {
  if (schema.anyOf) {
    const fit = schema.anyOf.find((s) => schemaProblem(s, value) === null) ?? schema.anyOf[0];
    return inSchemaOrder(fit, value);
  }
  if (schema.type === "object" && value && typeof value === "object" && !Array.isArray(value)) {
    return Object.fromEntries(Object.keys(schema.properties ?? {}).filter((k) => k in value).map((k) => [k, inSchemaOrder(schema.properties[k], value[k])]));
  }
  if (schema.type === "array" && Array.isArray(value)) return value.map((v) => inSchemaOrder(schema.items ?? {}, v));
  return value;
};

const groupOf = (lang, text) =>
  /[ఀ-౿]/.test(text) ? "te_telu" : /[ऀ-ॿ]/.test(text) ? "hi_deva" : hasIndicScript(text) ? "other" : lang === "hi" || lang === "Hindi" ? "hi_latn" : lang === "te" || lang === "Telugu" ? "te_latn" : lang && lang !== "en" && lang !== "English" ? "other" : "en";

/**
 * Merges the reviewed candidates of `folder` into `out` (ai/finetune/real by default). `features`:
 * the kit's feature modules; `dataDir`: the made-up data (its test sets are never trained on).
 */
export const mergeReal = ({ folder, out, features, dataDir }) => {
  const byPrompt = new Map(features.filter((f) => f.prompt).map((f) => [f.prompt, f]));
  const taken = new Map();
  const madeUp = new Map();
  for (const f of features) {
    const tests = new Set();
    const read = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
    for (const t of read(path.join(dataDir, f.name, "test.jsonl"))) tests.add(normal(t.messages[1].content));
    taken.set(f.name, tests);
    madeUp.set(f.name, new Set(read(path.join(dataDir, f.name, "train.jsonl")).map((t) => normal(t.messages[1].content))));
  }
  const evalTexts = new Set(Object.values(EVAL_CASES).flat().map((c) => normal(String(c.text ?? c.query ?? ""))).filter(Boolean));

  const perFeature = {};
  const kept = {};
  const hard = {};
  const skip = (feature, why) => {
    const s = (perFeature[feature] ??= { train: 0, hard: 0, skipped: {} });
    s.skipped[why] = (s.skipped[why] ?? 0) + 1;
  };
  const rows = jsonlFiles(folder).flatMap((file) => readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l, i) => {
    try {
      return JSON.parse(l);
    } catch {
      throw new Error(`${file} line ${i + 1} is not JSON`);
    }
  }));
  rows.sort((a, b) => String(a.decided_at ?? "").localeCompare(String(b.decided_at ?? "")) || String(a.id).localeCompare(String(b.id)));
  for (const row of rows) {
    const f = byPrompt.get(row.prompt);
    const name = f?.name ?? row.feature ?? "unknown";
    if (!f) {
      skip(name, `no kit feature for the prompt ${row.prompt}`);
      continue;
    }
    if (row.reviewed !== true) {
      skip(name, "not reviewed yet");
      continue;
    }
    if (row.needs_native_check && row.native_checked !== true) {
      skip(name, "waiting for a native speaker's check");
      continue;
    }
    const make = prompts[row.prompt];
    const params = Array.isArray(row.params) ? row.params : [];
    const system = typeof make === "function" ? make(...params) : make;
    if (typeof system !== "string" || typeof row.user !== "string" || !row.user.trim()) {
      skip(name, "the request cannot be rebuilt");
      continue;
    }
    const key = normal(row.user);
    if (taken.get(f.name).has(key) || evalTexts.has(key)) {
      skip(name, "same request as a test case (never trained on)");
      continue;
    }
    if (row.use === "negative") {
      (hard[f.name] ??= new Map()).set(key, { id: row.id, feature: f.name, system, user: row.user, rejected_answer: row.model_answer ?? null, note: row.note ?? null, decided_at: row.decided_at ?? null });
      continue;
    }
    if (row.use !== "train" || !row.answer) {
      skip(name, "no answer to train on");
      continue;
    }
    if (madeUp.get(f.name).has(key)) {
      skip(name, "already in the made-up data");
      continue;
    }
    const answer = inSchemaOrder(f.schema, row.answer);
    const problem = schemaProblem(f.schema, answer) ?? f.realProblem?.(answer, row.user, params) ?? null;
    if (problem) {
      skip(name, `answer not usable (${problem})`);
      continue;
    }
    // The latest decision on the same request wins.
    (kept[f.name] ??= new Map()).set(key, { row, system, answer });
  }

  rmSync(out, { recursive: true, force: true });
  const files = {};
  for (const f of features) {
    const k = [...(kept[f.name]?.values() ?? [])];
    const h = [...(hard[f.name]?.values() ?? [])];
    if (!k.length && !h.length && !perFeature[f.name]) continue;
    const s = (perFeature[f.name] ??= { train: 0, hard: 0, skipped: {} });
    s.train = k.length;
    s.hard = h.length;
    if (k.length) {
      files[`${f.name}/train.jsonl`] = k.map(({ row, system, answer }, i) => JSON.stringify({
        id: `${f.name}-real-${String(i + 1).padStart(5, "0")}`,
        feature: f.name,
        source: "real",
        real_id: row.id,
        group: groupOf(row.language, `${row.user} ${JSON.stringify(answer)}`),
        kind: row.status === "edited" ? "real_edited" : "real_accepted",
        ...(row.language ? { lang: row.language } : {}),
        messages: [{ role: "system", content: system }, { role: "user", content: row.user }, { role: "assistant", content: JSON.stringify(answer) }],
      })).join("\n") + "\n";
    }
    if (h.length) files[`${f.name}/hard.jsonl`] = h.map((x) => JSON.stringify(x)).join("\n") + "\n";
  }
  const manifest = {
    made_by: "ai/finetune/make_data.mjs --real",
    note: "Real examples from RATION's own use, reviewed by a person: kept apart from the made-up data, never committed, never in a test set.",
    features: Object.fromEntries(Object.entries(perFeature).sort(([a], [b]) => a.localeCompare(b))),
    files: Object.fromEntries(Object.entries(files).map(([k, v]) => [`real/${k}`, { sha256: sha(v), bytes: Buffer.byteLength(v) }])),
  };
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(out, name)), { recursive: true });
    writeFileSync(path.join(out, name), content);
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
};
