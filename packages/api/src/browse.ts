import type { SupabaseClient } from "@supabase/supabase-js";

import type { Product } from "./catalog";
import type { Client } from "./client";

/** Functions newer than the generated database types (0084). */
const raw = (client: Client) => client as unknown as SupabaseClient;

const ok = async <T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

// ---------------------------------------------------------------------------------------------
// The owner's settings (Console > Settings > Ratings, photos and the area waitlist)
// ---------------------------------------------------------------------------------------------
export interface CatalogSettings {
  /** Ratings needed before stars show, for a price under rating_band_low, up to rating_band_high, above it. */
  rating_min_low: number;
  rating_min_mid: number;
  rating_min_high: number;
  /** Price bands in paise (₹200 and ₹1,000 to start). */
  rating_band_low: number;
  rating_band_high: number;
  /** Days after submitting that a customer can change a rating; then it is locked. */
  rating_edit_days: number;
  /** "Tell me when you deliver here" sign-ups are deleted after this many months (12 at most). */
  area_waitlist_months: number;
  updated_at?: string;
}

/** What the settings start as (used until they load). */
export const DEFAULT_CATALOG_SETTINGS: CatalogSettings = {
  rating_min_low: 5,
  rating_min_mid: 3,
  rating_min_high: 2,
  rating_band_low: 20000,
  rating_band_high: 100000,
  rating_edit_days: 7,
  area_waitlist_months: 12,
};

/**
 * Whether a product's stars show: once it has enough ratings for its price (cheap items need more).
 * The database's rating_shown does the same.
 */
export const ratingShown = (p: Pick<Product, "price" | "rating_avg" | "rating_count">, s: CatalogSettings = DEFAULT_CATALOG_SETTINGS): boolean => {
  const count = p.rating_count ?? 0;
  if (!count || p.rating_avg == null) return false;
  const min = p.price < s.rating_band_low ? s.rating_min_low : p.price <= s.rating_band_high ? s.rating_min_mid : s.rating_min_high;
  return count >= min;
};

/** "4.3" */
export const ratingText = (avg: number): string => (Math.round(avg * 10) / 10).toFixed(1);

// ---------------------------------------------------------------------------------------------
// Sort and filter (category pages in the database; search results here)
// ---------------------------------------------------------------------------------------------
export type BrowseSort = "shelf" | "price_asc" | "price_desc" | "popular";

export const SORT_LABEL: Record<BrowseSort, string> = {
  shelf: "Relevance",
  popular: "Popular",
  price_asc: "Price: low to high",
  price_desc: "Price: high to low",
};

export interface BrowseOptions {
  sort?: BrowseSort;
  /** true: vegetarian only; false: non-vegetarian only; null: both. */
  veg?: boolean | null;
  brand?: string | null;
}

export interface BrowsePage {
  products: Product[];
  /** Cards in the whole category with these filters. */
  total: number;
  /** The brands in the category (most products first), for the brand filter. */
  brands: { name: string; count: number }[];
  /** Whether any product here is marked veg or non-veg (the veg filter shows only then). */
  hasVeg: boolean;
  /** veg build (0180): items hidden by the customer's Vegetarian home choice ("hide"), 0 otherwise. */
  vegHidden?: number;
  /** Where the next page starts, or null after the last page. */
  nextOffset: number | null;
}

/** How many filters are on (the "Filter (2)" label). */
export const activeFilters = (o: BrowseOptions): number => (o.veg != null ? 1 : 0) + (o.brand ? 1 : 0);

const cardPrice = (p: Product) => p.from_price ?? p.price;

/**
 * Search results sorted and filtered on the phone (they are already the best matches; "shelf" keeps
 * the search's order). In stock first, as everywhere. "popular" uses ratings as the nearest signal
 * a search result carries.
 */
export const sortAndFilter = (list: Product[], o: BrowseOptions): Product[] => {
  const kept = list.filter((p) => (o.veg == null || p.is_veg === o.veg) && (!o.brand || p.brand_name === o.brand));
  const inStock = (p: Product) => (p.orderable !== false && (p.sizes ?? [p]).some((s) => s.available > 0) ? 0 : 1);
  const by: Record<BrowseSort, (a: Product, b: Product) => number> = {
    shelf: () => 0,
    price_asc: (a, b) => cardPrice(a) - cardPrice(b),
    price_desc: (a, b) => cardPrice(b) - cardPrice(a),
    popular: (a, b) => (b.rating_count ?? 0) - (a.rating_count ?? 0),
  };
  return kept.map((p, i) => ({ p, i })).sort((x, y) => inStock(x.p) - inStock(y.p) || by[o.sort ?? "shelf"](x.p, y.p) || x.i - y.i).map((x) => x.p);
};

