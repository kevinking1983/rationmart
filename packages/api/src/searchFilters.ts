/**
 * Filters and sort for search results (the customer redesign's two-panel sheet, mockup screen 3):
 * groups on the left with how many options are on, options on the right with how many products each
 * would show, removable chips above the results, "Clear all" and "Show N items". Pure functions, so
 * the app and the website show the same groups and the same counts.
 *
 * Every option comes from the products' own data (size, price, brand, veg mark, MRP, ratings shown,
 * stock): nothing is claimed that the data cannot back, and an option nothing matches is left out.
 * Options in one group widen the choice (Veg or Non-veg); groups narrow it (5 kg and Veg).
 */
import { DEFAULT_CATALOG_SETTINGS, ratingShown, type CatalogSettings } from "./browse";
import { sizeAmount, unitPrice, type Product } from "./catalog";

export type FilterGroupKey = "size" | "price" | "brand" | "diet" | "offers" | "rating" | "stock";
export type SearchSort = "relevance" | "unit_price" | "price_asc" | "price_desc" | "rating" | "discount";

/** The options on, per group (option keys). */
export type SearchFilters = Partial<Record<FilterGroupKey, string[]>>;

export interface FilterOption {
  key: string;
  label: string;
  /** Products this option would show, with the other groups' choices kept. */
  count: number;
}

export interface FilterGroup {
  key: FilterGroupKey;
  label: string;
  options: FilterOption[];
}

export const SEARCH_SORT_LABEL: Record<SearchSort, string> = {
  relevance: "Relevance",
  unit_price: "Price per kg, lowest first",
  price_asc: "Price, low to high",
  price_desc: "Price, high to low",
  rating: "Rating",
  discount: "Biggest discount",
};

const GROUP_LABEL: Record<FilterGroupKey, string> = {
  size: "Size",
  price: "Price",
  brand: "Brand",
  diet: "Diet",
  offers: "Offers",
  rating: "Rating",
  stock: "Availability",
};

const GROUP_ORDER: FilterGroupKey[] = ["size", "price", "brand", "diet", "offers", "rating", "stock"];

/** Price bands in paise: [key, label, from (inclusive), to (exclusive)]. */
const PRICE_BANDS: [string, string, number, number][] = [
  ["0-50", "Under ₹50", 0, 5_000],
  ["50-100", "₹50 to ₹100", 5_000, 10_000],
  ["100-200", "₹100 to ₹200", 10_000, 20_000],
  ["200-500", "₹200 to ₹500", 20_000, 50_000],
  ["500+", "₹500 and above", 50_000, Number.POSITIVE_INFINITY],
];

const OFFERS: [string, string, number][] = [
  ["any", "Any discount on MRP", 1],
  ["10", "10% off or more", 10],
  ["25", "25% off or more", 25],
];

/** The sizes a card stands for (one, or every size of a product with sizes). */
const sizesOf = (p: Product): Product[] => (p.sizes?.length ? p.sizes : [p]);
const cardPrice = (p: Product): number => p.from_price ?? p.price;
const offPct = (p: Pick<Product, "mrp" | "price">): number => (p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0);
const bestOff = (p: Product): number => Math.max(...sizesOf(p).map(offPct));
const inStock = (p: Product): boolean => p.orderable !== false && sizesOf(p).some((s) => s.available > 0);

/** "5 kg", "500 g", "1 L": one way of writing each size, so "5kg" and "5 Kg" are one option. */
export const sizeKey = (label: string): string => {
  const s = sizeAmount(label);
  if (!s) return label.trim().toLowerCase().replace(/\s+/g, " ");
  if (s.unit === "piece") return `${s.amount} pc`;
  const big = s.amount >= 1000;
  const n = big ? s.amount / 1000 : s.amount;
  const unit = s.unit === "g" ? (big ? "kg" : "g") : big ? "L" : "ml";
  return `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0+$/, "")} ${unit}`;
};

/** Whether one product passes one group's options (none on: it passes). */
const passes = (p: Product, group: FilterGroupKey, keys: string[] | undefined, settings: CatalogSettings): boolean => {
  if (!keys?.length) return true;
  switch (group) {
    case "size":
      return sizesOf(p).some((s) => keys.includes(sizeKey(s.unit_label)));
    case "price":
      return keys.some((k) => {
        const band = PRICE_BANDS.find((b) => b[0] === k);
        return !!band && sizesOf(p).some((s) => s.price >= band[2] && s.price < band[3]);
      });
    case "brand":
      return !!p.brand_name && keys.includes(p.brand_name);
    case "diet":
      return (keys.includes("veg") && p.is_veg === true) || (keys.includes("nonveg") && p.is_veg === false);
    case "offers":
      return keys.some((k) => {
        const o = OFFERS.find((x) => x[0] === k);
        return !!o && bestOff(p) >= o[2];
      });
    case "rating":
      return keys.includes("4") && ratingShown(p, settings) && (p.rating_avg ?? 0) >= 4;
    case "stock":
      return keys.includes("in_stock") && inStock(p);
  }
};

/** The products that pass every group's options (except `skip`, for an option's own count). */
const kept = (list: Product[], f: SearchFilters, settings: CatalogSettings, skip?: FilterGroupKey): Product[] =>
  list.filter((p) => GROUP_ORDER.every((g) => g === skip || passes(p, g, f[g], settings)));

