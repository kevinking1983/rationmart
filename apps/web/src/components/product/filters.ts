import { brandsOf, SORT_LABEL, unitPrice, type BrowseOptions, type BrowseSort, type Product } from "@ration/api";

import type { FilterGroup, FilterValue } from "./FilterSheet";

// The filter sheet's groups (w-shop build). Search results are filtered and sorted in the browser
// (they are already the best matches); a category page is filtered by the database (browse_products),
// so it offers the filters the database takes: sort, brand and veg. Only filters the data backs.

/** A card's price (the lowest size for a product with sizes). */
const cardPrice = (p: Product) => p.from_price ?? p.price;
const offPct = (p: Product) => (p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0);
const inStock = (p: Product) => p.orderable !== false && (p.sizes ?? [p]).some((s) => s.available > 0);
/** Paise per kg, litre or piece, for "Price per kg, lowest first" (sizes that are not a measure go last). */
const perUnit = (p: Product) => unitPrice(p.price, p.unit_label)?.paise ?? Number.MAX_SAFE_INTEGER;

export type SearchSort = BrowseSort | "per_kg" | "discount" | "rating";

export const SEARCH_SORTS: { value: SearchSort; label: string }[] = [
  { value: "shelf", label: "Relevance" },
  { value: "per_kg", label: "Price per kg, lowest first" },
  { value: "price_asc", label: "Price, low to high" },
  { value: "price_desc", label: "Price, high to low" },
  { value: "rating", label: "Rating" },
  { value: "discount", label: "Biggest discount" },
];

/** Price bands in paise: [label, from, to). */
export const PRICE_BANDS: [string, string, number, number][] = [
  ["under100", "Under ₹100", 0, 10000],
  ["100to300", "₹100 to ₹300", 10000, 30000],
  ["300to500", "₹300 to ₹500", 30000, 50000],
  ["over500", "Above ₹500", 50000, Number.MAX_SAFE_INTEGER],
];

const sizeOf = (p: Product) => p.unit_label.trim();

/** One product passes a group's choice (no choice: passes). */
const passes = (p: Product, key: string, chosen: string[]): boolean => {
  if (!chosen.length) return true;
  switch (key) {
    case "size": return chosen.includes(sizeOf(p)) || (p.sizes ?? []).some((s) => chosen.includes(sizeOf(s)));
    case "price": return chosen.some((b) => { const band = PRICE_BANDS.find((x) => x[0] === b); return !!band && cardPrice(p) >= band[2] && cardPrice(p) < band[3]; });
    case "brand": return !!p.brand_name && chosen.includes(p.brand_name);
    case "diet": return chosen.some((d) => (d === "veg" ? p.is_veg === true : p.is_veg === false));
    case "offers": return chosen.every((o) => (o === "on_offer" ? offPct(p) > 0 : o === "in_stock" ? inStock(p) : true));
    default: return true;
  }
};

/** The products a choice shows, in its sort (in stock first, as everywhere). */
export const applySearchFilters = (list: Product[], v: FilterValue): Product[] => {
  const kept = list.filter((p) => Object.entries(v).every(([k, xs]) => k === "sort" || passes(p, k, xs)));
  const sort = (v.sort?.[0] ?? "shelf") as SearchSort;
  const by: Record<SearchSort, (a: Product, b: Product) => number> = {
    shelf: () => 0,
    popular: (a, b) => (b.rating_count ?? 0) - (a.rating_count ?? 0),
    rating: (a, b) => (b.rating_avg ?? 0) - (a.rating_avg ?? 0) || (b.rating_count ?? 0) - (a.rating_count ?? 0),
    price_asc: (a, b) => cardPrice(a) - cardPrice(b),
    price_desc: (a, b) => cardPrice(b) - cardPrice(a),
    per_kg: (a, b) => perUnit(a) - perUnit(b),
    discount: (a, b) => offPct(b) - offPct(a),
  };
  const rank = (p: Product) => (inStock(p) ? 0 : 1);
  return kept.map((p, i) => ({ p, i })).sort((x, y) => rank(x.p) - rank(y.p) || by[sort](x.p, y.p) || x.i - y.i).map((x) => x.p);
};

/** Groups for search results: each only when it can narrow the list (two or more choices with items). */
export const searchGroups = (list: Product[]): FilterGroup[] => {
  const count = (key: string, value: string) => list.filter((p) => passes(p, key, [value])).length;
  const groups: FilterGroup[] = [{ key: "sort", label: "Sort by", type: "radio", options: SEARCH_SORTS }];
  const sizes = [...new Set(list.flatMap((p) => (p.sizes ?? [p]).map(sizeOf)))];
  const sizeOpts = sizes.map((s) => ({ value: s, label: s, count: count("size", s) })).filter((o) => o.count > 0).sort((a, b) => b.count - a.count).slice(0, 12);
  if (sizeOpts.length >= 2) groups.push({ key: "size", label: "Size", type: "checkbox", options: sizeOpts });
  const bands = PRICE_BANDS.map(([value, label]) => ({ value, label, count: count("price", value) })).filter((o) => o.count > 0);
  if (bands.length >= 2) groups.push({ key: "price", label: "Price", type: "radio", options: bands });
  const brands = brandsOf(list);
  if (brands.length >= 2) groups.push({ key: "brand", label: "Brand", type: "checkbox", options: brands.map((b) => ({ value: b.name, label: b.name, count: b.count })) });
  const diet = [{ value: "veg", label: "Veg", count: count("diet", "veg") }, { value: "nonveg", label: "Non-veg", count: count("diet", "nonveg") }].filter((o) => o.count > 0);
  if (diet.length) groups.push({ key: "diet", label: "Diet", type: "radio", options: diet });
  const offers = [{ value: "on_offer", label: "On offer", count: count("offers", "on_offer") }, { value: "in_stock", label: "In stock now", count: count("offers", "in_stock") }].filter((o) => o.count > 0);
  if (offers.length) groups.push({ key: "offers", label: "Offers", type: "checkbox", options: offers });
  return groups;
};

const CATEGORY_SORTS: BrowseSort[] = ["shelf", "popular", "price_asc", "price_desc"];

/** Groups for a category page: what the database filters by (sort, one brand, veg). */
export const categoryGroups = (brands: { name: string; count: number }[], hasVeg: boolean): FilterGroup[] => {
  const groups: FilterGroup[] = [{ key: "sort", label: "Sort by", type: "radio", options: CATEGORY_SORTS.map((s) => ({ value: s, label: s === "shelf" ? "Relevance" : SORT_LABEL[s] })) }];
  if (brands.length >= 2) groups.push({ key: "brand", label: "Brand", type: "radio", options: brands.map((b) => ({ value: b.name, label: b.name, count: b.count })) });
  if (hasVeg) groups.push({ key: "diet", label: "Diet", type: "radio", options: [{ value: "veg", label: "Veg" }, { value: "nonveg", label: "Non-veg" }] });
  return groups;
};

/** The sheet's choice as the database's browse options. */
export const toBrowseOptions = (v: FilterValue): BrowseOptions => ({
  sort: (v.sort?.[0] as BrowseSort | undefined) ?? "shelf",
  brand: v.brand?.[0] ?? null,
  veg: v.diet?.[0] === "veg" ? true : v.diet?.[0] === "nonveg" ? false : null,
});

/** The sort's label for the "Sort ▾" chip. */
export const sortLabel = (groups: FilterGroup[], v: FilterValue): string | undefined =>
  groups.find((g) => g.key === "sort")?.options.find((o) => o.value === v.sort?.[0])?.label;
