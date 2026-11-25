#!/usr/bin/env node
/**
 * Installs the fine-tuned model (the .gguf file from ai/finetune's Colab notebook) into Ollama on this
 * PC, with the same prompt format and settings as qwen3.5:4b, and tests it once on every text AI
 * feature it was trained for, with requests exactly like RATION's server sends (Ollama /api/chat,
 * think false, format = the feature's answer schema; the request is one of the kit's own test cases).
 *
 *   node scripts/ai/install-tuned-model.mjs <path to .gguf> [--name ration-assistant] [--base qwen3.5:4b] [--host http://127.0.0.1:11434]
 *   node scripts/ai/install-tuned-model.mjs --test-only [--name ration-assistant]     (only the test requests)
 *   --features assistant,smart_search,list_to_cart   a model trained on some features only (the customer-only
 *                                                    run, local/overnight.ps1 -Customer, installs ration-customer):
 *                                                    only those are tested, and only their cards are listed
 *
 * What it does: runs `ollama show <base> --modelfile`, keeps its TEMPLATE, RENDERER, PARSER, SYSTEM,
 * PARAMETER and LICENSE lines (the prompt format and settings), replaces FROM with the .gguf file,
 * writes that Modelfile next to the file, and runs `ollama create <name> -f Modelfile`.
 * Afterwards the same model is set on every text feature's card: Business Console > AI features >
 * (Voice ordering, AI search, Shopping list to cart, Support reply drafts, Ask your data, Admin assistant,
 * Assistant: purchase orders to place, Assistant: price cuts and price changes, Ticket triage, Ticket
 * thread summary, Ticket translation, Packer assistant, Rider assistant) > Local model: <name>.
 */
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
export const MODELFILE_HEADER = "# Made by scripts/ai/install-tuned-model.mjs";

// ---------------------------------------------------------------------------------------------
// Modelfile reading and rewriting (the same rules as Ollama's parser: parser/parser.go)
// ---------------------------------------------------------------------------------------------

/** Ollama's unquote: a value in """...""" or "..." must be closed; anything else is as written. */
const unquoteOk = (s) => {
  if (s.startsWith('"""')) return s.length >= 6 && s.endsWith('"""');
  if (s.startsWith('"')) return s.length >= 2 && s.endsWith('"');
  return true;
};

/**
 * Splits a Modelfile into commands, keeping each command's text exactly as written (so it reads back
 * the same). Values continue over new lines while a quote is open, as in Ollama's parser.
 * Returns [{ name: "from" | "template" | "parameter" | ..., key?: parameter name, value, raw }].
 */
export const parseModelfile = (text) => {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const commands = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trimStart();
    if (!t || t.startsWith("#")) continue;
    const m = t.match(/^([A-Za-z]+)[ \t]+(.*)$/);
    if (!m) throw new Error(`line ${i + 1} is not a Modelfile command: ${line.slice(0, 80)}`);
    const name = m[1].toLowerCase();
    let rest = m[2];
    let key;
    if (name === "parameter" || name === "message") {
      const p = rest.match(/^([A-Za-z0-9_]+)[ \t]+(.*)$/);
      if (!p) throw new Error(`line ${i + 1}: ${m[1].toUpperCase()} needs a name and a value`);
      key = p[1];
      rest = p[2];
    }
    const raw = [line];
    let value = rest;
    while (!unquoteOk(value.trim())) {
      if (++i >= lines.length) throw new Error(`a quoted ${m[1].toUpperCase()} value is never closed`);
      raw.push(lines[i]);
      value += "\n" + lines[i];
    }
    const v = value.trim();
    commands.push({ name, key, value: v.startsWith('"""') ? v.slice(3, -3) : v.startsWith('"') ? v.slice(1, -1) : v, raw: raw.join("\n") });
  }
  return commands;
};

/** Commands copied from the base model: its prompt format (TEMPLATE, or RENDERER and PARSER for Qwen 3.5), settings and licence. */
const KEEP = new Set(["template", "renderer", "parser", "system", "parameter", "license", "requires", "capability"]);

