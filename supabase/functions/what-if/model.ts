/**
 * The What-if simulation (service "whatif-sim", version MODEL_VERSION): many simulated weeks of the
 * stores' customers under today's values and under a tried change, with the same random draws for
 * both (so the difference is the change, not luck). Pure and seeded: the same input gives the same
 * answer. Money in paise.
 *
 * One simulated week, per store in scope:
 *  1. Demand. Orders expected = households x orders a household places a week (10-minute; 2-day: a
 *     month / 4.345) x the week's swing (weather, festivals: a log-normal, 8 %) x
 *       - fees: (1 - fee_sensitivity %) for every Rs 10 more a customer pays on average in delivery and
 *         small cart fees (worked out over the basket sizes), and
 *       - on time: late_loss % fewer orders for every point of on time lost (10-minute only).
 *     The week's orders are a Poisson draw around that.
 *  2. Each order: a basket from a log-normal whose middle half is the assumption's low to high; a price
 *     change on a group of items scales the group's part of it (the group's units fall by the item
 *     price sensitivity). Below the minimum order, minimum_top_up % add items to reach it, the rest do
 *     not order. Just below the free-delivery limit (within its window), free_delivery_pull % add items
 *     to reach it. Below the small cart limit, small_cart_top_up % add items, the rest pay the fee.
 *     Delivery fee below the free-delivery limit; carry bags on bag_share % of orders.
 *  3. Profit per order: the item margin (real cost prices when there are enough, else the assumption)
 *     on the basket, plus delivery and small cart fees and the bag charge, less the bags' cost and the
 *     rider's pay (per drop and per km over a distance around distance_km). Without GST (money build,
 *     0161, R4): the fees and the bag charge count less their 18 % GST, and the real margin comes
 *     without GST from the database (admin_whatif_inputs).
 *  4. On time (10-minute): each order lands in an hour (order_hours); with R riders on shift doing
 *     rider_deliveries_per_hour each, a rider share busy u = orders that hour / (R x per hour).
 *     Late share = (100 - on_time_base) % while u <= 0.7, rising by 0.9 for every 0.5 of u above it,
 *     at most 95 %. 2-day orders keep on_time_base (planned slots).
 *  5. Week figures: orders, average basket (items, Rs), profit (less extra riders' hours and a new
 *     store's weekly costs), on time %.
 * Results: for each figure, where 8 in 10 simulated weeks landed (10th to 90th percentile), the
 * middle, and "now" (the middle under today's values). Estimates only: nothing here changes anything.
 *
 * B2B (b2bbill build, 0155; simulateB2B): the B2B shops' business customers. Per shop in scope, a week:
 *  1. Orders expected = businesses in its area (b2b_businesses_per_area) x orders a business places a week
 *     (b2b_orders_per_week, weighed by the saved businesses' types; all types alike while none is saved) x the
 *     week's swing. standing_share % of them come from standing orders, the rest are one-off orders.
 *  2. One-off orders react to the fees like 10-minute orders (fee_sensitivity per Rs 10 more on average);
 *     standing orders are agreed ahead and do not (in a simulated week). The minimum and the delivery fee
 *     change only on our own deliveries: a shop that delivers itself keeps its own.
 *  3. Each order: a basket from basket_b2b; a price change on a group scales its part (group's share of B2B
 *     sales, item_price_sensitivity). Below the minimum, standing orders are made up to it (the business
 *     set them up that way), one-off orders top up minimum_top_up % of the time, the rest do not order.
 *  4. On time: inside the receiving hours on_time_base % of the time; standing orders are planned the
 *     day before, so their late share is half.
 * Results: orders, average basket, sales (items and fees the shops take a week) and on time. No profit:
 * the margin on a B2B order is the shop's, not ours, until the marketplace's terms say otherwise.
 */

export const MODEL_VERSION = "3"; // 2: B2B (b2bbill build, 0155); 3: profit without GST (money build, 0161)
export const SERVICE = "whatif-sim";

export interface Fees {
  min_order: number;
  small_cart_fee: number;
  small_cart_below: number;
  delivery_fee: number;
  free_delivery_from: number;
}

