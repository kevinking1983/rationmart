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
 *
 * Every value on Pricing and margins (whatif build, 0177; review point 212):
 *  - The 2-day van minimum: van_nearby_share % of 2-day orders fall in a slot where a van already passes
 *    nearby; for them the van minimum replaces the minimum order.
 *  - The carry-bag price (each store's own, else city-wide): bag_share % keep the bags ticked at today's
 *    price, bag_price_sensitivity points fewer for each Rs 1 more (more for each Rs 1 less). Orders do not
 *    change (the bags are a choice at checkout, not a fee to order).
 *  - Morning deliveries (simulateMorning): per dark store taking bookings, a week:
 *     1. Bookings running = households x morning_households % x the week's swing x the fee effect
 *        (fee_sensitivity per Rs 10 more a morning on average), a Poisson draw.
 *     2. Each: its length from morning_booking_mix, its value a morning from morning_value; the fee as
 *        core.morning_fee works it out (morningFee, the same steps: break-even from the stop cost and the
 *        small margin, the override, free for long bookings); morning_days_per_week mornings each.
 *     3. Profit a morning: the value x the margin on the morning items (real costs, else the setting for
 *        unknown costs), plus the fee without its GST, less what a stop really costs (morning_stop_real).
 *    Results: mornings a week, the average morning, profit, the average fee a morning. No on time.
 *
 * How sure (whatif build, 0177; review point 131): an assumption may carry "how sure: from ... to ..." (a plain
 * number: in its unit; several numbers: % of each). Each simulated week then draws it within its range
 * (triangular: most likely at the value, the range stretched to take the value in), the same draws for the
 * change and for today, so the 8-in-10 range includes how unsure the guesses are. "What moves this answer
 * most" (drivers): each such assumption alone at its from and at its to, the others at their values (no
 * draws), the middle of the answer (profit; B2B: sales) over the same simulated weeks; ranked by the gap.
 */

export const MODEL_VERSION = "4"; // 2: B2B (b2bbill build, 0155); 3: profit without GST (money build, 0161); 4: how sure, morning, bags, van (whatif, 0177)
export const SERVICE = "whatif-sim";

export interface Fees {
  min_order: number;
  small_cart_fee: number;
  small_cart_below: number;
  delivery_fee: number;
  free_delivery_from: number;
  /** 2-day: the minimum in a slot where a van already passes nearby (whatif build, 0177); absent elsewhere. */
  van_min_order?: number | null;
}

/** Pricing and margins' morning delivery values (whatif build, 0177). break_even_override 0: worked out from costs. */
export interface MorningValues {
  stop_cost: number;
  margin_pct: number;
  free_from_deliveries: number;
  break_even_override: number;
}
export const MORNING_FIELDS = ["stop_cost", "margin_pct", "free_from_deliveries", "break_even_override"] as const;

/** How sure an assumption is (whatif build, 0177): a plain number's range in its unit; several numbers: % of each. */
export interface Sure {
  from: number;
  to: number;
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
  // whatif build (0177): the van minimum, the carry-bag price and morning deliveries.
  van_nearby_share?: number;
  bag_price_sensitivity?: number;
  morning_households?: number;
  morning_days_per_week?: number;
  morning_value?: { low: number; high: number };
  morning_booking_mix?: Record<string, number>;
  morning_stop_real?: number;
}

