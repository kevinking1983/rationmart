#!/usr/bin/env node
/**
 * The default list from the owner's photo set images-v1 (25 Nov 2026): every name in the set becomes
 * a catalogue product with its sizes, in batches of about 500 names, staples first. This file is the
 * one implementation the repository and the test system share:
 *
 *   - reading the two zips (Folder1.zip, Folder2.zip with its inner Grocery_Photos_Batch_NN.zip) without
 *     unpacking them, and telling a photo's real type and size from its first bytes;
 *   - the names plan (supabase/catalog/images-v1/names.json): every name once, its photo and its batch;
 *   - matching names to products already in the catalogue (brand, product and variant; a branded
 *     product only ever gets its own pack);
 *   - the batch files (batch-NN.json, format in RESEARCH-BRIEF.md) and their checks;
 *   - the product rows a batch gives the admin CSV import (staff_import_products).
 *
 * The test system's `catalog-import` command (ration-test) imports this file from its code copy.
 *
 *   node scripts/catalog/images-v1.mjs plan --rows <zip-rows.json> --zips <folder with the two zips>
 *   node scripts/catalog/images-v1.mjs match      # writes images-v1/MATCHES.md and matches.json
 *   node scripts/catalog/images-v1.mjs check      # checks every batch file (also run by the tests)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DIR = path.join(ROOT, "supabase", "catalog", "images-v1");
export const SET = "images-v1";
export const BATCH_SIZE = 500;
/** A photo whose shorter side is under this many pixels goes to the owner's review. */
export const SMALL_PX = 300;

// ---------------------------------------------------------------------------------------------
// Zips, read in place (no unpacking: nothing from them is ever run or written as a file name)

const MAX_ENTRY = 64 * 1024 * 1024; // an inner zip is about 10 MB, a photo under 1 MB

/** A whole file opened for reading at any offset. */
export const fileSource = (file) => {
  const fd = fs.openSync(file, "r");
  const size = fs.fstatSync(fd).size;
  return {
    size,
    read: (pos, len) => {
      const buf = Buffer.alloc(len);
      let got = 0;
      while (got < len) {
        const n = fs.readSync(fd, buf, got, len - got, pos + got);
        if (n === 0) break;
        got += n;
      }
      return buf.subarray(0, got);
    },
    close: () => fs.closeSync(fd),
  };
};
export const bufferSource = (buf) => ({ size: buf.length, read: (pos, len) => buf.subarray(pos, pos + len), close: () => {} });

/**
 * A zip's table of contents: { names: string[], read(name) -> Buffer, close() }. Only stored and
 * deflated entries; zip64 archives are refused (the photo set's are far below 4 GB).
 */
export const openZip = (source) => {
  const tailLen = Math.min(source.size, 65557);
  const tail = source.read(source.size - tailLen, tailLen);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip file (no end record)");
  const count = tail.readUInt16LE(eocd + 10);
  const cdSize = tail.readUInt32LE(eocd + 12);
  const cdOffset = tail.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new Error("zip64 archives are not supported");
  const cd = source.read(cdOffset, cdSize);
  const entries = new Map();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error("damaged zip (central directory)");
    const flags = cd.readUInt16LE(p + 8);
    const method = cd.readUInt16LE(p + 10);
    const crc = cd.readUInt32LE(p + 16);
    const csize = cd.readUInt32LE(p + 20);
    const size = cd.readUInt32LE(p + 24);
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    const offset = cd.readUInt32LE(p + 42);
    const raw = cd.subarray(p + 46, p + 46 + nameLen);
    const name = flags & 0x800 ? raw.toString("utf8") : raw.toString("latin1");
    if (!name.endsWith("/")) entries.set(name, { name, method, crc, csize, size, offset, encrypted: Boolean(flags & 1) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  const read = (name) => {
    const e = entries.get(name);
    if (!e) throw new Error(`not in the zip: ${name}`);
    if (e.encrypted) throw new Error(`encrypted entry: ${name}`);
    if (e.size > MAX_ENTRY || e.csize > MAX_ENTRY) throw new Error(`too large: ${name}`);
    const head = source.read(e.offset, 30);
    if (head.readUInt32LE(0) !== 0x04034b50) throw new Error(`damaged zip (local header of ${name})`);
    const start = e.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
    const data = source.read(start, e.csize);
    let out;
    if (e.method === 0) out = Buffer.from(data);
    else if (e.method === 8) out = zlib.inflateRawSync(data, { maxOutputLength: Math.max(e.size, 1) });
    else throw new Error(`unsupported compression ${e.method}: ${name}`);
    if (out.length !== e.size || zlib.crc32(out) !== e.crc) throw new Error(`damaged entry (size or checksum): ${name}`);
    return out;
  };
  return { names: [...entries.keys()], entries, read, close: () => source.close() };
};

/** A small zip in memory (deflated entries, UTF-8 names): for the tests' fixtures. entries: [[name, Buffer]]. */
export const makeZip = (entries) => {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const comp = zlib.deflateRawSync(data);
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x800, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, comp);
    central.push(cd, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, end]);
};

