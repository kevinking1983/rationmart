// node --test scripts/system/  The review check (review.mjs): the page and APK readers, and every
// line with the website, the database and the files faked.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import zlib from "node:zlib";

import { tmpDir, write } from "./fixtures.mjs";
import { apkNames, branded, contactGaps, legalGaps, newestBackup, pageText, reviewChecks, reviewReport, titleOf, zipEntry } from "./review.mjs";

const COMPANY_LINE =
  "RationMart, a brand of Z Rainbow Pride Private Limited. Registered office: 1-2-3, Banjara Hills, Hyderabad 500034, Telangana. " +
  "CIN U47110TS2025PTC123456 · GSTIN 36ABCDE1234F1Z5 · FSSAI 13625999000123";
const CONTACT = `${COMPANY_LINE}. Support: +91 98765 43210, support@rationmart.in. Grievance officer: A. Person, grievance@rationmart.in`;

/** A zip file with the given entries ({ name: Buffer }), the first stored, the rest deflated (as APKs are). */
const zip = (entries) => {
  const locals = [];
  const centrals = [];
  let offset = 0;
  Object.entries(entries).forEach(([name, data], i) => {
    const method = i === 0 ? 0 : 8;
    const body = method === 0 ? data : zlib.deflateRawSync(data);
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, body);
    centrals.push(central, n);
    offset += 30 + n.length + body.length;
  });
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
};
const apk = (label) => zip({ "AndroidManifest.xml": Buffer.from("manifest"), "resources.arsc": Buffer.concat([Buffer.from("\0\0"), Buffer.from(label, "utf16le"), Buffer.from("\0\0")]) });

test("pages read as text: legal pages and the Contact page say what they miss", () => {
  assert.equal(pageText("<html><head><style>x{}</style><script>var a='draft'</script></head><body><p>Hi&nbsp;&amp; bye</p></body></html>"), "Hi & bye");
  assert.deepEqual(legalGaps(COMPANY_LINE), []);
  assert.deepEqual(legalGaps(`Draft. ${COMPANY_LINE}`), ['says "Draft"']);
  assert.deepEqual(legalGaps("RationMart terms. Address to be added."), ['says "to be added"', "does not name Z Rainbow Pride Private Limited", "no address (with its PIN code)", "no CIN", "no GSTIN", "no FSSAI number"]);
  assert.deepEqual(legalGaps(COMPANY_LINE.replace("FSSAI 13625999000123", "FSSAI: applied for")), ["no FSSAI number"]);
  assert.deepEqual(contactGaps(CONTACT), []);
  assert.deepEqual(contactGaps(COMPANY_LINE), ["no support phone", "no support e-mail", "no grievance officer"]);
  assert.deepEqual(contactGaps("Call 98765 43210, support@rationmart.in. Grievance officer: A. Person"), ["no grievance officer e-mail"]);
  assert.equal(titleOf("<head><title>RationMart · Groceries in 10 minutes</title></head>"), "RationMart · Groceries in 10 minutes");
  assert.equal(branded("Your RationMart OTP is {#var#}"), true);
  assert.equal(branded("Your RATION OTP is 123456"), false);
  assert.equal(branded("RATION Delivery"), false);
});

test("an APK's resources give the app's name, stored or deflated", () => {
  const a = apk("RationMart Delivery");
  assert.equal(zipEntry(a, "AndroidManifest.xml").toString(), "manifest");
  assert.ok(zipEntry(a, "resources.arsc").length > 10);
  assert.equal(zipEntry(a, "missing"), null);
  assert.deepEqual(apkNames(a), ["RationMart Delivery"]);
  assert.deepEqual(apkNames(apk("RationMart Test")), ["RationMart Test"]);
  assert.equal(apkNames(Buffer.from("not a zip at all, just text")), null);
});

