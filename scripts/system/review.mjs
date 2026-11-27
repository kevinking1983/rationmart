// npm run prod -- review-check: is production ready for a reviewer (DLT, Cashfree, Google Play)?
// Run before each application and after big updates. One line per check, ✓ or ✗ with what to fix;
// "–" for a check whose part is not built yet (not available yet), which does not count as a fail.
// It changes nothing: it only opens pages as a visitor would and reads the database as its owner.
//
// What is checked, and how (the lookups are simple on purpose, so a part built later is found
// without changing this file):
//   * rationmart.in: PROD_WEB_URL (or the address production runs on) opened from this computer
//     through the internet: HTTPS with a valid certificate, the real shop (the preview is off and the
//     page is not the test shop's "Opening soon" / noindex answer).
//   * Terms, Privacy, Refunds, Shipping, About and Contact: each page opens, says nothing like "draft"
//     or "to be added", and names Z Rainbow Pride Private Limited with an address (a PIN code), a CIN,
//     a GSTIN and an FSSAI number (14 digits) as the page's text shows them.
//   * Contact: a support phone, a support e-mail and the grievance officer (the word, with an e-mail).
//   * RationMart everywhere: the website's title, the two apps' names (apps/*/app.json), the login
//     SMS (the Supabase config production starts with) and, once it exists, every saved SMS text (a
//     public table named like "sms...message/template/text" with a text column).
//   * The Hyderabad store: a store whose address says Hyderabad with listed products that have a
//     photo, a price and free stock. Before the stores open: the default list visible (active, listed,
//     with photos), the area waitlist (join_area_waitlist) and a demo store (a boolean stores column
//     named like "demo").
//   * No product without a photo that customers can see (active and listed somewhere).
//   * No banned goods: a public table named like "banned" with a word column; listed products whose
//     name holds one as a whole word (a boolean products column named like "allow" marks one allowed).
//   * The Wallet switch Off: a public table named like "wallet...setting" (not wallet_credit_settings)
//     with a boolean column enabled / on / wallet_on / is_on / wallet_enabled.
//   * A production app build: both APKs published (infra/production/apps), named RationMart and
//     RationMart Delivery without " Test" (their resources), the build profiles without test settings,
//     and no test numbers (no accounts with the test sets' 5-series numbers; FIXED_LOGIN_CODES empty).
//   * A reviewer login: a public table named like "reviewer" with a row switched on.
//   * Account deletion: the website's /account/delete page, and the apps' Account screens offering it.
//   * Last night's backup made (in the backups folder, less than 30 hours old) and copied to the
//     owner's PC (backup_runs, 0115).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export const PAGES = [
  ["Terms", "/terms"],
  ["Privacy", "/privacy"],
  ["Refunds", "/refunds"],
  ["Shipping", "/shipping"],
  ["About", "/about"],
  ["Contact", "/contact"],
];
export const COMPANY = "Z Rainbow Pride Private Limited";
const CIN_RE = /\b[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}\b/;
const GSTIN_RE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/;
const FSSAI_RE = /\b\d{14}\b/;
const PIN_RE = /\b[1-9]\d{2}\s?\d{3}\b/;
const PHONE_RE = /(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b|\b1800[\s-]?\d{3}[\s-]?\d{4}\b|\b0\d{2,4}[\s-]?\d{6,8}\b/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const DRAFT_RE = /\bdraft\b|to be added|coming soon|lorem ipsum|\bTBD\b|\[(?:address|cin|gstin|name)\]/i;

/** The words of a page: no tags, scripts or styles, entities read, spaces collapsed. */
export const pageText = (html) =>
  String(html ?? "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();

/** What a legal page is missing (empty when it is ready). */
export const legalGaps = (text) => {
  const gaps = [];
  const draft = DRAFT_RE.exec(text);
  if (draft) gaps.push(`says "${draft[0]}"`);
  if (!text.includes(COMPANY)) gaps.push(`does not name ${COMPANY}`);
  if (!PIN_RE.test(text)) gaps.push("no address (with its PIN code)");
  if (!CIN_RE.test(text)) gaps.push("no CIN");
  if (!GSTIN_RE.test(text)) gaps.push("no GSTIN");
  if (!/FSSAI/i.test(text) || !FSSAI_RE.test(text)) gaps.push("no FSSAI number");
  return gaps;
};

/** What the Contact page is missing for support and the grievance officer. */
export const contactGaps = (text) => {
  const gaps = [];
  const emails = text.match(EMAIL_RE) ?? [];
  if (!PHONE_RE.test(text)) gaps.push("no support phone");
  if (!emails.length) gaps.push("no support e-mail");
  if (!/grievance/i.test(text)) gaps.push("no grievance officer");
  else if (!emails.some((e) => /grievance/i.test(e)) && emails.length < 2) gaps.push("no grievance officer e-mail");
  return gaps;
};

/** The website's <title>. */
export const titleOf = (html) => pageText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html ?? ""))?.[1] ?? "");