/** The first bytes of a JPEG of w x h (enough for imageInfo): for the tests' fixtures. */
export const fakeJpeg = (w, h, fill = 0) => {
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03]);
  return Buffer.concat([head, Buffer.alloc(64, fill), Buffer.from([0xff, 0xd9])]);
};

/**
 * Where a name's photo is: { zip, file } as in names.json. zip is "Folder 1" (Folder1.zip) or the inner
 * zip's path in Folder2.zip ("Folder 2/Grocery_Photos_Batch_NN.zip"); file is the path inside it.
 * openPhotoSet(folder) reads them: { photo({zip, file}) -> Buffer, close() }.
 */
export const openPhotoSet = (folder) => {
  const outer = new Map();
  const zipOf = (file) => {
    if (!outer.has(file)) {
      const full = path.join(folder, file);
      if (!fs.existsSync(full)) throw new Error(`${file} is not in ${folder}`);
      outer.set(file, openZip(fileSource(full)));
    }
    return outer.get(file);
  };
  let innerName = null;
  let inner = null;
  const photo = ({ zip, file }) => {
    if (zip === "Folder 1") return zipOf("Folder1.zip").read(file);
    if (innerName !== zip) {
      inner = openZip(bufferSource(zipOf("Folder2.zip").read(zip)));
      innerName = zip;
    }
    return inner.read(file);
  };
  return { photo, close: () => [...outer.values()].forEach((z) => z.close()) };
};

/** A photo's real type and size from its bytes: { type: "image/jpeg"|"image/png"|"image/webp", ext, w, h } or null. */
export const imageInfo = (buf) => {
  if (!buf || buf.length < 24) return null;
  if (buf[0] === 0x89 && buf.toString("latin1", 1, 4) === "PNG") return { type: "image/png", ext: ".png", w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") {
    const kind = buf.toString("latin1", 12, 16);
    let w = null;
    let h = null;
    if (kind === "VP8X") {
      w = 1 + buf.readUIntLE(24, 3);
      h = 1 + buf.readUIntLE(27, 3);
    } else if (kind === "VP8L") {
      const b = buf.readUInt32LE(21);
      w = 1 + (b & 0x3fff);
      h = 1 + ((b >> 14) & 0x3fff);
    } else if (kind === "VP8 ") {
      w = buf.readUInt16LE(26) & 0x3fff;
      h = buf.readUInt16LE(28) & 0x3fff;
    }
    return { type: "image/webp", ext: ".webp", w, h };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let p = 2;
    while (p + 9 < buf.length) {
      if (buf[p] !== 0xff) {
        p++;
        continue;
      }
      const marker = buf[p + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) {
        p += marker === 0xff ? 1 : 2;
        continue;
      }
      const len = buf.readUInt16BE(p + 2);
      // SOF0-SOF15 except DHT (c4), JPG (c8) and DAC (cc) carry the frame size.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { type: "image/jpeg", ext: ".jpg", w: buf.readUInt16BE(p + 7), h: buf.readUInt16BE(p + 5) };
      }
      p += 2 + len;
    }
    return { type: "image/jpeg", ext: ".jpg", w: null, h: null };
  }
  return null;
};

// ---------------------------------------------------------------------------------------------
// Names

const DASH = /\s+[-–—]\s+|\s*[–—]\s*|\s+-(?=\s)/;
/** "Brand - Product — Variant" (any of the three dashes, extra spaces) into its parts, as written. */
export const splitLabel = (label) =>
  String(label)
    .replace(/\s+/g, " ")
    .trim()
    .split(DASH)
    .map((s) => s.trim())
    .filter(Boolean);

/** The key that makes two spellings of one name the same name (case, spaces, dashes, quotes). */
export const nameKey = (label) =>
  splitLabel(label)
    .join(" | ")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, " ");

