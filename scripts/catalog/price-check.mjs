#!/usr/bin/env node
/**
 * Prices that look wrong (decided 26 Nov 2026, found with Electral ORS: a box of 10 sachets priced as one).
 * Across the catalogue (supabase/catalog/products, pinned.json) and the images-v1 batch files, each size's
 * MRP per 100 g, per 100 ml, per piece (or per metre, sheet, roll) is compared:
 *
 *   - with products of the same kind: the same shelf (subcategory), the same unit and the same kind of
 *     product (the last two words of the name: potato chips, olive oil), the median of the others. Three times
 *     cheaper or dearer than that goes on the sheet;
 *   - with the other sizes of the same product (same brand and name): a size three times cheaper or dearer
 *     per unit than another one (a pack priced as one piece, a typo, a wrong size).
 *
 * It changes nothing: it writes docs/price-check.md for the owner, which feeds the review of the
 * AI-filled products and the real prices at launch.
 *
 *   node scripts/catalog/price-check.mjs            # writes docs/price-check.md
 *   node scripts/catalog/price-check.mjs --stdout   # prints it instead
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { ROOT, batchNumbers, loadCatalogue, readBatch } from "./images-v1.mjs";

/** How far off counts as wrong, and how many neighbours a median needs. */
export const FACTOR = 3;
export const MIN_NEIGHBOURS = 3;

const PIECES = /^(pc|pcs|piece|pieces|nos|units?|pairs?|tabs|caps|sachets?|sets?|packs?|bunch|bunches|dozen)$/;
/**
 * A size in base units: "500 g" {amount 500, base "g"}, "1.5 kg" 1500 g, "1 L" 1000 ml, "4 x 200 ml"
 * 800 ml, "6 pcs" / "Pack of 6" / "6 sachets" 6 pieces, "1 dozen" 12 pieces, "30 m" 30 m, "10 sheets",
 * "2 rolls". Null when the label is not a quantity.
 */