export interface StoreIn {
  id: string;
  name: string;
  kind: "dark_store" | "godown";
  fees: Fees;
  /** whatif build (0177): the store's carry-bag price (else Real.bag_fee). */
  bag_fee?: number;
  /** whatif build (0177): a dark store's morning values and whether it takes bookings. */
  morning?: (MorningValues & { on: boolean }) | null;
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
  /** Morning deliveries (whatif build, 0177): city-wide values, the morning items' margin from costs (null: none known). */
  morning?: { values: MorningValues; cost_rate: number | null; unknown_cost_margin_pct: number };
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
  | B2BChange
  // whatif build (0177): the morning delivery prices and the carry-bag price (all stores, or one).
  | { type: "morning"; store_id: string | null; values: Partial<MorningValues> }
  | { type: "bags"; store_id: string | null; bag_fee: number };

export interface ModelInput {
  assumptions: Assumptions;
  real: Real;
  stores: StoreIn[];
  /** The B2B shops (b2bbill build, 0155). */
  shops?: ShopIn[];
  change: Change;
  weeks: number;
  seed?: number;
  /** How sure (whatif build, 0177): the ranges of the assumptions that have one. */
  sure?: Record<string, Sure>;
}

export interface Range {
  low: number;
  mid: number;
  high: number;
  now: number;
}

/** One line of "What moves this answer most": the answer's middle with the assumption at its from and at its to. */
export interface Driver {
  key: string;
  from: number;
  to: number;
  at_from: number;
  at_to: number;
}

export interface ModelResult {
  orders: Range;
  basket: Range;
  /** null for B2B: the margin is the shop's (see sales). */
  profit: Range | null;
  /** null for morning deliveries (whatif build, 0177): planned rounds before 7 am, not simulated. */
  on_time: Range | null;
  /** Orders lost a week (below the minimum, not topped up), middle. */
  lost_orders: { mid: number; now: number };
  stores: string[];
  weeks: number;
  margin_source: "real" | "assumption" | null;
  /** B2B (b2bbill build, 0155): the section, and items and fees the shops take a week. */
  section?: "b2b" | "morning";
  sales?: Range;
  /** Morning deliveries (whatif build, 0177): the fee paid a morning on average. */
  fee?: Range;
  /** How sure (whatif build, 0177): the assumptions drawn within their range, and what moves the answer most. */
  unsure?: string[];
  drivers?: Driver[];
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
  bagFee: number; // whatif build (0177): the carry-bag price here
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
  if (c.type === "b2b" || c.type === "morning") return [];
  if (c.type === "bags") return input.stores.filter((s) => !c.store_id || s.id === c.store_id);
  return input.stores;
};

/** The dark stores taking morning bookings a morning change is tried on (whatif build, 0177). */
export const morningStoresOf = (input: ModelInput): StoreIn[] => {
  const c = input.change;
  if (c.type !== "morning") return [];
  return input.stores.filter((s) => s.kind === "dark_store" && s.morning?.on === true && (!c.store_id || s.id === c.store_id));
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
    // whatif build (0177): a tried carry-bag price where the change applies, else the store's own (or city-wide).
    const bagFee = tried && c.type === "bags" && (!c.store_id || c.store_id === s.id) ? c.bag_fee : s.bag_fee ?? input.real.bag_fee;
    return { id: s.id, ten: s.kind === "dark_store", households: householdsFor(a, s), fees: fees as Fees, riders: ridersFor(extra), newStore: false, bagFee };
  });
  if (tried && c.type === "new_store") {
    // A new dark store's area: the city-wide 10-minute values (the first dark store's, or none).
    const fees = input.stores.find((s) => s.kind === "dark_store")?.fees ?? { min_order: 0, small_cart_fee: 0, small_cart_below: 0, delivery_fee: 0, free_delivery_from: 0 };
    areas.push({ id: "new", ten: true, households: c.households, fees, riders: hours.map((w) => (w > 0 ? c.riders : 0)), newStore: true, bagFee: input.real.bag_fee });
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
    // whatif build (0177): bags kept at this price, against today's price here.
    const bagShare = Math.max(0, Math.min(100, a.bag_share - ((a.bag_price_sensitivity ?? 0) * (area.bagFee - was.bagFee)) / 100));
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
      // whatif build (0177): a 2-day order in a slot where a van already passes nearby has the van minimum.
      let min = f.min_order;
      if (!area.ten && typeof f.van_min_order === "number" && r() < (a.van_nearby_share ?? 0) / 100) min = f.van_min_order;
      if (min > 0 && b < min) {
        if (r() < a.minimum_top_up / 100) topUp(min);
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
      const bags = r() < bagShare / 100;
      const km = (0.4 + 2 * r()) * (a.distance_km / 1.4);
      const rider = input.real.rider_pay.per_drop + input.real.rider_pay.per_km * km;
      // money build (0161, R4): fees and the bag charge without the GST we pass on.
      profit += itemProfit + withoutFeeGst(fees) + (bags ? withoutFeeGst(area.bagFee) - input.real.bag_cost : 0) - rider;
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

// ---------------------------------------------------------------------------------------------
// How sure (whatif build, 0177; review point 131): see the top of the file.
// ---------------------------------------------------------------------------------------------

/** Assumptions with no "how sure": a pattern whose scale changes nothing. */
export const NO_RANGE: readonly string[] = ["order_hours", "morning_booking_mix"];

const scaled = (v: unknown, f: number): unknown =>
  typeof v === "number" ? v * f : v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scaled(x, f)])) : v;