export interface Assumptions {
  customers_per_area: { dark_store: number; godown: number; stores?: Record<string, number> };
  ten_min_per_week: number;
  two_day_per_month: number;
  basket_ten_min: { low: number; high: number };
  basket_two_day: { low: number; high: number };
  fee_sensitivity: number;
  free_delivery_pull: { share: number; within: number };
  minimum_top_up: number;
  small_cart_top_up: number;
  item_price_sensitivity: number;
  group_share: number;
  riders_per_hour: number;
  rider_deliveries_per_hour: number;
  on_time_base: number;
  late_loss: number;
  distance_km: number;
  extra_rider_hour_cost: number;
  bag_share: number;
  store_week_cost: number;
  item_margin_pct: number;
  order_hours: number[];
  // B2B (b2bbill build, 0155): absent before 0155, then the B2B change is refused (NO_STORES).
  b2b_businesses_per_area?: { shop: number; stores?: Record<string, number> };
  b2b_orders_per_week?: Record<string, number>;
  basket_b2b?: { low: number; high: number };
  standing_share?: number;
}

export interface StoreIn {
  id: string;
  name: string;
  kind: "dark_store" | "godown";
  fees: Fees;
}

export interface Real {
  rider_pay: { per_drop: number; per_km: number };
  bag_fee: number;
  bag_cost: number;
  /** Margin on what sold with a known cost (last 28 days); used when costed_lines >= REAL_MARGIN_LINES. */
  margin_pct: number | null;
  costed_lines: number;
  /** The saved businesses by type (b2bbill build, 0155): the mix B2B orders a week are weighed with. */
  b2b_types?: Record<string, number>;
}

/** A B2B shop (b2bbill build, 0155). self_delivery: it delivers itself and keeps its own minimum and fee. */
export interface ShopIn {
  id: string;
  name: string;
  self_delivery: boolean;
  fees: Fees;
}

/** A tried change for the B2B shops: our deliveries' minimum and fee, prices of a group, standing orders' share. */
export interface B2BChange {
  type: "b2b";
  store_id: string | null;
  values: { min_order?: number; delivery_fee?: number };
  group: { category_id: string; category_name: string; pct: number; share: number | null } | null;
  standing_share: number | null;
}

export type Change =
  | { type: "fees"; section: "ten_min" | "two_day"; store_id: string | null; values: Partial<Fees> }
  | { type: "riders"; store_id: string | null; from_hour: number; to_hour: number; extra: number }
  | { type: "new_store"; name: string; households: number; riders: number }
  | { type: "prices"; category_id: string; category_name: string; pct: number; share: number | null }
  | B2BChange;

export interface ModelInput {
  assumptions: Assumptions;
  real: Real;
  stores: StoreIn[];
  /** The B2B shops (b2bbill build, 0155). */
  shops?: ShopIn[];
  change: Change;
  weeks: number;
  seed?: number;
}

export interface Range {
  low: number;
  mid: number;
  high: number;
  now: number;
}

export interface ModelResult {
  orders: Range;
  basket: Range;
  /** null for B2B: the margin is the shop's (see sales). */
  profit: Range | null;
  on_time: Range;
  /** Orders lost a week (below the minimum, not topped up), middle. */
  lost_orders: { mid: number; now: number };
  stores: string[];
  weeks: number;
  margin_source: "real" | "assumption" | null;
  /** B2B (b2bbill build, 0155): the section, and items and fees the shops take a week. */
  section?: "b2b";
  sales?: Range;
}

/** What we keep of a fee that includes 18 % GST (the bill's rate for delivery, small cart and bags). */
export const withoutFeeGst = (paise: number): number => (paise * 100) / 118;

/** Real cost prices replace the margin assumption once this many sold lines have a cost. */
export const REAL_MARGIN_LINES = 200;
const WEEKS_A_MONTH = 4.345;

/** A small seeded random source (mulberry32). */
export const rng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const normal = (r: () => number) => {
  const u = Math.max(r(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
};

export const poisson = (r: () => number, lambda: number): number => {
  if (lambda <= 0) return 0;
  if (lambda > 40) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * normal(r)));
  const l = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= r();
  } while (p > l);
  return k - 1;
};

/** The log-normal whose middle half is low..high: its mu and sigma. */
export const basketShape = (b: { low: number; high: number }) => {
  const low = Math.max(1, b.low);
  const high = Math.max(low + 1, b.high);
  return { mu: (Math.log(low) + Math.log(high)) / 2, sigma: Math.log(high / low) / (2 * 0.6744897502) };
};

/** The average of that log-normal. */
export const basketMean = (b: { low: number; high: number }) => {
  const { mu, sigma } = basketShape(b);
  return Math.exp(mu + (sigma * sigma) / 2);
};