// How the set spells a brand, and how the pack does (from the set's own report notes).
export const BRAND_FIX = {
  "indian gate": "India Gate",
  sakhti: "Sakthi",
  "dharmpur green": "Dhampur Green",
  natureland: "Natureland Organics",
  slurpp: "Slurrp Farm",
  "slurpp farm": "Slurrp Farm",
  "tata soulfull": "Tata Soulfull",
  "mother dairy": "Mother Dairy",
  fortune: "Fortune",
  "two brothers organic farms": "Two Brothers Organic Farms",
  "24 mantra": "24 Mantra Organic",
  "tata sampann": "Tata Sampann",
  everest: "Everest",
  goldie: "Goldiee",
};
export const brandKey = (b) =>
  String(b ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
export const fixBrand = (b) => BRAND_FIX[brandKey(b)] ?? String(b).replace(/\s+/g, " ").trim().replace(/[’‘]/g, "'");

/**
 * A label's brand, product and variant. Folder 1 writes some names without a dash after the brand
 * ("Aashirvaad Whole Wheat Atta - Regular"): the longest known brand at the start is taken.
 * Names with no brand ("Frozen Peas", "Unbranded - White Peas") have brand null.
 */
export const parseLabel = (label, knownBrands = []) => {
  const parts = splitLabel(label);
  let brand = null;
  let product = "";
  let variant = "";
  if (parts.length >= 3) [brand, product, variant] = [parts[0], parts[1], parts.slice(2).join(" ")];
  else if (parts.length === 2) {
    const lead = brandKey(parts[0]);
    const known = [...knownBrands].map((b) => [brandKey(b), b]).filter(([k]) => lead === k || lead.startsWith(`${k} `)).sort((a, b) => b[0].length - a[0].length)[0];
    if (known && lead !== known[0]) [brand, product, variant] = [parts[0].slice(0, known[0].length), parts[0].slice(known[0].length).trim(), parts[1]];
    else if (known) [brand, product] = [parts[0], parts[1]];
    else [product, variant] = [parts[0], parts[1]];
  } else product = parts[0] ?? "";
  if (brand && /^(unbranded|unbranded \/ wholesale|local regional brands|regional .*|local .*)$/i.test(brand)) brand = null;
  return { brand: brand ? fixBrand(brand) : null, product, variant };
};

// Words that do not tell one product from another (a "Regular" variant is the plain product).
const NEUTRAL = new Set(["regular", "plain", "standard", "all", "purpose", "the", "and", "with", "for", "of", "pack", "brand"]);
const SYNONYMS = { suji: "sooji", rava: "sooji", rawa: "sooji", dahi: "curd", chawal: "rice", maize: "makki", chole: "kabuli", ghee: "ghee", millets: "millet", oats: "oat", peas: "pea", chunks: "chunk" };
/** The words that tell a product apart: lower case, simple synonyms and plurals, no brand or neutral words. */
export const productWords = (text, brand = null) => {
  const skip = new Set(brand ? brandKey(brand).split(/[^a-z0-9]+/) : []);
  const out = new Set();
  for (let w of String(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)) {
    if (!w || NEUTRAL.has(w) || skip.has(w)) continue;
    w = SYNONYMS[w] ?? w;
    if (w.length > 4 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    out.add(w);
  }
  return out;
};

/**
 * Names against the catalogue. A name matches a product of the SAME brand whose words are exactly the
 * name's (brand, product and variant; "Regular" and the like ignored): "match". A product whose words
 * are all in the name but the name says more (a variant the product does not name): "possible", for a
 * person to decide. Unbranded names only match unbranded products. Two names matching one product, or
 * one name matching two products: "conflict" (nothing linked). Returns { byKey: {key: {status,
 * slugs}}, conflicts: [...] }.
 */
export const matchCatalogue = (names, catalogue) => {
  const byBrand = new Map();
  for (const p of catalogue) {
    const k = brandKey(p.brand ?? "");
    if (!byBrand.has(k)) byBrand.set(k, []);
    byBrand.get(k).push({ ...p, words: productWords(p.name, p.brand) });
  }
  const sameSet = (a, b) => a.size === b.size && [...a].every((w) => b.has(w));
  const result = {};
  const claimed = new Map();
  for (const n of names) {
    const brand = brandKey(n.brand ?? "");
    const words = productWords(`${n.product} ${n.variant}`, n.brand);
    const pool = byBrand.get(brand) ?? [];
    const exact = pool.filter((p) => sameSet(p.words, words));
    const possible = pool.filter((p) => !exact.includes(p) && p.words.size > 0 && [...p.words].every((w) => words.has(w)));
    // Different sizes of one product share its words: they are one match.
    const exactNames = [...new Set(exact.map((p) => p.name.toLowerCase()))];
    const r = { status: "none", slugs: [], possible: possible.map((p) => p.slug) };
    if (exactNames.length === 1) {
      r.status = "match";
      r.slugs = exact.map((p) => p.slug);
    } else if (exactNames.length > 1) {
      r.status = "conflict";
      r.why = `matches ${exactNames.length} different products`;
      r.slugs = exact.map((p) => p.slug);
    } else if (possible.length) r.status = "possible";
    result[n.key] = r;
    if (r.status === "match") for (const s of r.slugs) claimed.set(s, [...(claimed.get(s) ?? []), n.key]);
  }
  const conflicts = [];
  for (const [slug, keys] of claimed) {
    if (keys.length < 2) continue;
    for (const k of keys) {
      result[k] = { ...result[k], status: "conflict", why: `${keys.length} names match ${slug}` };
    }
    conflicts.push({ slug, keys });
  }
  for (const [k, r] of Object.entries(result)) if (r.status === "conflict" && !conflicts.some((c) => c.keys.includes(k))) conflicts.push({ slug: r.slugs.join(", "), keys: [k] });
  return { byKey: result, conflicts };
};

// ---------------------------------------------------------------------------------------------
// The names plan

const RESULT_RANK = { Matched: 0, Folder1: 1, Representative: 2, Approximate: 3, Missing: 4 };
/** Why a photo goes to the owner's review, or null when it is used as it is. */
export const photoReview = (p) => {
  if (!p?.file) return null;
  if (p.result === "Approximate") return "approximate";
  if (p.result === "Representative") return "representative";
  if (p.w != null && p.h != null && Math.min(p.w, p.h) < SMALL_PX) return "small";
  return null;
};

/**
 * Every name once, in batch order: Folder 1 (atta, rice and dal) first, then the reports' line order
 * (the set runs staples first: flours, pulses, oils, ghee, spices, then dairy and the rest). Spellings
 * of one name (nameKey) are one name: the best photo of them is kept (Matched, Folder 1,
 * Representative, Approximate, then Missing) and the other labels are listed in `also`.
 * rows: zip-rows.json; sizes: {"<zip>|<file>": {w, h, type, bytes}} (from the zips).
 */
export const planNames = (rows, sizes = {}) => {
  const ordered = rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.batch === "Folder 1" ? 0 : 1) - (b.r.batch === "Folder 1" ? 0 : 1) || (a.r.line ?? -1) - (b.r.line ?? -1) || a.i - b.i)
    .map(({ r }) => r);
  const byKey = new Map();
  for (const r of ordered) {
    const key = nameKey(r.label);
    const file = r.file ? (r.batch === "Folder 1" ? `Folder 1/${r.file}` : `${r.result}/${r.file}`) : null;
    const size = file ? sizes[`${r.batch}|${file}`] ?? {} : {};
    const photo = file ? { zip: r.batch, file, result: r.result, w: size.w ?? null, h: size.h ?? null, type: size.type ?? null } : null;
    const row = { label: r.label, result: r.result, line: r.line ?? null, zip: r.batch, details: r.details || "", source: r.source || "", photo };
    if (!byKey.has(key)) byKey.set(key, { key, label: r.label, rows: [row] });
    else byKey.get(key).rows.push(row);
  }
  const names = [];
  for (const n of byKey.values()) {
    const best = [...n.rows].sort((a, b) => RESULT_RANK[a.result] - RESULT_RANK[b.result])[0];
    names.push({
      n: names.length + 1,
      batch: Math.floor(names.length / BATCH_SIZE) + 1,
      key: n.key,
      label: n.label,
      also: [...new Set(n.rows.map((r) => r.label).filter((l) => l !== n.label))],
      result: best.result,
      line: n.rows[0].line,
      zip: best.photo ? best.zip : null,
      file: best.photo?.file ?? null,
      w: best.photo?.w ?? null,
      h: best.photo?.h ?? null,
      type: best.photo?.type ?? null,
      details: best.details,
      source: best.source,
    });
  }
  return names;
};

