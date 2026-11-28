/**
 * The geometry of the "RationMart DELIVERY" lockup (the approved mockups, p29 rider brand): where the
 * coin, the wordmark, the dotted route, the scooter and the pin sit in each version. Ported from the
 * mockups' generator so the app draws the same marks; the line-art itself is three small PNGs
 * (assets/images/brand) and the dots are plain Views, because the delivery app has no SVG module
 * (adding one would need a store release).
 *
 * TRADEMARK RULE: the coin is the image file itself, never changed. Its clear space is a quarter of
 * its width on every side (a circle of 0.75 x its width around its centre): every dot, symbol and
 * letter stays outside it: `clearOfCoin` checks that, and scripts/rider-brand.test.mjs runs it for every size the app draws.
 */

export interface Pt {
  x: number;
  y: number;
}

type Seg = [Pt, Pt, Pt];

const bez = (p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt => {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
};

/** A chain of cubic curves with lookups by length. */
export class Route {
  readonly pts: Pt[] = [];
  readonly cum: number[] = [0];
  readonly length: number;

  constructor(start: Pt, segs: Seg[]) {
    let p0 = start;
    for (const [c1, c2, p3] of segs) {
      for (let i = this.pts.length ? 1 : 0; i <= 200; i++) this.pts.push(bez(p0, c1, c2, p3, i / 200));
      p0 = p3;
    }
    for (let i = 1; i < this.pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(this.pts[i].x - this.pts[i - 1].x, this.pts[i].y - this.pts[i - 1].y));
    this.length = this.cum[this.cum.length - 1];
  }

  /** The point and its direction (degrees) at a fraction of the length. */
  at(frac: number): Pt & { ang: number } {
    const target = Math.max(0, Math.min(1, frac)) * this.length;
    let lo = 0;
    let hi = this.cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    const i = Math.max(1, lo);
    const a = this.pts[i - 1];
    const b = this.pts[i];
    return { x: b.x, y: b.y, ang: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
  }

  /** The first fraction (from `after`) where the route reaches x. */
  fracAtX(x: number, after = 0): number {
    for (let i = 0; i < this.pts.length; i++) if (this.cum[i] >= after * this.length && this.pts[i].x >= x) return this.cum[i] / this.length;
    return 1;
  }
}

// The scooter glyph (assets/images/brand/scooter.png and speed.png) is drawn in a 26-unit box with its
// ground point (between the wheels) at (13.25, 18); the PNGs cover x -24..12, y -16..2 around that point.
export const SCOOTER_UNITS = 26;
export const SCOOTER_BOX = { left: -24, top: -16, width: 36, height: 18 };
// The pin (pin.png): a 24-unit box whose tip is at (12, 22); the PNG covers x 2..22, y 0..24.
export const PIN_BOX = { left: -10, top: -22, width: 20, height: 24, units: 22 };

export interface ScooterAt {
  x: number;
  y: number;
  ang: number;
  /** Width of the scooter in px (26 units). */
  w: number;
}

export interface Dot extends Pt {
  /** How far along the route (0 to 1): the opening animation reveals the dots in this order. */
  f: number;
}

/** The round dots of the route (like the coin's dotted ring), leaving a gap under the scooter. */
export function routeDots(route: Route, gap: number, hole?: ScooterAt): Dot[] {
  const dots: Dot[] = [];
  for (let d = 0; d <= route.length + 0.01; d += gap) {
    const p = route.at(d / route.length);
    if (hole && underScooter(p, hole)) continue;
    dots.push({ x: p.x, y: p.y, f: d / route.length });
  }
  return dots;
}

function underScooter(p: Pt, s: ScooterAt): boolean {
  const k = s.w / SCOOTER_UNITS;
  const a = (-s.ang * Math.PI) / 180;
  const dx = p.x - s.x;
  const dy = p.y - s.y;
  const u = dx * Math.cos(a) - dy * Math.sin(a);
  const v = dx * Math.sin(a) + dy * Math.cos(a);
  return u >= (1.6 - 13.25) * k - 2 && u <= (23.3 - 13.25) * k + 2 && v >= (3.6 - 18) * k && v <= (3.6 - 18) * k + 14.4 * k + 3;
}

/** True when nothing comes within the coin's clear space (a quarter of its width around it). */
export function clearOfCoin(centre: Pt, coin: number, points: Pt[]): boolean {
  return points.every((p) => Math.hypot(p.x - centre.x, p.y - centre.y) >= coin * 0.75 - 0.01);
}

interface Wordmark {
  /** Left edge (horizontal) or centre (stacked) of the two lines. */
  x: number;
  /** Baselines of "RationMart" and "DELIVERY". */
  y1: number;
  y2: number;
  fs1: number;
  fs2: number;
  /** The widths the mockups give the two lines; the app fits its own font into them. */
  tw1: number;
  tw2: number;
}

export interface Lockup {
  W: number;
  H: number;
  coin: number;
  /** The coin's top-left corner. */
  coinAt: Pt;
  wordmark: Wordmark | null;
  dots: Dot[];
  dot: number;
  route: Route | null;
  scooter: ScooterAt & { speed: boolean };
  pin: (Pt & { h: number }) | null;
}

/** Horizontal: the coin, the wordmark beside it, the route under the wordmark to the scooter and the pin (top bars). */
export function horizontal(c = 36): Lockup {
  const g = Math.round(c * 0.32);
  const x0 = c + g;
  const fs1 = c * 0.43;
  const fs2 = Math.max(7.6, c * 0.21);
  const tw1 = fs1 * 5.25;
  const tw2 = fs2 * 8.3;
  const y1 = c * 0.45;
  const y2 = y1 + fs2 + c * 0.09;
  const scw = c * 0.68;
  const sx = x0 + Math.max(tw1, tw2) + scw * 0.5 + scw * 0.42 + 2;
  const ex = sx + scw * 0.5 + c * 0.34;
  const yr = y2 + Math.max(4, c * 0.1);
  const ye = yr - c * 0.06;
  const L = ex - x0;
  const route = new Route({ x: x0, y: yr }, [[{ x: x0 + 0.38 * L, y: yr + c * 0.05 }, { x: x0 + 0.72 * L, y: ye + c * 0.03 }, { x: ex, y: ye }]]);
  const p = route.at(route.fracAtX(sx));
  const ph = c * 0.46;
  const sw = 1.6;
  const scooter = { x: p.x, y: p.y - 0.6, ang: p.ang, w: scw, speed: true };
  return {
    W: ex + ph * 0.36 + 2,
    H: Math.max(c, Math.max(...route.pts.map((q) => q.y)) + 1.5),
    coin: c,
    coinAt: { x: 0, y: 0 },
    wordmark: { x: x0, y1, y2, fs1, fs2, tw1, tw2 },
    route,
    dots: routeDots(route, sw * 2.7, scooter),
    dot: sw,
    scooter,
    pin: { x: ex, y: ye, h: ph },
  };
}

/** Icon-only: the coin and one tiny scooter beside it (32 to 40 px places). */
export function iconOnly(c = 32): Lockup {
  const g = Math.round(c * 0.3);
  const scw = c * 0.72;
  return {
    W: c + g + (scw * (23.3 - 1.6)) / SCOOTER_UNITS + 2,
    H: c,
    coin: c,
    coinAt: { x: 0, y: 0 },
    wordmark: null,
    route: null,
    dots: [],
    dot: 0,
    scooter: { x: c + g + (scw * (13.25 - 1.6)) / SCOOTER_UNITS, y: c * 0.86, ang: 0, w: scw, speed: false },
    pin: null,
  };
}

/**
 * Stacked: the coin on top, the wordmark under it; the route swings from beside the coin, under the
 * wordmark, and rises to the pin; the scooter rides on the bottom right of the swing (login, the
 * notices, the opening animation).
 */
export function stacked(c = 88, fsMax = 30): Lockup & { rest: number } {
  const sw = c <= 100 ? 1.6 : Math.round((c / 66) * 100) / 100 + 0.1;
  const pt = c * 0.25;
  const fs1 = Math.min(c * 0.29, fsMax);
  const fs2 = Math.max(8, fs1 * 0.4);
  const tw1 = fs1 * 5.25;
  const tw2 = fs2 * 8.3;
  const R = c * 0.75;
  const bow = c * 0.06;
  const sx = Math.max(R * 0.9, tw1 / 2 + 14);
  const W = 2 * sx + c * 0.42 + bow;
  const cx = sx + bow + c * 0.04;
  const cy = pt + c / 2;
  const y1 = pt + c + c * 0.25 + fs1 * 0.74;
  const y2 = y1 + fs1 * 0.3 + fs2 * 1.05;
  const scw = Math.max(20, Math.min(c * 0.34, 46));
  const ybot = y2 + scw * 0.66 + 5;
  const st = (148 * Math.PI) / 180;
  const s0 = { x: cx + (R + 3) * Math.cos(st), y: cy + (R + 3) * Math.sin(st) };
  const ex = cx + sx + c * 0.04;
  const ey = y1 - fs1 * 0.15;
  const route = new Route(s0, [
    [{ x: cx - sx - bow * 1.4, y: s0.y + 0.25 * (ybot - s0.y) }, { x: cx - sx - bow * 0.8, y: ybot + bow * 0.4 }, { x: cx - 0.1 * sx, y: ybot }],
    [{ x: cx + 0.72 * sx, y: ybot }, { x: cx + sx + bow * 0.6, y: ybot - 0.45 * (ybot - ey) }, { x: ex, y: ey }],
  ]);
  const rest = route.fracAtX(cx + sx * 0.3, 0.5);
  const p = route.at(rest);
  const scooter = { x: p.x, y: p.y - 0.6, ang: p.ang, w: scw, speed: true };
  return {
    W,
    H: ybot + sw + 2,
    coin: c,
    coinAt: { x: cx - c / 2, y: pt },
    wordmark: { x: cx, y1, y2, fs1, fs2, tw1, tw2 },
    route,
    dots: routeDots(route, sw * 2.7, scooter),
    dot: sw,
    scooter,
    pin: { x: ex, y: ey, h: scw * 0.78 },
    rest,
  };
}
