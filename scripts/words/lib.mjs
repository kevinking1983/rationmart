// Point 141: one shared list of screen words (packages/shared/src/words/en.ts) for the customer app
// (apps/mobile) and the website (apps/web). This file is the one place that knows where a screen shows
// words, so the mover (move.mjs), the words rule guard and the proof of no change (scripts/words.test.mjs)
// all see the same words.
//
// A "visible word" is any text with a letter in it (any script) shown on a screen:
//   - JSX text (<Text>Hello</Text>);
//   - a text prop (title, label, placeholder, accessibilityLabel, aria-label, alt, ...): TEXT_PROPS;
//   - a string in a JSX child expression ({busy ? "Saving…" : "Save"});
//   - an object's text field ({ label: "Wallet" }, Alert buttons' { text: "OK" }): TEXT_KEYS;
//   - a message call (Alert.alert, setError, confirm, ...): MESSAGE_CALLS;
//   - a default for a text prop ({ title = "Nothing here" }), a text variable (const hint = "..."), and what a
//     text function returns (function statusLabel() { return "Packed"; }): isTextName.
// Strings and template parts go through conditionals (a ? "x" : "y"), &&, ||, ?? and + the same way.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const SCREEN_DIRS = ["apps/mobile/src", "apps/web/src"];
export const EN_FILE = "packages/shared/src/words/en.ts";
export const IMPORT_FROM = "@ration/shared/src/words";
export const LOOKUP = "word";

export const TEXT_PROPS = new Set([
  "title", "label", "subtitle", "sub", "body", "line", "text", "hint", "footer", "action", "reason", "eyebrow",
  "example", "backLabel", "searchLabel", "asked", "l", "alt", "placeholder", "accessibilityLabel",
  "accessibilityHint", "aria-label", "aria-description", "aria-roledescription", "aria-valuetext", "headerTitle",
  "description", "caption", "message", "emptyText", "cta", "heading", "note", "question", "tagline",
]);
// "value" is a text prop only on these rows (elsewhere it is a form value).
export const VALUE_TEXT_TAGS = new Set(["SettingRow", "Row"]);
export const TEXT_KEYS = new Set([
  "title", "label", "subtitle", "sub", "body", "line", "text", "hint", "footer", "action", "reason", "eyebrow",
  "example", "asked", "l", "k", "v", "h", "b", "caption", "description", "message", "answer", "headerTitle",
  "tabBarLabel", "placeholder", "note", "question", "tagline", "heading", "cta", "why", "alt",
]);
export const MESSAGE_CALLS = new Set([
  "Alert.alert", "setError", "setMessage", "setNotice", "setProblem", "setMsg", "setNote", "setPickError",
  "setInfo", "setStatus", "setToast", "showToast", "toast", "confirm", "alert", "window.confirm", "window.alert",
]);
// A variable or function whose name says it holds words: title, hint, payWords, statusLabel, TILE_LINE ...
// (the word ends the name at a camelCase or _ boundary: firstOnline and addOutline are not lines).
const NAME_WORDS = "title|label|line|hint|note|reason|words|message|text|caption|eyebrow|tagline|heading|sub|subtitle|body|msg|blurb|prompt";
const NAME_RE = new RegExp(`^(${NAME_WORDS})$|[a-z0-9](${NAME_WORDS.replace(/(^|\|)(\w)/g, (_, b, c) => b + c.toUpperCase())})$|(^|_)(${NAME_WORDS.toUpperCase()})$`);
export const isTextName = (name) => NAME_RE.test(name);

// Strings in a text position that are not words people read: values the code sends or compares. The
// guard and the mover skip them. [file, text, why]
export const NOT_WORDS = [
  ["apps/mobile/src/app/location/form.tsx", "home", "the address's kind saved with it, not shown as written"],
  ["apps/web/src/components/location/LocationModal.tsx", "home", "the address's kind saved with it, not shown as written"],
  ["apps/mobile/src/app/cart.tsx", "other", "the address's kind saved with it, not shown as written"],
  ["apps/mobile/src/components/forOthers/WhoSheet.tsx", "other", "the address's kind saved with it, not shown as written"],
  ["apps/web/src/components/auth/HumanCheck.tsx", "login", "the check's action name sent to the server"],
  ["apps/web/src/components/b2b/NotHereYet.tsx", "waitlist", "the check's action name sent to the server"],
  ["apps/web/src/components/location/OpenWaitlist.tsx", "waitlist", "the check's action name sent to the server"],
];
const notWords = new Map();
for (const [f, t] of NOT_WORDS) notWords.set(`${f}\n${t}`, true);
// Children of these elements are code, not words.
const CODE_TAGS = new Set(["style", "script"]);

export const hasLetter = (s) => /\p{L}/u.test(s);