/** Reads the photo sizes from the zips themselves: {"<zip>|<file>": {w, h, type, bytes}}. */
export const photoSizes = (folder) => {
  const out = {};
  const add = (zipName, z) => {
    for (const name of z.names) {
      if (!/\.(jpe?g|png|webp)$/i.test(name)) continue;
      const buf = z.read(name);
      const info = imageInfo(buf);
      out[`${zipName}|${name}`] = { w: info?.w ?? null, h: info?.h ?? null, type: info?.type ?? null, bytes: buf.length };
    }
  };
  const f1 = openZip(fileSource(path.join(folder, "Folder1.zip")));
  add("Folder 1", f1);
  f1.close();
  const f2 = openZip(fileSource(path.join(folder, "Folder2.zip")));
  for (const name of f2.names.filter((n) => n.endsWith(".zip"))) add(name, openZip(bufferSource(f2.read(name))));
  f2.close();
  return out;
};

/** names.json: one name per line, so a diff shows what changed. */
export const writeNames = (file, names) => fs.writeFileSync(file, `[\n${names.map((n) => JSON.stringify(n)).join(",\n")}\n]\n`);
export const readNames = (dir = DIR) => JSON.parse(fs.readFileSync(path.join(dir, "names.json"), "utf8"));

// ---------------------------------------------------------------------------------------------
// Batch files

