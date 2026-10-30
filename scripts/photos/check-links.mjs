#!/usr/bin/env node
/**
 * Photo link check: loads every product and category photo the catalogue can put on a product
 * (the catalogue seed, image-overrides.json, approved photos in visual-audit.json and the loose-list
 * migration) the way a browser would, and reports the ones that do not load as an image.
 * Writes photo-check/report.json ({ url: { ok, status, type, slugs } }) and photo-check/report.md.
 * Runs in GitHub Actions ("Photo link check"), which has open internet.
 *   node scripts/photos/check-links.mjs
 */
import fs from "node:fs";
import path from "node:path";
import * as lib from "./lib.mjs";

const OUT = path.join(lib.ROOT, "photo-check");
const urls = new Map(); // url -> Set of slugs (or "category:<slug>")
const add = (url, who) => {
  // Credit lines carry the author's page (flickr.com/photos/..., commons.wikimedia.org/wiki/...): not photos.
  if (!/^https:\/\//.test(url ?? "") || /^https:\/\/(www\.flickr\.com|commons\.wikimedia\.org\/wiki)\//.test(url)) return;
  if (!urls.has(url)) urls.set(url, new Set());
  urls.get(url).add(who);
};

for (const [slug, o] of Object.entries(lib.readIf(lib.OVERRIDES, {}))) add(o.url, slug);
for (const [slug, a] of Object.entries(lib.readIf(path.join(lib.CAT, "visual-audit.json"), {}))) if (a.status === "APPROVED") add(a.url, slug);

// The seed: products (slug first, images array later on the row) and categories (image_url).
const seed = fs.readFileSync(path.join(lib.ROOT, "supabase/seeds/catalog.sql"), "utf8");
for (const line of seed.split("\n")) {
  const found = line.match(/https:\/\/[^'"\s}]+/g);
  if (!found) continue;
  const slug = line.match(/\(\s*(?:'[^']*',\s*)?'([a-z0-9-]+)'/)?.[1] ?? "seed";
  for (const u of found) add(u.replace(/[),]+$/, ""), slug);
}
const loose = fs.readFileSync(path.join(lib.ROOT, "supabase/migrations/0045_loose_default_lists.sql"), "utf8");
for (const m of loose.matchAll(/\('([a-z0-9-]+)',\s*'(https:\/\/[^']+)'/g)) add(m[2], m[1]);

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
async function check(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "image/avif,image/webp,image/*,*/*;q=0.8", Referer: "https://ration.in/" }, redirect: "follow", signal: AbortSignal.timeout(30_000) });
      const type = res.headers.get("content-type") ?? "";
      await res.arrayBuffer().catch(() => null);
      if (res.status === 429 || res.status >= 500) {
        await lib.sleep(5_000 * (attempt + 1));
        if (attempt < 2) continue;
      }
      return { ok: res.ok && type.startsWith("image/"), status: res.status, type };
    } catch (e) {
      if (attempt === 2) return { ok: false, status: 0, type: String(e.message ?? e).slice(0, 80) };
      await lib.sleep(3_000);
    }
  }
}

fs.mkdirSync(OUT, { recursive: true });
const list = [...urls.keys()];
const report = {};
let done = 0;
// A few at a time, gently: image hosts limit bursts.
const queue = [...list];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const url = queue.shift();
      report[url] = { ...(await check(url)), slugs: [...urls.get(url)] };
      if (++done % 100 === 0) console.log(`${done}/${list.length}`);
      await lib.sleep(250);
    }
  }),
);
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 1));
const bad = Object.entries(report).filter(([, r]) => !r.ok);
const md = [`# Photo link check`, ``, `${list.length} photo links checked, ${bad.length} do not load as an image.`, ``, `| Status | Type / error | Used by | Link |`, `| --- | --- | --- | --- |`, ...bad.map(([u, r]) => `| ${r.status} | ${r.type} | ${r.slugs.slice(0, 4).join(", ")} | ${u} |`)].join("\n");
fs.writeFileSync(path.join(OUT, "report.md"), md + "\n");
console.log(`${list.length} links, ${bad.length} broken.`);