/**
 * The base model's Modelfile with FROM pointing at the .gguf file. Drops every FROM (the base model's
 * weights and its vision projector: the fine-tuned file is text only), ADAPTER, DRAFT and MESSAGE,
 * and the "vision" capability. Returns { modelfile, kept, dropped }.
 */
export const rewriteModelfile = (showOutput, ggufFileName, { name = "ration-assistant", base = "qwen3.5:4b" } = {}) => {
  const commands = parseModelfile(showOutput);
  if (!commands.some((c) => c.name === "from")) throw new Error(`the output of "ollama show ${base} --modelfile" has no FROM line; is it a Modelfile?`);
  if (!commands.some((c) => c.name === "template" || c.name === "renderer")) throw new Error(`${base} has neither a TEMPLATE nor a RENDERER: its prompt format cannot be copied`);
  if (/[\r\n]/.test(ggufFileName) || ggufFileName.startsWith('"')) throw new Error(`unusual file name: ${ggufFileName}`);
  const kept = [];
  const dropped = [];
  for (const c of commands) {
    const keep = KEEP.has(c.name) && !(c.name === "capability" && c.value.toLowerCase() === "vision");
    (keep ? kept : dropped).push(c);
  }
  const modelfile = [
    `${MODELFILE_HEADER} for "${name}": RATION's fine-tuned model for the text AI features.`,
    `# Prompt format and settings copied from: ollama show ${base} --modelfile`,
    `FROM ./${ggufFileName}`,
    ...kept.map((c) => c.raw),
    "",
  ].join("\n");
  return { modelfile, kept, dropped };
};