export const batchFile = (n, dir = DIR) => path.join(dir, `batch-${String(n).padStart(2, "0")}.json`);
export const readBatch = (n, dir = DIR) => {
  const file = batchFile(n, dir);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
};
export const batchNumbers = (dir = DIR) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .map((f) => /^batch-(\d+)\.json$/.exec(f)?.[1])
        .filter(Boolean)
        .map(Number)
        .sort((a, b) => a - b)
    : [];

/** "500 g" -> "500g", "1.5 L" -> "1-5l": the size part of a slug. */
export const sizeSlugPart = (unit) =>
  String(unit)
    .toLowerCase()
    .replace(/(\d)\.(\d)/g, "$1-$2")
    .replace(/(\d)\s+(g|kg|ml|l|pcs?|pc|set|pack|m)\b/g, "$1$2")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
export const slugify = (s) =>
  String(s)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/'/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const CONFIDENCE = ["high", "medium", "low"];
export const GST_RATES = [0, 5, 18, 40]; // the rates since 22 Sep 2025
// Sizes sold as a set, a pack or by the metre ("1 set", "1 pack", "30 m", catalogdata build, 26 Nov
// 2026): the catalogue has 36 such products, and a name of the set could not be linked to them while
// the check refused their unit.
const UNIT = /^\d+(\.\d+)?\s?(g|kg|ml|L|pc|pcs|bunch|dozen|sheets|rolls|tabs|caps|sachet|sachets|set|sets|pack|packs|m)$|^(pack of \d+|\d+ x \d+(\.\d+)?\s?(g|kg|ml|L|pc|pcs))$/i;
/** Why an entry stays off the active lists until a person checks it (park.kind). */
export const PARK_KINDS = { licence_check: "needs a licence check" };
const BASIS_FIELDS = ["name", "subcategory", "description", "is_veg", "tax_rate", "tags"];

/**
 * Problems in a batch file (an empty list when it is right). ctx: { names (names.json), subcategories
 * (Set of slugs), catalogue ([{slug, name, unit_label}]), taken (Map slug -> where, across batches) }.
 */