/** The assumptions drawn within their range in this input: those with a usable range, in a fixed order. */
export const sureKeys = (input: ModelInput): string[] => {
  const a = input.assumptions as unknown as Record<string, unknown>;
  return Object.entries(input.sure ?? {})
    .filter(([k, x]) =>
      !NO_RANGE.includes(k) && a[k] !== undefined && x && Number.isFinite(x.from) && Number.isFinite(x.to) && x.from >= 0 && x.to >= x.from &&
      (typeof a[k] === "number" || (typeof a[k] === "object" && !Array.isArray(a[k]))))
    .map(([k]) => k)
    .sort();
};

/**
 * An assumption's range as the model moves it: a plain number from..to (in its unit), most likely at its value;
 * several numbers as a factor on each (from/100 .. to/100, most likely 1). Stretched to take the value in.
 */
export const sureSpan = (a: Assumptions, key: string, s: Sure): { lo: number; mode: number; hi: number } => {
  const v = (a as unknown as Record<string, unknown>)[key];
  if (typeof v === "number") return { lo: Math.min(s.from, v), mode: v, hi: Math.max(s.to, v) };
  return { lo: Math.min(s.from / 100, 1), mode: 1, hi: Math.max(s.to / 100, 1) };
};

/** The assumptions with one moved: a plain number set to x, several numbers each times x. */
export const withAssumption = (a: Assumptions, key: string, x: number): Assumptions => {
  const v = (a as unknown as Record<string, unknown>)[key];
  return { ...a, [key]: typeof v === "number" ? x : scaled(v, x) } as Assumptions;
};

/** The triangular distribution's value at u (0..1): lo..hi, most likely at mode. */
export const triangular = (u: number, lo: number, mode: number, hi: number): number => {
  if (hi <= lo) return lo;
  const c = (mode - lo) / (hi - lo);
  return u < c ? lo + Math.sqrt(u * (hi - lo) * (mode - lo)) : hi - Math.sqrt((1 - u) * (hi - lo) * (hi - mode));
};

/** One simulated week's assumptions: each with a range drawn within it (its own random stream). */
export const drawAssumptions = (a: Assumptions, keys: string[], sure: Record<string, Sure>, r: () => number): Assumptions =>
  keys.reduce((acc, k) => {
    const { lo, mode, hi } = sureSpan(a, k, sure[k]);
    return withAssumption(acc, k, triangular(r(), lo, mode, hi));
  }, a);

export type Figures = Record<string, number>;
/** One simulated week of a kind of change: the tried figures and (unless only those are asked) today's. */
export type Week = (input: ModelInput, seed: number, triedOnly: boolean) => { t: Figures; b: Figures | null };

const quantileOf = (xs: Figures[], k: string, q: number) => quantile(xs.map((x) => x[k]), q);
const whole = (x: number) => Math.round(x);
const money = (x: number) => Math.round(x / 100) * 100; // whole rupees
const pct = (x: number) => Math.round(x * 10) / 10;

/** The seed of simulated week w (and, from it, the week's own random stream): a piece starting at week w starts here. */
export const weekSeed = (input: ModelInput, w: number): number => (input.seed ?? 20261203) + w * 7919;

/**
 * The simulated weeks from..to (to not included), each week its own draw of the unsure assumptions, the same for
 * both sides. Week w always gets the same draws, so weeks run in pieces (aiwait build, To-discuss #317) are the
 * very weeks one run would make.
 */
