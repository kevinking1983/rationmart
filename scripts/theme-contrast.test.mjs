// The redesign's palette (packages/shared/src/theme/scheme.ts): every pair that carries text reads at
// WCAG 4.5:1 in light and in dark, both colour sets have the same names, and the website's and the
// Console's CSS variables hold the same values as the apps' (one palette, docs/design-system.md).
// Run: node --test scripts/theme-contrast.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

process.removeAllListeners("warning");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const S = await import("../packages/shared/src/theme/scheme.ts");

const luminance = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255]
    .map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
};
const ratio = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// Text colour, then every background it is allowed on (docs/design-system.md, "Which text on which surface").
const TEXT_ON = {
  ink: ["page", "card", "mint", "cream", "sunken"],
  muted: ["page", "card", "mint", "cream", "sunken"],
  primaryInk: ["page", "card", "mint", "sunken"],
  mintInk: ["page", "card", "mint"],
  goldInk: ["page", "card", "cream"],
  dangerInk: ["page", "card", "dangerTint"],
  onPrimary: ["primary", "primaryDark", "danger"],
  onPrimaryMuted: ["primary", "primaryDark"],
  goldOnGreen: ["primary", "primaryDark"],
  onGold: ["gold"],
};

for (const scheme of ["light", "dark"]) {
  test(`${scheme}: text reads at 4.5:1 or more on every surface it is used on`, () => {
    const c = S.themeColors[scheme];
    const weak = [];
    for (const [text, backs] of Object.entries(TEXT_ON)) {
      for (const back of backs) {
        const r = ratio(c[text], c[back]);
        if (r < 4.5) weak.push(`${text} on ${back}: ${r.toFixed(2)}`);
      }
    }
    assert.deepEqual(weak, []);
  });
}

test("light and dark have the same names, every value a colour", () => {
  assert.deepEqual(Object.keys(S.darkColors).sort(), Object.keys(S.lightColors).sort());
  for (const c of [S.lightColors, S.darkColors]) {
    for (const [k, v] of Object.entries(c)) assert.match(v, /^(#[0-9a-f]{6}|rgba\([\d.,\s]+\))$/, k);
  }
  // The filled green and the gold stay the same in dark (the brand's look); only tints and text move.
  for (const k of ["primary", "primaryDark", "gold", "onGold", "onPrimary", "danger"]) assert.equal(S.darkColors[k], S.lightColors[k], k);
});

test("Auto follows the phone; light when it says nothing", () => {
  assert.equal(S.resolveScheme("auto", "dark"), "dark");
  assert.equal(S.resolveScheme("auto", "light"), "light");
  assert.equal(S.resolveScheme("auto", null), "light");
  assert.equal(S.resolveScheme("dark", "light"), "dark");
  assert.equal(S.resolveScheme("light", "dark"), "light");
});

/** The variables a CSS block sets, by their kebab-case name. */
const cssVars = (css, selector) => {
  const at = css.indexOf(selector);
  assert.ok(at >= 0, `${selector} block`);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return Object.fromEntries([...body.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const kebab = (k) => k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

test("the website's CSS variables are the same palette, in both modes", () => {
  const css = fs.readFileSync(path.join(root, "apps/web/src/app/globals.css"), "utf8");
  const light = cssVars(css, ":root {");
  const dark = cssVars(css, ':root[data-theme="dark"] {');
  for (const [k, v] of Object.entries(S.lightColors)) assert.equal(light[kebab(k)], v, `light --${kebab(k)}`);
  for (const [k, v] of Object.entries(S.darkColors)) assert.equal(dark[kebab(k)], v, `dark --${kebab(k)}`);
});

test("the Console's CSS variables are the light palette (staff screens stay light)", () => {
  const css = fs.readFileSync(path.join(root, "apps/admin/src/app/globals.css"), "utf8");
  const light = cssVars(css, ":root {");
  for (const [k, v] of Object.entries(S.lightColors)) assert.equal(light[kebab(k)], v, `--${kebab(k)}`);
});