export const checkBatch = (batch, ctx) => {
  const errors = [];
  const bad = (at, m) => errors.push(`batch ${batch?.batch} ${at}: ${m}`);
  if (!batch || batch.set !== SET || !Number.isInteger(batch.batch) || !Array.isArray(batch.entries)) return [`not an ${SET} batch file`];
  const names = new Map(ctx.names.filter((n) => n.batch === batch.batch).map((n) => [n.label, n]));
  const cat = new Map(ctx.catalogue.map((p) => [p.slug, p]));
  const seenLabels = new Set();
  for (const [i, e] of batch.entries.entries()) {
    const at = `#${i + 1} ${e?.label ?? ""}`;
    const n = names.get(e.label);
    if (!n) {
      bad(at, "label is not a name of this batch in names.json (copy it exactly)");
      continue;
    }
    if (seenLabels.has(e.label)) bad(at, "label twice");
    seenLabels.add(e.label);
    if (e.zip !== n.zip || e.file !== n.file) bad(at, "zip and file must be the name's photo in names.json");
    if (e.skip) {
      if (typeof e.skip !== "string" || e.skip.length < 10) bad(at, "skip must say why");
      continue;
    }
    if (e.same_as) {
      if (!batch.entries.some((x) => x.slug === e.same_as && x.sizes) && !ctx.productSlugs?.has(e.same_as)) bad(at, `same_as ${e.same_as} is not a product of this batch or an earlier one`);
      continue;
    }
    if (typeof e.slug !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.slug)) bad(at, "slug must be lowercase kebab-case");
    ctx.productSlugs?.add(e.slug);
    if (typeof e.name !== "string" || e.name.length < 3 || e.name.length > 90) bad(at, "name must be 3-90 characters");
    if (e.brand !== null && (typeof e.brand !== "string" || !e.brand.trim())) bad(at, "brand must be a name or null");
    if (!ctx.subcategories.has(e.subcategory)) bad(at, `unknown subcategory ${e.subcategory}`);
    if (typeof e.description !== "string" || e.description.length < 40 || e.description.length > 300) bad(at, "description must be 40-300 characters");
    if (![true, false, null].includes(e.is_veg)) bad(at, "is_veg must be true, false or null");
    if (!GST_RATES.includes(e.tax_rate)) bad(at, `tax_rate must be one of ${GST_RATES.join(", ")}`);
    if (!Array.isArray(e.tags) || e.tags.length < 2 || e.tags.some((t) => typeof t !== "string" || t !== t.toLowerCase())) bad(at, "tags: 2 or more lowercase words");
    if (!["known", "likely", "doubtful"].includes(e.exists)) bad(at, "exists must be known, likely or doubtful");
    for (const f of BASIS_FIELDS) {
      const b = e.basis?.[f];
      if (!b || typeof b.source !== "string" || !b.source || !CONFIDENCE.includes(b.confidence)) bad(at, `basis.${f} needs a source and a confidence (high, medium, low)`);
    }
    if (!Array.isArray(e.sizes) || !e.sizes.length) {
      bad(at, "at least one size");
      continue;
    }
    const units = new Set();
    for (const s of e.sizes) {
      const sat = `${at} ${s.unit_label}`;
      if (typeof s.unit_label !== "string" || !UNIT.test(s.unit_label)) bad(sat, "unit_label like 500 g, 1 kg, 1 L, 200 ml, 6 pcs, Pack of 3, 1 set, 1 pack, 30 m");
      if (units.has(String(s.unit_label).toLowerCase())) bad(sat, "size twice");
      units.add(String(s.unit_label).toLowerCase());
      if (!Number.isInteger(s.mrp) || s.mrp < 500 || s.mrp > 5_000_000) bad(sat, "mrp: integer paise, 500 to 5000000");
      if (!Number.isInteger(s.price) || s.price <= 0 || s.price > s.mrp) bad(sat, "price: integer paise, not above mrp");
      if (typeof s.source !== "string" || !s.source || !CONFIDENCE.includes(s.confidence)) bad(sat, "each size needs a source and a confidence");
      if (typeof s.slug !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.slug)) bad(sat, "size slug must be kebab-case");
      if (s.existing) {
        const p = cat.get(s.slug);
        if (!p) bad(sat, `existing product ${s.slug} is not in the catalogue`);
        else {
          if (p.unit_label.toLowerCase() !== String(s.unit_label).toLowerCase()) bad(sat, `existing ${s.slug} is ${p.unit_label}`);
          if (p.name !== e.name) bad(sat, `a product with an existing size keeps its name "${p.name}" (sizes of one product share it)`);
        }
      } else if (cat.has(s.slug)) bad(sat, `slug ${s.slug} is a catalogue product: mark it existing or choose another`);
      const where = ctx.taken.get(s.slug);
      if (where && where !== at) bad(sat, `slug ${s.slug} also at ${where}`);
      ctx.taken.set(s.slug, at);
    }
    if (e.existing_slug && !e.sizes.some((s) => s.existing && s.slug === e.existing_slug)) bad(at, "existing_slug must be one of its sizes, marked existing");
    if (e.park !== undefined && (!e.park || !PARK_KINDS[e.park.kind] || typeof e.park.reason !== "string" || e.park.reason.length < 5))
      bad(at, `park must be {"kind": ${Object.keys(PARK_KINDS).map((k) => `"${k}"`).join(" or ")}, "reason": "<plain words>"}`);
    // The sizes of one product are found by brand and name (Sizes > Find sizes): two products with one
    // name would become one product, so a name is used once, and a catalogue product's name only by a
    // name linked to it.
    const nk = `${brandKey(e.brand ?? "")}|${String(e.name).toLowerCase()}`;
    const other = ctx.productNames?.get(nk);
    if (other && other !== at) bad(at, `name "${e.name}" also at ${other}`);
    ctx.productNames?.set(nk, at);
    const clash = ctx.catalogue.find((p) => p.name.toLowerCase() === String(e.name).toLowerCase() && brandKey(p.brand ?? "") === brandKey(e.brand ?? "") && !e.sizes.some((s) => s.existing && s.slug === p.slug));
    if (clash) bad(at, `name "${e.name}" is the catalogue product ${clash.slug}: link it (a size marked existing) or choose another name`);
  }
  for (const label of names.keys()) if (!seenLabels.has(label)) bad(label, "name of this batch missing from the file");
  return errors;
};

