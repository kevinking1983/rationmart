// What a visitor sees, for status: a category page with its products, and a product photo through
// the website's image optimiser, opened the way the website opens them. Both of 25 Nov 2026's
// website problems passed every other check: every category page said "Could not load products"
// (the products request was refused, PGRST108) and every photo in the system's own storage was
// refused by Next.js's private-address rule, while the website itself answered.
//
// The database (as its owner, on this computer) only picks what to open: the store with the most
// listed products, its fullest shelf, and a photo in the system's own storage. Everything else goes
// through the public addresses with the public app key, exactly as a visitor's browser does.
import fs from "node:fs";
import path from "node:path";

import { green, red } from "./procs.mjs";
import { psql, sqlText } from "./stack.mjs";

/**
 * The columns the website asks for with a page of products (PRODUCT_COLUMNS in
 * packages/api/src/catalog.ts), read from the system's own code so the check asks exactly what its
 * website asks. This copy is used only when the file cannot be read.
 */
const FALLBACK_COLUMNS =
  "id, slug, name, description, unit_label, mrp, price, images, is_veg, category_id, orderable, image_credit, rating_avg, rating_count, brands(name), store_stock!inner(store_id, price_override, listed, available), group_id, size_sort, size_amount, product_groups!products_group_id_fkey(id, name, kind, status, default_product_id)";

