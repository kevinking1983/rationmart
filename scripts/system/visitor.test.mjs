// status: what a visitor sees (a category page with its products, a product photo through the
// website's image optimiser), with a red ✗ and the reason when either fails.
// node --test scripts/system/visitor.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { fakeProfile, write } from "./fixtures.mjs";
import { features } from "./profile.mjs";
import { statusCmd } from "./runner.mjs";
import { funnelUrls } from "./tunnel.mjs";
import { answerReason, parseSample, productColumns, productColumnsFrom, sampleSql, visitorChecks, visitorStatus } from "./visitor.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const base = { web: "https://ration-pc.tail1234.ts.net", api: "https://ration-pc.tail1234.ts.net:10000" };
const STORE = "11111111-1111-1111-1111-111111111111";
const CAT = "22222222-2222-2222-2222-222222222222";
const SUB = "33333333-3333-3333-3333-333333333333";
const PHOTO = `${base.api}/storage/v1/object/public/product-images/rice.jpg`;
const sample = { store: STORE, category: CAT, slug: "staples", name: "Staples", photo: PHOTO };

/**
 * A fake website and API: every request is recorded; `over` replaces the answer for a request whose
 * address contains its key ({ status, body, type }).
 */
const fakeWeb = (over = {}) => {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : null });
    const hit = Object.entries(over).find(([k]) => url.includes(k));
    if (hit) {
      if (hit[1] === "unreachable") throw new TypeError("fetch failed");
      return new Response(hit[1].body ?? "", { status: hit[1].status ?? 200, headers: { "content-type": hit[1].type ?? "application/json" } });
    }
    if (url.includes("/category/")) return new Response("<html>", { status: 200, headers: { "content-type": "text/html" } });
    if (url.includes("rpc/store_categories")) return Response.json([{ id: CAT, parent_id: null }, { id: SUB, parent_id: CAT }, { id: "other", parent_id: null }]);
    if (url.includes("rpc/browse_products")) return Response.json({ ids: ["p1", "p2"], total: 57, brands: [], has_veg: true });
    if (url.includes("/rest/v1/products?")) return Response.json([{ id: "p1" }, { id: "p2" }]);
    if (url.includes("/_next/image")) return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/webp" } });
    return new Response("not found", { status: 404 });
  };
  return { calls, fetchFn };
};

/** Runs fn with console.log captured; returns [result, printed text]. */
const printed = async (fn) => {
  const lines = [];
  const log = console.log;
  console.log = (...a) => lines.push(a.join(" "));
  try {
    return [await fn(), lines.join("\n")];
  } finally {
    console.log = log;
  }
};

const COLUMNS = productColumnsFrom(fs.readFileSync(path.join(ROOT, "packages", "api", "src", "catalog.ts"), "utf8"));

test("the check asks for exactly the columns the website asks for (PRODUCT_COLUMNS in the system's own code)", () => {
  assert.ok(COLUMNS, "PRODUCT_COLUMNS found in packages/api/src/catalog.ts");
  assert.match(COLUMNS, /store_stock!inner\(store_id, price_override, listed, available\)/);
  assert.match(COLUMNS, /product_groups!products_group_id_fkey/);
  assert.ok(!COLUMNS.includes("${"), "GROUP_COLUMNS filled in");
  assert.equal(productColumns(ROOT), COLUMNS);
  // A code copy without the file: the built-in copy.
  assert.match(productColumns(path.join(ROOT, "no-such-folder")), /store_stock!inner/);
});

test("a visitor's category page and product photo: the same requests as the website, ✓ for both", async () => {
  const { calls, fetchFn } = fakeWeb();
  const [result, out] = await printed(() => visitorChecks({ base, anonKey: "anon-key", sample, columns: COLUMNS, fetchFn }));
  assert.deepEqual(result, { category: true, photo: true });
  assert.match(out, /✓.* Category page \(Staples\)  \(57 product\(s\) listed\)/);
  assert.match(out, /✓.* Product photo \(image optimiser\)/);
  assert.equal(calls[0].url, `${base.web}/category/staples`);
  const browse = calls.find((c) => c.url.endsWith("/rest/v1/rpc/browse_products"));
  assert.deepEqual(browse.body, { p_store_id: STORE, p_category_ids: [CAT, SUB], p_sort: "shelf", p_veg: null, p_brand: null, p_offset: 0, p_limit: 40 }, "the category and everything under it, first page");
  assert.equal(browse.headers.apikey, "anon-key");
  assert.equal(browse.headers.Authorization, "Bearer anon-key");
  const products = new URL(calls.find((c) => c.url.includes("/rest/v1/products?")).url);
  assert.equal(products.origin, new URL(base.api).origin);
  assert.equal(products.searchParams.get("select"), COLUMNS);
  assert.equal(products.searchParams.get("id"), "in.(p1,p2)");
  assert.equal(products.searchParams.get("store_stock.store_id"), `eq.${STORE}`);
  assert.equal(products.searchParams.get("store_stock.listed"), "eq.true");
  const image = new URL(calls.find((c) => c.url.includes("/_next/image")).url);
  assert.equal(image.origin, base.web);
  assert.equal(image.searchParams.get("url"), PHOTO, "the system's own storage address, through the website's image optimiser");
  assert.equal(image.searchParams.get("w"), "256");
  assert.equal(image.searchParams.get("q"), "75");
});