/** True when a text carries the brand and not the old name on its own ("RATION", "Ration " without Mart). */
export const branded = (text) => /RationMart/.test(text) && !/\bRATION\b(?!Mart)/.test(text);

// ---------------------------------------------------------------------------
// The APKs: their resources (names) read from the zip without unpacking it
// ---------------------------------------------------------------------------

/** One entry of a zip file (an APK), uncompressed, or null. Enough of the format for an APK's resources. */
export const zipEntry = (buf, wanted) => {
  // The end of central directory record: its signature within the last 64 KB.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && at + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen);
    if (name === wanted) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return zlib.inflateRawSync(data);
      return null;
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  return null;
};

/** The app names an APK's resources hold that start with RationMart or RATION (UTF-8 and UTF-16 strings). */
export const apkNames = (buf) => {
  const res = zipEntry(buf, "resources.arsc");
  if (!res) return null;
  const found = new Set();
  for (const text of [res.toString("utf8"), res.toString("utf16le")])
    for (const m of text.matchAll(/(?:RationMart|RATION)(?: Delivery)?(?: Test)?/g)) found.add(m[0]);
  return [...found];
};

// ---------------------------------------------------------------------------
// The checks
// ---------------------------------------------------------------------------
const OK = (label, detail = null) => ({ label, status: "ok", detail });
const FAIL = (label, detail) => ({ label, status: "fail", detail });
const NA = (label, detail) => ({ label, status: "na", detail });

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const ident = (s) => `"${String(s).replace(/"/g, '""')}"`;

/** A SQL result as rows of columns (psql -At: tab-separated). */
const rowsOf = (out) =>
  String(out ?? "")
    .split(/\r?\n/)
    .filter((l) => l.length)
    .map((l) => l.split("|"));

/**
 * Every check, in order. `ctx`: { web, preview, fetchPage(url) -> { status, headers, text } (throws
 * when the address cannot be opened), sql(query) -> psql -At output or throws, root, work, apps,
 * backups, prefix, settings, now }.
 */