// --- JSX text, exactly as React shows it (Babel's and SWC's rule: lines trimmed, joined with one space) ---
const ENTITIES = {
  quot: '"', amp: "&", apos: "'", lt: "<", gt: ">", nbsp: " ", ldquo: "“", rdquo: "”",
  lsquo: "‘", rsquo: "’", hellip: "…", mdash: "—", ndash: "–", middot: "·",
  times: "×", rarr: "→", larr: "←", bull: "•", copy: "©", reg: "®", trade: "™",
  rsaquo: "›", lsaquo: "‹", raquo: "»", laquo: "«", deg: "°", rupee: "₹",
};
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g, (all, e) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    if (!(e in ENTITIES)) throw new Error(`unknown HTML entity ${all}`);
    return ENTITIES[e];
  });
}
export function cleanJsxText(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  let lastNonEmpty = 0;
  for (let i = 0; i < lines.length; i++) if (/[^ \t]/.test(lines[i])) lastNonEmpty = i;
  let out = "";
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/\t/g, " ");
    if (i !== 0) line = line.replace(/^[ ]+/, "");
    if (i !== lines.length - 1) line = line.replace(/[ ]+$/, "");
    if (line) {
      if (i !== lastNonEmpty) line += " ";
      out += line;
    }
  }
  return decodeEntities(out);
}

// --- files ---
export function screenFiles(root = ROOT) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".tsx")) out.push(path.relative(root, p).split(path.sep).join("/"));
    }
  };
  for (const d of SCREEN_DIRS) walk(path.join(root, d));
  return out.sort();
}
export const parse = (text, file = "x.tsx") =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

const calleeName = (e) => (ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? `${calleeName(e.expression)}.${e.name.text}` : e.getText());
const propName = (n) => (n && (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isPrivateIdentifier(n)) ? n.text : null);
const tagOf = (el) => (el ? el.tagName.getText() : "");
function enclosingTag(n) {
  for (let p = n.parent; p; p = p.parent) {
    if (ts.isJsxElement(p)) return tagOf(p.openingElement);
    if (ts.isJsxFragment(p)) return "";
  }
  return "";
}
// The name of the function a return statement or arrow body belongs to (function statusLabel / const payWords = () =>).
function functionNameOf(fn) {
  if ((ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn) || ts.isMethodDeclaration(fn)) && fn.name) return propName(fn.name);
  const p = fn.parent;
  if (p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
  if (p && ts.isPropertyAssignment(p)) return propName(p.name);
  return null;
}
function enclosingFunction(n) {
  for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p)) return p;
  return null;
}

// The name a value inside a template gets in the list's {name} (count, total, name ...).
export function baseName(e) {
  if (ts.isIdentifier(e)) return e.text;
  // lines.length -> lines; city.toUpperCase() -> city
  if (ts.isPropertyAccessExpression(e)) return e.name.text === "length" ? baseName(e.expression) : e.name.text;
  if (ts.isCallExpression(e) && !e.arguments.length && ts.isPropertyAccessExpression(e.expression)) return baseName(e.expression.expression);
  if (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e)) return baseName(e.expression);
  if (ts.isCallExpression(e)) return e.arguments.length ? baseName(e.arguments[0]) : baseName(e.expression);
  if (ts.isElementAccessExpression(e)) return baseName(e.expression);
  return "value";
}

/**
 * Every visible word in a file. Returns { sites, problems }:
 *  site = { kind: "jsx" | "attr" | "string" | "template", start, end, text, line, where, node, spans? }
 *  template site: text has {name} for each value; spans = [{ name, expr }]
 *  problem = a visible template whose words contain { or } (cannot be a list template): left as it is.
 */