export const weekFiguresWith = (input: ModelInput, from: number, to: number, week: Week): { t: Figures[]; b: Figures[] } => {
  const seed = input.seed ?? 20261203;
  const keys = sureKeys(input);
  const t: Figures[] = [];
  const b: Figures[] = [];
  for (let w = from; w < to; w++) {
    const inp = keys.length ? { ...input, assumptions: drawAssumptions(input.assumptions, keys, input.sure ?? {}, rng((seed ^ 0x2545f491) + w * 7919)) } : input;
    const x = week(inp, weekSeed(input, w), false);
    t.push(x.t);
    b.push(x.b ?? x.t);
  }
  return { t, b };
};

/** The ranges of the simulated weeks: where 8 in 10 landed, the middle, and today's middle. */
const rangesOf = (t: Figures[], b: Figures[]) => {
  const range = (k: string, round: (x: number) => number): Range => ({
    low: round(quantileOf(t, k, 0.1)),
    mid: round(quantileOf(t, k, 0.5)),
    high: round(quantileOf(t, k, 0.9)),
    now: round(quantileOf(b, k, 0.5)),
  });
  // Only the kinds with lost orders read it (morning deliveries have none).
  const lost = () => ({ mid: whole(quantileOf(t, "lost", 0.5)), now: whole(quantileOf(b, "lost", 0.5)) });
  return { range, lost };
};


/** How many weeks each "what moves this answer most" line runs (at most 50; fewer when many are unsure). */
export const driverWeeks = (input: ModelInput, weeks: number): number => {
  const keys = sureKeys(input);
  return keys.length ? Math.max(10, Math.min(50, weeks, Math.floor(400 / keys.length))) : 0;
};

/** One unsure assumption alone at the ends of its range, the others at their values, over the first weeks. */
const driverLine = (input: ModelInput, key: string, dw: number, week: Week, answer: string): Driver => {
  const seed = input.seed ?? 20261203;
  const at = (x: number) => {
    const inp = { ...input, assumptions: withAssumption(input.assumptions, key, x) };
    const xs: number[] = [];
    for (let w = 0; w < dw; w++) xs.push(week(inp, seed + w * 7919, true).t[answer]);
    return money(quantile(xs, 0.5));
  };
  const { lo, hi } = sureSpan(input.assumptions, key, input.sure![key]);
  const plain = typeof (input.assumptions as unknown as Record<string, unknown>)[key] === "number";
  return { key, from: plain ? lo : Math.round(lo * 1000) / 10, to: plain ? hi : Math.round(hi * 1000) / 10, at_from: at(lo), at_to: at(hi) };
};

/** Biggest gap first (then by name). */
export const sortDrivers = (lines: Driver[]): Driver[] =>
  [...lines].sort((x, y) => Math.abs(y.at_to - y.at_from) - Math.abs(x.at_to - x.at_from) || x.key.localeCompare(y.key));

/**
 * "What moves this answer most": each unsure assumption alone at the ends of its range (the others at their
 * values), the answer's middle over the first weeks (at most 50; fewer when many are unsure), the same weeks
 * for each, so the gap is the assumption, not luck. Biggest gap first.
 */
export const driversOf = (input: ModelInput, weeks: number, week: Week, answer: string): Driver[] => {
  const keys = sureKeys(input);
  if (!keys.length) return [];
  const dw = driverWeeks(input, weeks);
  return sortDrivers(keys.map((key) => driverLine(input, key, dw, week, answer)));
};

const weeksOf = (input: ModelInput) => Math.max(10, Math.min(2000, Math.round(input.weeks)));

/** Delivery values, riders, a new store, a group's prices, carry bags: one week of the stores' customers. */
const storesWeek: Week = (input, seed, triedOnly) => {
  const tried = build(input, true);
  const today = build(input, false);
  const t = simulateWeek(input, tried, today, rng(seed));
  return { t: { ...t }, b: triedOnly ? null : { ...simulateWeek(input, today, today, rng(seed)) } };
};

/** Runs the tried change and today's values over the same simulated weeks. */
export const simulate = (input: ModelInput): ModelResult => {
  const weeks = simulatedWeeks(input);
  const { t, b } = weekFigures(input, 0, weeks);
  return resultOf(input, t, b, driverLines(input, sureKeys(input)));
};

