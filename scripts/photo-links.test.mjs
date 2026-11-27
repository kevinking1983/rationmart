// Photo links of the catalogue (photosoffline, 27 Nov 2026): Wikimedia's API names some thumbnails on
// thumb.wikimedia.org, which browsers and the website's image server do not load. The photo tools
// (scripts/photos/lib.mjs and the generators using it) always write the same path on
// upload.wikimedia.org, the catalogue files and the seed hold no thumb.wikimedia.org link, and the
// test system's photo copy tries the other addresses of a file (wikimediaAlternatives).
// Run: node --test scripts/photo-links.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as lib from "./photos/lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const THUMB = "https://thumb.wikimedia.org/wikipedia/commons/thumb/0/01/ChampignonMushroom.jpg/500px-ChampignonMushroom.jpg?utm_source=commons.wikimedia.org";

test("a thumb.wikimedia.org link becomes the same path on upload.wikimedia.org; other links stay", () => {
  assert.equal(lib.wikimediaUploadUrl(THUMB), THUMB.replace("https://thumb.", "https://upload."));
  for (const u of ["https://upload.wikimedia.org/wikipedia/commons/d/de/Bananavarieties.jpg", "https://images.openfoodfacts.org/images/products/890/1.400.jpg", null, undefined])
    assert.equal(lib.wikimediaUploadUrl(u), u);
});

test("the addresses tried for a Wikimedia photo: same path on upload, the original, then 1280 and 960 px", () => {
  assert.deepEqual(lib.wikimediaAlternatives(THUMB), [
    THUMB.replace("https://thumb.", "https://upload."),
    "https://upload.wikimedia.org/wikipedia/commons/0/01/ChampignonMushroom.jpg",
    "https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/ChampignonMushroom.jpg/1280px-ChampignonMushroom.jpg",
    "https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/ChampignonMushroom.jpg/960px-ChampignonMushroom.jpg",
  ]);
  // An original (with Wikimedia's tracking query) is tried once, then its thumbnails.
  assert.deepEqual(lib.wikimediaAlternatives("https://upload.wikimedia.org/wikipedia/commons/7/7f/Masoor_dal.jpg?utm_source=x"), [
    "https://upload.wikimedia.org/wikipedia/commons/7/7f/Masoor_dal.jpg?utm_source=x",
    "https://upload.wikimedia.org/wikipedia/commons/thumb/7/7f/Masoor_dal.jpg/1280px-Masoor_dal.jpg",
    "https://upload.wikimedia.org/wikipedia/commons/thumb/7/7f/Masoor_dal.jpg/960px-Masoor_dal.jpg",
  ]);
  // A drawing's thumbnails are PNG files.
  assert.equal(lib.wikimediaAlternatives("https://upload.wikimedia.org/wikipedia/commons/a/ab/Leaf.svg")[1], "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Leaf.svg/1280px-Leaf.svg.png");
  assert.deepEqual(lib.wikimediaAlternatives("https://images.openfoodfacts.org/a.jpg"), ["https://images.openfoodfacts.org/a.jpg"]);
});

test("a Commons candidate never carries a thumb.wikimedia.org link", () => {
  const c = lib.commonsCandidate({
    title: "File:ChampignonMushroom.jpg",
    imageinfo: [{ mime: "image/jpeg", thumburl: THUMB, url: "https://upload.wikimedia.org/wikipedia/commons/0/01/ChampignonMushroom.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:ChampignonMushroom.jpg", width: 800, height: 600, extmetadata: { LicenseShortName: { value: "CC BY-SA 4.0" }, Artist: { value: "Someone" } } }],
  });
  assert.equal(c.url, lib.wikimediaUploadUrl(THUMB));
});

test("the image policy hands out upload.wikimedia.org links, and a rejection on either host still counts", () => {
  const p = { slug: "mushroom", name: "Mushroom", brand: null, subcategories: ["vegetables-fruits-fresh-vegetables"], tags: [], image: { wiki: "Mushroom" } };
  const upload = lib.wikimediaUploadUrl(THUMB);
  const images = { "wiki:Mushroom": { url: THUMB, credit: "c", source: "wikimedia" } };
  assert.equal(lib.imageResolver([p], { images, overrides: {}, auto: {}, rejects: {} })(p).url, upload);
  assert.equal(lib.imageResolver([p], { images, overrides: {}, auto: {}, rejects: { mushroom: [upload] } })(p), null);
  assert.equal(lib.imageResolver([p], { images: { "wiki:Mushroom": { url: upload } }, overrides: {}, auto: {}, rejects: { mushroom: [THUMB] } })(p), null);
  assert.equal(lib.imageResolver([p], { images: {}, overrides: { mushroom: { url: THUMB, credit: "c" } }, auto: {}, rejects: {} })(p).url, upload);
});

test("the photo tools read Commons thumbnails only through wikimediaUploadUrl", () => {
  for (const dir of ["scripts/photos", "scripts/catalog"])
    for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((x) => x.endsWith(".mjs")))
      for (const line of fs.readFileSync(path.join(ROOT, dir, f), "utf8").split("\n"))
        if (/\bthumburl\b/.test(line) && !/^\s*(\/\/|\*)/.test(line)) assert.match(line, /wikimediaUploadUrl\(/, `${dir}/${f}: ${line.trim()}`);
});

test("no catalogue file, seed or tracker links thumb.wikimedia.org", () => {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(json|csv|sql)$/.test(e.name)) files.push(full);
    }
  };
  walk(path.join(ROOT, "supabase/catalog"));
  files.push(path.join(ROOT, "supabase/seeds/catalog.sql"));
  for (const f of files) assert.ok(!fs.readFileSync(f, "utf8").includes("thumb.wikimedia.org"), `${path.relative(ROOT, f)} links thumb.wikimedia.org`);
});
