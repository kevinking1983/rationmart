#!/usr/bin/env node
/**
 * Photo finder: up to 8 openly licensed candidate photos for each product named in
 * supabase/catalog/photo-wanted.txt (one slug per line), from several sources, for a person to
 * choose from on contact sheets. Only photos licensed for commercial use are taken, each with the
 * credit its licence asks for. Never retailer or brand websites: a public photo is not a licensed one.
 *
 *   Wikimedia Commons   free licences only (CC0, public domain, CC BY, CC BY-SA)
 *   Openverse           Creative Commons search across Flickr and other collections (commercial use)
 *   Pexels              when PEXELS_API_KEY is set (free key, pexels.com/api)
 *   Unsplash            when UNSPLASH_ACCESS_KEY is set (free key, unsplash.com/developers)
 *
 * Searches come from supabase/catalog/photo-queries.json when a product has hand-written ones there,
 * otherwise from the product's name and tags. PHOTO_PER_PRODUCT sets how many candidates (8).
 *
 * Writes photo-finder/candidates.json ({ slug: [candidate] }) after every product, so a run that is
 * stopped keeps what it found, and a new run skips products already there (FRESH=1 starts over;
 * photos a product was already shown in photo-finder/previous.json are then left out);
 * scripts/photos/candidate-sheets.py turns it into contact sheets. Runs in GitHub Actions
 * ("Photo finder"), which has open internet.
 *   node scripts/photos/find.mjs
 */
import fs from "node:fs";
import path from "node:path";
import * as lib from "./lib.mjs";

const OUT = path.join(lib.ROOT, "photo-finder");
const PER_PRODUCT = Number(process.env.PHOTO_PER_PRODUCT) || 8;
const MAX_FROM_ONE_SOURCE = PER_PRODUCT - 2;
const MIN_WIDTH = 500;
const wanted = fs.readFileSync(process.env.PHOTO_WANTED ?? path.join(lib.CAT, "photo-wanted.txt"), "utf8").split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("#"));
const catalog = new Map(lib.loadCatalog().map((p) => [p.slug, p]));
const rejects = lib.readIf(lib.REJECTS, {});
const custom = lib.readIf(path.join(lib.CAT, "photo-queries.json"), {});

// "Toor Dal (Loose)" -> "toor dal"; "Local Bakery Ladi Pav" -> "ladi pav"; "Scrub Pad (Unbranded)" -> "scrub pad".
const plain = (name) => name.replace(/\((loose|unbranded|white|brown|country|free-range)\)/gi, (m) => (/loose|unbranded/i.test(m) ? "" : m.slice(1, -1))).replace(/\b(local bakery|local|organic)\b/gi, "").replace(/\s+/g, " ").trim().toLowerCase();
const englishOf = (p) => (p.image?.wiki ?? "").replace(/\s*\(.*\)$/, "").toLowerCase();
// Dry staples are photographed raw and loose ("toor dal raw"), which keeps cooked dishes out.
const isStaple = (p) => /^(atta-rice-dal|oil-ghee-masala|dry-fruits-cereals)-/.test(p.subcategories[0] ?? "");
const queriesFor = (p) => {
  if (custom[p.slug]?.queries?.length) return custom[p.slug].queries;
  const base = plain(p.name);
  const english = englishOf(p);
  return [...new Set([base, english && english !== base ? english : null, isStaple(p) ? `${base} raw` : null, ...p.tags.filter((t) => t !== "loose" && t.split(" ").length <= 3).slice(0, 2)].filter(Boolean))];
};
// How well a candidate's title and description words match the product: its own name counts most.
const scoreOf = (p, c) => {
  const title = new Set(lib.words(c.title));
  const has = (w) => title.has(w) || title.has(w.replace(/s$/, "")) || title.has(`${w}s`);
  const nameWords = lib.words(plain(p.name));
  const englishWords = lib.words(englishOf(p));
  let score = 3 * nameWords.filter(has).length + 2 * englishWords.filter(has).length;
  if (nameWords.length && nameWords.every(has)) score += 3;
  if ((c.width ?? 0) >= 1000) score += 1;
  return score;
};

// Titles that show something other than the product as sold.
const NOT_IT = /\b(plant|plants|tree|trees|field|farm|orchard|crop|growing|flower|flowers|blossom|drawing|illustration|diagram|botanical|herbarium|painting|map|logo|label|advert|advertisement|poster|museum|recipe|dish|curry|cooked|served|plate|thali|restaurant|market stall)\b/gi;
// A title is skipped for one of those words unless the product's searches or its "allow" list use it
// (a garland is flowers; lemongrass is sold as the plant).
const notIt = (p, queries, title) => {
  const ok = new Set([...(custom[p.slug]?.allow ?? []), ...queries.flatMap((q) => q.toLowerCase().split(/\s+/))]);
  return [...String(title).matchAll(NOT_IT)].some((m) => !ok.has(m[0].toLowerCase()));
};

const throttle = (ms) => {
  let next = 0;
  return async (fn) => {
    const wait = next - Date.now();
    if (wait > 0) await lib.sleep(wait);
    next = Date.now() + ms;
    return fn();
  };
};
const commonsPace = throttle(1_000);
const openversePace = throttle(3_500); // anonymous: 20 requests a minute

// Commons answers slowly when busy: give each search a minute, then move on.
const withTimeout = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("timed out")), ms))]);
async function commons(q) {
  return (await commonsPace(() => withTimeout(lib.commonsSearch(q, 30), 60_000))).map((c) => ({ ...c, thumb: c.url }));
}