// ---------------------------------------------------------------------------------------------
// Morning deliveries (whatif build, 0177; review point 212): see the top of the file.
// ---------------------------------------------------------------------------------------------

/**
 * The delivery fee for one morning of this value in a booking of this many deliveries, as core.morning_fee
 * (0144) with core.morning_break_even (0161) works it out: need = the stop cost plus the small margin (a % of
 * it, rounded up); the rate is need / override when an override is set, else the morning items' margin from
 * costs, else the setting for unknown costs; free from free_from_deliveries, or from the break-even value
 * (need / rate rounded up to Rs 10), or when the margin covers need; otherwise the gap plus the small margin,
 * rounded up to Rs 5, never more than need.
 */
export const morningFee = (value: number, deliveries: number | null, v: MorningValues, costRate: number | null, unknownPct: number): number => {
  const stop = Math.max(0, v.stop_cost);
  const small = Math.ceil((stop * v.margin_pct) / 100);
  const need = stop + small;
  let rate: number;
  let be: number;
  if (v.break_even_override > 0) {
    be = v.break_even_override;
    rate = need / v.break_even_override;
  } else {
    rate = costRate !== null && costRate > 0 ? costRate : unknownPct / 100;
    be = need === 0 ? 0 : rate > 0 ? Math.ceil(need / rate / 1000) * 1000 : Infinity;
  }
  rate = Math.round(rate * 10000) / 10000; // as the break-even's answer carries it
  if (deliveries !== null && deliveries >= v.free_from_deliveries) return 0;
  if (value >= be) return 0;
  const m = Math.floor(value * rate);
  if (m >= need) return 0;
  return Math.min(Math.ceil((Math.max(0, stop - m) + small) / 500) * 500, need);
};

/** The booking lengths and their weights (from morning_booking_mix; 7, 10, 14, 30 alike when absent). */
const bookingMix = (a: Assumptions): [number, number][] => {
  const mix = Object.entries(a.morning_booking_mix ?? { "7": 25, "10": 25, "14": 25, "30": 25 })
    .map(([k, w]) => [Number(k), Number(w)] as [number, number])
    .filter(([n, w]) => Number.isFinite(n) && n > 0 && w > 0);
  return mix.length ? mix : [[7, 1]];
};

interface MorningArea {
  id: string;
  households: number;
  today: MorningValues;
  tried: MorningValues;
}

const morningAreas = (input: ModelInput): MorningArea[] => {
  const c = input.change;
  const city = input.real.morning?.values ?? { stop_cost: 0, margin_pct: 0, free_from_deliveries: 30, break_even_override: 0 };
  return morningStoresOf(input).map((s) => {
    const m = s.morning;
    const today: MorningValues = m
      ? { stop_cost: m.stop_cost, margin_pct: m.margin_pct, free_from_deliveries: m.free_from_deliveries, break_even_override: m.break_even_override }
      : city;
    const values = c.type === "morning" ? Object.fromEntries(Object.entries(c.values).filter(([, v]) => typeof v === "number")) : {};
    return { id: s.id, households: householdsFor(input.assumptions, s), today, tried: { ...today, ...values } };
  });
};

/** The fee a morning pays on average (a fixed sample of values and booking lengths, the same every time). */
export const averageMorningFee = (a: Assumptions, v: MorningValues, costRate: number | null, unknownPct: number): number => {
  const r = rng(424242);
  const mix = bookingMix(a);
  const total = mix.reduce((x, [, w]) => x + w, 0);
  const { mu, sigma } = basketShape(a.morning_value ?? { low: 8000, high: 16000 });
  let sum = 0;
  const n = 400;
  for (let i = 0; i < n; i++) {
    const value = Math.exp(mu + sigma * normal(r));
    let u = r() * total;
    let len = mix[mix.length - 1][0];
    for (const [d, w] of mix) {
      if (u < w) {
        len = d;
        break;
      }
      u -= w;
    }
    sum += morningFee(value, len, v, costRate, unknownPct);
  }
  return sum / n;
};

