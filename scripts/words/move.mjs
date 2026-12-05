// Point 141: moves a screen's words into the shared list (packages/shared/src/words/en.ts) without
// changing a letter on screen: each visible word (lib.mjs findWords) becomes word("area.key"), and the
// list gets "area.key": "the same words". A word already in the list keeps its key.
//
//   node scripts/words/move.mjs plan <plan.json>                  keys for every word still on the screens
//   node scripts/words/move.mjs apply <plan.json> <path prefix>…  move the words of the files under those paths
//   node scripts/words/move.mjs <file.tsx>…                        plan and move in one go (a new screen)
//
// Afterwards: node --test scripts/words.test.mjs (the proof of no change and the words rule guard).
import fs from "node:fs";
import path from "node:path";

import ts from "typescript";

import { EN_FILE, IMPORT_FROM, LOOKUP, ROOT, findWords, loadEnSync, screenFiles } from "./lib.mjs";

const camel = (s) =>
  s
    .replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ""))
    .replace(/^[A-Z]/, (c) => c.toLowerCase());
const AREA_ALIAS = { products: "product", index: "home", page: "home", layout: "app", _layout: "app", "+not-found": "app", "not-found": "app" };

/** The part of the list a file's words go in: its screen or component folder (account, cart, home ...). */
export function areaOf(rel) {
  const m = rel.match(/^apps\/(?:mobile|web)\/src\/(.*)$/);
  const parts = m[1].split("/").map((p) => p.replace(/\.tsx?$/, ""));
  let seg;
  if (parts[0] === "app") {
    const rest = parts.slice(1).filter((p) => !/^\(.*\)$/.test(p) && !/^\[.*\]$/.test(p));
    seg = rest.length > 1 ? rest[0] : (rest[0] ?? "home");
  } else if (parts[0] === "components") seg = parts.length > 2 ? parts[1] : parts[1];
  else seg = parts[0];
  seg = AREA_ALIAS[seg] ?? seg;
  return camel(seg) || "app";
}

function slugWords(text) {
  return text
    .replace(/\{\w+\}/g, " ")
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}
function slug(words, n) {
  const s = words
    .slice(0, n)
    .map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join("");
  if (!s) return "text";
  return /^[0-9]/.test(s) ? `n${s}` : s;
}

/** Keys for every word on the screens that is not in the list yet: { text: key }. */
export function plan(root = ROOT) {
  const en = loadEnSync(root);
  const known = new Map(Object.entries(en).map(([k, v]) => [v, k]));
  const areas = new Map();
  for (const rel of screenFiles(root)) {
    const { sites } = findWords(fs.readFileSync(path.join(root, rel), "utf8"), rel);
    for (const s of sites) {
      if (known.has(s.text)) continue;
      if (!areas.has(s.text)) areas.set(s.text, new Set());
      areas.get(s.text).add(areaOf(rel));
    }
  }
  const taken = new Map(Object.entries(en));
  const keys = {};
  const texts = [...areas.keys()].map((t) => {
    const a = [...areas.get(t)];
    return { text: t, area: a.length > 1 ? "common" : a[0] };
  });
  texts.sort((x, y) => (x.area === y.area ? (x.text < y.text ? -1 : x.text > y.text ? 1 : 0) : x.area < y.area ? -1 : 1));
  for (const { text, area } of texts) {
    const words = slugWords(text);
    let key = null;
    for (let n = Math.min(4, Math.max(words.length, 1)); n <= Math.max(words.length, 4) && n <= 8; n++) {
      const k = `${area}.${slug(words, n)}`;
      if (!taken.has(k)) {
        key = k;
        break;
      }
    }
    for (let i = 2; !key; i++) if (!taken.has(`${area}.${slug(words, 4)}${i}`)) key = `${area}.${slug(words, 4)}${i}`;
    taken.set(key, text);
    keys[text] = key;
  }
  return keys;
}

const q = (s) => JSON.stringify(s);

/** Moves one file's words; returns the list entries it needs ({ key: text }), or null when it had none. */
export function moveFile(rel, keys, root = ROOT) {
  const file = path.join(root, rel);
  const moved = moveText(rel, fs.readFileSync(file, "utf8"), keys, loadEnSync(root));
  if (!moved) return null;
  fs.writeFileSync(file, moved.text);
  return moved.used;
}

