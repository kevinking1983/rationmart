// Completeness checks (next-level review point 208, scheduled 5 Dec 2026): what the four checks read.
// Everything here reads the code as it is in the repository (migrations, Console pages and tests), so
// the checks run in CI without a database or a browser, as scripts/phone-safe.test.mjs does.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
export const exists = (p) => fs.existsSync(path.join(ROOT, p));

/** Every file under a folder (relative to the root), skipping node_modules, builds and hidden folders. */
export const filesUnder = (dir, keep = () => true) => {
  const out = [];
  const walk = (rel) => {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) return;
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".next" || e.name.startsWith(".")) continue;
      const r = path.posix.join(rel, e.name);
      if (e.isDirectory()) walk(r);
      else if (keep(r)) out.push(r);
    }
  };
  walk(dir);
  return out.sort();
};

// ------------------------------------------------------------------------------------------------
// Migrations
// ------------------------------------------------------------------------------------------------

/** SQL without its comments (-- to the end of the line), so a comment never counts as code. */
export const stripSqlComments = (sql) => sql.replace(/--[^\n]*/g, "");

/** The migrations in number order: { file, num, sql } with comments removed. */
export const migrations = () =>
  filesUnder("supabase/migrations", (f) => /\/\d{4}_[^/]+\.sql$/.test(f)).map((file) => ({
    file,
    num: path.basename(file).slice(0, 4),
    sql: stripSqlComments(read(file)),
  }));

/**
 * Every function in schema public that the migrations leave in place: name -> { first, last, args, trigger }
 * (first: the migration that made it; last: the latest that replaced it; args: the latest argument
 * list, as written; trigger: it returns a
 * trigger, so a trigger calls it, never a person). A function dropped later and not made again is left out.
 */
export const publicFunctions = (list = migrations()) => {
  const fns = new Map();
  for (const m of list) {
    const events = [];
    for (const x of m.sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+public\.([a-z0-9_]+)\s*\(/gi)) {
      // The argument list runs to its matching bracket (types such as numeric(12,2) have their own).
      let depth = 0;
      let end = x.index + x[0].length - 1;
      for (; end < m.sql.length; end++) {
        if (m.sql[end] === "(") depth++;
        else if (m.sql[end] === ")" && --depth === 0) break;
      }
      const args = m.sql.slice(x.index + x[0].length, end);
      const ret = /^\s*returns\s+(setof\s+)?([a-z_.]+)/i.exec(m.sql.slice(end + 1, end + 200));
      events.push({ at: x.index, kind: "create", name: x[1].toLowerCase(), args, trigger: !!ret && ret[2].toLowerCase() === "trigger" });
    }
    for (const x of m.sql.matchAll(/drop\s+function\s+(?:if\s+exists\s+)?public\.([a-z0-9_]+)/gi)) {
      events.push({ at: x.index, kind: "drop", name: x[1].toLowerCase() });
    }
    events.sort((a, b) => a.at - b.at);
    for (const e of events) {
      if (e.kind === "drop") fns.delete(e.name);
      else {
        const was = fns.get(e.name);
        fns.set(e.name, { first: was?.first ?? m.num, last: m.num, args: e.args, trigger: e.trigger });
      }
    }
  }
  return fns;
};

/**
 * The settings log's names (admin_settings_log.setting) and the tables that write them, from the
 * migrations: core.log_setting_change('<name>', ...) triggers, 0101's list of settings tables, and
 * the functions that write the log themselves.
 */
export const loggedSettings = (list = migrations()) => {
  const names = new Map(); // name -> Set of tables (or "function")
  const add = (name, table) => {
    if (!names.has(name)) names.set(name, new Set());
    names.get(name).add(table);
  };
  for (const m of list) {
    for (const x of m.sql.matchAll(/create\s+trigger\s+\w+\s+after[^;]*?\bon\s+public\.([a-z0-9_]+)[^;]*?core\.log_setting_change\(\s*'([a-z0-9_]+)'/gi)) {
      add(x[2], x[1]);
    }
    // 0101: ('table', 'setting', key column, 'operations') rows fed to a loop that makes the triggers.
    if (/core\.log_setting_change\(%L/.test(m.sql)) {
      for (const x of m.sql.matchAll(/\(\s*'([a-z0-9_]+)'\s*,\s*'([a-z0-9_]+)'\s*,\s*(?:null|'[a-z0-9_]+')\s*,\s*'(?:insert|update|delete)[a-z ]*'\s*\)/gi)) {
        add(x[2], x[1]);
      }
    }
    for (const x of m.sql.matchAll(/insert\s+into\s+public\.admin_settings_log\s*\(\s*setting[^)]*\)\s*values\s*\(\s*'([a-z0-9_]+)'/gi)) {
      add(x[1], "function");
    }
  }
  return names;
};

/** Tables in schema public that the migrations leave in place (made, and not dropped later). */
export const publicTables = (list = migrations()) => {
  const tables = new Map(); // name -> first migration
  for (const m of list) {
    const events = [];
    for (const x of m.sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z0-9_]+)/gi)) events.push({ at: x.index, kind: "create", name: x[1] });
    for (const x of m.sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?public\.([a-z0-9_]+)/gi)) events.push({ at: x.index, kind: "drop", name: x[1] });
    for (const x of m.sql.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?public\.([a-z0-9_]+)\s+rename\s+to\s+([a-z0-9_]+)/gi)) events.push({ at: x.index, kind: "rename", name: x[1], to: x[2] });
    events.sort((a, b) => a.at - b.at);
    for (const e of events) {
      if (e.kind === "create") tables.set(e.name, tables.get(e.name) ?? m.num);
      else if (e.kind === "drop") tables.delete(e.name);
      else if (tables.has(e.name)) {
        tables.set(e.to, tables.get(e.name));
        tables.delete(e.name);
      }
    }
  }
  return tables;
};