/** The catalogue as the checks and the matcher need it (pinned products and products/*.json). */
export const loadCatalogue = () => {
  const cat = path.join(ROOT, "supabase", "catalog");
  const files = fs.readdirSync(path.join(cat, "products")).filter((f) => f.endsWith(".json"));
  const all = [JSON.parse(fs.readFileSync(path.join(cat, "pinned.json"), "utf8")), ...files.map((f) => JSON.parse(fs.readFileSync(path.join(cat, "products", f), "utf8")))].flat();
  const seen = new Set();
  return all.filter((p) => !seen.has(p.slug) && seen.add(p.slug));
};
export const loadSubcategories = () => {
  const a = JSON.parse(fs.readFileSync(path.join(ROOT, "supabase", "catalog", "assortment.json"), "utf8"));
  return new Set(a.departments.flatMap((d) => d.categories.flatMap((c) => c.subcategories.filter((s) => s.slug && !s.is_all).map((s) => s.slug))));
};

/** Checks every batch file; returns the problems. */
export const checkAll = (dir = DIR) => {
  const ctx = { names: readNames(dir), subcategories: loadSubcategories(), catalogue: loadCatalogue(), taken: new Map(), productNames: new Map(), productSlugs: new Set() };
  return batchNumbers(dir).flatMap((n) => checkBatch(readBatch(n, dir), ctx));
};

// ---------------------------------------------------------------------------------------------
// What a batch gives the import

/**
 * The products of a batch: one per entry that is neither skipped nor the same as another, with its
 * photo and its sizes as rows for the admin CSV import (staff_import_products: slug, name, brand,
 * subcategories, unit_label, mrp, price, tax_rate, description, tags, is_veg, orderable, is_active).
 * A size that is an existing catalogue product has no row: that product is kept as it is.
 */
export const batchProducts = (batch) =>
  batch.entries
    .filter((e) => !e.skip && !e.same_as)
    .map((e) => ({
      label: e.label,
      slug: e.slug,
      name: e.name,
      photo: e.file ? { zip: e.zip, file: e.file, review: e.photo?.review ?? null, result: e.result } : null,
      // Kept off the active lists until a person checks it (the import parks it on the backup lists).
      park: e.park ?? null,
      sizes: e.sizes.map((s) => ({
        slug: s.slug,
        unit_label: s.unit_label,
        existing: Boolean(s.existing),
        row: s.existing
          ? null
          : {
              slug: s.slug,
              name: e.name,
              brand: e.brand,
              subcategories: [e.subcategory],
              unit_label: s.unit_label,
              mrp: s.mrp,
              price: s.price,
              tax_rate: e.tax_rate,
              description: e.description,
              tags: e.tags,
              is_veg: e.is_veg,
              orderable: true,
              is_active: true,
            },
      })),
    }));

// ---------------------------------------------------------------------------------------------
// The match report