/** The brands among some products, most products first (for the search page's brand filter). */
export const brandsOf = (list: Product[]): { name: string; count: number }[] => {
  const n = new Map<string, number>();
  for (const p of list) if (p.brand_name) n.set(p.brand_name, (n.get(p.brand_name) ?? 0) + 1);
  return [...n.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

// ---------------------------------------------------------------------------------------------
// Recent searches (kept on the phone or in the browser only)
// ---------------------------------------------------------------------------------------------
export const RECENT_SEARCHES_MAX = 8;

/** The list with `q` first (once, whatever its case), at most RECENT_SEARCHES_MAX. */
export const rememberSearch = (list: string[], q: string, max = RECENT_SEARCHES_MAX): string[] => {
  const t = q.trim().replace(/\s+/g, " ");
  if (t.length < 2) return list;
  return [t, ...list.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, max);
};

// ---------------------------------------------------------------------------------------------
// Sharing a product: the website's link (it opens the app where it is installed)
// ---------------------------------------------------------------------------------------------
export const productUrl = (siteUrl: string, slug: string): string => `${siteUrl.replace(/\/$/, "")}/product/${encodeURIComponent(slug)}`;

export const shareText = (p: Pick<Product, "name" | "unit_label" | "price">, priceText: string): string => `${p.name} (${p.unit_label}) for ${priceText} on RationMart`;

// ---------------------------------------------------------------------------------------------
// A customer's own ratings
// ---------------------------------------------------------------------------------------------
export interface MyRating {
  product_id: string;
  /** null: not rated yet. */
  rating: number | null;
  rated_at: string | null;
  /** When the change window closes (null: not rated, or rating again after a newer delivery). */
  editable_until: string | null;
  /** Past the window: the stars show but cannot be changed. */
  locked: boolean;
}

/** "Notify me when back" (customer_stock_alert, 0054). */
export const describeStockAlertError = (code: string): string | null =>
  ({
    IN_STOCK: "It is back in stock: add it to your cart.",
    ALERT_LIMIT: "You are waiting for 30 items already. Remove some under What RationMart remembers first.",
    UNAUTHENTICATED: "Log in to be told when it is back.",
  })[code] ?? null;

/** A database error's code (RATING_LOCKED) turned into the customer's words, else a general line. */
export const describeBrowseError = (e: unknown): string => {
  const raw = (e as { message?: string } | null)?.message ?? String(e);
  const code = raw.match(/[A-Z][A-Z_]{3,}/)?.[0] ?? "";
  return describeRatingError(code) ?? describeWaitlistError(code) ?? describeStockAlertError(code) ?? "Something went wrong. Check your internet connection and try again.";
};

export const describeRatingError = (code: string): string | null =>
  ({
    RATING_LOCKED: "Ratings can be changed for a few days after you give them. This one is locked now.",
    REVIEW_NOT_ELIGIBLE: "You can rate items from your delivered orders.",
  })[code] ?? null;

// ---------------------------------------------------------------------------------------------
// "Tell me when you deliver here" (customers) and its map (admins)
// ---------------------------------------------------------------------------------------------
export interface AreaSignup {
  id: string;
  lat: number;
  lng: number;
  area: string | null;
  pincode: string | null;
  created_at: string;
  notified_at: string | null;
  notified_store: string | null;
}

export interface AreaWaitlistView {
  months: number;
  signups: AreaSignup[];
  /** Dark stores and godowns, each with the sign-ups inside its delivery area not yet told. */
  stores: { id: string; name: string; code: string; kind: "dark_store" | "godown"; lat: number; lng: number; waiting: number }[];
}

export const describeWaitlistError = (code: string): string | null =>
  ({
    CONSENT_REQUIRED: "Tick the box to say we may message you once.",
    ALREADY_SERVED: "Good news: we deliver here now.",
    WAITLIST_LIMIT: "You are already waiting for 5 places. Remove them first to add another.",
  })[code] ?? null;

export const createBrowseApi = (client: Client) => ({
  /** The owner's display settings (anyone may read them). */
  settings: async (): Promise<CatalogSettings> => {
    const { data, error } = await raw(client).from("catalog_settings").select("rating_min_low, rating_min_mid, rating_min_high, rating_band_low, rating_band_high, rating_edit_days, area_waitlist_months").maybeSingle();
    if (error) throw error;
    return { ...DEFAULT_CATALOG_SETTINGS, ...((data as Partial<CatalogSettings> | null) ?? {}) };
  },

  ratings: {
    /** The customer's stars for each product on a delivered order (filled in when they reopen it). */
    mine: async (orderId: string): Promise<MyRating[]> => (await ok<MyRating[] | null>(raw(client).rpc("my_product_ratings", { p_order_id: orderId }))) ?? [],
    /** Rate (or change the rating of) a product from a delivered order; one rating per product. */
    rate: (orderId: string, productId: string, rating: number) =>
      ok<MyRating>(raw(client).rpc("rate_product", { p_order_id: orderId, p_product_id: productId, p_rating: rating })),
  },

  areaWaitlist: {
    join: (at: { lat: number; lng: number; area?: string | null; pincode?: string | null }, consent: boolean) =>
      ok<string>(raw(client).rpc("join_area_waitlist", { p_lat: at.lat, p_lng: at.lng, p_area: at.area ?? null, p_pincode: at.pincode ?? null, p_consent: consent })),
    joined: (lat: number, lng: number) => ok<boolean>(raw(client).rpc("area_waitlist_joined", { p_lat: lat, p_lng: lng })),
    /** Takes the consent back: every place the customer asked about is deleted. */
    leave: () => ok<number>(raw(client).rpc("leave_area_waitlist")),
  },

  admin: {
    settings: () => ok<CatalogSettings>(raw(client).rpc("admin_catalog_settings")),
    setSettings: (patch: Partial<Omit<CatalogSettings, "updated_at">>) => ok<CatalogSettings>(raw(client).rpc("admin_set_catalog_settings", { p_patch: patch })),
    areaWaitlist: () => ok<AreaWaitlistView>(raw(client).rpc("admin_area_waitlist")),
    /** "Notify the waitlist for this store's area": one message each; returns how many were told. */
    notifyArea: (storeId: string) => ok<number>(raw(client).rpc("admin_notify_area_waitlist", { p_store_id: storeId })),
    /** A product's photos (front, back with the label, size in hand), in order; the first is the main one. */
    setPhotos: async (productId: string, images: string[]): Promise<void> => {
      const { error } = await raw(client).from("products").update({ images }).eq("id", productId);
      if (error) throw error;
    },
  },
});

export type BrowseApi = ReturnType<typeof createBrowseApi>;

// ---------------------------------------------------------------------------------------------
// Website links opened in the app (Android app links)
// ---------------------------------------------------------------------------------------------
/** The paths of the website the app opens (assetlinks and the app's intent filters list the same). */
// sources build (0190): a poster's, leaflet's or message's link (/from/<label>) opens in the app too.
export const APP_LINK_PATHS = ["/product/", "/account/orders/", "/track/", "/where/", "/from/"] as const;

/**
 * The app's screen for a website link: /product/<slug> is the same in both, a website order
 * (/account/orders/<id>) is the app's /order/<id>, a shared order (/track/<token>) and a location
 * request (/where/<token>, 0120) open the same paths in the app, any other website page opens the home screen.
 * The app's own links (ration://...) pass through unchanged.
 */
export const appPathFor = (path: string): string => {
  const m = /^https?:\/\/[^/]+(\/[^?#]*)?/i.exec(path);
  if (!m) return path;
  const p = m[1] ?? "/";
  const product = /^\/product\/([^/]+)\/?$/.exec(p);
  if (product) return `/product/${product[1]}`;
  const order = /^\/account\/orders\/([0-9a-f-]{36})\/?$/i.exec(p);
  if (order) return `/order/${order[1]}`;
  const shared = /^\/(track|where)\/([0-9a-f]{32})\/?$/.exec(p);
  if (shared) return `/${shared[1]}/${shared[2]}`;
  // sources build (0190): a labelled link keeps its label for the app's /from screen.
  const from = /^\/from\/([a-z0-9][a-z0-9-]{0,38}[a-z0-9])\/?$/i.exec(p);
  if (from) return `/from/${from[1].toLowerCase()}`;
  // m-account build: a family cart invite (familyInviteLink) keeps its code for the join screen.
  if (/^\/family\/join\/?$/.test(p)) {
    const code = /[?&]code=([A-Za-z0-9_-]{22})(?:[&#]|$)/.exec(path)?.[1];
    return code ? `/family/join?code=${code}` : "/family";
  }
  return "/";
};

// ---------------------------------------------------------------------------------------------
// Search engines and link previews (the website's product pages)
// ---------------------------------------------------------------------------------------------
export interface SeoProduct {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  unit_label: string;
  brand_name: string | null;
  /** RATION's price in paise (a store may sell it for less). */
  price: number;
  mrp: number;
  images: string[];
  rating_avg: number | null;
  rating_count: number;
  /** In stock at any location now. */
  in_stock: boolean;
}

const rupees = (paise: number) => (paise / 100).toFixed(2);

/** "₹45 · 1 kg · Aashirvaad": the preview line under a shared product link. */
export const previewDescription = (p: SeoProduct, priceText: string): string =>
  [priceText, p.unit_label, p.brand_name, p.description?.slice(0, 140)].filter(Boolean).join(" · ");

/**
 * schema.org Product for Google: name, photos, price and availability, and the rating only when the
 * product shows its stars (enough ratings for its price).
 */
export const productStructuredData = (p: SeoProduct, url: string, s: CatalogSettings = DEFAULT_CATALOG_SETTINGS): Record<string, unknown> => ({
  "@context": "https://schema.org",
  "@type": "Product",
  name: p.name,
  sku: p.id,
  url,
  ...(p.images.length ? { image: p.images } : {}),
  ...(p.description ? { description: p.description } : {}),
  ...(p.brand_name ? { brand: { "@type": "Brand", name: p.brand_name } } : {}),
  size: p.unit_label,
  offers: {
    "@type": "Offer",
    url,
    priceCurrency: "INR",
    price: rupees(p.price),
    availability: p.in_stock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    itemCondition: "https://schema.org/NewCondition",
  },
  ...(ratingShown(p, s) ? { aggregateRating: { "@type": "AggregateRating", ratingValue: ratingText(p.rating_avg!), reviewCount: p.rating_count, bestRating: 5, worstRating: 1 } } : {}),
});