// ------------------------------------------------------------------------------------------------
// The Console (apps/admin)
// ------------------------------------------------------------------------------------------------

export const ADMIN = "apps/admin/src";

/** Every Console page: { route: "/reports/margin", file } ("/orders/[id]" for a page with a part in the address). */
export const consolePages = () =>
  filesUnder(`${ADMIN}/app`, (f) => f.endsWith("/page.tsx")).map((file) => {
    const route = "/" + path.posix.dirname(file.slice(`${ADMIN}/app/`.length)).replace(/^\.$/, "");
    return { route: route === "/." ? "/" : route.replace(/\/\.$/, ""), file };
  });

/** The Console's source files (pages, components, lib, extension), with their text. */
export const consoleSources = () =>
  filesUnder(ADMIN, (f) => /\.(tsx?|mjs)$/.test(f)).map((file) => ({ file, text: read(file) }));

/** A route as a pattern: "/orders/[id]" matches "/orders/" followed by anything that is not a slash. */
const routePattern = (route) =>
  new RegExp(
    "^" +
      route
        .split("/")
        .map((part) => (/^\[\.\.\..+\]$/.test(part) ? ".+" : /^\[.+\]$/.test(part) ? "[^/]+" : part.replace(/[-.]/g, "\\$&")))
        .join("/") +
      "$",
  );

/**
 * The addresses a source file sends people to: every string or template that starts with "/" and
 * reads like a Console address (href="/x", ["/x", "Label"], router.push(`/x/${id}`), redirect("/x")),
 * or a template that starts with the Console's address (`${CONSOLE_URL}/x`, as the journeys write it).
 * The query and the #part are dropped; a template's ${...} counts as one part of the address.
 */
export const addressesIn = (text) => {
  const out = new Set();
  for (const x of text.matchAll(/(?:["'`]|`\$\{[A-Za-z_.]+\})(\/[a-z0-9\-/[\]${}.()?#=&_:%+ ]*)["'`]/gi)) {
    let a = x[1].replace(/\$\{[^}]*\}/g, "_").split(/[?#]/)[0];
    if (a.length > 1) a = a.replace(/\/+$/, "");
    if (/^\/[a-z0-9\-/_]*$/i.test(a)) out.add(a);
  }
  return out;
};

/** Whether an address reaches a route ("/orders/_" reaches "/orders/[id]"). */
export const reaches = (address, route) => address === route || routePattern(route).test(address);

// ------------------------------------------------------------------------------------------------
// Tests
// ------------------------------------------------------------------------------------------------

/** Every test file CI runs, with its text: SQL tests, node tests, Deno tests, the browser and app journeys. */
export const testFiles = () => {
  const files = [
    ...filesUnder("supabase/tests", (f) => f.endsWith(".sql")),
    ...filesUnder("scripts", (f) => /\.test\.mjs$/.test(f)),
    ...filesUnder("supabase/functions", (f) => /(_test|\.test)\.ts$/.test(f)),
    ...filesUnder("tests", (f) => /\.(spec\.ts|test\.mjs)$/.test(f) || f.endsWith("helpers.ts")),
  ];
  return files.map((file) => ({ file, text: read(file) }));
};

/** Which test files CI's database job runs (the psql -f lines in .github/workflows/ci.yml). */
export const ciSqlTests = () => new Set([...read(".github/workflows/ci.yml").matchAll(/-f\s+(supabase\/tests\/[a-z0-9_\-.]+\.sql)/gi)].map((x) => x[1]));

/**
 * Whether a test names a Console page: a journey or a test that reads the Console goes to its address
 * (`${CONSOLE_URL}/orders`, "/orders/" + id), or a test reads the page's file, or a component or lib
 * file of the Console that the page shows (import … from "@/components/…" or "@/lib/…").
 */
export const pageTester = (tests = testFiles()) => {
  // Paths written as path.join(ROOT, "apps", "admin", …) read as apps/admin/….
  const all = tests.map((t) => t.text).join("\n").replace(/"\s*,\s*"/g, "/");
  const consoleTests = tests.filter((t) => /^tests\/e2e\/console/.test(t.file) || /apps\/admin|"apps",\s*"admin"|CONSOLE_URL/.test(t.text));
  const addresses = [...new Set(consoleTests.flatMap((t) => [...addressesIn(t.text)]))];
  const shownBy = (file) => [...read(file).matchAll(/from\s+"@\/((?:components|lib)\/[a-z0-9\-/]+)"/g)].map((x) => `${ADMIN}/${x[1]}.ts`);
  // rv-customer review: a shared part (lib/csv's CSV writer, a card several pages show) tested on its own says
  // nothing about each page that uses it; only a part no other page imports (the page's own) stands for the page.
  const pagesShowing = new Map();
  for (const p of consolePages()) for (const f of new Set(shownBy(p.file))) pagesShowing.set(f, (pagesShowing.get(f) ?? 0) + 1);
  return (page) => {
    if (all.includes(page.file) || addresses.some((a) => reaches(a, page.route))) return true;
    return shownBy(page.file).some((f) => pagesShowing.get(f) === 1 && all.includes(f));
  };
};

/** Whether a test names a database function (as a word: the SQL tests call it, the node and Deno tests name it). */
export const functionTester = (tests = testFiles()) => {
  const words = new Set(tests.flatMap((t) => t.text.match(/[a-z][a-z0-9_]+/g) ?? []));
  return (name) => words.has(name);
};