const esc = (s) => String(s ?? "").replace(/\|/g, "\\|");
export const matchReport = (names, catalogue, knownBrands) => {
  const parsed = names.map((n) => ({ ...n, ...parseLabel(n.label, knownBrands) }));
  const { byKey, conflicts } = matchCatalogue(parsed, catalogue);
  const counts = { match: 0, possible: 0, conflict: 0, none: 0 };
  for (const r of Object.values(byKey)) counts[r.status]++;
  const review = { approximate: 0, representative: 0, small: 0 };
  for (const n of names) {
    const why = photoReview({ file: n.file, result: n.result, w: n.w, h: n.h });
    if (why) review[why]++;
  }
  const lines = [
    `# images-v1: names against the catalogue`,
    ``,
    `Generated by \`node scripts/catalog/images-v1.mjs match\`. ${names.length} names (spellings of one name counted once).`,
    ``,
    `| | Names |`,
    `|---|---|`,
    `| Match a catalogue product (same brand, product and variant) | ${counts.match} |`,
    `| Possible match (the name says more than the product): a person decides | ${counts.possible} |`,
    `| Conflict (two names on one product, or one name on two): nothing linked | ${counts.conflict} |`,
    `| New products | ${counts.none} |`,
    `| Photo Matched or Folder 1 (used) | ${names.filter((n) => n.file && !photoReview({ file: n.file, result: n.result, w: n.w, h: n.h })).length} |`,
    `| Photo to review: Approximate / Representative / small (under ${SMALL_PX} px) | ${review.approximate} / ${review.representative} / ${review.small} |`,
    `| No photo (Missing) | ${names.filter((n) => !n.file).length} |`,
    ``,
    `A product that already has a photo also goes to the review sheet when the set brings another one`,
    `(which is better: keep or replace); the import decides that against the database.`,
    ``,
    `## Matches`,
    ``,
    `| Batch | Name | Catalogue product(s) |`,
    `|---|---|---|`,
    ...parsed.filter((n) => byKey[n.key].status === "match").map((n) => `| ${n.batch} | ${esc(n.label)} | ${byKey[n.key].slugs.join(", ")} |`),
    ``,
    `## Conflicts`,
    ``,
    `| Catalogue product(s) | Names |`,
    `|---|---|`,
    ...conflicts.map((c) => `| ${esc(c.slug)} | ${c.keys.map((k) => esc(names.find((n) => n.key === k)?.label)).join("<br>")} |`),
    ``,
    `## Possible matches`,
    ``,
    `| Batch | Name | Catalogue product(s) it might be |`,
    `|---|---|---|`,
    ...parsed.filter((n) => byKey[n.key].status === "possible").map((n) => `| ${n.batch} | ${esc(n.label)} | ${byKey[n.key].possible.join(", ")} |`),
    ``,
    `## Photos for the owner's review sheet`,
    ``,
    `| Batch | Name | Why |`,
    `|---|---|---|`,
    ...names
      .map((n) => [n, photoReview({ file: n.file, result: n.result, w: n.w, h: n.h })])
      .filter(([, why]) => why)
      .map(([n, why]) => `| ${n.batch} | ${esc(n.label)} | ${why}${why === "small" ? ` (${n.w} x ${n.h})` : n.details ? `: ${esc(n.details)}` : ""} |`),
    ``,
  ];
  const json = Object.fromEntries(parsed.map((n) => [n.label, { batch: n.batch, brand: n.brand, product: n.product, variant: n.variant, ...byKey[n.key] }]));
  return { markdown: lines.join("\n"), json, counts };
};

/** Brands the set and the assortment know (for names written without a dash after the brand). */
export const knownBrands = (names) => {
  const a = JSON.parse(fs.readFileSync(path.join(ROOT, "supabase", "catalog", "assortment.json"), "utf8"));
  const set = new Set(a.departments.flatMap((d) => d.categories.flatMap((c) => c.subcategories.flatMap((s) => s.families.flatMap((f) => f.brands)))));
  for (const n of names) {
    const parts = splitLabel(n.label);
    if (parts.length >= 3) set.add(parts[0]);
  }
  return [...set];
};

// ---------------------------------------------------------------------------------------------
// Command line

const arg = (args, flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
};

const main = (argv) => {
  const [cmd, ...args] = argv;
  if (cmd === "plan") {
    const rowsFile = arg(args, "--rows");
    const zips = arg(args, "--zips");
    if (!rowsFile || !zips) throw new Error("Use: images-v1.mjs plan --rows <zip-rows.json> --zips <folder with Folder1.zip and Folder2.zip>");
    const names = planNames(JSON.parse(fs.readFileSync(rowsFile, "utf8")), photoSizes(zips));
    fs.mkdirSync(DIR, { recursive: true });
    writeNames(path.join(DIR, "names.json"), names);
    console.log(`${names.length} names in ${Math.ceil(names.length / BATCH_SIZE)} batches: ${path.relative(ROOT, path.join(DIR, "names.json"))}`);
  } else if (cmd === "match") {
    const names = readNames();
    const { markdown, json, counts } = matchReport(names, loadCatalogue(), knownBrands(names));
    fs.writeFileSync(path.join(DIR, "MATCHES.md"), markdown);
    fs.writeFileSync(path.join(DIR, "matches.json"), `{\n${Object.entries(json).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}\n`);
    console.log(`match ${counts.match}, possible ${counts.possible}, conflict ${counts.conflict}, new ${counts.none}: ${path.relative(ROOT, path.join(DIR, "MATCHES.md"))}`);
  } else if (cmd === "check") {
    const errors = checkAll();
    if (errors.length) {
      console.error(errors.slice(0, 200).join("\n"));
      console.error(`\n${errors.length} problem(s).`);
      process.exitCode = 1;
    } else console.log(`OK: batches ${batchNumbers().join(", ") || "(none)"}.`);
  } else {
    console.log("Use: node scripts/catalog/images-v1.mjs plan --rows <zip-rows.json> --zips <folder> | match | check");
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
