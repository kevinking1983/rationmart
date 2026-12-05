// Point 141: one shared list of screen words (packages/shared/src/words/en.ts) for the customer app and
// the website. The owner: "do it carefully without disturbing the buttons and everything else". So:
//   - the proof of no change: every screen file this build changed compiles to exactly the same code as
//     before with each word() put back as its words (same words, same order, same props, nothing else moved);
//   - the inventory check: every control word in docs/screen-inventory the screens showed still shows;
//   - the words rule guard: a screen that shows a word not taken from the list fails (JSX text, text props,
//     messages; scripts/words/lib.mjs says exactly where it looks);
//   - the list itself: plain "key": "words" data, every key used, each line's {values} filled in.
// The proof and the inventory check compare with the commit before this build, so they need the git
// history (a shallow CI checkout skips them; they run on every full clone, and after the merge).
// Run: node --test scripts/words.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import ts from "typescript";
import { register } from "node:module";

import {
  EN_FILE, NOT_WORDS, ROOT, SCREEN_DIRS, cleanJsxText, compiled, decodeEntities, findWords, inlineWords, loadEnSync,
  parse, placeholders, screenFiles, wordCalls,
} from "./words/lib.mjs";

// The list's lookup is TypeScript with extensionless imports, as the apps write them.
register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) { try { return await n(s + ".ts", c); } catch { return n(s + "/index.ts", c); } } throw e; } }`,
    ),
);
process.removeAllListeners("warning");

const BEFORE = "6dbaada04d07a18d5fbc4eec77c281e43117a123"; // the main branch when this build started
const MARK = "(point 141)"; // in the subject of every commit of this build
const en = loadEnSync();
const files = screenFiles();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const git = (args, input) => spawnSync("git", args, { cwd: ROOT, encoding: "utf8", input, maxBuffer: 1 << 29 });
const haveBefore = git(["cat-file", "-e", `${BEFORE}^{commit}`]).status === 0;
const noHistory = haveBefore ? false : "the commit before point 141 is not in this checkout (shallow clone)";
/** Files as they were before this build: { path: text } (git cat-file --batch, one call). */
function before(paths) {
  const out = git(["cat-file", "--batch"], paths.map((p) => `${BEFORE}:${p}`).join("\n") + "\n");
  const buf = Buffer.from(out.stdout, "utf8");
  const res = {};
  let at = 0;
  for (const p of paths) {
    const nl = buf.indexOf(10, at);
    const head = buf.subarray(at, nl).toString();
    at = nl + 1;
    if (head.endsWith("missing")) continue;
    const size = Number(head.split(" ")[2]);
    res[p] = buf.subarray(at, at + size).toString("utf8");
    at += size + 1;
  }
  return res;
}

test("the list is plain data: readable keys, each line once", () => {
  const text = read(EN_FILE);
  assert.match(text, /^export const en = \{$/m);
  const seen = new Map();
  for (const [k, v] of Object.entries(en)) {
    assert.match(k, /^[a-z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*$/, `${k}: a key is area.camelCase`);
    assert.ok(/\p{L}/u.test(v), `${k}: ${JSON.stringify(v)} has no word in it`);
    assert.ok(!seen.has(v), `${k} and ${seen.get(v)} are the same words ${JSON.stringify(v)}: use one key`);
    seen.set(v, k);
  }
  // English is the only language shown: no runtime loading, the words are in the app's code.
  assert.ok(Buffer.byteLength(text) < 400_000, `the list is ${Buffer.byteLength(text)} bytes`);
});

test("word() gives exactly what a template literal gave", async () => {
  const { word } = await import("../packages/shared/src/words.ts");
  const keys = Object.keys(en).filter((k) => placeholders(en[k]).length);
  const plain = Object.keys(en).find((k) => !placeholders(en[k]).length);
  if (plain) assert.equal(word(plain), en[plain]);
  for (const k of keys.slice(0, 50)) {
    const names = placeholders(en[k]);
    const values = Object.fromEntries(names.map((n, i) => [n, [0, 12.5, "₹1,240", null, undefined, true][i % 6]]));
    const expected = en[k].replace(/\{(\w+)\}/g, (_, n) => `${values[n]}`);
    assert.equal(word(k, values), expected, k);
  }
});

test("JSX text is read as React shows it", () => {
  const cases = ["\n    Hello\n    world ", "  Hi  ", "Don&apos;t\n  stop &ldquo;now&rdquo;\n", "a\n\n   b", "x &gt; y"];
  for (const c of cases) {
    const js = ts.transpileModule(`<a>${c}</a>`, { compilerOptions: { jsx: ts.JsxEmit.React }, fileName: "x.tsx" }).outputText;
    assert.equal(cleanJsxText(c), JSON.parse(js.match(/createElement\("a", null, (".*")\)/)[1]), JSON.stringify(c));
  }
  assert.equal(decodeEntities("it&apos;s &#8377;5 &#x20B9;"), "it's ₹5 ₹");
});

test("words rule guard: every word a screen shows comes from the list", () => {
  const found = [];
  for (const rel of files) {
    const { sites, problems } = findWords(read(rel), rel);
    for (const s of sites) found.push(`${rel}:${s.line} ${s.where}: ${JSON.stringify(s.text)}`);
    for (const p of problems) found.push(`${rel}:${p.line} ${p.why}: ${p.text}`);
  }
  assert.deepEqual(found, [], "a screen word written in the screen: add it to packages/shared/src/words/en.ts and show it with word(\"area.key\") (node scripts/words/move.mjs <file> does it), or, for a value the code sends rather than words, add it to NOT_WORDS in scripts/words/lib.mjs");
});

test("the not-words list holds only what is still there", () => {
  for (const [f, t, why] of NOT_WORDS) {
    assert.ok(why, f);
    assert.ok(read(f).includes(JSON.stringify(t)), `${f} no longer has ${JSON.stringify(t)}: take it off NOT_WORDS`);
  }
});

test("every word() names a line in the list and fills in exactly its values; every line is used", () => {
  const used = new Set();
  const bad = [];
  const dirs = [...SCREEN_DIRS, "packages"];
  const all = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name)) all.push(p);
    }
  };
  for (const d of dirs) walk(d);
  for (const rel of all) {
    const text = read(rel);
    if (!text.includes("word(")) continue;
    for (const c of wordCalls(parse(text, rel))) {
      used.add(c.key);
      if (!(c.key in en)) {
        bad.push(`${rel}: ${c.key} is not in the list`);
        continue;
      }
      const want = placeholders(en[c.key]).sort();
      const got = c.values ? c.props.map((p) => p.name).sort() : [];
      if (c.values && !ts.isObjectLiteralExpression(c.values)) bad.push(`${rel}: ${c.key} gets its values as an object literal`);
      else if (JSON.stringify(want) !== JSON.stringify(got)) bad.push(`${rel}: ${c.key} needs {${want.join(", ")}}, gets {${got.join(", ")}}`);
    }
  }
  assert.deepEqual(bad, []);
  const unused = Object.keys(en).filter((k) => !used.has(k));
  assert.deepEqual(unused, [], "words no screen shows any more: take them off the list");
});

/** The files of the app and the website this build changed (and no later build changed since). */
function changedByThisBuild() {
  const diff = git(["diff", "--name-only", BEFORE, "--", ...SCREEN_DIRS]).stdout.split("\n").filter((f) => /\.tsx?$/.test(f));
  const log = git(["log", "--no-merges", "--format=@%s", "--name-only", `${BEFORE}..HEAD`, "--", ...SCREEN_DIRS]).stdout;
  const later = new Set();
  let ours = true;
  for (const line of log.split("\n")) {
    if (line.startsWith("@")) ours = line.includes(MARK);
    else if (line && !ours) later.add(line);
  }
  return { files: diff.filter((f) => fs.existsSync(path.join(ROOT, f)) && !later.has(f)), later: [...later] };
}

test("proof of no change: each changed screen compiles to the same code with the words put back", { skip: noHistory }, (t) => {
  const { files: changed, later } = changedByThisBuild();
  if (later.length) t.diagnostic(`changed again by a later build, not compared: ${later.join(", ")}`);
  const old = before(changed);
  const differ = [];
  for (const rel of changed) {
    assert.ok(rel in old, `${rel} is new: point 141 adds no screens`);
    const was = compiled(old[rel], rel);
    const now = compiled(inlineWords(read(rel), en, rel), rel);
    if (was.join("\n") === now.join("\n")) continue;
    let i = 0;
    while (was[i] === now[i]) i++;
    differ.push(`${rel}: was ${was.slice(i, i + 4).join(" ")} | now ${now.slice(i, i + 4).join(" ")}`);
  }
  t.diagnostic(`${changed.length} files compared`);
  assert.deepEqual(differ, []);
});

test("inventory: every control word in docs/screen-inventory the screens showed still shows", { skip: noHistory }, (t) => {
  const terms = new Set();
  const dir = path.join(ROOT, "docs/screen-inventory");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".md"))) {
    for (const m of fs.readFileSync(path.join(dir, f), "utf8").matchAll(/\*\*([^*\n]+)\*\*|"([^"\n]{3,80})"/g)) {
      const term = (m[1] ?? m[2]).replace(/[›▾…‹]/g, "").replace(/\s+/g, " ").trim();
      if (term.length >= 3 && /\p{L}/u.test(term)) terms.add(term);
    }
  }
  const flat = (s) => decodeEntities(s.replace(/&(?![a-zA-Z#][a-zA-Z0-9]*;)/g, "&amp;")).replace(/\s+/g, " ");
  const tracked = git(["ls-tree", "-r", "--name-only", BEFORE, "--", ...SCREEN_DIRS]).stdout.split("\n").filter((f) => f.endsWith(".tsx"));
  const was = flat(Object.values(before(tracked)).join("\n"));
  const now = flat(files.map((rel) => inlineWords(read(rel), en, rel, "read")).join("\n"));
  const shown = [...terms].filter((x) => was.includes(x));
  const lost = shown.filter((x) => !now.includes(x));
  t.diagnostic(`${terms.size} inventory words, ${shown.length} on the app's and the website's screens`);
  assert.ok(shown.length > 100, `${shown.length} inventory words found on the screens`);
  assert.deepEqual(lost, []);
});

test("the checks catch planted problems", () => {
  // The guard: six written words on a made-up screen; code values and list lookups are not words.
  const screen = `import { word } from "@ration/shared/src/words";