const morningOne = (input: ModelInput, areas: MorningArea[], tried: boolean, r: () => number): Figures => {
  const a = input.assumptions;
  const m = input.real.morning;
  const costRate = m?.cost_rate ?? null;
  const unknownPct = m?.unknown_cost_margin_pct ?? 20;
  // The margin we keep on the items: real costs, else the setting for unknown costs.
  const rate = costRate !== null && costRate > 0 ? costRate : unknownPct / 100;
  const days = Math.max(0, Math.min(7, a.morning_days_per_week ?? 5));
  const stopReal = a.morning_stop_real ?? 2000;
  const mix = bookingMix(a);
  const total = mix.reduce((x, [, w]) => x + w, 0);
  const { mu, sigma } = basketShape(a.morning_value ?? { low: 8000, high: 16000 });
  const swing = Math.exp(0.08 * normal(r));
  let mornings = 0;
  let items = 0;
  let fees = 0;
  let profit = 0;
  for (const area of areas) {
    const v = tried ? area.tried : area.today;
    const feeDelta = averageMorningFee(a, v, costRate, unknownPct) - averageMorningFee(a, area.today, costRate, unknownPct);
    const feeFactor = Math.max(0, Math.pow(1 - a.fee_sensitivity / 100, feeDelta / 1000));
    const bookings = poisson(r, area.households * ((a.morning_households ?? 0) / 100) * swing * feeFactor);
    for (let i = 0; i < bookings; i++) {
      let u = r() * total;
      let len = mix[mix.length - 1][0];
      for (const [d, w] of mix) {
        if (u < w) {
          len = d;
          break;
        }
        u -= w;
      }
      const value = Math.exp(mu + sigma * normal(r));
      const fee = morningFee(value, len, v, costRate, unknownPct);
      mornings += days;
      items += value * days;
      fees += fee * days;
      profit += days * (value * rate + withoutFeeGst(fee) - stopReal);
    }
  }
  return { orders: mornings, basket: mornings ? items / mornings : 0, profit, fee: mornings ? fees / mornings : 0, lost: 0 };
};

const morningWeek: Week = (input, seed, triedOnly) => {
  const areas = morningAreas(input);
  return { t: morningOne(input, areas, true, rng(seed)), b: triedOnly ? null : morningOne(input, areas, false, rng(seed)) };
};

/** A change to the morning delivery prices, tried and today's over the same simulated weeks. */
export const simulateMorning = (input: ModelInput): ModelResult => simulate({ ...input, change: input.change.type === "morning" ? input.change : { type: "morning", store_id: null, values: {} } });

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

const b2bWeek: Week = (input, seed, triedOnly) => {
  const c = input.change as B2BChange;
  const t = simulateB2BWeek(input, buildB2B(input, c, true), rng(seed));
  return { t: { ...t }, b: triedOnly ? null : { ...simulateB2BWeek(input, buildB2B(input, c, false), rng(seed)) } };
};

/** The B2B change tried and today's values over the same simulated weeks. */
export const simulateB2B = (input: ModelInput, c: B2BChange): ModelResult => simulate({ ...input, change: c });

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
    // whatif build (0177): the van minimum, 2-day only.
    if (v.van_min_order !== undefined && v.van_min_order !== null) {
      const n = num(v.van_min_order, 0, 10_000_000);
      if (n === null || section !== "two_day") return null;
      values.van_min_order = Math.round(n);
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
  if (c.type === "morning") {
    // whatif build (0177): any of the morning delivery prices, within what Pricing and margins allows.
    const store = id(c.store_id);
    const v = (c.values ?? {}) as Record<string, unknown>;
    const max: Record<(typeof MORNING_FIELDS)[number], number> = { stop_cost: 100000, margin_pct: 500, free_from_deliveries: 60, break_even_override: 1000000 };
    const values: Partial<MorningValues> = {};
    if (Object.keys(v).some((k) => !(MORNING_FIELDS as readonly string[]).includes(k))) return null;
    for (const k of MORNING_FIELDS) {
      if (v[k] === undefined || v[k] === null) continue;
      const n = num(v[k], 0, max[k]);
      if (n === null) return null;
      values[k] = k === "margin_pct" ? n : Math.round(n);
    }
    if (store === undefined || !Object.keys(values).length) return null;
    return { type: "morning", store_id: store, values };
  }
  if (c.type === "bags") {
    // whatif build (0177): the carry-bag price (Pricing and margins allows up to Rs 100).
    const store = id(c.store_id);
    const fee = num(c.bag_fee, 0, 10000);
    if (store === undefined || fee === null) return null;
    return { type: "bags", store_id: store, bag_fee: Math.round(fee) };
  }
  return null;
};