/** PRODUCT_COLUMNS from a catalog.ts text (with GROUP_COLUMNS filled in), or null when it is not there. */
export const productColumnsFrom = (text) => {
  const group = /const GROUP_COLUMNS\s*=\s*"([^"]+)"/.exec(text)?.[1];
  const product = /const PRODUCT_COLUMNS\s*=\s*`([^`]+)`/.exec(text)?.[1];
  if (!product) return null;
  const full = product.replace(/\$\{GROUP_COLUMNS\}/g, group ?? "");
  return full.includes("${") ? null : full.replace(/\s+/g, " ").trim();
};

export const productColumns = (root) => {
  try {
    return productColumnsFrom(fs.readFileSync(path.join(root, "packages", "api", "src", "catalog.ts"), "utf8")) ?? FALLBACK_COLUMNS;
  } catch {
    return FALLBACK_COLUMNS;
  }
};

/**
 * What to open, from the database: { store, category, slug, name, photo } (any of them null when
 * there is none yet). `storage` is the system's own storage address: a photo there comes first.
 */
export const sampleSql = (storage) => `
with store as (
  select i.store_id, count(*) as n
    from public.inventory i join public.products p on p.id = i.product_id
   where i.listed and p.is_active and not p.is_basin
   group by i.store_id order by n desc, i.store_id limit 1
), shelf as (
  select pc.category_id, count(*) as n
    from public.product_categories pc
    join public.products p on p.id = pc.product_id
    join public.inventory i on i.product_id = p.id and i.listed
    join store s on s.store_id = i.store_id
    join public.categories c on c.id = pc.category_id and c.is_active
   where p.is_active and not p.is_basin
   group by pc.category_id order by n desc, pc.category_id limit 1
), photo as (
  select u.url
    from public.products p cross join lateral unnest(p.images) as u(url)
   where p.is_active and u.url like '%/storage/v1/object/public/%'
   order by (u.url like ${sqlText(`${storage}/%`)}) desc, p.id limit 1
)
select concat_ws(E'\\t',
  coalesce((select store_id::text from store), ''),
  coalesce((select category_id::text from shelf), ''),
  coalesce((select c.slug from public.categories c where c.id = (select category_id from shelf)), ''),
  coalesce((select c.name from public.categories c where c.id = (select category_id from shelf)), ''),
  coalesce((select url from photo), ''));`;

export const parseSample = (out) => {
  const [store, category, slug, name, photo] = String(out ?? "").trim().split("\t").concat(["", "", "", "", ""]);
  return { store: store || null, category: category || null, slug: slug || null, name: name || null, photo: photo || null };
};

/** A short, one-line reason from an answer's body: PostgREST's code and message, or the first words. */
export const answerReason = (status, body) => {
  let why = String(body ?? "").replace(/\s+/g, " ").trim();
  try {
    const j = JSON.parse(body);
    if (j && typeof j === "object" && (j.code || j.message)) why = [j.code, j.message].filter(Boolean).join(": ");
  } catch {
    // not JSON: the text itself
  }
  return `${status}${why ? ` ${why.slice(0, 160)}` : ""}`;
};

const line = (ok, label, detail) => console.log(`  ${ok === null ? "-" : ok ? green("✓") : red("✗")} ${label}${detail ? `  (${detail})` : ""}`);

/**
 * Opens a category page and a product photo as a visitor would, through `base` ({ web, api }), and
 * prints one line for each: ✓, ✗ with the reason, or "-" when there is nothing to open yet. Returns
 * { category, photo }: true, false or null. `fetchFn` is fetch (tests pass a fake).
 */
export const visitorChecks = async ({ base, anonKey, sample, columns, fetchFn = fetch, timeoutMs = 15_000 }) => {
  const get = (url, init = {}) => fetchFn(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const api = (p, init = {}) => get(`${base.api}/rest/v1/${p}`, { ...init, headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers } });
  const rpc = (name, args) => api(`rpc/${name}`, { method: "POST", body: JSON.stringify(args) });
  const result = { category: null, photo: null };

  // A category page: the page itself, then what its products list asks for (StoreGate's store, the
  // store's categories, one page of the shelf, those products with their stock and sizes).
  const label = `Category page${sample.name ? ` (${sample.name})` : ""}`;
  if (!anonKey) {
    line(false, label, "the system's app key is missing (.workdir/secrets.json)");
    result.category = false;
  } else if (!sample.store || !sample.category) line(null, "Category page", "nothing to open yet: no store lists a product");
  else {
    try {
      const page = await get(`${base.web}/category/${encodeURIComponent(sample.slug)}`);
      if (page.status !== 200) throw new Error(`the page answered ${answerReason(page.status, await page.text())}`);
      const cats = await rpc("store_categories", { p_store_id: sample.store });
      if (!cats.ok) throw new Error(`the store's categories were refused: ${answerReason(cats.status, await cats.text())}`);
      const rows = await cats.json();
      if (!rows.some((c) => c.id === sample.category)) throw new Error("the category is not in the store's category list");
      // The category and everything under it, as the website's descendantIds.
      const ids = [sample.category];
      for (let i = 0; i < ids.length; i++) for (const c of rows) if (c.parent_id === ids[i] && !ids.includes(c.id)) ids.push(c.id);
      const browse = await rpc("browse_products", { p_store_id: sample.store, p_category_ids: ids, p_sort: "shelf", p_veg: null, p_brand: null, p_offset: 0, p_limit: 40 });
      if (!browse.ok) throw new Error(`the list of products was refused: ${answerReason(browse.status, await browse.text())}`);
      const found = await browse.json();
      if (!found?.ids?.length) throw new Error("the page would list no products");
      const q = new URLSearchParams({ select: columns, id: `in.(${found.ids.join(",")})`, "store_stock.store_id": `eq.${sample.store}`, "store_stock.listed": "eq.true" });
      const products = await api(`products?${q}`);
      if (!products.ok) throw new Error(`the products were refused: ${answerReason(products.status, await products.text())}`);
      const listed = await products.json();
      if (!listed.length) throw new Error("the products came back empty: the page would list none");
      line(true, label, `${found.total ?? listed.length} product(s) listed`);
      result.category = true;
    } catch (e) {
      line(false, label, e.name === "TimeoutError" || e.name === "AbortError" ? "no answer in time" : e instanceof TypeError ? `${base.web} or ${base.api} unreachable` : e.message);
      result.category = false;
    }
  }

  // A product photo from the system's own storage, through the website's image optimiser (the
  // address the website's pages use for it).
  if (!sample.photo) line(null, "Product photo", "nothing to open yet: no photo in the system's own storage");
  else {
    const url = `${base.web}/_next/image?url=${encodeURIComponent(sample.photo)}&w=256&q=75`;
    try {
      const res = await get(url, { headers: { Accept: "image/avif,image/webp,image/*,*/*;q=0.8" } });
      const type = res.headers.get("content-type") ?? "";
      if (res.status !== 200) throw new Error(`the image optimiser answered ${answerReason(res.status, await res.text())}`);
      if (!type.startsWith("image/")) throw new Error(`the image optimiser sent ${type || "something"} instead of a picture`);
      await res.arrayBuffer();
      line(true, "Product photo (image optimiser)");
      result.photo = true;
    } catch (e) {
      line(false, "Product photo (image optimiser)", `${e.name === "TimeoutError" || e.name === "AbortError" ? "no answer in time" : e instanceof TypeError ? `${base.web} unreachable` : e.message}; ${sample.photo}`);
      result.photo = false;
    }
  }
  return result;
};

/** The system's public app key from its secrets file, or null. */
const anonKeyOf = (profile) => {
  try {
    return JSON.parse(fs.readFileSync(profile.files.secrets, "utf8")).anonKey || null;
  } catch {
    return null;
  }
};

/**
 * status's part: picks what to open from the database, then opens it through `base` ({ web, api }).
 * `psqlFn` runs SQL as the database owner (tests pass a fake).
 */
export const visitorStatus = async (sys, base, { psqlFn = psql, fetchFn = fetch, timeoutMs } = {}) => {
  let sample;
  try {
    sample = parseSample(psqlFn(sys.profile, sampleSql(sys.urls().api), { rows: true }));
  } catch {
    line(false, "Category page and product photo", "the database did not answer, so there was nothing to pick");
    return { category: false, photo: false };
  }
  return visitorChecks({ base, anonKey: anonKeyOf(sys.profile), sample, columns: productColumns(sys.profile.root), fetchFn, timeoutMs });
};