/** The file's text with its words moved: { text, used: { key: words } }, or null when it shows none. */
export function moveText(rel, text, keys, en) {
  const { sites, sf } = findWords(text, rel);
  if (!sites.length) return null;
  let clash = false;
  const look = (n) => {
    if (ts.isIdentifier(n) && n.text === LOOKUP) clash = true;
    ts.forEachChild(n, look);
  };
  look(sf);
  if (clash) throw new Error(`${rel}: already uses the name "${LOOKUP}"; move it by hand`);
  const known = new Map(Object.entries(en).map(([k, v]) => [v, k]));
  const used = {};
  const keyOf = (t) => {
    const k = known.get(t) ?? keys[t];
    if (!k) throw new Error(`${rel}: no key for ${q(t)}: plan again`);
    used[k] = t;
    return k;
  };
  const render = (start, end) => {
    let out = "";
    let pos = start;
    for (const s of sites) {
      if (s.start < pos || s.start < start || s.end > end) continue;
      out += text.slice(pos, s.start) + site(s);
      pos = s.end;
    }
    return out + text.slice(pos, end);
  };
  const site = (s) => {
    const call = `${LOOKUP}(${q(keyOf(s.text))}`;
    if (s.kind === "jsx" || s.kind === "attr") return `{${call})}`;
    if (s.kind === "string") return `${call})`;
    const values = s.spans.map((p) => {
      const src = render(p.expr.getStart(sf), p.expr.end);
      return src === p.name ? p.name : `${p.name}: ${src}`;
    });
    return `${call}, { ${values.join(", ")} })`;
  };
  let out = render(0, text.length);
  // The import goes after the file's last import (or after "use client" when it has none).
  const line = `import { ${LOOKUP} } from ${q(IMPORT_FROM)};\n`;
  const imports = sf.statements.filter((st) => ts.isImportDeclaration(st));
  if (imports.length) {
    const last = imports[imports.length - 1].end;
    const nl = out.indexOf("\n", last);
    out = out.slice(0, nl + 1) + line + out.slice(nl + 1);
  } else {
    const dir = out.match(/^(\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*)(["']use (?:client|server)["'];?\n)?/);
    const at = dir ? dir[0].length : 0;
    out = out.slice(0, at) + (dir?.[2] ? "\n" : "") + line + (dir?.[2] ? "" : "\n") + out.slice(at);
  }
  return { text: out, used };
}

const HEADER = `// Point 141: every word the customer app (apps/mobile) and the website (apps/web) show, in one list.
// English is the only language shown today; Telugu and Hindi later are this same list translated (same keys).
// A screen shows a line with word("area.key"); {name} in a line is a value the screen fills in
// (word("cart.items", { count })). The words were moved here without changing a letter
// (scripts/words.test.mjs proves it). Words rule: docs/design-system.md section 8.
// A new screen word goes here, under its screen's area; "common" holds words more than one area uses.
`;
export function writeEn(entries, root = ROOT) {
  const keys = Object.keys(entries).sort((a, b) => {
    const [aa, ab] = [a.split(".")[0], b.split(".")[0]];
    if (aa !== ab) return aa === "common" ? -1 : ab === "common" ? 1 : aa < ab ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  let out = `${HEADER}export const en = {\n`;
  let area = null;
  for (const k of keys) {
    const a = k.split(".")[0];
    if (a !== area) {
      out += `${area === null ? "" : "\n"}  // ${a}\n`;
      area = a;
    }
    out += `  ${q(k)}: ${q(entries[k])},\n`;
  }
  out += "};\n";
  fs.writeFileSync(path.join(root, EN_FILE), out);
}

function apply(keys, prefixes, root = ROOT) {
  const en = { ...loadEnSync(root) };
  const moved = [];
  for (const rel of screenFiles(root)) {
    if (!prefixes.some((p) => rel === p || rel.startsWith(p.endsWith("/") ? p : `${p}/`))) continue;
    const used = moveFile(rel, keys, root);
    if (used) {
      Object.assign(en, used);
      moved.push(rel);
    }
  }
  writeEn(en, root);
  return moved;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "plan") {
    const keys = plan();
    fs.writeFileSync(args[0], JSON.stringify(keys, null, 1));
    console.log(`${Object.keys(keys).length} words planned in ${args[0]}`);
  } else if (cmd === "apply") {
    const keys = JSON.parse(fs.readFileSync(args[0], "utf8"));
    const moved = apply(keys, args.slice(1));
    console.log(`moved the words of ${moved.length} files:\n${moved.join("\n")}`);
  } else {
    const files = [cmd, ...args].filter(Boolean).map((f) => path.relative(ROOT, path.resolve(f)).split(path.sep).join("/"));
    const moved = apply(plan(), files);
    console.log(`moved the words of ${moved.length} files:\n${moved.join("\n")}`);
  }
}