export function S({ busy, x }) {
  Alert.alert("Oops");
  const tabs = [{ key: "home", label: "Wallet" }];
  return <View className="p-2" accessibilityRole="button"><Ionicons name="close" />
    <Text>Hello</Text><Button title="Save" />{busy ? "Saving…" : x}
    <TextInput placeholder={\`Search \${x}\`} /><Text>{word("common.k")}</Text></View>;
}`;
  const { sites } = findWords(screen, "apps/web/src/components/S.tsx");
  assert.deepEqual(sites.map((s) => s.text), ["Oops", "Wallet", "Hello", "Save", "Saving…", "Search {x}"]);
  // The proof: a word changed by one letter, or moved to another prop, compiles differently.
  const was = `export const A = () => <Button title="Place order" accessibilityLabel="Pay" />;`;
  const now = `import { word } from "@ration/shared/src/words";\nexport const A = () => <Button title={word("a.place")} accessibilityLabel={word("a.pay")} />;`;
  const same = (list) => compiled(was).join("\n") === compiled(inlineWords(now, list)).join("\n");
  assert.ok(same({ "a.place": "Place order", "a.pay": "Pay" }));
  assert.ok(!same({ "a.place": "Place Order", "a.pay": "Pay" }), "one letter");
  assert.ok(!same({ "a.place": "Pay", "a.pay": "Place order" }), "swapped props");
  assert.ok(!same({ "a.place": "Place order ", "a.pay": "Pay" }), "a space");
});