test("25 Nov 2026's two website problems each show a red ✗ with the reason", async () => {
  // Every category page refused (PGRST108) and every stored photo refused by the private-address rule.
  const { fetchFn } = fakeWeb({
    "/rest/v1/products?": { status: 400, body: JSON.stringify({ code: "PGRST108", message: "'inventory' is not an embedded resource in this request" }) },
    "/_next/image": { status: 400, body: '"url" parameter is not allowed', type: "text/plain" },
  });
  const [result, out] = await printed(() => visitorChecks({ base, anonKey: "anon-key", sample, columns: COLUMNS, fetchFn }));
  assert.deepEqual(result, { category: false, photo: false });
  assert.match(out, /✗.* Category page \(Staples\)  \(the products were refused: 400 PGRST108: 'inventory' is not an embedded resource/);
  assert.match(out, /✗.* Product photo \(image optimiser\)  \(the image optimiser answered 400 "url" parameter is not allowed; https:\/\/ration-pc/);
});

test("other failures: the page, the list, an empty list, a page that is not a picture, no answer", async () => {
  const run = async (over, s = sample) => (await printed(() => visitorChecks({ base, anonKey: "anon-key", sample: s, columns: COLUMNS, fetchFn: fakeWeb(over).fetchFn })))[1];
  assert.match(await run({ "/category/": { status: 500, body: "Internal Server Error", type: "text/html" } }), /✗.* Category page.*the page answered 500 Internal Server Error/);
  assert.match(await run({ "rpc/browse_products": { status: 404, body: JSON.stringify({ code: "PGRST202", message: "Could not find the function" }) } }), /the list of products was refused: 404 PGRST202/);
  assert.match(await run({ "rpc/browse_products": { body: JSON.stringify({ ids: [], total: 0 }) } }), /✗.* Category page.*the page would list no products/);
  assert.match(await run({ "rpc/store_categories": { body: JSON.stringify([{ id: "other", parent_id: null }]) } }), /not in the store's category list/);
  assert.match(await run({ "/rest/v1/products?": { body: "[]" } }), /the products came back empty/);
  assert.match(await run({ "/_next/image": { status: 200, body: "<html>", type: "text/html" } }), /✗.* Product photo.*sent text\/html instead of a picture/);
  assert.match(await run({ "/category/": "unreachable", "/_next/image": "unreachable" }), /✗.* Category page.*unreachable[\s\S]*✗.* Product photo.*unreachable/);
  // Nothing to open yet (a new production before its first push): a plain "-", not a failure.
  const empty = await run({}, { store: null, category: null, slug: null, name: null, photo: null });
  assert.match(empty, /- Category page  \(nothing to open yet: no store lists a product\)/);
  assert.match(empty, /- Product photo  \(nothing to open yet: no photo in the system's own storage\)/);
  // Without the system's app key nothing can be asked.
  const noKey = (await printed(() => visitorChecks({ base, anonKey: null, sample, columns: COLUMNS, fetchFn: fakeWeb().fetchFn })))[1];
  assert.match(noKey, /✗.* Category page.*app key is missing/);
});

test("what to open comes from the database; the system's own storage first; a database that does not answer is a ✗", async () => {
  const sql = sampleSql(base.api);
  assert.match(sql, /i\.listed/);
  assert.ok(sql.includes(`'${base.api}/%'`), "photos in the system's own storage, at its address now, come first");
  assert.deepEqual(parseSample(`${STORE}\t${CAT}\tstaples\tStaples\t${PHOTO}\n`), sample);
  assert.deepEqual(parseSample("\t\t\t\t"), { store: null, category: null, slug: null, name: null, photo: null });
  assert.deepEqual(parseSample(""), { store: null, category: null, slug: null, name: null, photo: null });
  assert.equal(answerReason(400, '{"code":"PGRST108","message":"x"}'), "400 PGRST108: x");
  assert.equal(answerReason(502, ""), "502");

  const p = fakeProfile();
  write(p.files.secrets, JSON.stringify({ anonKey: "key-from-secrets" }));
  const sys = { profile: p, settings: {}, features: features({}), urls: () => funnelUrls("ration-pc.tail1234.ts.net") };
  const { calls, fetchFn } = fakeWeb();
  const asked = [];
  const psqlFn = (profile, q) => (asked.push(q), `${STORE}\t${CAT}\tstaples\tStaples\t${PHOTO}`);
  const [result] = await printed(() => visitorStatus(sys, base, { psqlFn, fetchFn }));
  assert.deepEqual(result, { category: true, photo: true });
  assert.equal(asked.length, 1);
  assert.equal(calls.find((c) => c.url.includes("rpc/")).headers.apikey, "key-from-secrets");
  const [down, out] = await printed(() => visitorStatus(sys, base, { psqlFn: () => { throw new Error("SQL failed"); }, fetchFn }));
  assert.deepEqual(down, { category: false, photo: false });
  assert.match(out, /✗.* Category page and product photo  \(the database did not answer/);
});

test("status opens them through the public address, or on this computer while there is none", async () => {
  const p = fakeProfile();
  const seen = [];
  const visitor = async (sys, b) => seen.push(b);
  const quietFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("", { status: 200 });
  try {
    const urls = funnelUrls("ration-pc.tail1234.ts.net");
    const tunnel = { label: "Tailscale Funnel", problem: () => null };
    await printed(() => statusCmd({ profile: p, settings: {}, features: features({}), tunnel, urls: () => urls }, { visitor }));
    const local = { web: "http://localhost:3700", api: "http://localhost:57321", console: "http://localhost:3800" };
    const [, out] = await printed(() => statusCmd({ profile: p, settings: {}, features: features({}), tunnel: { label: "no tunnel", problem: () => "No tunnel." }, urls: () => local }, { visitor }));
    assert.match(out, /What a visitor sees \(on this computer\)/);
  } finally {
    globalThis.fetch = quietFetch;
  }
  assert.deepEqual(seen, [
    { web: "https://ration-pc.tail1234.ts.net", api: "https://ration-pc.tail1234.ts.net:10000" },
    { web: "http://127.0.0.1:3700", api: "http://127.0.0.1:57321" },
  ]);
});
