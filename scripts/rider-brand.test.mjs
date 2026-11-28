// The delivery app's "RationMart DELIVERY" lockup (apps/rider/src/lib/brandGeometry.ts, rider build of
// the p30 pause): the trademark rule holds at every size the app uses (nothing within the coin's clear
// space, a quarter of its width around it; the coin never under 32), the symbols never sit on the
// wordmark, and the stacked version matches the approved animation preview (preview-rider.html).
// Run: node --test scripts/rider-brand.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

process.removeAllListeners("warning");
const G = await import("../apps/rider/src/lib/brandGeometry.ts");

// The sizes the app draws (TopBar 32, code screen 36, offer and login 40; stacked 64 and 72; the animation 150).
const USED = [
  ["horizontal", 32],
  ["horizontal", 36],
  ["horizontal", 40],
  ["icon", 32],
  ["stacked", 64],
  ["stacked", 72],
  ["stacked", 150],
];
const make = (v, c) => (v === "stacked" ? G.stacked(c) : v === "icon" ? G.iconOnly(c) : G.horizontal(c));

/** The corners of the turned scooter (and its speed lines), as the generator's _scooter_box. */
function scooterCorners(s) {
  const k = s.w / G.SCOOTER_UNITS;
  const pts = [[1.6 - 13.25, 3.6 - 18], [23.3 - 13.25, 3.6 - 18], [1.6 - 13.25, 0], [23.3 - 13.25, 0]];
  if (s.speed) pts.push([-22, -10.5], [-22, -3.1]);
  const a = (s.ang * Math.PI) / 180;
  return pts.map(([u, v]) => ({ x: s.x + k * (u * Math.cos(a) - v * Math.sin(a)), y: s.y + k * (u * Math.sin(a) + v * Math.cos(a)) }));
}

function wordBoxes(L, centred) {
  const w = L.wordmark;
  if (!w) return [];
  const box = (y, fs, tw) => (centred ? { x0: w.x - tw / 2, x1: w.x + tw / 2, y0: y - 0.74 * fs, y1: y + 0.05 * fs } : { x0: w.x, x1: w.x + tw, y0: y - 0.74 * fs, y1: y + 0.05 * fs });
  return [box(w.y1, w.fs1, w.tw1), box(w.y2, w.fs2, w.tw2)];
}

for (const [variant, coin] of USED) {
  test(`${variant} ${coin}: nothing in the coin's clear space, nothing on the wordmark`, () => {
    const L = make(variant, coin);
    assert.ok(L.coin >= 32, "the coin is never under 32");
    const centre = { x: L.coinAt.x + L.coin / 2, y: L.coinAt.y + L.coin / 2 };
    const symbols = [...scooterCorners(L.scooter)];
    if (L.pin) {
      const k = L.pin.h / G.PIN_BOX.units;
      symbols.push({ x: L.pin.x - 7 * k, y: L.pin.y - L.pin.h }, { x: L.pin.x + 7 * k, y: L.pin.y - L.pin.h }, { x: L.pin.x, y: L.pin.y });
    }
    assert.ok(G.clearOfCoin(centre, L.coin, L.dots), "a route dot is inside the clear space");
    assert.ok(G.clearOfCoin(centre, L.coin, symbols), "the scooter or the pin is inside the clear space");
    for (const b of wordBoxes(L, variant === "stacked")) {
      assert.ok(G.clearOfCoin(centre, L.coin, [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: Math.min(Math.max(centre.x, b.x0), b.x1), y: b.y0 }]), "the wordmark is inside the clear space");
      for (const d of L.dots) assert.ok(!(d.x >= b.x0 - 3 && d.x <= b.x1 + 3 && d.y >= b.y0 - 3 && d.y <= b.y1 + 3), `a dot crosses the wordmark at ${d.x.toFixed(0)},${d.y.toFixed(0)}`);
      for (const p of symbols) assert.ok(!(p.x > b.x0 - 2 && p.x < b.x1 + 2 && p.y > b.y0 - 2 && p.y < b.y1 + 2), "a symbol sits on the wordmark");
    }
    for (const p of [...L.dots, ...symbols]) assert.ok(p.x >= -1 && p.x <= L.W + 1 && p.y >= -1 && p.y <= L.H + 2, "everything fits the lockup's box");
  });
}

test("the stacked lockup matches the approved animation preview", () => {
  const L = G.stacked(150);
  assert.ok(Math.abs(L.W - 274) < 1 && Math.abs(L.H - 308) < 1, `${L.W} x ${L.H}`);
  assert.ok(Math.abs(L.route.pts[0].x - 18.3) < 0.05 && Math.abs(L.route.pts[0].y - 173.71) < 0.05);
  const end = L.route.pts[L.route.pts.length - 1];
  assert.deepEqual([end.x, end.y], [223.5, 242.7]);
  assert.ok(Math.abs(L.scooter.x - 146.76) < 1 && Math.abs(L.scooter.y - 300.93) < 1, "the scooter rests where the preview leaves it");
  // The dots are revealed in order along the route.
  for (let i = 1; i < L.dots.length; i++) assert.ok(L.dots[i].f > L.dots[i - 1].f);
});