// The standard normal's distribution function (Abramowitz and Stegun 7.1.26).
const phi = (x: number) => {
  const t = 1 / (1 + 0.3275911 * Math.abs(x / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
};

/** The share of baskets below an amount. */
export const shareBelow = (b: { low: number; high: number }, amount: number) => {
  if (amount <= 0) return 0;
  const { mu, sigma } = basketShape(b);
  return phi((Math.log(amount) - mu) / sigma);
};

/** What an order pays on average in delivery and small cart fees (before customers top up). */
export const feeLoad = (b: { low: number; high: number }, f: Fees) =>
  f.delivery_fee * (f.free_delivery_from > 0 ? shareBelow(b, f.free_delivery_from) : 1) + f.small_cart_fee * shareBelow(b, f.small_cart_below);

/** The late share in an hour with this many orders and riders. */
export const lateShare = (ordersInHour: number, riders: number, perRider: number, onTimeBase: number) => {
  const base = Math.max(0, Math.min(1, 1 - onTimeBase / 100));
  if (ordersInHour <= 0) return base;
  if (riders <= 0 || perRider <= 0) return 0.95;
  const u = ordersInHour / (riders * perRider);
  return Math.min(0.95, base + (0.9 * Math.max(0, u - 0.7)) / 0.5);
};

const quantile = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
};

/** Where one store stands in a scenario. */
interface Area {
  id: string;
  ten: boolean;
  households: number;
  fees: Fees;
  riders: number[]; // per hour
  newStore: boolean;
}

interface Scenario {
  areas: Area[];
  extraRiderHours: number; // a week
  basketFactor: (b: number) => { basket: number; itemProfit: (margin: number) => number };
}

const householdsFor = (a: Assumptions, s: StoreIn) => a.customers_per_area.stores?.[s.id] ?? (s.kind === "dark_store" ? a.customers_per_area.dark_store : a.customers_per_area.godown);

/** The stores a change is tried on. */
export const scopeOf = (input: ModelInput): StoreIn[] => {
  const c = input.change;
  if (c.type === "fees") {
    const kind = c.section === "ten_min" ? "dark_store" : "godown";
    return input.stores.filter((s) => s.kind === kind && (!c.store_id || s.id === c.store_id));
  }
  if (c.type === "riders") return input.stores.filter((s) => s.kind === "dark_store" && (!c.store_id || s.id === c.store_id));
  if (c.type === "new_store") return input.stores.filter((s) => s.kind === "dark_store");
  if (c.type === "b2b") return [];
  return input.stores;
};

/** The B2B shops a B2B change is tried on (all, or the one chosen). */
export const shopsOf = (input: ModelInput): ShopIn[] => {
  const c = input.change;
  if (c.type !== "b2b") return [];
  return (input.shops ?? []).filter((s) => !c.store_id || s.id === c.store_id);
};

/** Whether a B2B change changes anything for these shops (a fee change only for shops we deliver for). */
export const b2bApplies = (c: B2BChange, shops: ShopIn[]): boolean =>
  shops.length > 0 && (c.group !== null || c.standing_share !== null || shops.some((s) => !s.self_delivery));

const build = (input: ModelInput, tried: boolean): Scenario => {
  const a = input.assumptions;
  const c = input.change;
  const hours = a.order_hours.length === 24 ? a.order_hours : Array.from({ length: 24 }, () => 100 / 24);
  const ridersFor = (extra: (h: number) => number) => hours.map((w, h) => (w > 0 ? a.riders_per_hour + extra(h) : 0));
  const areas: Area[] = scopeOf(input).map((s) => {
    const fees = tried && c.type === "fees" ? { ...s.fees, ...Object.fromEntries(Object.entries(c.values).filter(([, v]) => typeof v === "number")) } : s.fees;
    const extra = (h: number) =>
      tried && c.type === "riders" && (!c.store_id || c.store_id === s.id) && h >= c.from_hour && h < c.to_hour ? c.extra : 0;
    return { id: s.id, ten: s.kind === "dark_store", households: householdsFor(a, s), fees: fees as Fees, riders: ridersFor(extra), newStore: false };
  });
  if (tried && c.type === "new_store") {
    // A new dark store's area: the city-wide 10-minute values (the first dark store's, or none).
    const fees = input.stores.find((s) => s.kind === "dark_store")?.fees ?? { min_order: 0, small_cart_fee: 0, small_cart_below: 0, delivery_fee: 0, free_delivery_from: 0 };
    areas.push({ id: "new", ten: true, households: c.households, fees, riders: hours.map((w) => (w > 0 ? c.riders : 0)), newStore: true });
  }
  const extraRiderHours = tried && c.type === "riders"
    ? Math.max(0, c.to_hour - c.from_hour) * c.extra * 7 * (c.store_id ? 1 : scopeOf(input).length)
    : 0;
  // A price change on a group: its part of the basket is worth (1 + p)^(1 - e) of before, its cost (1 + p)^(-e).
  const g = c.type === "prices" ? Math.max(0, Math.min(1, (c.share ?? a.group_share) / 100)) : 0;
  const p = tried && c.type === "prices" ? c.pct / 100 : 0;
  const e = a.item_price_sensitivity;
  const valueF = Math.pow(1 + p, 1 - e);
  const costF = Math.pow(1 + p, -e);
  const basketFactor = (b: number) => {
    const basket = b * (1 - g) + b * g * valueF;
    return { basket, itemProfit: (m: number) => b * (1 - g) * m + b * g * (valueF - (1 - m) * costF) };
  };
  return { areas, extraRiderHours, basketFactor };
};

interface WeekFigures {
  orders: number;
  basket: number;
  profit: number;
  onTime: number;
  lost: number;
}

/** The expected late share of an area (for the demand effect of being late). */
const expectedLate = (a: Assumptions, area: Area, weeklyOrders: number) => {
  if (!area.ten) return 1 - a.on_time_base / 100;
  const total = a.order_hours.reduce((x, y) => x + y, 0) || 1;
  let late = 0;
  for (let h = 0; h < 24; h++) {
    const share = (a.order_hours[h] ?? 0) / total;
    late += share * lateShare((weeklyOrders / 7) * share, area.riders[h], a.rider_deliveries_per_hour, a.on_time_base);
  }
  return late;
};

const simulateWeek = (input: ModelInput, sc: Scenario, base: Scenario, r: () => number): WeekFigures => {
  const a = input.assumptions;
  const margin = (input.real.costed_lines >= REAL_MARGIN_LINES && input.real.margin_pct !== null ? input.real.margin_pct : a.item_margin_pct) / 100;
  const swing = Math.exp(0.08 * normal(r));
  const hoursTotal = a.order_hours.reduce((x, y) => x + y, 0) || 1;
  const cum: number[] = [];
  a.order_hours.reduce((acc, w, i) => (cum[i] = acc + w / hoursTotal), 0);
  let orders = 0;
  let items = 0;
  let profit = -sc.extraRiderHours * a.extra_rider_hour_cost;
  let late = 0;
  let timed = 0;
  let lost = 0;
  for (const area of sc.areas) {
    const was = base.areas.find((x) => x.id === area.id) ?? area;
    const shape = area.ten ? a.basket_ten_min : a.basket_two_day;
    const perWeek = area.ten ? a.ten_min_per_week : a.two_day_per_month / WEEKS_A_MONTH;
    const plain = area.households * perWeek;
    const feeDelta = feeLoad(shape, area.fees) - feeLoad(shape, was.fees);
    const feeFactor = Math.max(0, Math.pow(1 - a.fee_sensitivity / 100, feeDelta / 1000));
    const lateDelta = (expectedLate(a, area, plain * feeFactor) - expectedLate(a, was, plain)) * 100;
    const lateFactor = area.newStore ? 1 : Math.max(0, 1 - (a.late_loss / 100) * lateDelta);
    const n = poisson(r, plain * swing * feeFactor * lateFactor);
    if (area.newStore) profit -= a.store_week_cost;
    const { mu, sigma } = basketShape(shape);
    const f = area.fees;
    const perHour = area.ten ? Array.from({ length: 24 }, (_, h) => lateShare((n / 7) * ((a.order_hours[h] ?? 0) / hoursTotal), area.riders[h], a.rider_deliveries_per_hour, a.on_time_base)) : [];
    for (let i = 0; i < n; i++) {
      let b = Math.exp(mu + sigma * normal(r));
      const shaped = sc.basketFactor(b);
      b = shaped.basket;
      let itemProfit = shaped.itemProfit(margin);
      const topUp = (to: number) => {
        const nb = to + r() * 2000;
        itemProfit *= nb / b;
        b = nb;
      };
      if (f.min_order > 0 && b < f.min_order) {
        if (r() < a.minimum_top_up / 100) topUp(f.min_order);
        else {
          lost++;
          continue;
        }
      }
      if (f.free_delivery_from > 0 && b < f.free_delivery_from && b >= f.free_delivery_from - a.free_delivery_pull.within && r() < a.free_delivery_pull.share / 100) {
        topUp(f.free_delivery_from);
      }
      let fees = 0;
      if (f.small_cart_below > 0 && b < f.small_cart_below) {
        if (r() < a.small_cart_top_up / 100) topUp(f.small_cart_below);
        else fees += f.small_cart_fee;
      }
      if (f.free_delivery_from <= 0 || b < f.free_delivery_from) fees += f.delivery_fee;
      const bags = r() < a.bag_share / 100;
      const km = (0.4 + 2 * r()) * (a.distance_km / 1.4);
      const rider = input.real.rider_pay.per_drop + input.real.rider_pay.per_km * km;
      // money build (0161, R4): fees and the bag charge without the GST we pass on.
      profit += itemProfit + withoutFeeGst(fees) + (bags ? withoutFeeGst(input.real.bag_fee) - input.real.bag_cost : 0) - rider;
      items += b;
      orders++;
      if (area.ten) {
        const u = r();
        let h = cum.findIndex((c) => u <= c);
        if (h < 0) h = 23;
        timed++;
        if (r() < perHour[h]) late++;
      } else {
        timed++;
        if (r() < 1 - a.on_time_base / 100) late++;
      }
    }
  }
  return { orders, basket: orders ? items / orders : 0, profit, onTime: timed ? ((timed - late) * 100) / timed : 100, lost };
};

/** Runs the tried change and today's values over the same simulated weeks. */
export const simulate = (input: ModelInput): ModelResult => {
  if (input.change.type === "b2b") return simulateB2B(input, input.change);
  const weeks = Math.max(10, Math.min(2000, Math.round(input.weeks)));
  const tried = build(input, true);
  const today = build(input, false);
  const seed = input.seed ?? 20261203;
  const t: WeekFigures[] = [];
  const b: WeekFigures[] = [];
  for (let w = 0; w < weeks; w++) {
    t.push(simulateWeek(input, tried, today, rng(seed + w * 7919)));
    b.push(simulateWeek(input, today, today, rng(seed + w * 7919)));
  }
  const range = (k: keyof WeekFigures, round: (x: number) => number): Range => ({
    low: round(quantile(t.map((x) => x[k]), 0.1)),
    mid: round(quantile(t.map((x) => x[k]), 0.5)),
    high: round(quantile(t.map((x) => x[k]), 0.9)),
    now: round(quantile(b.map((x) => x[k]), 0.5)),
  });
  const whole = (x: number) => Math.round(x);
  const money = (x: number) => Math.round(x / 100) * 100; // whole rupees
  const pct = (x: number) => Math.round(x * 10) / 10;
  return {
    orders: range("orders", whole),
    basket: range("basket", money),
    profit: range("profit", money),
    on_time: range("onTime", pct),
    lost_orders: { mid: whole(quantile(t.map((x) => x.lost), 0.5)), now: whole(quantile(b.map((x) => x.lost), 0.5)) },
    stores: [...tried.areas.map((x) => x.id)],
    weeks,
    margin_source: input.real.costed_lines >= REAL_MARGIN_LINES && input.real.margin_pct !== null ? "real" : "assumption",
  };
};

// ---------------------------------------------------------------------------------------------
// B2B (b2bbill build, 0155): see the top of the file.
// ---------------------------------------------------------------------------------------------

/** Orders a business places a week, weighed by the saved businesses' types (all types alike while none is saved). */
export const b2bOrdersPerBusiness = (perWeek: Record<string, number>, types: Record<string, number> = {}): number => {
  const keys = Object.keys(perWeek);
  if (!keys.length) return 0;
  const weighed = Object.entries(types).filter(([t, n]) => n > 0 && perWeek[t] !== undefined);
  const total = weighed.reduce((x, [, n]) => x + n, 0);
  if (!total) return keys.reduce((x, k) => x + (perWeek[k] ?? 0), 0) / keys.length;
  return weighed.reduce((x, [t, n]) => x + (perWeek[t] ?? 0) * n, 0) / total;
};

interface B2BScenario {
  shops: { id: string; businesses: number; fees: Fees; was: Fees }[];
  standing: number; // 0..1
  basketFactor: (b: number) => number;
}

const buildB2B = (input: ModelInput, c: B2BChange, tried: boolean): B2BScenario => {
  const a = input.assumptions;
  const per = a.b2b_businesses_per_area ?? { shop: 0 };
  const g = c.group ? Math.max(0, Math.min(1, (c.group.share ?? a.group_share) / 100)) : 0;
  const p = tried && c.group ? c.group.pct / 100 : 0;
  const valueF = Math.pow(1 + p, 1 - a.item_price_sensitivity);
  const shops = shopsOf(input).map((s) => {
    const values = Object.fromEntries(Object.entries(c.values).filter(([, v]) => typeof v === "number"));
    const fees = tried && !s.self_delivery ? { ...s.fees, ...values } as Fees : s.fees;
    return { id: s.id, businesses: per.stores?.[s.id] ?? per.shop, fees, was: s.fees };
  });
  const standing = Math.max(0, Math.min(100, tried && c.standing_share !== null ? c.standing_share : a.standing_share ?? 0)) / 100;
  return { shops, standing, basketFactor: (b) => b * (1 - g) + b * g * valueF };
};

interface B2BWeek {
  orders: number;
  basket: number;
  sales: number;
  onTime: number;
  lost: number;
}

const simulateB2BWeek = (input: ModelInput, sc: B2BScenario, r: () => number): B2BWeek => {
  const a = input.assumptions;
  const shape = a.basket_b2b ?? { low: 250000, high: 1200000 };
  const perBusiness = b2bOrdersPerBusiness(a.b2b_orders_per_week ?? {}, input.real.b2b_types);
  const { mu, sigma } = basketShape(shape);
  const swing = Math.exp(0.08 * normal(r));
  const late = 1 - a.on_time_base / 100;
  let orders = 0;
  let items = 0;
  let sales = 0;
  let lateCount = 0;
  let lost = 0;
  for (const shop of sc.shops) {
    const expected = shop.businesses * perBusiness * swing;
    const feeDelta = feeLoad(shape, shop.fees) - feeLoad(shape, shop.was);
    const feeFactor = Math.max(0, Math.pow(1 - a.fee_sensitivity / 100, feeDelta / 1000));
    const standing = poisson(r, expected * sc.standing);
    const oneOff = poisson(r, expected * (1 - sc.standing) * feeFactor);
    const f = shop.fees;
    for (let i = 0; i < standing + oneOff; i++) {
      const isStanding = i < standing;
      let b = sc.basketFactor(Math.exp(mu + sigma * normal(r)));
      const topUp = r();
      if (f.min_order > 0 && b < f.min_order) {
        if (isStanding || topUp < a.minimum_top_up / 100) b = f.min_order + r() * 2000;
        else {
          lost++;
          continue;
        }
      }
      const fee = f.free_delivery_from <= 0 || b < f.free_delivery_from ? f.delivery_fee : 0;
      orders++;
      items += b;
      sales += b + fee;
      if (r() < (isStanding ? late / 2 : late)) lateCount++;
    }
  }
  return { orders, basket: orders ? items / orders : 0, sales, onTime: orders ? ((orders - lateCount) * 100) / orders : 100, lost };
};

/** The B2B change tried and today's values over the same simulated weeks. */
export const simulateB2B = (input: ModelInput, c: B2BChange): ModelResult => {
  const weeks = Math.max(10, Math.min(2000, Math.round(input.weeks)));
  const tried = buildB2B(input, c, true);
  const today = buildB2B(input, c, false);
  const seed = input.seed ?? 20261203;
  const t: B2BWeek[] = [];
  const b: B2BWeek[] = [];
  for (let w = 0; w < weeks; w++) {
    t.push(simulateB2BWeek(input, tried, rng(seed + w * 7919)));
    b.push(simulateB2BWeek(input, today, rng(seed + w * 7919)));
  }
  const range = (k: keyof B2BWeek, round: (x: number) => number): Range => ({
    low: round(quantile(t.map((x) => x[k]), 0.1)),
    mid: round(quantile(t.map((x) => x[k]), 0.5)),
    high: round(quantile(t.map((x) => x[k]), 0.9)),
    now: round(quantile(b.map((x) => x[k]), 0.5)),
  });
  const whole = (x: number) => Math.round(x);
  const money = (x: number) => Math.round(x / 100) * 100;
  const pct = (x: number) => Math.round(x * 10) / 10;
  return {
    section: "b2b",
    orders: range("orders", whole),
    basket: range("basket", money),
    sales: range("sales", money),
    profit: null,
    on_time: range("onTime", pct),
    lost_orders: { mid: whole(quantile(t.map((x) => x.lost), 0.5)), now: whole(quantile(b.map((x) => x.lost), 0.5)) },
    stores: tried.shops.map((x) => x.id),
    weeks,
    margin_source: null,
  };
};

/** The change as the function accepts it (anything else is refused with BAD_REQUEST). */
export const readChange = (raw: unknown): Change | null => {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const num = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);
  const id = (v: unknown) => (v === null || v === undefined || v === "" ? null : typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);
  if (c.type === "fees") {
    const section = c.section === "ten_min" || c.section === "two_day" ? c.section : null;
    const store = id(c.store_id);
    const v = (c.values ?? {}) as Record<string, unknown>;
    const values: Partial<Fees> = {};
    for (const k of ["min_order", "small_cart_fee", "small_cart_below", "delivery_fee", "free_delivery_from"] as const) {
      if (v[k] === undefined || v[k] === null) continue;
      const n = num(v[k], 0, 10_000_000);
      if (n === null) return null;
      values[k] = Math.round(n);
    }
    if (!section || store === undefined || !Object.keys(values).length) return null;
    return { type: "fees", section, store_id: store, values };
  }
  if (c.type === "riders") {
    const store = id(c.store_id);
    const from = num(c.from_hour, 0, 23);
    const to = num(c.to_hour, 1, 24);
    const extra = num(c.extra, 1, 50);
    if (store === undefined || from === null || to === null || extra === null || to <= from) return null;
    return { type: "riders", store_id: store, from_hour: Math.round(from), to_hour: Math.round(to), extra: Math.round(extra) };
  }
  if (c.type === "new_store") {
    const name = typeof c.name === "string" ? c.name.trim().slice(0, 80) : "";
    const households = num(c.households, 1, 1_000_000);
    const riders = num(c.riders, 1, 100);
    if (!name || households === null || riders === null) return null;
    return { type: "new_store", name, households: Math.round(households), riders: Math.round(riders) };
  }
  if (c.type === "prices") {
    const cat = id(c.category_id);
    const pct = num(c.pct, -50, 50);
    const share = c.share === null || c.share === undefined ? null : num(c.share, 0, 100);
    const name = typeof c.category_name === "string" ? c.category_name.slice(0, 80) : "";
    if (!cat || pct === null || pct === 0 || (c.share !== null && c.share !== undefined && share === null)) return null;
    return { type: "prices", category_id: cat, category_name: name, pct, share };
  }
  if (c.type === "b2b") {
    // b2bbill build (0155): any of our deliveries' minimum and fee, a group's prices, standing orders' share.
    const store = id(c.store_id);
    const v = (c.values ?? {}) as Record<string, unknown>;
    const values: B2BChange["values"] = {};
    for (const k of ["min_order", "delivery_fee"] as const) {
      if (v[k] === undefined || v[k] === null) continue;
      const n = num(v[k], 0, 10_000_000);
      if (n === null) return null;
      values[k] = Math.round(n);
    }
    if (Object.keys(v).some((k) => k !== "min_order" && k !== "delivery_fee")) return null;
    let group: B2BChange["group"] = null;
    if (c.group !== null && c.group !== undefined) {
      const g = c.group as Record<string, unknown>;
      const cat = id(g.category_id);
      const pct = num(g.pct, -50, 50);
      const share = g.share === null || g.share === undefined ? null : num(g.share, 0, 100);
      if (!cat || pct === null || pct === 0 || (g.share !== null && g.share !== undefined && share === null)) return null;
      group = { category_id: cat, category_name: typeof g.category_name === "string" ? g.category_name.slice(0, 80) : "", pct, share };
    }
    const standing = c.standing_share === null || c.standing_share === undefined ? null : num(c.standing_share, 0, 100);
    if (c.standing_share !== null && c.standing_share !== undefined && standing === null) return null;
    if (store === undefined || (!Object.keys(values).length && !group && standing === null)) return null;
    return { type: "b2b", store_id: store, values, group, standing_share: standing };
  }
  return null;
};
