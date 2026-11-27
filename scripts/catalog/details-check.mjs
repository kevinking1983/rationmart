#!/usr/bin/env node
/**
 * Checks the researched legal details of the images-v1 catalogue (item 19, part 1, the research build):
 *
 *   supabase/catalog/images-v1/brand-details.json  one record per brand, inherited by the brand's products:
 *     {"<brand as in the batch files>": {"manufacturer", "address", "consumer_care", "country_of_origin",
 *      "kind": "manufacturer|packer|importer|marketer", "source": "<url>", "confidence": "high|medium|low",
 *      "notes"}}
 *   supabase/catalog/images-v1/loose-details.json  one record per loose or unbranded entry (no brand):
 *     {"<entry slug>": {"tax_rate": 0|5|18|40, "price_per": {"unit": "kg|l|piece", "paise": n},
 *      "shelf_life_days": n, "source": "...", "confidence": "...", "notes"}}
 *
 * Every value is optional: a value with no good source is left out (never guessed), and the import parks the
 * product in "details missing" until a person fills it. What is checked here is the shape, and that every key
 * names a brand or a loose entry that really is in the batch files, so a typo can't silently drop a record.
 *
 *   node scripts/catalog/details-check.mjs            # checks both files (also run by the tests)
 *   node scripts/catalog/details-check.mjs --missing  # also lists the brands and loose entries with no record
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DIR = path.join(ROOT, "supabase", "catalog", "images-v1");
export const BRAND_FILE = "brand-details.json";
export const LOOSE_FILE = "loose-details.json";

export const KINDS = ["manufacturer", "packer", "importer", "marketer"];
export const CONFIDENCE = ["high", "medium", "low"];
export const GST_RATES = [0, 5, 18, 40]; // the rates since 22 Sep 2025
export const PRICE_UNITS = ["kg", "l", "piece"];
const BRAND_FIELDS = ["manufacturer", "address", "consumer_care", "country_of_origin", "kind", "source", "confidence", "notes"];
const BRAND_VALUES = ["manufacturer", "address", "consumer_care", "country_of_origin"];
const LOOSE_FIELDS = ["tax_rate", "price_per", "shelf_life_days", "source", "confidence", "notes"];
const LOOSE_VALUES = ["tax_rate", "price_per", "shelf_life_days"];
const URL = /^https:\/\/[^\s]+\.[^\s]+$/;
const HAS_URL = /https:\/\/[^\s]+\.[^\s]+/;

/** The entries of every batch file that are products (they have a slug; repeats and skips have none). */
export const readEntries = (dir = DIR) =>
  fs
    .readdirSync(dir)
    .filter((f) => /^batch-\d+\.json$/.test(f))
    .sort()
    .flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).entries ?? [])
    .filter((e) => e && e.slug);

/** Brands (with their number of entries) and the loose entries (no brand), from batch entries. */
export const catalogueKeys = (entries) => {
  const brands = new Map();
  const loose = new Map();
  for (const e of entries) {
    if (e.brand) brands.set(e.brand, (brands.get(e.brand) ?? 0) + 1);
    else loose.set(e.slug, e);
  }
  return { brands, loose };
};