export const reviewChecks = async (ctx) => {
  const out = [];
  const add = (r) => out.push(r);
  const { web } = ctx;
  const sql = (query) => rowsOf(ctx.sql(query));
  let dbOk = true;
  try {
    sql("select 1");
  } catch {
    dbOk = false;
  }
  const db = (label, fn) => {
    if (!dbOk) return add(FAIL(label, "production's database is not running here: start it (npm run prod -- start), then check again"));
    try {
      add(fn());
    } catch (e) {
      add(FAIL(label, `could not be checked (${e instanceof Error ? e.message.split("\n")[0] : e})`));
    }
  };
  const tableCols = (tableLike, cols, { type = null, not = [] } = {}) =>
    sql(`select c.table_name, c.column_name from information_schema.columns c
          where c.table_schema = 'public' and c.table_name ~ ${q(tableLike)}
            ${not.length ? `and c.table_name not in (${not.map(q).join(", ")})` : ""}
            and c.column_name in (${cols.map(q).join(", ")}) ${type ? `and c.data_type = ${q(type)}` : ""}
          order by c.table_name, array_position(array[${cols.map(q).join(", ")}]::text[], c.column_name::text);`);

  // 1. rationmart.in from outside, with valid HTTPS, the real shop.
  let home = null;
  if (!web || !/^https:\/\//.test(web)) add(FAIL("rationmart.in answers with HTTPS", `production's website address is ${web || "not set"}: run npm run prod -- cloudflare-setup (PROD_WEB_URL in production.env)`));
  else {
    try {
      home = await ctx.fetchPage(`${web}/`);
      add(home.status === 200 ? OK("rationmart.in answers from outside with valid HTTPS", web) : FAIL("rationmart.in answers from outside with valid HTTPS", `${web} answered ${home.status}: is production running (npm run prod -- status)?`));
    } catch (e) {
      add(FAIL("rationmart.in answers from outside with valid HTTPS", `${web} could not be opened (${e instanceof Error ? e.message : e}): a certificate problem or the tunnel is down (npm run prod -- status)`));
    }
  }
  if (ctx.preview) add(FAIL("It shows the real shop, not the preview", "the preview is on (the test shop): npm run prod -- preview off"));
  else if (!home) add(FAIL("It shows the real shop, not the preview", "the website did not open (above)"));
  else if (/noindex/i.test(home.headers?.["x-robots-tag"] ?? "") || /Opening soon/i.test(pageText(home.text)))
    add(FAIL("It shows the real shop, not the preview", "the page is the preview's (\"Opening soon\" or not listed by search engines): npm run prod -- preview off, then purge Cloudflare's cache"));
  else add(OK("It shows the real shop, not the preview"));

  // 2. The legal pages, and the Contact page's support details.
  const texts = {};
  for (const [name, p] of PAGES) {
    const label = `${name} page ready`;
    if (!web) {
      add(FAIL(label, "no website address"));
      continue;
    }
    try {
      const r = await ctx.fetchPage(`${web}${p}`);
      if (r.status !== 200) {
        add(FAIL(label, `${web}${p} answered ${r.status}`));
        continue;
      }
      texts[name] = pageText(r.text);
      const gaps = legalGaps(texts[name]);
      add(gaps.length ? FAIL(label, `${p}: ${gaps.join("; ")} (Console > Settings > Company, and the page's text)`) : OK(label));
    } catch (e) {
      add(FAIL(label, `${web}${p} could not be opened (${e instanceof Error ? e.message : e})`));
    }
  }
  if (texts.Contact === undefined) add(FAIL("Support phone, e-mail and grievance officer", "the Contact page did not open (above)"));
  else {
    const gaps = contactGaps(texts.Contact);
    add(gaps.length ? FAIL("Support phone, e-mail and grievance officer", `/contact: ${gaps.join("; ")} (Console > Settings > Company)`) : OK("Support phone, e-mail and grievance officer"));
  }

  // 3. RationMart everywhere.
  const title = home ? titleOf(home.text) : null;
  if (title === null) add(FAIL("RationMart in the website's title", "the website did not open (above)"));
  else add(branded(title) ? OK("RationMart in the website's title", title) : FAIL("RationMart in the website's title", `the title is "${title}"`));
  const appName = (dir) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(ctx.root, "apps", dir, "app.json"), "utf8"))?.expo?.name ?? null;
    } catch {
      return null;
    }
  };
  const customer = appName("mobile");
  const rider = appName("rider");
  add(customer === "RationMart" && rider === "RationMart Delivery" ? OK("RationMart in the apps' names") : FAIL("RationMart in the apps' names", `apps/mobile is "${customer}", apps/rider is "${rider}" (want RationMart and RationMart Delivery): a code update`));
  let smsTemplate = null;
  try {
    smsTemplate = /^template\s*=\s*"(.*)"\s*$/m.exec(fs.readFileSync(path.join(ctx.work, "supabase", "config.toml"), "utf8"))?.[1] ?? null;
  } catch {
    smsTemplate = null;
  }
  db("RationMart in the SMS texts", () => {
    const bad = [];
    if (smsTemplate !== null && !branded(smsTemplate)) bad.push(`the login SMS says "${smsTemplate}"`);
    const saved = tableCols("^sms.*(message|template|text)", ["text", "body", "template", "message", "content"], { type: "text" });
    let checked = smsTemplate !== null;
    if (saved.length) {
      const [t, c] = saved[0];
      checked = true;
      const rows = sql(`select coalesce(${ident(c)}, '') from public.${ident(t)};`).map((r) => r.join("|"));
      for (const text of rows) if (text && !branded(text)) bad.push(`"${text.slice(0, 60)}"`);
    }
    if (!checked) return NA("RationMart in the SMS texts", "production has not started with this version yet (no SMS settings to read)");
    return bad.length ? FAIL("RationMart in the SMS texts", `${bad.join("; ")}: Console > Settings > SMS messages, or a code update`) : OK("RationMart in the SMS texts");
  });

  // 4. The Hyderabad store (or, before stores open, the catalogue, the waitlist and the demo store).
  db("The Hyderabad store has products with photos, prices and stock", () => {
    const [[stores, ready]] = sql(`select count(distinct s.id), count(distinct s.id) filter (where x.n >= 1)
        from public.stores s
        left join lateral (select count(*) as n from public.inventory i join public.products p on p.id = i.product_id
                            where i.store_id = s.id and i.listed and p.is_active and cardinality(p.images) > 0
                              and coalesce(i.price_override, p.price) > 0 and i.quantity - i.reserved > 0) x on true
       where s.address ilike '%hyderabad%' and s.kind = 'dark_store';`);
    if (Number(ready) > 0) {
      const [[n]] = sql(`select count(*) from public.inventory i join public.products p on p.id = i.product_id join public.stores s on s.id = i.store_id
         where s.address ilike '%hyderabad%' and s.kind = 'dark_store' and i.listed and p.is_active and cardinality(p.images) > 0
           and coalesce(i.price_override, p.price) > 0 and i.quantity - i.reserved > 0;`);
      return OK("The Hyderabad store has products with photos, prices and stock", `${n} products ready`);
    }
    return Number(stores) > 0
      ? FAIL("The Hyderabad store has products with photos, prices and stock", "the store has no listed product with a photo, a price and stock: fill it from the default list and receive stock (or, before it opens, see the next lines)")
      : NA("The Hyderabad store has products with photos, prices and stock", "no Hyderabad store yet (before the stores open: the next lines)");
  });
  db("Before the stores open: the catalogue visible", () => {
    const [[n]] = sql(`select count(*) from public.default_list_items d join public.products p on p.id = d.product_id
       where d.section = 'dark_store' and d.slot = 'active' and d.listed and p.is_active and cardinality(p.images) > 0 and p.price > 0;`);
    return Number(n) > 0 ? OK("Before the stores open: the catalogue visible", `${n} products on the default list with photos and prices`) : FAIL("Before the stores open: the catalogue visible", "the active default list has no product with a photo and a price: Console > Inventory > Default lists");
  });
  db("Before the stores open: the waitlist working", () => {
    const [[open]] = sql("select coalesce(bool_or(has_function_privilege('authenticated', p.oid, 'execute')), false) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'join_area_waitlist';");
    return open === "t" ? OK("Before the stores open: the waitlist working") : FAIL("Before the stores open: the waitlist working", "customers cannot join the area waitlist (join_area_waitlist): a code update");
  });
  db("Before the stores open: the demo store for the reviewer login", () => {
    const cols = sql("select column_name from information_schema.columns where table_schema = 'public' and table_name = 'stores' and data_type = 'boolean' and column_name ~ 'demo' order by column_name;");
    if (!cols.length) return NA("Before the stores open: the demo store for the reviewer login", "not available yet (the demo store comes with a later update)");
    const [[n]] = sql(`select count(*) from public.stores where ${cols.map(([c]) => ident(c)).join(" or ")};`);
    return Number(n) > 0 ? OK("Before the stores open: the demo store for the reviewer login") : FAIL("Before the stores open: the demo store for the reviewer login", "no store is marked as the demo store: Console > Stores");
  });

  // 5. No product without a photo that customers can see.
  db("No product without a photo visible", () => {
    const rows = sql(`select p.name from public.products p
       where p.is_active and cardinality(coalesce(p.images, '{}')) = 0
         and (exists (select 1 from public.inventory i where i.product_id = p.id and i.listed)
              or exists (select 1 from public.default_list_items d where d.product_id = p.id and d.slot = 'active' and d.listed))
       order by p.name;`);
    return rows.length ? FAIL("No product without a photo visible", `${rows.length} visible without a photo (${rows.slice(0, 3).map((r) => r[0]).join(", ")}${rows.length > 3 ? ", …" : ""}): add photos or unlist them`) : OK("No product without a photo visible");
  });

  // 6. No banned goods.
  db("No banned goods listed", () => {
    const lists = tableCols("banned", ["word", "words", "term", "phrase"], { type: "text" });
    if (!lists.length) return NA("No banned goods listed", "not available yet (the banned-words list comes with a later update)");
    const [t, c] = lists[0];
    const allow = sql("select column_name from information_schema.columns where table_schema = 'public' and table_name = 'products' and data_type = 'boolean' and column_name ~ 'allow' order by column_name limit 1;")[0]?.[0];
    const rows = sql(`select distinct p.name from public.products p join public.${ident(t)} b
        on b.${ident(c)} is not null and length(trim(b.${ident(c)})) > 0
       and p.name ~* ('\\m' || regexp_replace(trim(b.${ident(c)}), '([.^$*+?()\\[\\]{}|\\\\-])', '\\\\\\1', 'g') || '\\M')
     where p.is_active ${allow ? `and not coalesce(p.${ident(allow)}, false)` : ""}
       and (exists (select 1 from public.inventory i where i.product_id = p.id and i.listed)
            or exists (select 1 from public.default_list_items d where d.product_id = p.id and d.slot = 'active' and d.listed))
     order by 1;`);
    return rows.length ? FAIL("No banned goods listed", `${rows.length} listed products match a banned word (${rows.slice(0, 3).map((r) => r[0]).join(", ")}${rows.length > 3 ? ", …" : ""}): unlist them, or mark one allowed`) : OK("No banned goods listed");
  });

  // 7. The Wallet switch Off.
  db("The Wallet switch is Off", () => {
    const cols = tableCols("wallet.*setting", ["enabled", "on", "wallet_on", "is_on", "wallet_enabled"], { type: "boolean", not: ["wallet_credit_settings"] });
    if (!cols.length) return NA("The Wallet switch is Off", "not available yet (the Wallet switch comes with a later update)");
    const [t, c] = cols[0];
    const [[on]] = sql(`select coalesce(bool_or(${ident(c)}), false) from public.${ident(t)};`);
    return on === "t" ? FAIL("The Wallet switch is Off", "the wallet is On: Console > Settings > Wallet, Off (until Cashfree approves it)") : OK("The Wallet switch is Off");
  });

  // 8. A production app build, no test numbers.
  const apkProblems = [];
  for (const [file, want] of [["ration.apk", "RationMart"], ["ration-delivery.apk", "RationMart Delivery"]]) {
    const p = path.join(ctx.apps, file);
    if (!fs.existsSync(p)) {
      apkProblems.push(`${file} not published (npm run prod -- publish-app ${file === "ration.apk" ? "customer" : "delivery"} <link>)`);
      continue;
    }
    let names = null;
    try {
      names = apkNames(fs.readFileSync(p));
    } catch {
      names = null;
    }
    if (names === null) apkProblems.push(`${file} could not be read`);
    else if (names.some((n) => / Test$/.test(n))) apkProblems.push(`${file} is a test build ("${names.find((n) => / Test$/.test(n))}")`);
    else if (!names.includes(want)) apkProblems.push(`${file} is not named ${want}${names.length ? ` ("${names[0]}")` : ""}`);
  }
  try {
    const eas = JSON.parse(fs.readFileSync(path.join(ctx.root, "apps", "mobile", "eas.json"), "utf8"));
    for (const prof of ["production", "production-apk"]) {
      const env = eas?.build?.[prof]?.env ?? {};
      if (env.EXPO_PUBLIC_TEST_NUMBERS === "on" || env.APP_NAME_SUFFIX) apkProblems.push(`the ${prof} build profile has test settings`);
    }
  } catch {
    // no eas.json: nothing to say
  }
  add(apkProblems.length ? FAIL("A production app build", apkProblems.join("; ")) : OK("A production app build"));
  db("No test numbers", () => {
    const fixed = String(ctx.settings.FIXED_LOGIN_CODES ?? "").split(",").filter((s) => s.trim()).length;
    const [[n]] = sql("select count(*) from public.profiles where phone ~ '^915[0-9]{9}$';");
    const bad = [];
    if (Number(n) > 0) bad.push(`${n} accounts with the test sets' 5-series numbers`);
    if (fixed) bad.push(`FIXED_LOGIN_CODES in production.env still has ${fixed} number(s) (remove them once SMS works; reviewers use the reviewer login)`);
    return bad.length ? FAIL("No test numbers", bad.join("; ")) : OK("No test numbers");
  });
  db("A reviewer login that works", () => {
    const cols = tableCols("reviewer", ["enabled", "on", "active", "is_on"], { type: "boolean" });
    if (!cols.length) return NA("A reviewer login that works", "not available yet (the reviewer logins come with a later update)");
    const [t, c] = cols[0];
    const [[n]] = sql(`select count(*) from public.${ident(t)} where ${ident(c)};`);
    return Number(n) > 0 ? OK("A reviewer login that works", `${n} switched on: log in once with each in both apps before sending`) : FAIL("A reviewer login that works", "no reviewer login is switched on: Console > Settings");
  });

  // 9. Account deletion: the web page and in the apps.
  const deletion = [];
  if (web) {
    try {
      const r = await ctx.fetchPage(`${web}/account/delete`);
      if (r.status !== 200) deletion.push(`${web}/account/delete answered ${r.status}`);
    } catch (e) {
      deletion.push(`${web}/account/delete could not be opened (${e instanceof Error ? e.message : e})`);
    }
  } else deletion.push("no website address");
  for (const app of ["mobile", "rider"]) if (!sourceHas(path.join(ctx.root, "apps", app, "src"), /delete (my |your )?account/i)) deletion.push(`the ${app === "mobile" ? "customer" : "delivery"} app has no "Delete my account"`);
  add(deletion.length ? FAIL("Account deletion (web page and in the apps)", `${deletion.join("; ")}: a code update`) : OK("Account deletion (web page and in the apps)"));

  // 10. Last night's backup, made and copied to the owner's PC.
  const newest = newestBackup(ctx.backups, ctx.prefix);
  const age = newest ? (ctx.now - newest.at) / 3_600_000 : null;
  add(newest && age < 30 ? OK("Last night's backup made", newest.name) : FAIL("Last night's backup made", newest ? `the newest is ${newest.name}, ${Math.round(age)} hours old: is the nightly backup on (systemctl status ration-backup.timer)?` : "no backup yet: npm run prod -- backup"));
  db("... and copied to the owner's PC", () => {
    const [[ready]] = sql("select to_regclass('public.backup_runs') is not null;");
    if (ready !== "t") return NA("... and copied to the owner's PC", "not available yet (comes with this update's first start)");
    if (!newest) return FAIL("... and copied to the owner's PC", "no backup yet");
    const row = sql(`select copied_at is not null, coalesce(copied_to, '') from public.backup_runs where name = ${q(newest.name)};`)[0];
    if (row?.[0] === "t") return OK("... and copied to the owner's PC", row[1] ? `to ${row[1]}` : null);
    const [[last]] = sql("select coalesce(to_char(max(copied_at) at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), '') from public.backup_runs;");
    return FAIL("... and copied to the owner's PC", `${newest.name} is not on the PC yet${last ? ` (the last copy was ${last} India time)` : " (no copy ever)"}: turn the PC on with Tailscale, or run its task "RationMart backup copy" now`);
  });
  return out;
};