// ---------------------------------------------------------------------------------------------
// The same simulation in pieces (aiwait build; To-discuss #317 and #318): what each kind of change runs on, its
// week, the answer "what moves this answer most" follows, and how its results read. simulate() is these steps over
// every week at once; pieces.ts runs the same steps a piece at a time and puts the weeks back together, so the
// answer is the same.
// ---------------------------------------------------------------------------------------------
type Ranges = ReturnType<typeof rangesOf>;
interface Kind {
  week: Week;
  answer: "profit" | "sales";
  result: (r: Ranges, input: ModelInput, weeks: number) => Omit<ModelResult, "unsure" | "drivers">;
}

const KIND_STORES: Kind = {
  week: storesWeek,
  answer: "profit",
  result: ({ range, lost }, input, weeks) => ({
    orders: range("orders", whole),
    basket: range("basket", money),
    profit: range("profit", money),
    on_time: range("onTime", pct),
    lost_orders: lost(),
    stores: [...build(input, true).areas.map((x) => x.id)],
    weeks,
    margin_source: input.real.costed_lines >= REAL_MARGIN_LINES && input.real.margin_pct !== null ? "real" : "assumption",
  }),
};
const KIND_MORNING: Kind = {
  week: morningWeek,
  answer: "profit",
  result: ({ range }, input, weeks) => ({
    section: "morning",
    orders: range("orders", whole),
    basket: range("basket", money),
    profit: range("profit", money),
    fee: range("fee", (x) => Math.round(x)),
    on_time: null,
    lost_orders: { mid: 0, now: 0 },
    stores: morningAreas(input).map((x) => x.id),
    weeks,
    margin_source: input.real.morning?.cost_rate ? "real" : "assumption",
  }),
};
const KIND_B2B: Kind = {
  week: b2bWeek,
  // whatif build (0177): for B2B the answer is the shops' sales (no profit of ours yet).
  answer: "sales",
  result: ({ range, lost }, input, weeks) => ({
    section: "b2b",
    orders: range("orders", whole),
    basket: range("basket", money),
    sales: range("sales", money),
    profit: null,
    on_time: range("onTime", pct),
    lost_orders: lost(),
    stores: buildB2B(input, input.change as B2BChange, true).shops.map((x) => x.id),
    weeks,
    margin_source: null,
  }),
};
const kindOf = (input: ModelInput): Kind => (input.change.type === "b2b" ? KIND_B2B : input.change.type === "morning" ? KIND_MORNING : KIND_STORES);

/** How many weeks a try simulates (10 to 2,000). */
export const simulatedWeeks = (input: ModelInput): number => weeksOf(input);

/** The simulated weeks from..to of a try: each week's figures, tried (t) and today's (b). */
export const weekFigures = (input: ModelInput, from: number, to: number): { t: Figures[]; b: Figures[] } =>
  weekFiguresWith(input, Math.max(0, from), Math.min(to, weeksOf(input)), kindOf(input).week);

/** "What moves this answer most" for these unsure assumptions (unsorted; sortDrivers puts them in order). */
export const driverLines = (input: ModelInput, keys: string[]): Driver[] => {
  const kind = kindOf(input);
  const dw = driverWeeks(input, weeksOf(input));
  return keys.map((key) => driverLine(input, key, dw, kind.week, kind.answer));
};

/** The try's results from all its weeks' figures and its drivers' lines. */
export const resultOf = (input: ModelInput, t: Figures[], b: Figures[], drivers: Driver[]): ModelResult => {
  const keys = sureKeys(input);
  return { ...kindOf(input).result(rangesOf(t, b), input, weeksOf(input)), ...(keys.length ? { unsure: keys, drivers: sortDrivers(drivers) } : {}) };
};