/** How many options are on (the "Filters · 2" button). */
export const filtersOn = (f: SearchFilters): number => GROUP_ORDER.reduce((n, g) => n + (f[g]?.length ?? 0), 0);

/**
 * The groups for these results, each with its options and their counts. A group shows only when it
 * would help: at least two options with products, or (one-option groups such as Availability) when it
 * narrows the list. An option already on always stays, so it can be taken off.
 */
export const filterGroups = (list: Product[], f: SearchFilters = {}, settings: CatalogSettings = DEFAULT_CATALOG_SETTINGS): FilterGroup[] => {
  const groups: FilterGroup[] = [];
  for (const g of GROUP_ORDER) {
    const base = kept(list, f, settings, g);
    const count = (key: string) => base.filter((p) => passes(p, g, [key], settings)).length;
    let candidates: { key: string; label: string }[] = [];
    if (g === "size") {
      const seen = new Map<string, number>();
      for (const p of list) for (const s of sizesOf(p)) {
        const k = sizeKey(s.unit_label);
        const amount = sizeAmount(s.unit_label);
        if (!seen.has(k)) seen.set(k, amount ? (amount.unit === "piece" ? 1e9 : 0) + amount.amount : 2e9);
      }
      candidates = [...seen.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([k]) => ({ key: k, label: k }));
    } else if (g === "price") {
      candidates = PRICE_BANDS.map(([key, label]) => ({ key, label }));
    } else if (g === "brand") {
      const n = new Map<string, number>();
      for (const p of list) if (p.brand_name) n.set(p.brand_name, (n.get(p.brand_name) ?? 0) + 1);
      candidates = [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => ({ key: k, label: k }));
    } else if (g === "diet") {
      candidates = [{ key: "veg", label: "Veg" }, { key: "nonveg", label: "Non-veg" }];
    } else if (g === "offers") {
      candidates = OFFERS.map(([key, label]) => ({ key, label }));
    } else if (g === "rating") {
      candidates = [{ key: "4", label: "4★ and above" }];
    } else {
      candidates = [{ key: "in_stock", label: "In stock only" }];
    }
    const on = f[g] ?? [];
    // An option on that these results no longer have (a new search) stays, so it can be taken off.
    for (const k of on) if (!candidates.some((o) => o.key === k)) candidates.push({ key: k, label: k });
    const options = candidates.map((o) => ({ ...o, count: count(o.key) })).filter((o) => o.count > 0 || on.includes(o.key));
    const single = g === "rating" || g === "stock" || g === "offers";
    const useful = on.length > 0 || (single ? options.some((o) => o.count > 0 && o.count < base.length) : options.length >= 2);
    if (useful) groups.push({ key: g, label: GROUP_LABEL[g], options });
  }
  return groups;
};

/** The chips above the results: one per option on, each removable. */
export const filterChips = (f: SearchFilters): { group: FilterGroupKey; key: string; label: string }[] =>
  GROUP_ORDER.flatMap((g) =>
    (f[g] ?? []).map((key) => ({
      group: g,
      key,
      label:
        g === "price" ? (PRICE_BANDS.find((b) => b[0] === key)?.[1] ?? key)
        : g === "diet" ? (key === "veg" ? "Veg" : "Non-veg")
        : g === "offers" ? (OFFERS.find((o) => o[0] === key)?.[1] ?? key)
        : g === "rating" ? "4★ and above"
        : g === "stock" ? "In stock"
        : key,
    })),
  );

/** One option on or off. */
export const toggleFilter = (f: SearchFilters, group: FilterGroupKey, key: string): SearchFilters => {
  const on = f[group] ?? [];
  const next = on.includes(key) ? on.filter((k) => k !== key) : [...on, key];
  return { ...f, [group]: next.length ? next : undefined };
};

/**
 * The results filtered and sorted: in stock first, as everywhere; "relevance" keeps the search's
 * order. Price per kg puts sizes without a measure (a bunch, a set) last.
 */
export const applySearchFilters = (list: Product[], f: SearchFilters, sort: SearchSort = "relevance", settings: CatalogSettings = DEFAULT_CATALOG_SETTINGS): Product[] => {
  const perUnit = (p: Product) => unitPrice(cardPrice(p), p.unit_label)?.paise ?? Number.POSITIVE_INFINITY;
  const rating = (p: Product) => (ratingShown(p, settings) ? (p.rating_avg ?? 0) : -1);
  const by: Record<SearchSort, (a: Product, b: Product) => number> = {
    relevance: () => 0,
    // Two sizes without a measure are equal (Infinity - Infinity is NaN).
    unit_price: (a, b) => perUnit(a) - perUnit(b) || 0,
    price_asc: (a, b) => cardPrice(a) - cardPrice(b),
    price_desc: (a, b) => cardPrice(b) - cardPrice(a),
    rating: (a, b) => rating(b) - rating(a) || (b.rating_count ?? 0) - (a.rating_count ?? 0),
    discount: (a, b) => bestOff(b) - bestOff(a),
  };
  return kept(list, f, settings)
    .map((p, i) => ({ p, i }))
    .sort((x, y) => Number(!inStock(x.p)) - Number(!inStock(y.p)) || by[sort](x.p, y.p) || x.i - y.i)
    .map((x) => x.p);
};
