/**
 * Seeded random numbers for the data (mulberry32): the same seed always gives the same data. Each
 * feature and each split (train, test) has its own stream, made from the run's seed and the
 * feature's name, so adding or changing one feature never changes another feature's examples.
 */
const mulberry32 = (a) => () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** FNV-1a: a stable 32-bit number for a name. */
export const hash32 = (s) => {
  let h = 0x811c9dc5;
  for (const ch of Buffer.from(String(s), "utf8")) {
    h ^= ch;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

export class Rand {
  constructor(seed, name = "") {
    this.next = mulberry32((seed ^ hash32(name)) >>> 0);
  }
  /** A number in [0, 1). */
  float() {
    return this.next();
  }
  int(lo, hi) {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }
  pick(arr) {
    if (!arr.length) throw new Error("pick from an empty list");
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p) {
    return this.next() < p;
  }
  /** One value of [[value, weight], ...]. */
  weighted(pairs) {
    const live = pairs.filter(([, w]) => w > 0);
    let r = this.next() * live.reduce((s, [, w]) => s + w, 0);
    for (const [v, w] of live) if ((r -= w) < 0) return v;
    return live[live.length - 1][0];
  }
  shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  /** n different items of arr. */
  sample(arr, n) {
    return this.shuffle(arr).slice(0, n);
  }
}
