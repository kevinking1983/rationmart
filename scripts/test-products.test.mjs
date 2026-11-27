// node --test: the products the automatic tests order (tests/e2e, tests/apps) are pinned catalogue
// products with a photo (testset build, 26 Nov 2026: a product without a photo is never shown to
// customers, so a browser test naming one could never find it). pinned.json fixes their prices; the
// seed gives each its photo.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/** The product names the tests order or look up: addToCart / placeCashOrder / catalog.search / the Console's product field. */
export const namedProducts = (text) => {
  const out = new Set();
  for (const re of [/(?:addToCart|placeCashOrder)\(page, "([^"]+)"/g, /catalog\.search\([^,]+, "([^"]+)"\)/g, /getByLabel\("Product"[^)]*\)\.fill\("([^"]+)"\)/g])
    for (const m of text.matchAll(re)) out.add(m[1]);
  return [...out];
};

test("the names are read from the tests' own calls", () => {
  assert.deepEqual(namedProducts('await addToCart(page, "Toor Dal", 2); placeCashOrder(page, "Toned Milk"); catalog.search(store.id, "Brown Bread")'), ["Toor Dal", "Toned Milk", "Brown Bread"]);
  assert.deepEqual(namedProducts('page.getByLabel("Product", { exact: true }).fill("Toor Dal")'), ["Toor Dal"]);
});

test("every product the browser tests and app journeys name is pinned, with a photo in the seed", () => {
  const files = [...fs.readdirSync(path.join(ROOT, "tests", "e2e")).map((f) => `tests/e2e/${f}`), ...fs.readdirSync(path.join(ROOT, "tests", "apps")).map((f) => `tests/apps/${f}`)]
    .filter((f) => /\.(ts|mjs)$/.test(f));
  const names = [...new Set(files.flatMap((f) => namedProducts(read(f))))].sort();
  assert.deepEqual(names, ["Brown Bread", "Toned Milk", "Toor Dal"], "the tests order these (add a new one to pinned.json first)");
  const pinned = JSON.parse(read("supabase/catalog/pinned.json"));
  const seed = read("supabase/seeds/catalog.sql");
  for (const name of names) {
    const p = pinned.find((x) => x.name === name);
    assert.ok(p, `${name} is in supabase/catalog/pinned.json (fixed price)`);
    assert.ok(p.image && p.orderable, `${name} has a photo source and is orderable`);
    const row = seed.split("\n").find((l) => l.includes(`'${p.slug}', `) && l.includes(`'${name}', `));
    assert.ok(row, `${name} is in the seed`);
    assert.match(row, /array\['https:\/\/[^']+'\]::text\[\]/, `${name} has its photo in the seed`);
  }
});