const isText = (v) => typeof v === "string" && v.trim() !== "" && v === v.trim();
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Problems with brand-details.json (an array of plain sentences; empty when fine). */
export const checkBrandDetails = (data, brands) => {
  if (!isObject(data)) return ["brand-details.json: must be one object keyed by brand."];
  const errors = [];
  for (const [brand, r] of Object.entries(data)) {
    const at = `brand-details.json "${brand}"`;
    if (!brands.has(brand)) errors.push(`${at}: no entry in the batch files has this brand (spelling?).`);
    if (!isObject(r)) {
      errors.push(`${at}: must be an object.`);
      continue;
    }
    for (const k of Object.keys(r)) if (!BRAND_FIELDS.includes(k)) errors.push(`${at}: unknown field "${k}".`);
    for (const k of BRAND_FIELDS) if (k in r && !isText(r[k])) errors.push(`${at}: "${k}" must be non-empty text without spaces around it.`);
    if (!BRAND_VALUES.some((k) => k in r)) errors.push(`${at}: has no value at all (leave the brand out instead).`);
    if ("address" in r && !("manufacturer" in r)) errors.push(`${at}: an address needs the company's name in "manufacturer".`);
    if ("kind" in r && !KINDS.includes(r.kind)) errors.push(`${at}: kind must be one of ${KINDS.join(", ")}.`);
    if (!("source" in r)) errors.push(`${at}: "source" is required.`);
    else if (isText(r.source) && !URL.test(r.source)) errors.push(`${at}: "source" must be one https:// link.`);
    if (!CONFIDENCE.includes(r.confidence)) errors.push(`${at}: confidence must be one of ${CONFIDENCE.join(", ")}.`);
    if (isText(r.country_of_origin) && !/^[A-Z][A-Za-z .'-]+$/.test(r.country_of_origin)) errors.push(`${at}: country_of_origin must be a country's name.`);
  }
  return errors;
};

/** Problems with loose-details.json (an array of plain sentences; empty when fine). */
export const checkLooseDetails = (data, loose) => {
  if (!isObject(data)) return ["loose-details.json: must be one object keyed by entry slug."];
  const errors = [];
  for (const [slug, r] of Object.entries(data)) {
    const at = `loose-details.json "${slug}"`;
    if (!loose.has(slug)) errors.push(`${at}: not a loose (no brand) entry slug in the batch files.`);
    if (!isObject(r)) {
      errors.push(`${at}: must be an object.`);
      continue;
    }
    for (const k of Object.keys(r)) if (!LOOSE_FIELDS.includes(k)) errors.push(`${at}: unknown field "${k}".`);
    if (!LOOSE_VALUES.some((k) => k in r)) errors.push(`${at}: has no value at all (leave the entry out instead).`);
    if ("tax_rate" in r && !GST_RATES.includes(r.tax_rate)) errors.push(`${at}: tax_rate must be one of ${GST_RATES.join(", ")}.`);
    if ("price_per" in r) {
      const p = r.price_per;
      if (!isObject(p) || Object.keys(p).some((k) => k !== "unit" && k !== "paise")) errors.push(`${at}: price_per must be {"unit", "paise"}.`);
      else {
        if (!PRICE_UNITS.includes(p.unit)) errors.push(`${at}: price_per.unit must be one of ${PRICE_UNITS.join(", ")}.`);
        if (!Number.isInteger(p.paise) || p.paise <= 0) errors.push(`${at}: price_per.paise must be a whole number of paise above 0.`);
      }
    }
    if ("shelf_life_days" in r && (!Number.isInteger(r.shelf_life_days) || r.shelf_life_days <= 0 || r.shelf_life_days > 3650))
      errors.push(`${at}: shelf_life_days must be a whole number of days from 1 to 3650.`);
    if (!isText(r.source)) errors.push(`${at}: "source" is required.`);
    else if (!HAS_URL.test(r.source)) errors.push(`${at}: "source" must name at least one https:// link.`);
    if ("notes" in r && !isText(r.notes)) errors.push(`${at}: "notes" must be non-empty text.`);
    if (!CONFIDENCE.includes(r.confidence)) errors.push(`${at}: confidence must be one of ${CONFIDENCE.join(", ")}.`);
  }
  return errors;
};

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {});

/** Checks both files against the batch files in `dir`; returns problems and what has no record yet. */
export const checkAll = (dir = DIR) => {
  const { brands, loose } = catalogueKeys(readEntries(dir));
  const brandData = readJson(path.join(dir, BRAND_FILE));
  const looseData = readJson(path.join(dir, LOOSE_FILE));
  const errors = [...checkBrandDetails(brandData, brands), ...checkLooseDetails(looseData, loose)];
  const missingBrands = [...brands].filter(([b]) => !(b in brandData)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const missingLoose = [...loose.keys()].filter((s) => !(s in looseData));
  return { errors, brands, loose, brandData, looseData, missingBrands, missingLoose };
};

const main = (argv) => {
  const r = checkAll();
  if (r.errors.length) {
    console.error(r.errors.slice(0, 200).join("\n"));
    console.error(`\n${r.errors.length} problem(s).`);
    process.exitCode = 1;
    return;
  }
  const covered = [...r.brands].filter(([b]) => b in r.brandData);
  const entries = covered.reduce((n, [, c]) => n + c, 0);
  const all = [...r.brands.values()].reduce((n, c) => n + c, 0);
  console.log(`OK: ${covered.length} of ${r.brands.size} brands (${entries} of ${all} branded entries), ${r.loose.size - r.missingLoose.length} of ${r.loose.size} loose entries.`);
  if (argv.includes("--missing")) {
    if (r.missingBrands.length) console.log(`\nBrands with no record (entries):\n${r.missingBrands.map(([b, n]) => `${b} (${n})`).join("; ")}`);
    if (r.missingLoose.length) console.log(`\nLoose entries with no record:\n${r.missingLoose.join(", ")}`);
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
