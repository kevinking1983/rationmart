#!/usr/bin/env node
/**
 * Photo finder: up to 6 openly licensed candidate photos for each product named in
 * supabase/catalog/photo-wanted.txt (one slug per line), from several sources, for a person to
 * choose from on contact sheets. Only photos licensed for commercial use are taken, each with the
 * credit its licence asks for. Never retailer or brand websites: a public photo is not a licensed one.
 *
 *   Wikimedia Commons   free licences only (CC0, public domain, CC BY, CC BY-SA)
 *   Openverse           Creative Commons search across Flickr and other collections (commercial use)
 *   Pexels              when PEXELS_API_KEY is set (free key, pexels.com/api)
 *   Unsplash            when UNSPLASH_ACCESS_KEY is set (free key, unsplash.com/developers)
 *
 * Writes photo-finder/candidates.json ({ slug: [candidate] }) after every product, so a run that is
 * stopped keeps what it found, and a new run skips products already there (FRESH=1 starts over);
 * scripts/photos/candidate-sheets.py turns it into contact sheets. Runs in GitHub Actions
 * ("Photo finder"), which has open internet.
 *   node scripts/photos/find.mjs
 */
import fs from "node:fs";
import path from "node:path";
import * as lib from "./lib.mjs";

const OUT = path.join(lib.ROOT, "photo-finder");
const PER_PRODUCT = 6;
const wanted = fs.readFileSync(process.env.PHOTO_WANTED ?? path.join(lib.CAT, "photo-wanted.txt"), "utf8").split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("#"));
const catalog = new Map(lib.loadCatalog().map((p) => [p.slug, p]));
const rejects = lib.readIf(lib.REJECTS, {});

// "Toor Dal (Loose)" -> "toor dal"; "Local Bakery Ladi Pav" -> "ladi pav"; "Scrub Pad (Unbranded)" -> "scrub pad".
const plain = (name) => name.replace(/\((loose|unbranded|white|brown|country|free-range)\)/gi, (m) => (/loose|unbranded/i.test(m) ? "" : m.slice(1, -1))).replace(/\b(local bakery|local|organic)\b/gi, "").replace(/\s+/g, " ").trim().toLowerCase();
const queriesFor = (p) => {
  const base = plain(p.name);
  const english = (p.image?.wiki ?? "").replace(/\s*\(.*\)$/, "").toLowerCase();
  return [...new Set([base, english && english !== base ? english : null, ...p.tags.filter((t) => t !== "loose" && t.split(" ").length <= 3).slice(0, 2)].filter(Boolean))];
};

// Titles that show something other than the product as sold.
const NOT_IT = /\b(plant|plants|tree|trees|field|farm|orchard|crop|growing|flower|flowers|blossom|drawing|illustration|diagram|botanical|herbarium|painting|map|logo|label|advert|advertisement|poster|museum|recipe|dish|curry|cooked|served|plate|thali|restaurant|market stall)\b/i;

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

// Commons answers slowly when busy: give each search 25 s, then move on.
const withTimeout = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("timed out")), ms))]);
async function commons(q) {
  return (await commonsPace(() => withTimeout(lib.commonsSearch(q, 20), 25_000))).map((c) => ({ ...c, thumb: c.url }));
}

async function openverse(q) {
  const data = await openversePace(() => withTimeout(lib.getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license_type=commercial&page_size=20&mature=false`), 25_000));
  return (data?.results ?? [])
    .filter((r) => r.url && r.width >= 400 && r.source !== "wikimedia")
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
// Searches per product: Commons is slow, so its first two queries; Openverse one (anonymous limit).
const LIMIT = { commons: 2, openverse: 1, pexels: 3, unsplash: 3 };
fs.mkdirSync(OUT, { recursive: true });
const saved = path.join(OUT, "candidates.json");
const out = !process.env.FRESH && fs.existsSync(saved) ? JSON.parse(fs.readFileSync(saved, "utf8")) : {};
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
  const rejected = new Set(rejects[slug] ?? []);
  const lists = [];
  const queries = queriesFor(p);
  for (const [name, fn] of SOURCES) {
    for (const q of queries.slice(0, LIMIT[name])) {
      try {
        lists.push((await fn(q)).filter((c) => !rejected.has(c.url) && !NOT_IT.test(c.title)));
      } catch (e) {
        console.log(`${slug}: ${name} "${q}" failed (${e.message})`);
      }
    }
  }
  // Take turns between sources and queries so one source cannot fill every slot.
  const seen = new Set();
  const picked = [];
  for (let k = 0; picked.length < PER_PRODUCT && lists.some((l) => l.length > k); k++)
    for (const l of lists) if (l[k] && !seen.has(l[k].url) && picked.length < PER_PRODUCT) seen.add(l[k].url) && picked.push(l[k]);
  out[slug] = picked;
  save();
  console.log(`[${i}/${wanted.length}] ${p.name}: ${picked.length} candidate(s) (${queries.join(" | ")})`);
}
save();
fs.writeFileSync(path.join(OUT, "names.json"), JSON.stringify(Object.fromEntries(Object.keys(out).map((slug) => [slug, catalog.get(slug)?.name ?? slug])), null, 1));
console.log(`${Object.values(out).filter((l) => l.length).length} of ${wanted.length} products have candidates; ${Object.values(out).flat().length} photos in all.`);