/** Everything ready: the website, the database and the files. */
const ready = (over = {}) => {
  const root = tmpDir();
  write(path.join(root, "apps", "mobile", "app.json"), JSON.stringify({ expo: { name: "RationMart" } }));
  write(path.join(root, "apps", "rider", "app.json"), JSON.stringify({ expo: { name: "RationMart Delivery" } }));
  write(path.join(root, "apps", "mobile", "eas.json"), JSON.stringify({ build: { production: {}, "production-apk": {} } }));
  write(path.join(root, "apps", "mobile", "src", "app", "account", "delete.tsx"), "<Button>Delete my account</Button>");
  write(path.join(root, "apps", "rider", "src", "app", "account.tsx"), "<Button>Delete my account</Button>");
  const work = path.join(root, ".workdir");
  write(path.join(work, "supabase", "config.toml"), '[auth.sms]\ntemplate = "Your RationMart OTP is {{ .Code }}. Do not share it."\n');
  const apps = path.join(root, "apps-published");
  fs.mkdirSync(apps);
  fs.writeFileSync(path.join(apps, "ration.apk"), apk("RationMart"));
  fs.writeFileSync(path.join(apps, "ration-delivery.apk"), apk("RationMart Delivery"));
  const backups = path.join(root, "backups");
  write(path.join(backups, "ration-prod-2026-11-25T22-00-00.dump"), "db");
  const pages = {
    "/": { status: 200, headers: {}, text: "<title>RationMart</title><h1>Fresh groceries</h1>" },
    ...Object.fromEntries(["/terms", "/privacy", "/refunds", "/shipping", "/about"].map((p) => [p, { status: 200, headers: {}, text: `<p>${COMPANY_LINE}</p>` }])),
    "/contact": { status: 200, headers: {}, text: `<p>${CONTACT}</p>` },
    "/account/delete": { status: 200, headers: {}, text: "Delete my account" },
    ...over.pages,
  };
  const answers = [
    [/^select 1$/, "1"],
    [/information_schema.*\^sms/s, ""],
    [/from public.stores s\s+left join lateral/s, "1|1"],
    [/count\(\*\) from public.inventory i join public.products p on p.id = i.product_id join public.stores s/s, "120"],
    [/default_list_items d join public.products p/s, "300"],
    [/join_area_waitlist/, "t"],
    [/table_name = 'stores' and data_type = 'boolean' and column_name ~ 'demo'/, "is_demo"],
    [/from public.stores where "is_demo"/, "1"],
    [/cardinality\(coalesce\(p.images/, ""],
    [/table_name ~ 'banned'/, "banned_words|word"],
    [/column_name ~ 'allow'/, ""],
    [/join public."banned_words" b/, ""],
    [/table_name ~ 'wallet.\*setting'/, "wallet_settings|is_on"],
    [/bool_or\("is_on"\)/, "f"],
    [/phone ~ '\^915/, "0"],
    [/table_name ~ 'reviewer'/, "reviewer_logins|enabled"],
    [/from public."reviewer_logins"/, "2"],
    [/to_regclass\('public.backup_runs'\)/, "t"],
    [/from public.backup_runs where name = /, "t|OWNER-PC"],
    ...(over.sql ?? []),
  ];
  const asked = [];
  const sql = (query) => {
    asked.push(query);
    const hit = [...answers].reverse().find(([re]) => re.test(query));
    if (!hit) throw new Error(`unexpected SQL: ${query.slice(0, 120)}`);
    if (hit[1] instanceof Error) throw hit[1];
    return hit[1] ? `${hit[1]}\n` : "";
  };
  return {
    ctx: {
      web: "https://rationmart.in",
      preview: false,
      fetchPage: async (url) => {
        const p = url.replace("https://rationmart.in", "") || "/";
        if (!pages[p]) throw new Error("fetch failed");
        return pages[p];
      },
      sql,
      root,
      work,
      apps,
      backups,
      prefix: "ration-prod",
      settings: {},
      now: new Date("2026-11-26T08:00:00Z"),
      ...over.ctx,
    },
    asked,
  };
};

test("everything ready: every line ticked, and nothing but reading was asked of the database", async () => {
  const { ctx, asked } = ready();
  const results = await reviewChecks(ctx);
  const failed = results.filter((r) => r.status !== "ok");
  assert.deepEqual(failed, []);
  assert.equal(results.length, 25);
  const report = reviewReport(results);
  assert.equal(report.ok, true);
  assert.match(report.text, /Ready for review\. Nothing was changed\./);
  // Changing nothing: only reads.
  for (const q of asked) assert.doesNotMatch(q, /\b(insert|update|delete|drop|alter|create|truncate|grant)\b/i, q);
});

test("each problem is a ✗ with what to fix; parts not built yet are 'not available yet', not a fail", async () => {
  const { ctx } = ready({
    ctx: { preview: true, settings: { FIXED_LOGIN_CODES: "919876543210:111111" } },
    pages: {
      "/privacy": { status: 200, headers: {}, text: "<p>Draft privacy policy</p>" },
      "/shipping": { status: 404, headers: {}, text: "" },
      "/contact": { status: 200, headers: {}, text: `<p>${COMPANY_LINE}</p>` },
      "/": { status: 200, headers: { "x-robots-tag": "noindex, nofollow" }, text: "<title>RATION</title>Opening soon" },
      "/account/delete": { status: 404, headers: {}, text: "" },
    },
    sql: [
      [/bool_or\("is_on"\)/, "t"],
      [/table_name ~ 'banned'/, ""],
      [/table_name ~ 'reviewer'/, ""],
      [/table_name = 'stores' and data_type = 'boolean' and column_name ~ 'demo'/, ""],
      [/cardinality\(coalesce\(p.images/, "Toor Dal\nMoong Dal"],
      [/phone ~ '\^915/, "3"],
      [/from public.backup_runs where name = /, "f|"],
      [/max\(copied_at\)/, "22 Nov 03:40"],
    ],
  });
  fs.writeFileSync(path.join(ctx.apps, "ration-delivery.apk"), apk("RationMart Delivery Test"));
  fs.rmSync(path.join(ctx.apps, "ration.apk"));
  const results = await reviewChecks(ctx);
  const by = Object.fromEntries(results.map((r) => [r.label, r]));
  assert.equal(by["It shows the real shop, not the preview"].status, "fail");
  assert.match(by["It shows the real shop, not the preview"].detail, /preview off/);
  assert.match(by["Privacy page ready"].detail, /says "Draft"/);
  assert.match(by["Shipping page ready"].detail, /answered 404/);
  assert.match(by["Support phone, e-mail and grievance officer"].detail, /no support phone; no support e-mail; no grievance officer/);
  assert.match(by["RationMart in the website's title"].detail, /"RATION"/);
  assert.match(by["The Wallet switch is Off"].detail, /Console > Settings > Wallet/);
  assert.equal(by["No banned goods listed"].status, "na");
  assert.equal(by["A reviewer login that works"].status, "na");
  assert.equal(by["Before the stores open: the demo store for the reviewer login"].status, "na");
  assert.match(by["No product without a photo visible"].detail, /2 visible without a photo \(Toor Dal, Moong Dal\)/);
  assert.match(by["A production app build"].detail, /ration.apk not published.*ration-delivery.apk is a test build/);
  assert.match(by["No test numbers"].detail, /3 accounts.*FIXED_LOGIN_CODES/);
  assert.match(by["Account deletion (web page and in the apps)"].detail, /answered 404/);
  assert.match(by["... and copied to the owner's PC"].detail, /not on the PC yet \(the last copy was 22 Nov 03:40 India time\)/);
  const report = reviewReport(results);
  assert.equal(report.ok, false);
  assert.match(report.text, /3 not available yet/);
});

test("production not running: the website lines still run, the database lines say to start it", async () => {
  const { ctx } = ready({ sql: [[/^select 1$/, new Error("not running")]] });
  const results = await reviewChecks(ctx);
  const by = Object.fromEntries(results.map((r) => [r.label, r]));
  assert.equal(by["Terms page ready"].status, "ok");
  assert.match(by["The Wallet switch is Off"].detail, /not running here: start it/);
  // A backup older than 30 hours is not last night's.
  const old = ready({ ctx: { now: new Date("2026-11-28T08:00:00Z") } });
  const r = await reviewChecks(old.ctx);
  assert.match(r.find((x) => x.label === "Last night's backup made").detail, /hours old/);
  assert.equal(newestBackup(old.ctx.backups, "ration-prod").name, "ration-prod-2026-11-25T22-00-00");
  assert.equal(newestBackup(path.join(old.ctx.root, "none"), "ration-prod"), null);
});

test("the Wallet switch lookup finds the real switch: wallet_settings.is_on (0114), not wallet_credit_settings", () => {
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..", "supabase", "migrations");
  const sql = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
  const m = /create table public\.(wallet\w*setting\w*) \(([\s\S]*?)\n\);/.exec(sql.replace(/create table public\.wallet_credit_settings/g, "create table public.x_credit"));
  assert.ok(m, "a wallet settings table");
  assert.equal(m[1], "wallet_settings");
  assert.ok(new RegExp("wallet.*setting").test(m[1]));
  assert.match(m[2], /\bis_on boolean not null default false\b/, "Off when a database is new");
});
