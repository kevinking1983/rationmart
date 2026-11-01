#!/usr/bin/env node
/**
 * Installs the fine-tuned voice-order model (the .gguf file from ai/finetune's Colab notebook) into
 * Ollama on this PC, with the same prompt format and settings as qwen3.5:4b, and tests it once with
 * a request exactly like RATION's server sends (Ollama /api/chat, format = ORDER_SCHEMA, think false).
 *
 *   node scripts/ai/install-tuned-model.mjs <path to .gguf> [--name ration-assistant] [--base qwen3.5:4b] [--host http://127.0.0.1:11434]
 *   node scripts/ai/install-tuned-model.mjs --test-only [--name ration-assistant]     (only the test request)
 *
 * What it does: runs `ollama show <base> --modelfile`, keeps its TEMPLATE, RENDERER, PARSER, SYSTEM,
 * PARAMETER and LICENSE lines (the prompt format and settings), replaces FROM with the .gguf file,
 * writes that Modelfile next to the file, and runs `ollama create <name> -f Modelfile`.
 * Afterwards: Business Console > AI features > Voice ordering > Local model: <name>.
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
    `${MODELFILE_HEADER} for "${name}": RATION's fine-tuned voice-order model.`,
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

/** Checks the test answer like eval.ts: tomato 1 and potato 1 (no unit). Returns the problems. */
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

// ---------------------------------------------------------------------------------------------
// Running it
// ---------------------------------------------------------------------------------------------

const TEST_SAID = "add 1 tomato and 1 aloo";

const stop = (msg) => {
  console.error(`\nNot done: ${msg}`);
  process.exit(1);
};

const parseArgs = (argv) => {
  const out = { file: null, name: "ration-assistant", base: "qwen3.5:4b", host: process.env.OLLAMA_HOST, testOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--name" || a === "--base" || a === "--host") {
      if (!argv[i + 1]) stop(`${a} needs a value`);
      out[a.slice(2)] = argv[++i];
    } else if (a === "--test-only") out.testOnly = true;
    else if (a === "--help" || a === "-h") {
      console.log("Usage: node scripts/ai/install-tuned-model.mjs <path to .gguf> [--name ration-assistant] [--base qwen3.5:4b] [--host http://127.0.0.1:11434] [--test-only]");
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

const testRequest = async (url, name) => {
  let prompts, util;
  try {
    prompts = await import(pathToFileURL(path.join(ROOT, "supabase/functions/ai-assist/prompts.ts")).href);
    util = await import(pathToFileURL(path.join(ROOT, "supabase/functions/ai-assist/util.ts")).href);
  } catch (e) {
    console.log(`\nThe test request needs Node 22.18 or newer (this is ${process.version}): ${e.message}`);
    console.log(`Run the test again with: node --experimental-strip-types scripts/ai/install-tuned-model.mjs --test-only --name ${name}`);
    return false;
  }
  console.log(`\nTesting ${name} with a request like RATION's server sends: "${TEST_SAID}" (the first answer loads the model: up to a minute)`);
  const started = Date.now();
  let body;
  try {
    const res = await fetch(`${url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: name,
        stream: false,
        format: prompts.ORDER_SCHEMA,
        think: false,
        keep_alive: "15m",
        options: { temperature: 0, num_ctx: 8192, num_predict: 2000 },
        messages: [
          { role: "system", content: prompts.ORDER_SYSTEM("English", false) },
          { role: "user", content: `<said>\n${TEST_SAID}\n</said>` },
        ],
      }),
      signal: AbortSignal.timeout(300_000),
    });
    const text = await res.text();
    if (!res.ok) {
      const hint = /architecture|unknown model|unable to load/i.test(text) ? " This Ollama cannot load Qwen 3.5 files made outside Ollama: update Ollama (ollama.com/download) and run this again." : "";
      console.log(`Test failed: Ollama answered ${res.status}: ${text.slice(0, 300)}${hint}`);
      return false;
    }
    body = JSON.parse(text);
  } catch (e) {
    console.log(`Test failed: ${e.message}`);
    return false;
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  let out;
  try {
    out = util.parseJson(body.message?.content ?? "");
  } catch {
    console.log(`Test failed: the answer is not JSON (${seconds} s): ${String(body.message?.content).slice(0, 300)}`);
    return false;
  }
  const shape = util.schemaProblem(prompts.ORDER_SCHEMA, out);
  if (shape) {
    console.log(`Test failed: the answer is in the wrong shape (${shape}): ${JSON.stringify(out)}`);
    return false;
  }
  console.log(`Answer (${seconds} s): ${JSON.stringify(out)}`);
  const problems = checkTestAnswer(out);
  if (problems.length) console.log(`The answer is in RATION's format, but not what was said: ${problems.join("; ")}. Check the scores in the notebook before using it.`);
  else console.log("Test passed: the model read the order correctly, in RATION's format.");
  return true;
};

const main = async () => {
  const opts = parseArgs(process.argv.slice(2));
  const url = ollamaUrl(opts.host);
  if (opts.testOnly) {
    const models = await reachOllama(url);
    if (!models.some((m) => m === opts.name || m === `${opts.name}:latest`)) stop(`Ollama has no model called ${opts.name}. Install it first (without --test-only).`);
    process.exit((await testRequest(url, opts.name)) ? 0 : 1);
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

  const tested = await testRequest(url, opts.name);
  console.log(`
Next:
  1. Business Console (test system first) > AI features > Voice ordering > Local model: ${opts.name} > Save.
  2. Try a few orders with the feature on "Admins only". The old model stays available as ${opts.base}:
     to go back, set the local model to ${opts.base} again.
  3. Note: for orders in Indian languages the assistant skips the local model when Gemini or Claude is
     also on the route (RUNBOOK section 18). Remove them from the route to use ${opts.name} for those too.`);
  process.exit(tested ? 0 : 1);
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  // Node warns that prompts.ts is reparsed as an ES module; that is expected here.
  const emitWarning = process.emitWarning.bind(process);
  process.emitWarning = (w, ...rest) => (String(w?.message ?? w).includes("Reparsing as ES module") ? undefined : emitWarning(w, ...rest));
  await main();
}