async function openverse(q) {
  const data = await openversePace(() => withTimeout(lib.getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license_type=commercial&page_size=20&mature=false`), 60_000));
  return (data?.results ?? [])
    .filter((r) => r.url && r.width >= MIN_WIDTH && r.source !== "wikimedia")
    .map((r) => {
      const lic = r.license === "cc0" ? "CC0" : r.license === "pdm" ? "Public domain" : `CC ${r.license.toUpperCase()} ${r.license_version ?? ""}`.trim();
      const where = r.provider ?? r.source ?? "Openverse";
      return { title: r.title ?? "", url: r.url, thumb: r.thumbnail ?? r.url, page: r.foreign_landing_url, license: lic, credit: `Photo: ${(r.creator ?? "Unknown author").slice(0, 80)}, ${lic}, via ${where[0].toUpperCase()}${where.slice(1)}`, source: `openverse:${where}`, width: r.width, height: r.height };
    });
}

async function pexels(q) {
  if (!process.env.PEXELS_API_KEY) return [];
  const res = await fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=10`, { headers: { Authorization: process.env.PEXELS_API_KEY } });
  if (!res.ok) return [];
  return ((await res.json()).photos ?? []).map((ph) => ({ title: ph.alt ?? "", url: ph.src.large2x ?? ph.src.large, thumb: ph.src.medium, page: ph.url, license: "Pexels licence", credit: `Photo: ${ph.photographer} on Pexels`, source: "pexels", width: ph.width, height: ph.height }));
}

async function unsplash(q) {
  if (!process.env.UNSPLASH_ACCESS_KEY) return [];
  const res = await fetch(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=10&content_filter=high`, { headers: { Authorization: `Client-ID ${process.env.UNSPLASH_ACCESS_KEY}` } });
  if (!res.ok) return [];
  return ((await res.json()).results ?? []).map((ph) => ({ title: ph.alt_description ?? "", url: `${ph.urls.raw}&w=1200&q=80&fm=jpg`, thumb: ph.urls.small, page: `${ph.links.html}?utm_source=ration&utm_medium=referral`, license: "Unsplash licence", credit: `Photo: ${ph.user.name} on Unsplash`, source: "unsplash", width: ph.width, height: ph.height, download: ph.links.download_location }));
}

const SOURCES = [["commons", commons], ["openverse", openverse], ["pexels", pexels], ["unsplash", unsplash]];
// Searches per product: every query on Commons, Pexels and Unsplash; Openverse's anonymous limit
// (200 a day) allows one, with the item's standard English name when it has one.
const LIMIT = { commons: 5, openverse: 1, pexels: 3, unsplash: 3 };
fs.mkdirSync(OUT, { recursive: true });
const saved = path.join(OUT, "candidates.json");
const out = !process.env.FRESH && fs.existsSync(saved) ? JSON.parse(fs.readFileSync(saved, "utf8")) : {};
// Starting over: what each product was shown last time was not chosen, so look for different photos.
const previous = process.env.FRESH ? lib.readIf(path.join(OUT, "previous.json"), {}) : {};
const save = () => fs.writeFileSync(saved, JSON.stringify(out, null, 1));
let i = 0;
for (const slug of wanted) {
  const p = catalog.get(slug);
  i++;
  if (!p) {
    console.log(`${slug}: not in the catalogue, skipped`);
    continue;
  }
  if (out[slug]?.length) continue;
  const rejected = new Set([...(rejects[slug] ?? []), ...(previous[slug] ?? []).map((c) => c.url)]);
  const lists = [];
  const queries = queriesFor(p);
  for (const [name, fn] of SOURCES) {
    // Hand-written searches are few products, so Openverse can take two of them.
    const qs = name !== "openverse" ? queries.slice(0, LIMIT[name]) : custom[slug]?.queries?.length ? queries.slice(0, 2) : [englishOf(p) || queries[0]];
    for (const q of qs) {
      try {
        lists.push((await fn(q)).filter((c) => !rejected.has(c.url) && !notIt(p, queries, c.title) && (c.width ?? MIN_WIDTH) >= MIN_WIDTH));
      } catch (e) {
        console.log(`${slug}: ${name} "${q}" failed (${e.message})`);
      }
    }
  }
  // Best matches first (each source's own ranking breaks ties), no more than six from one source.
  const seen = new Set();
  const all = [];
  for (const l of lists) l.forEach((c, rank) => !seen.has(c.url) && seen.add(c.url) && all.push({ c, rank, score: scoreOf(p, c) }));
  all.sort((a, b) => b.score - a.score || a.rank - b.rank);
  const perSource = {};
  const picked = [];
  for (const { c } of all) {
    const src = c.source.split(":")[0];
    if (picked.length >= PER_PRODUCT || (perSource[src] ?? 0) >= MAX_FROM_ONE_SOURCE) continue;
    perSource[src] = (perSource[src] ?? 0) + 1;
    picked.push(c);
  }
  out[slug] = picked;
  save();
  console.log(`[${i}/${wanted.length}] ${p.name}: ${picked.length} candidate(s) (${queries.join(" | ")})`);
}
save();
fs.writeFileSync(path.join(OUT, "names.json"), JSON.stringify(Object.fromEntries(Object.keys(out).map((slug) => [slug, catalog.get(slug)?.name ?? slug])), null, 1));
console.log(`${Object.values(out).filter((l) => l.length).length} of ${wanted.length} products have candidates; ${Object.values(out).flat().length} photos in all.`);