/** Where Ollama listens: --host, else OLLAMA_HOST (0.0.0.0 means this PC), else 127.0.0.1:11434. */
export const ollamaUrl = (host) => {
  let h = (host ?? "").trim();
  if (!h) return "http://127.0.0.1:11434";
  if (!/^https?:\/\//i.test(h)) h = `http://${h}`;
  const u = new URL(h);
  if (u.hostname === "0.0.0.0" || u.hostname === "" || u.hostname === "[::]") u.hostname = "127.0.0.1";
  if (!u.port && u.protocol === "http:") u.port = "11434";
  return u.origin;
};

/** Checks the admin assistant's test answer like eval.ts: navigate to failed deliveries at HYD01, today. Returns the problems. */
export const checkAdminTestAnswer = (out) => {
  const flat = (v) => String(v ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  const problems = [];
  if (out?.intent !== "navigate") problems.push(`intent ${out?.intent}, expected navigate`);
  for (const [k, v] of Object.entries({ page: "failed_deliveries", location: "HYD01", period: "today" })) {
    if (flat(out?.slots?.[k]) !== flat(v)) problems.push(`${k} ${JSON.stringify(out?.slots?.[k] ?? null)}, expected ${v}`);
  }
  return problems;
};

/** Checks the voice-order test answer like eval.ts: tomato 1 and potato 1 (no unit). Returns the problems. */
export const checkTestAnswer = (out) => {
  const problems = [];
  const items = Array.isArray(out?.items) ? out.items : [];
  if (items.length !== 2) problems.push(`expected 2 items, got ${items.length}`);
  for (const [word, quantity] of [["tomato", 1], ["potato", 1]]) {
    const got = items.find((i) => String(i.search_terms?.[0] ?? "").toLowerCase().includes(word));
    if (!got) problems.push(`no item whose first search word is ${word}`);
    else if (got.quantity !== quantity || got.unit !== null) problems.push(`${word}: ${got.quantity} ${got.unit ?? "(no unit)"}, expected ${quantity} (no unit)`);
  }
  return problems;
};

/**
 * One test request per trained feature, from the kit's data (ai/finetune/data): the feature's first
 * test case, its system prompt and user message exactly as production frames them, the answer schema
 * and production's answer limit. The voice-order request is "add 1 tomato and 1 aloo" and the admin
 * assistant's "show today's failed deliveries at HYD01" when the data has them.
 */
export const testRequests = (manifest, testCases) =>
  Object.entries(manifest.features).map(([feature, f]) => {
    const cases = testCases(feature);
    const c = cases.find((x) => x.messages[1].content === `<said>\n${TEST_SAID}\n</said>` || x.messages[1].content === `<request>\n${TEST_ADMIN}\n</request>`) ?? cases.find((x) => x.answer) ?? cases[0];
    return { feature, card: f.card, label: f.label, system: c.messages[0].content, user: c.messages[1].content, schema: f.schema, maxTokens: f.max_tokens, id: c.id };
  });

/** The manifest with only the features a model was trained on (--features: the customer-only model, ration-customer). */
export const onlyFeatures = (manifest, only) => {
  if (!only?.length) return manifest;
  const unknown = only.filter((f) => !manifest.features[f]);
  if (unknown.length) throw new Error(`the kit's data has no feature ${unknown.join(", ")} (it has ${Object.keys(manifest.features).join(", ")})`);
  return { ...manifest, features: Object.fromEntries(only.map((f) => [f, manifest.features[f]])) };
};

/** The cards on the AI features page that should use the model (a feature may serve several: the admin assistant's summaries). */
export const cardsOf = (manifest) => [...new Set(Object.values(manifest.features).flatMap((f) => f.cards ?? [f.card]))];

/** Which prompts.ts schema each trained feature answers in (to notice data made for an older prompts.ts). */
export const SCHEMA_OF = {
  assistant: "ASSIST_SCHEMA", smart_search: "SMART_SEARCH_SCHEMA", list_to_cart: "LIST_SCHEMA", support_reply_draft: "SUPPORT_SCHEMA", ask_data: "ASK_PLAN_SCHEMA",
  report_digest: "ASK_ANSWER_SCHEMA", admin_intents: "ADMIN_SCHEMA", admin_summary: "ADMIN_SUMMARY_SCHEMA", admin_themes: "ADMIN_THEMES_SCHEMA", admin_drafts: "ADMIN_DRAFT_SCHEMA",
  support_triage: "SUPPORT_TRIAGE_SCHEMA", support_summary: "SUPPORT_SUMMARY_SCHEMA", support_translate: "SUPPORT_TRANSLATE_SCHEMA", support_situation: "SUPPORT_SCHEMA",
  packer_command: "PACKER_SCHEMA", rider_command: "RIDER_SCHEMA",
};

// ---------------------------------------------------------------------------------------------
// Running it
// ---------------------------------------------------------------------------------------------

const TEST_SAID = "add 1 tomato and 1 aloo";
const TEST_ADMIN = "show today's failed deliveries at HYD01";
const KIT_DATA = path.join(ROOT, "ai/finetune/data");
const readManifest = () => JSON.parse(readFileSync(path.join(KIT_DATA, "manifest.json"), "utf8"));
const readTests = (feature) => readFileSync(path.join(KIT_DATA, feature, "test.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

const stop = (msg) => {
  console.error(`\nNot done: ${msg}`);
  process.exit(1);
};

const parseArgs = (argv) => {
  const out = { file: null, name: "ration-assistant", base: "qwen3.5:4b", host: process.env.OLLAMA_HOST, testOnly: false, features: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--name" || a === "--base" || a === "--host") {
      if (!argv[i + 1]) stop(`${a} needs a value`);
      out[a.slice(2)] = argv[++i];
    } else if (a === "--features") {
      if (!argv[i + 1]) stop("--features needs a value, e.g. --features assistant,smart_search,list_to_cart");
      out.features = argv[++i].split(",").map((x) => x.trim()).filter(Boolean);
    } else if (a === "--test-only") out.testOnly = true;
    else if (a === "--help" || a === "-h") {
      console.log("Usage: node scripts/ai/install-tuned-model.mjs <path to .gguf> [--name ration-assistant] [--base qwen3.5:4b] [--host http://127.0.0.1:11434] [--features a,b,c] [--test-only]");
      process.exit(0);
    } else if (a.startsWith("--")) stop(`unknown option ${a}`);
    else if (out.file) stop(`give one .gguf file (got "${out.file}" and "${a}"); put the path in quotes if it has spaces`);
    else out.file = a;
  }
  if (!/^[a-z0-9][a-z0-9._-]*(:[a-z0-9._-]+)?$/i.test(out.name)) stop(`"${out.name}" is not a usable Ollama model name (letters, digits, - _ . and an optional :tag)`);
  return out;
};

/** The ollama command: on PATH, or where the Windows installer puts it. */
const ollamaCommand = () => {
  const tryRun = (cmd) => spawnSync(cmd, ["--version"], { encoding: "utf8" });
  if (!tryRun("ollama").error) return "ollama";
  const win = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Programs", "Ollama", "ollama.exe") : null;
  if (win && existsSync(win) && !tryRun(win).error) return win;
  stop("the ollama command was not found. Install Ollama from ollama.com (or open a new terminal after installing it) and run this again.");
};

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
  return { ok: !r.error && r.status === 0, out: r.stdout ?? "", err: `${r.stderr ?? ""}${r.error ? r.error.message : ""}`.trim() };
};

const checkGguf = (file) => {
  if (!file) stop("give the path of the .gguf file, e.g. node scripts/ai/install-tuned-model.mjs D:\\Downloads\\ration-assistant-q4_k_m.gguf");
  const full = path.resolve(file);
  if (!existsSync(full)) stop(`${full} does not exist. Check the path (put it in quotes if it has spaces).`);
  const st = statSync(full);
  if (!st.isFile()) stop(`${full} is a folder, not the .gguf file`);
  if (!full.toLowerCase().endsWith(".gguf")) stop(`${full} is not a .gguf file`);
  const fd = openSync(full, "r");
  const head = Buffer.alloc(4);
  readSync(fd, head, 0, 4, 0);
  closeSync(fd);
  if (head.toString("latin1") !== "GGUF") stop(`${full} is not a GGUF model file (the download may be incomplete: download it again)`);
  if (st.size < 500e6) stop(`${full} is only ${(st.size / 1e6).toFixed(0)} MB; the q4_k_m file is about 2.7 GB. The download is probably incomplete.`);
  return full;
};

const reachOllama = async (url) => {
  try {
    const res = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`answered ${res.status}`);
    return ((await res.json()).models ?? []).map((m) => m.name);
  } catch (e) {
    stop(`Ollama is not answering at ${url} (${e.message}). Start Ollama (Start menu > Ollama) and run this again.`);
  }
};

const ask = async (url, name, req) => {
  const res = await fetch(`${url}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: name,
      stream: false,
      format: req.schema,
      think: false,
      keep_alive: "15m",
      options: { temperature: 0, num_ctx: 8192, num_predict: req.maxTokens },
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: req.user },
      ],
    }),
    signal: AbortSignal.timeout(300_000),
  });
  const text = await res.text();
  if (!res.ok) {
    const hint = /architecture|unknown model|unable to load/i.test(text) ? " This Ollama cannot load Qwen 3.5 files made outside Ollama: update Ollama (ollama.com/download) and run this again." : "";
    throw new Error(`Ollama answered ${res.status}: ${text.slice(0, 300)}${hint}`);
  }
  return JSON.parse(text);
};

/** One request per trained feature, like RATION's server sends it. Returns true when every answer is in RATION's format. */
const testRequest = async (url, name, only = null) => {
  let prompts, util;
  try {
    prompts = await import(pathToFileURL(path.join(ROOT, "supabase/functions/ai-assist/prompts.ts")).href);
    util = await import(pathToFileURL(path.join(ROOT, "supabase/functions/ai-assist/util.ts")).href);
  } catch (e) {
    console.log(`\nThe test requests need Node 22.18 or newer (this is ${process.version}): ${e.message}`);
    console.log(`Run the test again with: node --experimental-strip-types scripts/ai/install-tuned-model.mjs --test-only --name ${name}${only?.length ? ` --features ${only.join(",")}` : ""}`);
    return false;
  }
  let manifest;
  try {
    manifest = onlyFeatures(readManifest(), only);
  } catch (e) {
    console.log(`\nCannot read the fine-tuning kit's data (${e.message}). Run this from the RATION folder after git pull.`);
    return false;
  }
  const stale = Object.entries(SCHEMA_OF).filter(([f, name]) => manifest.features[f] && JSON.stringify(manifest.features[f].schema) !== JSON.stringify(prompts[name])).map(([f]) => f);
  if (stale.length) {
    console.log(`\nNote: the kit's data was made for an older prompts.ts (${stale.join(", ")}). The model may answer the current app less well; remake the data and fine-tune again (ai/finetune/README.md).`);
  }
  console.log(`\nTesting ${name} on ${only?.length ? `the features it was trained for (${only.join(", ")})` : "every text feature"} with requests like RATION's server sends (the first answer loads the model: up to a minute)`);
  let allShaped = true;
  for (const req of testRequests(manifest, readTests)) {
    const started = Date.now();
    let body;
    try {
      body = await ask(url, name, req);
    } catch (e) {
      console.log(`  ${req.feature}: test failed: ${e.message}`);
      allShaped = false;
      continue;
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    let out;
    try {
      out = util.parseJson(body.message?.content ?? "");
    } catch {
      console.log(`  ${req.feature}: the answer is not JSON (${seconds} s): ${String(body.message?.content).slice(0, 200)}`);
      allShaped = false;
      continue;
    }
    const shape = body.done_reason === "length" ? "the answer was cut off" : util.schemaProblem(req.schema, out);
    if (shape) {
      console.log(`  ${req.feature}: the answer is not in RATION's format (${shape}): ${JSON.stringify(out).slice(0, 200)}`);
      allShaped = false;
      continue;
    }
    const problems = req.user === `<said>\n${TEST_SAID}\n</said>` ? checkTestAnswer(out) : req.user === `<request>\n${TEST_ADMIN}\n</request>` ? checkAdminTestAnswer(out) : [];
    console.log(`  ${req.feature.padEnd(20)} in RATION's format (${seconds} s)${problems.length ? `, but not what was said: ${problems.join("; ")}` : ""}: ${JSON.stringify(out).slice(0, 120)}`);
  }
  if (allShaped) console.log(`Test passed: the model answers ${only?.length ? "the features it was trained for" : "every text feature"} in RATION's format. The notebook's scores say how well.`);
  else console.log("Some answers were not in RATION's format: keep the old model on those cards, and check the notebook's scores.");
  return allShaped;
};

const main = async () => {
  const opts = parseArgs(process.argv.slice(2));
  const url = ollamaUrl(opts.host);
  if (opts.testOnly) {
    const models = await reachOllama(url);
    if (!models.some((m) => m === opts.name || m === `${opts.name}:latest`)) stop(`Ollama has no model called ${opts.name}. Install it first (without --test-only).`);
    process.exit((await testRequest(url, opts.name, opts.features)) ? 0 : 1);
  }
  const gguf = checkGguf(opts.file);
  const ollama = ollamaCommand();
  await reachOllama(url);

  console.log(`Reading the prompt format and settings of ${opts.base}...`);
  const show = run(ollama, ["show", opts.base, "--modelfile"]);
  if (!show.ok) {
    const missing = /not found|pull/i.test(show.err);
    stop(missing ? `Ollama does not have ${opts.base}. Run: ollama pull ${opts.base}` : `"ollama show ${opts.base} --modelfile" failed: ${show.err || show.out}`);
  }
  let rewritten;
  try {
    rewritten = rewriteModelfile(show.out, path.basename(gguf), { name: opts.name, base: opts.base });
  } catch (e) {
    stop(e.message);
  }
  const label = (c) => `${c.name.toUpperCase()}${c.key ? ` ${c.key}` : ["renderer", "parser", "capability"].includes(c.name) ? ` ${c.value}` : ""}`;
  console.log(`Kept: ${rewritten.kept.map(label).join(", ")}`);
  if (rewritten.dropped.length) console.log(`Left out: ${rewritten.dropped.map((c) => (c.name === "from" ? "FROM (the base model's own files)" : label(c))).join(", ")}`);

  const dir = path.dirname(gguf);
  const modelfilePath = path.join(dir, "Modelfile");
  if (existsSync(modelfilePath) && !readFileSync(modelfilePath, "utf8").startsWith(MODELFILE_HEADER)) {
    renameSync(modelfilePath, `${modelfilePath}.bak`);
    console.log(`An existing Modelfile there was kept as ${modelfilePath}.bak`);
  }
  try {
    writeFileSync(modelfilePath, rewritten.modelfile);
  } catch (e) {
    stop(`could not write ${modelfilePath} (${e.message}). Move the .gguf file to a folder you can write to, e.g. D:\\r\\models.`);
  }
  console.log(`Wrote ${modelfilePath}`);

  console.log(`Creating the Ollama model "${opts.name}" (copies the ${(statSync(gguf).size / 1e9).toFixed(1)} GB file into Ollama: a minute or two)...`);
  const create = run(ollama, ["create", opts.name, "-f", "Modelfile"], { cwd: dir });
  if (!create.ok) {
    const text = `${create.err}\n${create.out}`;
    const hint = /architecture|unsupported|unknown model|unable to load/i.test(text)
      ? "\nThis Ollama cannot read this Qwen 3.5 file: update Ollama (ollama.com/download), then run this again."
      : /space|disk/i.test(text)
        ? "\nThe disk is full: free about 3 GB on the drive with Ollama's models and run this again."
        : "";
    stop(`"ollama create ${opts.name}" failed:\n${text.trim().slice(-1200)}${hint}`);
  }
  console.log(`Created "${opts.name}".`);

  const tested = await testRequest(url, opts.name, opts.features);
  let cards = [
    "Voice ordering", "AI search", "Shopping list to cart", "Support reply drafts", "Ask your data", "Admin assistant", "Assistant: purchase orders to place", "Assistant: price cuts and price changes",
    "Ticket triage", "Ticket thread summary", "Ticket translation", "Packer assistant", "Rider assistant",
  ];
  try {
    cards = cardsOf(onlyFeatures(readManifest(), opts.features));
  } catch {
    // the list above
  }
  console.log(`
Next (test system first): Business Console > AI features. On each of these cards set
"Local model (Ollama name)" to ${opts.name} and press Save:
${cards.map((c) => `  - ${c}`).join("\n")}
${opts.features?.length ? "Leave every other card as it is: this model was trained for these only." : 'Leave "Assistant: delivery slips and supplier price lists" and "Supplier bill reader" as they are (photos).'}
Then try each feature with its card on "Admins only". The old model stays available as ${opts.base}: to go
back on a card, set its local model to ${opts.base} again. Note: requests in Indian languages skip the
local model when Gemini or Claude is also on that card's route, and so do the admin assistant's Telugu
and Hindi drafts (RUNBOOK section 18). Tickets in Telugu or Hindi script, and translations from or into an
Indian script, never go to the local model (RUNBOOK "Support AI for agents").`);
  process.exit(tested ? 0 : 1);
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  // Node warns that prompts.ts is reparsed as an ES module; that is expected here.
  const emitWarning = process.emitWarning.bind(process);
  process.emitWarning = (w, ...rest) => (String(w?.message ?? w).includes("Reparsing as ES module") ? undefined : emitWarning(w, ...rest));
  await main();
}