export function findWords(text, file = "x.tsx") {
  const sf = parse(text, file);
  const sites = new Map();
  const problems = [];
  const lineOf = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const add = (site) => {
    if (notWords.has(`${file}\n${site.text}`)) return;
    if (!sites.has(site.start)) sites.set(site.start, { ...site, line: lineOf(site.start) });
  };

  const visible = (e, where) => {
    if (!e) return;
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isSatisfiesExpression?.(e)) return visible(e.expression, where);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
      if (hasLetter(e.text)) add({ kind: "string", start: e.getStart(sf), end: e.end, text: e.text, where, node: e });
      return;
    }
    if (ts.isTemplateExpression(e)) {
      const quasis = [e.head.text, ...e.templateSpans.map((s) => s.literal.text)];
      for (const s of e.templateSpans) visible(s.expression, where);
      if (!quasis.some(hasLetter)) return;
      if (quasis.some((q) => q === undefined || /[{}]/.test(q))) {
        problems.push({ line: lineOf(e.getStart(sf)), text: e.getText(sf), why: "a template with { or } in its words" });
        return;
      }
      const used = new Map();
      const spans = e.templateSpans.map((s) => {
        let name = baseName(s.expression).replace(/[^A-Za-z0-9_$]/g, "") || "value";
        const n = (used.get(name) ?? 0) + 1;
        used.set(name, n);
        if (n > 1) name = `${name}${n}`;
        return { name, expr: s.expression };
      });
      let t = quasis[0];
      spans.forEach((s, i) => (t += `{${s.name}}${quasis[i + 1]}`));
      add({ kind: "template", start: e.getStart(sf), end: e.end, text: t, where, node: e, spans });
      return;
    }
    if (ts.isConditionalExpression(e)) {
      visible(e.whenTrue, where);
      visible(e.whenFalse, where);
      return;
    }
    if (ts.isBinaryExpression(e)) {
      const op = e.operatorToken.kind;
      if (op === ts.SyntaxKind.AmpersandAmpersandToken) visible(e.right, where);
      else if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.PlusToken) {
        visible(e.left, where);
        visible(e.right, where);
      }
    }
  };

  const walk = (n) => {
    if (ts.isJsxText(n)) {
      const value = cleanJsxText(n.text);
      // A tab in JSX text: Babel shows it as a space, TypeScript keeps it, so the proof could not vouch for it.
      if (hasLetter(value) && n.text.includes("\t")) problems.push({ line: lineOf(n.getStart(sf)), text: n.text, why: "JSX text with a tab in it" });
      else if (hasLetter(value) && !CODE_TAGS.has(enclosingTag(n))) {
        const raw = n.text;
        const lead = raw.match(/^\s*/)[0];
        const trail = raw.match(/\s*$/)[0];
        const start = n.pos + (lead.includes("\n") || lead.includes("\r") ? lead.length : 0);
        const end = n.end - (trail.includes("\n") || trail.includes("\r") ? trail.length : 0);
        add({ kind: "jsx", start, end, text: value, where: "jsx", node: n });
      }
    } else if (ts.isJsxAttribute(n) && n.initializer) {
      const name = n.name.getText(sf);
      const tag = tagOf(n.parent.parent);
      if (TEXT_PROPS.has(name) || (name === "value" && VALUE_TEXT_TAGS.has(tag))) {
        const init = n.initializer;
        if (ts.isStringLiteral(init)) {
          const value = decodeEntities(init.text);
          if (hasLetter(value)) add({ kind: "attr", start: init.getStart(sf), end: init.end, text: value, where: name, node: init });
        } else if (ts.isJsxExpression(init)) visible(init.expression, name);
      }
    } else if (ts.isJsxExpression(n) && n.expression && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent))) {
      if (!CODE_TAGS.has(ts.isJsxElement(n.parent) ? tagOf(n.parent.openingElement) : "")) visible(n.expression, "jsx");
    } else if (ts.isPropertyAssignment(n) && TEXT_KEYS.has(propName(n.name))) {
      visible(n.initializer, propName(n.name));
    } else if (ts.isBindingElement(n) && n.initializer && ts.isIdentifier(n.name) && (TEXT_KEYS.has(n.name.text) || TEXT_PROPS.has(n.name.text))) {
      visible(n.initializer, n.name.text);
    } else if (ts.isVariableDeclaration(n) && n.initializer && ts.isIdentifier(n.name) && isTextName(n.name.text)) {
      visible(n.initializer, n.name.text);
    } else if (ts.isCallExpression(n) && MESSAGE_CALLS.has(calleeName(n.expression))) {
      for (const a of n.arguments) visible(a, calleeName(n.expression));
    } else if (ts.isReturnStatement(n) && n.expression) {
      const fn = enclosingFunction(n);
      const name = fn && functionNameOf(fn);
      if (name && isTextName(name)) visible(n.expression, name);
    } else if (ts.isArrowFunction(n) && !ts.isBlock(n.body)) {
      const name = functionNameOf(n);
      if (name && isTextName(name)) visible(n.body, name);
    }
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return { sites: [...sites.values()].sort((a, b) => a.start - b.start), problems, sf };
}

// --- reading the list back into the screens ---
// The word("key") and word("key", { name: value }) calls in a file.
export function wordCalls(sf) {
  const out = [];
  const walk = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === LOOKUP && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) {
      const values = n.arguments[1];
      const props = [];
      if (values && ts.isObjectLiteralExpression(values)) {
        for (const p of values.properties) {
          if (ts.isShorthandPropertyAssignment(p)) props.push({ name: p.name.text, expr: p.name });
          else if (ts.isPropertyAssignment(p)) props.push({ name: propName(p.name), expr: p.initializer });
          else props.push({ name: null, expr: p });
        }
      }
      out.push({ node: n, key: n.arguments[0].text, values, props, start: n.getStart(sf), end: n.end });
    }
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return out;
}

const escapeTemplate = (s) => s.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");