/** True when any .ts/.tsx file under `dir` matches. */
const sourceHas = (dir, re) => {
  if (!fs.existsSync(dir)) return false;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() ? sourceHas(p, re) : /\.(tsx?|jsx?)$/.test(e.name) && re.test(fs.readFileSync(p, "utf8"))) return true;
  }
  return false;
};

/** The newest timed backup in a folder: { name, at }. */
export const newestBackup = (dir, prefix) => {
  if (!fs.existsSync(dir)) return null;
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d{4}-\\d{2}-\\d{2})T(\\d{2})-(\\d{2})-(\\d{2})\\.dump$`);
  const names = fs.readdirSync(dir).filter((f) => re.test(f)).sort();
  const last = names.at(-1);
  if (!last) return null;
  const m = re.exec(last);
  return { name: last.replace(/\.dump$/, ""), at: new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) };
};

/** The lines as printed, and whether every check passed (a "not available yet" does not fail). */
export const reviewReport = (results, { green = (s) => s, red = (s) => s } = {}) => {
  const lines = results.map((r) => {
    const mark = r.status === "ok" ? green("✓") : r.status === "fail" ? red("✗") : "–";
    const detail = r.detail ? `  ${r.status === "fail" ? "Fix: " : ""}${r.detail}` : "";
    return `  ${mark} ${r.label}${detail}`;
  });
  const failed = results.filter((r) => r.status === "fail").length;
  const na = results.filter((r) => r.status === "na").length;
  return {
    text: `${lines.join("\n")}\n\n${failed ? `${failed} to fix before applying.` : "Ready for review."}${na ? ` ${na} not available yet (built later).` : ""} Nothing was changed.`,
    ok: failed === 0,
  };
};

/** npm run prod -- review-check: every line printed; exits with 1 when something is to fix. */
export const reviewCommand = async (sys, { psqlFn, readPreview, green, red, fail, now = new Date() }) => {
  const { profile, settings } = sys;
  const web = String(settings.PROD_WEB_URL || sys.urls().web || "").replace(/\/+$/, "");
  const fetchPage = async (url) => {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20_000), headers: { "user-agent": "RationMart review check" } });
    return { status: res.status, headers: Object.fromEntries([...res.headers].map(([k, v]) => [k.toLowerCase(), v])), text: await res.text() };
  };
  console.log(`Ready for review? ${profile.title}, ${web || "no website address"} (nothing is changed)\n`);
  const results = await reviewChecks({
    web,
    preview: readPreview(profile.dirs.work).on,
    fetchPage,
    sql: (query) => psqlFn(profile, query, { rows: true, secret: true }),
    root: profile.root,
    work: profile.dirs.work,
    apps: profile.dirs.apps,
    backups: profile.dirs.backups,
    prefix: profile.backupPrefix,
    settings,
    now,
  });
  const report = reviewReport(results, { green, red });
  console.log(report.text);
  if (!report.ok) fail("Not ready for review yet: fix the lines marked ✗, then run npm run prod -- review-check again.");
};