export const parseSize = (label) => {
  let v = String(label ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  let times = 1;
  const multi = /^(\d+) ?x ?(.+)$/.exec(v);
  if (multi) {
    times = Number(multi[1]);
    v = multi[2];
  }
  const pack = /^pack of (\d+)$/.exec(v);
  if (pack) return { amount: Number(pack[1]) * times, base: "piece" };
  const m = /^(\d+(?:\.\d+)?) ?([a-z]+)$/.exec(v);
  if (!m) return null;
  const n = Number(m[1]) * times;
  const unit = m[2];
  if (!(n > 0)) return null;
  if (["g", "gm", "gms", "gram", "grams"].includes(unit)) return { amount: n, base: "g" };
  if (["kg", "kgs"].includes(unit)) return { amount: n * 1000, base: "g" };
  if (unit === "ml") return { amount: n, base: "ml" };
  if (["l", "ltr", "litre", "litres", "liter", "liters"].includes(unit)) return { amount: n * 1000, base: "ml" };
  if (unit === "m") return { amount: n, base: "m" };
  if (unit === "cm") return { amount: n / 100, base: "m" };
  if (["sheet", "sheets"].includes(unit)) return { amount: n, base: "sheet" };
  if (["roll", "rolls"].includes(unit)) return { amount: n, base: "roll" };
  if (unit === "dozen") return { amount: n * 12, base: "piece" };
  if (PIECES.test(unit)) return { amount: n, base: "piece" };
  return null;
};

/** The amount a price is shown for: 100 g, 100 ml, one piece, one metre, one sheet, one roll. */
export const PER = { g: 100, ml: 100, piece: 1, m: 1, sheet: 1, roll: 1 };
export const perLabel = (base) => ({ g: "100 g", ml: "100 ml", piece: "piece", m: "metre", sheet: "sheet", roll: "roll" })[base];

/** Paise per base amount (per 100 g, per piece, ...), or null. */
export const unitPrice = (item) => {
  const s = parseSize(item.unit_label);
  if (!s || !(item.mrp > 0)) return null;
  return { base: s.base, value: (item.mrp / s.amount) * PER[s.base] };
};

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const productKey = (i) => `${String(i.brand ?? "").toLowerCase()}|${String(i.name).toLowerCase()}`;
/**
 * What kind of product it is: the last two words of its name without the brand, plural or not ("Lay's
 * Salted Potato Chips" potato chip, "Figaro Extra Virgin Olive Oil" olive oil). A shelf mixes kinds
 * (trimmers and wax strips, olive and mustard oil, saffron and turmeric): only the same kind is compared.
 */
export const kindOf = (item) => {
  const brand = new Set(String(item.brand ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const words = String(item.name).toLowerCase().replace(/\(.*?\)/g, " ").split(/[^a-z0-9]+/).filter((w) => w && !brand.has(w) && !/^\d/.test(w));
  const one = (w) => (w.length > 3 && /(ch|sh|x|ss)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
  return words.slice(-2).map(one).join(" ");
};

/**
 * items: [{ where, slug, name, brand, subcategory, unit_label, mrp }]. Returns
 * { neighbours: [{ item, per, median, low, high, n, ratio }], sizes: [{ item, other, ratio }], unparsed }.
 * ratio: the item's price per unit over the comparison (above 1 dearer, below 1 cheaper).
 */
export const checkPrices = (items, { factor = FACTOR, minNeighbours = MIN_NEIGHBOURS } = {}) => {
  const priced = [];
  const unparsed = [];
  for (const item of items) {
    const u = unitPrice(item);
    if (u) priced.push({ item, ...u });
    else unparsed.push(item);
  }
  const groups = new Map();
  for (const p of priced) {
    const k = `${p.item.subcategory}|${p.base}|${kindOf(p.item)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  const off = (r) => r >= factor || r <= 1 / factor;
  const neighbours = [];
  for (const list of groups.values()) {
    for (const p of list) {
      // The others of the shelf, the item's own other sizes left out (they are checked below).
      const others = list.filter((o) => o !== p && productKey(o.item) !== productKey(p.item)).map((o) => o.value);
      if (others.length < minNeighbours) continue;
      const med = median(others);
      const ratio = p.value / med;
      if (off(ratio)) neighbours.push({ item: p.item, base: p.base, per: p.value, median: med, low: Math.min(...others), high: Math.max(...others), n: others.length, ratio });
    }
  }
  const sizes = [];
  const byProduct = new Map();
  for (const p of priced) {
    const k = `${p.item.where}|${productKey(p.item)}|${p.base}`;
    if (!byProduct.has(k)) byProduct.set(k, []);
    byProduct.get(k).push(p);
  }
  for (const list of byProduct.values()) {
    if (list.length < 2) continue;
    const [lo, hi] = [list.reduce((a, b) => (b.value < a.value ? b : a)), list.reduce((a, b) => (b.value > a.value ? b : a))];
    if (off(hi.value / lo.value)) sizes.push({ item: lo.item, other: hi.item, base: lo.base, per: lo.value, otherPer: hi.value, ratio: lo.value / hi.value });
  }
  const far = (r) => Math.max(r, 1 / r);
  neighbours.sort((a, b) => far(b.ratio) - far(a.ratio));
  sizes.sort((a, b) => far(b.ratio) - far(a.ratio));
  return { neighbours, sizes, unparsed, priced: priced.length };
};

/** The catalogue and the batch files' sizes, as checkPrices takes them. */
export const loadItems = () => {
  const items = loadCatalogue().map((p) => ({ where: "catalogue", slug: p.slug, name: p.name, brand: p.brand, subcategory: p.subcategories[0], unit_label: p.unit_label, mrp: p.mrp }));
  const seen = new Set(items.map((i) => i.slug));
  for (const n of batchNumbers()) {
    for (const e of readBatch(n).entries) {
      if (e.skip || e.same_as || !Array.isArray(e.sizes)) continue;
      for (const s of e.sizes) {
        // A size marked existing is the catalogue product, already in the list.
        if (s.existing || seen.has(s.slug)) continue;
        seen.add(s.slug);
        items.push({ where: `images-v1 batch ${n}`, slug: s.slug, name: e.name, brand: e.brand, subcategory: e.subcategory, unit_label: s.unit_label, mrp: s.mrp });
      }
    }
  }
  return items;
};

const rs = (paise) => {
  const r = paise / 100;
  return `Rs ${r >= 100 ? Math.round(r).toLocaleString("en-IN") : r >= 10 ? r.toFixed(1).replace(/\.0$/, "") : r.toFixed(2)}`;
};
const esc = (s) => String(s ?? "").replace(/\|/g, "\\|");
const times = (r) => (r >= 1 ? `${r.toFixed(1)} times dearer` : `${(1 / r).toFixed(1)} times cheaper`);

/** The sheet for the owner. */
export const report = (result, { date } = {}) =>
  [
    "# Prices that look wrong",
    "",
    `Generated by \`node scripts/catalog/price-check.mjs\`${date ? ` on ${date}` : ""}. It changes nothing.`,
    "",
    `Every size of the catalogue and of the images-v1 batch files (${result.priced} with a size it can read), its MRP per`,
    `100 g, per 100 ml or per piece, against products of the same kind (the same shelf, unit and kind of product, the last two`,
    `words of the name: the middle price of the others, with at least ${MIN_NEIGHBOURS} of them) and against the other sizes of the same product. ${FACTOR} times`,
    "cheaper or dearer goes here: a pack priced as one piece, a typo, a wrong size, or simply a product",
    "unlike the rest of its shelf. All prices are sample prices (the catalogue's for the test stack, the",
    "batch files' estimates): this sheet feeds the review of the AI-filled products and the real prices at launch.",
    "",
    `| | Sizes |`,
    `|---|---|`,
    `| Sizes of one product that disagree | ${result.sizes.length} |`,
    `| Far from similar products | ${result.neighbours.length} |`,
    `| Size not readable (not checked) | ${result.unparsed.length} |`,
    "",
    "## Sizes of one product that disagree",
    "",
    "| Product | Where | Size | MRP | Per unit | Its other size | How far off |",
    "|---|---|---|---|---|---|---|",
    ...result.sizes.map(
      (s) =>
        `| ${esc(s.item.name)} | ${s.item.where} | ${esc(s.item.unit_label)} | ${rs(s.item.mrp)} | ${rs(s.per)} a ${perLabel(s.base)} | ${esc(s.other.unit_label)} at ${rs(s.other.mrp)} (${rs(s.otherPer)} a ${perLabel(s.base)}) | ${times(s.ratio)} |`,
    ),
    "",
    "## Far from similar products",
    "",
    "| Product | Where | Shelf | Size | MRP | Per unit | Similar products (middle, range) | How far off |",
    "|---|---|---|---|---|---|---|---|",
    ...result.neighbours.map(
      (x) =>
        `| ${esc(x.item.name)} | ${x.item.where} | ${esc(x.item.subcategory)} | ${esc(x.item.unit_label)} | ${rs(x.item.mrp)} | ${rs(x.per)} a ${perLabel(x.base)} | ${rs(x.median)} (${rs(x.low)} to ${rs(x.high)}, ${x.n} products) | ${times(x.ratio)} |`,
    ),
    "",
  ].join("\n");

const main = (argv) => {
  const date = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(new Date()).replace(/,/g, "").replace("Sept", "Sep");
  const result = checkPrices(loadItems());
  const md = report(result, { date });
  if (argv.includes("--stdout")) process.stdout.write(md);
  else {
    const file = path.join(ROOT, "docs", "price-check.md");
    fs.writeFileSync(file, md);
    console.log(`${result.sizes.length} size clash(es), ${result.neighbours.length} far from similar products: ${path.relative(ROOT, file)}`);
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