/**
 * The file with every word() call put back as the literal it stands for, and the words import taken out:
 * what the screen's code would be with the words written in place. mode "code" gives JavaScript literals
 * (the proof compiles it); mode "read" gives JSX text back as text ({word("k")} as a child -> Hello,
 * title={word("k")} -> title="Hello"), for tests that read a screen's words.
 */
export function inlineWords(text, en, file = "x.tsx", mode = "code") {
  const sf = parse(text, file);
  const calls = wordCalls(sf);
  const missing = calls.filter((c) => !(c.key in en)).map((c) => c.key);
  if (missing.length) throw new Error(`${file}: words not in the list: ${missing.join(", ")}`);
  const literal = (c) => {
    const value = en[c.key];
    if (!c.values) return JSON.stringify(value);
    const byName = new Map(c.props.map((p) => [p.name, p.expr]));
    const parts = value.split(/\{(\w+)\}/);
    let out = "`";
    parts.forEach((p, i) => {
      if (i % 2 === 0) out += escapeTemplate(p);
      else if (byName.has(p)) out += "${" + render(byName.get(p).getStart(sf), byName.get(p).end) + "}";
      else out += escapeTemplate(`{${p}}`);
    });
    return out + "`";
  };
  const render = (start, end) => {
    let out = "";
    let pos = start;
    for (const c of calls) {
      if (c.start < pos || c.end > end || c.start < start) continue;
      let from = c.start;
      let to = c.end;
      let lit = literal(c);
      if (mode === "read" && !c.values) {
        // {word("k")} as a JSX child or attribute: written back the way it would be written by hand.
        const before = text.slice(0, c.start).match(/\{\s*$/);
        const after = text.slice(c.end).match(/^\s*\}/);
        if (before && after && c.start - before[0].length >= pos) {
          const parent = c.node.parent;
          if (ts.isJsxExpression(parent) && (ts.isJsxElement(parent.parent) || ts.isJsxFragment(parent.parent))) {
            from = c.start - before[0].length;
            to = c.end + after[0].length;
            lit = en[c.key];
          } else if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent) && !en[c.key].includes('"')) {
            from = c.start - before[0].length;
            to = c.end + after[0].length;
          }
        }
      }
      out += text.slice(pos, from) + lit;
      pos = to;
    }
    return out + text.slice(pos, end);
  };
  let out = render(0, text.length);
  // The words import line goes (and the line break after it).
  out = out.replace(new RegExp(`^import \\{ ${LOOKUP} \\} from "${IMPORT_FROM.replace(/\//g, "\\/")}";\\r?\\n`, "m"), "");
  return out;
}

/** A screen file's source as a person reads it: every word() put back as the words it shows. */
export function readScreen(rel, root = ROOT, en = loadEnSync(root)) {
  const text = fs.readFileSync(path.join(root, rel), "utf8");
  return text.includes(`${LOOKUP}(`) ? inlineWords(text, en, rel, "read") : text;
}

/**
 * What a file compiles to, as a list of syntax kinds and literal values (formatting, quotes and comments
 * do not count). Two files with the same list run the same code and show the same words in the same places.
 */
export function compiled(text, file = "x.tsx") {
  const js = ts.transpileModule(text, {
    fileName: file,
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: true },
  }).outputText;
  const sf = ts.createSourceFile("out.js", js, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const out = [];
  const walk = (n) => {
    const k = n.kind;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) out.push(`string ${JSON.stringify(n.text)}`);
    else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) out.push(`${ts.SyntaxKind[k]} ${JSON.stringify(n.text)}`);
    else if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n) || ts.isNumericLiteral(n) || ts.isBigIntLiteral(n) || ts.isRegularExpressionLiteral(n)) out.push(`${ts.SyntaxKind[k]} ${n.text}`);
    else out.push(ts.SyntaxKind[k]);
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return out;
}

// --- the list ---
let enCache = null;
/** The English list as a plain object (read from en.ts without running TypeScript). */
export function loadEnSync(root = ROOT) {
  if (enCache && enCache.root === root) return enCache.en;
  const file = path.join(root, EN_FILE);
  const en = fs.existsSync(file) ? parseEn(fs.readFileSync(file, "utf8")) : {};
  enCache = { root, en };
  return en;
}
export function parseEn(text) {
  const sf = parse(text, "en.ts");
  const en = {};
  const walk = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === "en" && n.initializer && ts.isObjectLiteralExpression(n.initializer)) {
      for (const p of n.initializer.properties) {
        if (!ts.isPropertyAssignment(p) || !(ts.isStringLiteral(p.initializer) || ts.isNoSubstitutionTemplateLiteral(p.initializer))) throw new Error(`en.ts: ${p.getText(sf)} is not "key": "words"`);
        const key = propName(p.name);
        if (key in en) throw new Error(`en.ts: ${key} twice`);
        en[key] = p.initializer.text;
      }
    }
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return en;
}
export const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
