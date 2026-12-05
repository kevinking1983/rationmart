import type { SupabaseClient } from "@supabase/supabase-js";

import type { Banner, Category, Product } from "./catalog";
import type { Client } from "./client";
import type { DealItem, TopUpItem, TrendingItem } from "./discover";
import type { UpcomingFestival } from "./dishes";

/**
 * Home in two prepared packages (0148, the home build), instead of a call per row.
 *
 * The STORE's package (`home_store`): everything every customer of one catalogue source sees (a
 * store id, or "list:dark_store" / "list:godown" for the default lists): the categories, the
 * hero's words for every kind of day, the chips, the banners that reach everyone, the fees and the
 * store's rows ("places"). It holds nothing personal, so the app may keep it in normal storage for
 * up to 24 hours and the website may let Cloudflare keep it for a short while. The server rebuilds
 * it when prices, stock, banners or the catalogue change (at most once a minute, plus a timed
 * backstop).
 *
 * The CUSTOMER's package (`home_personal`, login required): the day's arrangement (made once a day
 * by fixed rules from what they buy, view and search; no AI) and their own rows (their regulars,
 * what is due, pairs, still on the shelf, cook tonight, something different). It is never stored
 * on the phone or at Cloudflare.
 *
 * Both answer `{unchanged: true, version}` when the caller already has that version.
 *
 * The format is general so B2B can reuse it later: a package is a list of places, each with a
 * kind, a title, a subtitle, its items and a "See all" link. Fields may be added; none are
 * renamed while `format` stays 1.
 */

// ---------------------------------------------------------------------------------------------
// The format
// ---------------------------------------------------------------------------------------------

/** The kinds of day the hero follows (India time). */
export type HomeDayKind = "festival" | "new_month" | "morning" | "weekend" | "other";

export interface HomeHeroTile {
  label: string;
  link: string | null;
  image: string | null;
}

export interface HomeHeroDay {
  title: string;
  line: string | null;
  action_label: string | null;
  action_link: string | null;
  tiles: HomeHeroTile[];
}

export interface HomeChip {
  kind: "monthly" | "big_packs" | "fresh" | "morning" | "festival" | string;
  label: string;
  link: string;
}

/** A product card on a row, with what some rows add. */
export type HomeProduct = Product &
  Partial<Pick<TrendingItem, "reason" | "morning">> &
  Partial<Pick<DealItem, "off_pct" | "saving" | "lowest_in_30_days">> & {
    /** Big packs: the pack's size in grams (millilitres count as grams). */
    pack_g?: number | null;
    /** Fresh: packed for the order / arrived today. */
    packed_for_order?: boolean;
    arrived_today?: boolean;
  };

export interface HomeBrand {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  products: HomeProduct[];
}

/** The store's places and the customer's places. */
export type HomeStoreKind = "fresh" | "kitchen" | "popular" | "big_packs" | "combos" | "new" | "regional" | "different" | "deals" | "brands";
export type HomePersonalKind = "kitchen" | "top_up" | "pairs" | "still" | "cook" | "different";
export type HomePlaceKind = HomeStoreKind | HomePersonalKind;

export interface HomePlace<T = unknown> {
  kind: HomePlaceKind | string;
  title: string | null;
  subtitle: string | null;
  items: T[];
  /** "See all": a route on both apps, or null. */
  link: string | null;
}

export interface HomeStorePackage {
  format: 1;
  kind: "store";
  source: string;
  section: "ten_min" | "two_day";
  /** The store's city ("Hyderabad"), null on a default list. */
  city: string | null;
  store: { id: string; name: string; kind: string } | null;
  categories: Category[];
  hero: { days: Partial<Record<HomeDayKind, HomeHeroDay>>; festival_day: string | null; week_days: number };
  festival: UpcomingFestival | null;
  chips: HomeChip[];
  banners: Banner[];
  /** Morning deliveries at this store ("05:30" to "07:00"), null where it takes none. */
  morning: { from: string; to: string } | null;
  two_day_line: string;
  fees: { delivery_fee: number; free_delivery_from: number } | null;
  row_min_items: number;
  places: HomePlace[];
  version: string;
  built_at: string;
}

export interface HomePersonalPackage {
  format: 1;
  kind: "personal";
  source: string;
  /** The India day it was arranged for (YYYY-MM-DD). */
  day: string;
  new_customer: boolean;
  /** Department slugs, the customer's first. */
  category_order: string[];
  /** Per department slug: its shelves' slugs, the customer's first. */
  tile_order: Record<string, string[]>;
  /** The rows (HOME_ROWS) in the customer's order. */
  place_order: string[];
  /** Per store row: item ids in the customer's order. */
  order: Record<string, string[]>;
  places: HomePlace[];
  banners: Banner[];
  morning_active: boolean;
  savings_month: number;
  /** veg build (0180): the customer's Vegetarian home choice; null or missing when off. */
  veg?: HomeVeg | null;
  version: string;
}

/**
 * veg build (0180, point 136): "My home is vegetarian". The store's rows are the same for every
 * customer (the store package), so the customer's package says how to show them: non-veg moved
 * after the rest, or left out. The database applies the same rule to everything else.
 */
export interface HomeVeg {
  mode: "bottom" | "hide";
  /** Shelves without food (category slugs, and every shelf under them): no veg mark there is not non-veg. */
  no_food: string[];
  /** Shelves (category slugs, any level) whose items here are all non-veg: tiles moved last or left out. */
  shelves: string[];
}

export interface HomeUnchanged {
  unchanged: true;
  version: string;
}

export type HomeAnswer<T> = T | HomeUnchanged;

export const isUnchanged = <T>(a: HomeAnswer<T> | null | undefined): a is HomeUnchanged => !!a && (a as HomeUnchanged).unchanged === true;

/** Keep what we have when the server says nothing changed. */
export const settleAnswer = <T extends { version: string }>(answer: HomeAnswer<T>, have: T | null | undefined): T | null =>
  isUnchanged(answer) ? (have && have.version === answer.version ? have : null) : answer;

// ---------------------------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------------------------

const raw = (client: Client) => client as unknown as SupabaseClient;

export const createHomeApi = (client: Client) => {
  const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await raw(client).rpc(fn, args);
    if (error) throw error;
    return data as T;
  };
  return {
    /** The store's package (no login needed); `have` is the version already held. */
    store: (source: string, have?: string | null) => rpc<HomeAnswer<HomeStorePackage>>("home_store", { p_source: source, p_have: have ?? null }),
    /** The customer's package (login required). */
    personal: (source: string, have?: string | null) => rpc<HomeAnswer<HomePersonalPackage>>("home_personal", { p_source: source, p_have: have ?? null }),
    admin: {
      packages: () => rpc<HomePackagesStatus>("admin_home_packages", {}),
      setHeroDay: (d: HomeHeroDayEdit) =>
        rpc<HomePackagesStatus>("admin_set_home_hero_day", {
          p_kind: d.kind,
          p_title: d.title,
          p_line: d.line,
          p_tiles: d.tiles,
          p_action_label: d.action_label,
          p_action_link: d.action_link,
        }),
      rebuild: () => rpc<HomePackagesStatus>("admin_rebuild_home_packages", {}),
    },
  };
};

/** Console > Settings > Home rows: the hero's words for each kind of day, as saved. */
export interface HomeHeroDayEdit {
  kind: HomeDayKind;
  title: string;
  line: string | null;
  /** image: a category slug whose picture the tile shows. */
  tiles: { label: string; link: string; image: string | null }[];
  action_label: string | null;
  action_link: string | null;
}

/** Console > Settings > Home rows: how the prepared packages stand. */
export interface HomePackagesStatus {
  hero_days: (HomeHeroDayEdit & { sort_order: number })[];
  stores: number;
  waiting: number;
  last_built_at: string | null;
  slowest_ms: number | null;
  customers_today: number;
}

// ---------------------------------------------------------------------------------------------
// The day (mirrors core.home_day_kind; India has no daylight saving, so +5:30 always)
// ---------------------------------------------------------------------------------------------

const IST_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** The India date (YYYY-MM-DD) at a moment. */
export const istDay = (at: Date): string => new Date(at.getTime() + IST_MS).toISOString().slice(0, 10);

/**
 * Which hero today: festival week (the festival's day within weekDays), then the new month (1st to
 * 5th), then the morning (7 to 10 am), then the weekend, then other days.
 */
export const homeDayKind = (at: Date, festivalDay: string | null | undefined, weekDays = 7): HomeDayKind => {
  const ist = new Date(at.getTime() + IST_MS);
  const today = ist.toISOString().slice(0, 10);
  if (festivalDay) {
    const last = new Date(Date.parse(`${today}T00:00:00Z`) + weekDays * DAY_MS).toISOString().slice(0, 10);
    if (festivalDay >= today && festivalDay <= last) return "festival";
  }
  if (ist.getUTCDate() <= 5) return "new_month";
  const hour = ist.getUTCHours();
  if (hour >= 7 && hour < 10) return "morning";
  const dow = ist.getUTCDay();
  if (dow === 0 || dow === 6) return "weekend";
  return "other";
};

/** The hero for the moment, falling back to the other days' words. */
export const pickHero = (pkg: Pick<HomeStorePackage, "hero">, at: Date): (HomeHeroDay & { kind: HomeDayKind }) | null => {
  const kind = homeDayKind(at, pkg.hero.festival_day, pkg.hero.week_days);
  const day = pkg.hero.days[kind];
  if (day) return { ...day, kind };
  const other = pkg.hero.days.other;
  return other ? { ...other, kind: "other" } : null;
};

// ---------------------------------------------------------------------------------------------
// The arrangement (the screens draw what this returns, in order)
// ---------------------------------------------------------------------------------------------

/** The rows, in the boards' order (core.home_row_kinds). */
export const HOME_ROWS = ["kitchen", "popular", "big_packs", "combos", "pairs", "new", "still", "cook", "regional", "different", "deals", "brands"] as const;

/** Our own blocks between the rows, after the row in that slot (counted in the customer's order). */
export type HomeOurs = "order_your_way" | "morning" | "two_day" | "festival" | "season" | "savings" | "family" | "business";
const OURS_AFTER: Record<number, HomeOurs[]> = {
  3: ["order_your_way", "morning"],
  8: ["two_day"],
  9: ["festival"],
  10: ["season"],
  11: ["savings"],
  12: ["family", "business"],
};

/** What Easy mode leaves out (it keeps kitchen basics, big packs, good value, the banners and the end). */
const EASY_HIDES = new Set<string>(["popular", "combos", "pairs", "new", "still", "cook", "regional", "different", "brands", "season", "family", "business"]);

export type HomeBlock = { type: "place"; place: HomePlace } | { type: "ours"; name: HomeOurs };

const idOf = (item: unknown): string => String((item as { id?: unknown })?.id ?? "");

/** A row's items in the customer's order; items the order does not name keep their place after. */
export const orderItems = <T>(items: T[], order: string[] | undefined): T[] => {
  if (!order?.length) return items;
  const rank = new Map(order.map((id, i) => [id, i]));
  return items
    .map((item, i) => ({ item, i, r: rank.get(idOf(item)) }))
    .sort((a, b) => (a.r ?? order.length + a.i) - (b.r ?? order.length + b.i))
    .map((x) => x.item);
};

/**
 * Non-veg for a vegetarian home (the database's core.veg_not): marked non-veg, or no veg mark on a
 * shelf with food. A card whose shelf is unknown counts as non-veg (safe).
 */
export const vegNot = (
  item: { is_veg?: boolean | null; category_id?: string | null },
  categories: Pick<Category, "id" | "parent_id" | "slug">[],
  veg: Pick<HomeVeg, "no_food">,
): boolean => {
  if (item.is_veg === true) return false;
  if (item.is_veg === false) return true;
  const up = categoryUp(categories, item.category_id);
  return !up.some((s) => veg.no_food.includes(s));
};

/** The Vegetarian home choice a customer's package carries (none on a Business package). */
export const homeVeg = (pkg: unknown): HomeVeg | null => {
  const v = (pkg as { veg?: HomeVeg | null } | null | undefined)?.veg;
  return v && (v.mode === "bottom" || v.mode === "hide") ? v : null;
};

/** Items in their order, the non-veg ones moved after the rest (bottom) or left out (hide). */
export const vegOrder = <T>(items: T[], isNot: (item: T) => boolean, veg: Pick<HomeVeg, "mode"> | null | undefined): T[] => {
  if (!veg) return items;
  const yes = items.filter((i) => !isNot(i));
  return veg.mode === "hide" ? yes : [...yes, ...items.filter((i) => isNot(i))];
};

/**
 * A store row under the customer's choice: product cards, brands (their products; a brand with
 * none left is left out or moved last) and combos (a combo with any non-veg item counts as non-veg).
 */
export const vegPlace = <P extends HomePlace>(place: P, categories: Pick<Category, "id" | "parent_id" | "slug">[], veg: HomeVeg | null | undefined): P => {
  if (!veg) return place;
  type Card = { is_veg?: boolean | null; category_id?: string | null };
  const not = (c: unknown) => vegNot(c as Card, categories, veg);
  const items = (place.items as unknown[]).map((item) => {
    const brand = item as { products?: unknown[] };
    return Array.isArray(brand.products) ? { ...brand, products: vegOrder(brand.products, not, veg) } : item;
  });
  const itemNot = (item: unknown): boolean => {
    const x = item as { products?: unknown[]; items?: unknown[] };
    if (Array.isArray(x.products)) return x.products.length === 0 || x.products.every(not);
    if (Array.isArray(x.items)) return x.items.some(not);
    return not(item);
  };
  return { ...place, items: vegOrder(items, itemNot, veg) };
};

export interface ArrangeOptions {
  easy?: boolean;
  /** Which of our blocks can show here (e.g. morning only where the store takes bookings). */
  ours?: Partial<Record<HomeOurs, boolean>>;
}

/**
 * The rows and our blocks in order: the customer's place order (or the boards' order), a
 * customer's own place in place of the store's of the same kind, the store's items in the
 * customer's order, rows too thin to fill left out.
 */
export const arrangeHome = (store: HomeStorePackage, personal: HomePersonalPackage | null | undefined, opts: ArrangeOptions = {}): HomeBlock[] => {
  const mine = new Map((personal?.places ?? []).map((p) => [p.kind, p]));
  const theirs = new Map(store.places.map((p) => [p.kind, p]));
  const order = personal?.place_order?.length ? personal.place_order : [...HOME_ROWS];
  const out: HomeBlock[] = [];
  const min = Math.max(1, store.row_min_items ?? 3);
  order.forEach((kind, i) => {
    const own = mine.get(kind);
    const shop = theirs.get(kind);
    // veg build (0180): the store's rows follow the customer's Vegetarian home choice (their own rows already do).
    const place = own ?? (shop ? vegPlace({ ...shop, items: orderItems(shop.items, personal?.order?.[kind]) }, store.categories ?? [], personal?.veg) : null);
    const enough = place && place.items.length >= (own ? 1 : kind === "brands" || kind === "combos" ? Math.min(2, min) : min);
    if (place && enough && !(opts.easy && EASY_HIDES.has(kind))) out.push({ type: "place", place });
    for (const name of OURS_AFTER[i + 1] ?? []) {
      if (opts.ours?.[name] === false) continue;
      if (opts.easy && EASY_HIDES.has(name)) continue;
      out.push({ type: "ours", name });
    }
  });
  return out;
};

/** A place of the store's or the customer's package by kind (the customer's first). */
export const findPlace = <T = HomeProduct>(kind: string, ...pkgs: ({ places: HomePlace[] } | null | undefined)[]): HomePlace<T> | null => {
  for (const p of pkgs) {
    const hit = p?.places.find((x) => x.kind === kind);
    if (hit) return hit as HomePlace<T>;
  }
  return null;
};

/** The categories grid: departments and their shelves in the customer's order (the tab keeps its fixed order). */
export const arrangeCategories = <C extends { slug: string }>(
  departments: (C & { children: C[] })[],
  personal: (Pick<HomePersonalPackage, "category_order" | "tile_order"> & Pick<Partial<HomePersonalPackage>, "veg">) | null | undefined,
): (C & { children: C[] })[] => {
  if (!personal) return departments;
  // veg build (0180): shelves with only non-veg here (the server's list, every level) move last, or are left out.
  const veg = personal.veg;
  if (veg?.shelves?.length) {
    const only = new Set(veg.shelves);
    const isNot = (c: { slug: string }) => only.has(c.slug);
    const plain = arrangeCategories(departments, { category_order: personal.category_order, tile_order: personal.tile_order });
    return vegOrder(plain.map((d) => ({ ...d, children: vegOrder(d.children, isNot, veg) })), isNot, veg);
  }
  const bySlug = (order: string[] | undefined) => {
    const rank = new Map((order ?? []).map((s, i) => [s, i]));
    return <X extends { slug: string }>(a: X, b: X, ia: number, ib: number) =>
      (rank.get(a.slug) ?? 999 + ia) - (rank.get(b.slug) ?? 999 + ib);
  };
  const sortBy = <X extends { slug: string }>(xs: X[], order: string[] | undefined) => {
    const cmp = bySlug(order);
    return xs
      .map((x, i) => ({ x, i }))
      .sort((a, b) => cmp(a.x, b.x, a.i, b.i))
      .map((y) => y.x);
  };
  return sortBy(departments, personal.category_order).map((d) => ({ ...d, children: sortBy(d.children, personal.tile_order?.[d.slug]) }));
};

/** Kitchen basics' groups (the boards: Monthly essentials, Fresh, Dairy), by the shelves above each item. */
export const KITCHEN_GROUPS: { label: string; shelves: string[] }[] = [
  { label: "Monthly essentials", shelves: ["atta-rice-dal", "oil-ghee-masala", "dry-fruits-cereals"] },
  { label: "Fresh", shelves: ["vegetables-fruits"] },
  { label: "Dairy", shelves: ["dairy-bread-eggs"] },
];

/** The slugs from an item's category up to its department. */
export const categoryUp = (categories: Pick<Category, "id" | "parent_id" | "slug">[], categoryId: string | null | undefined): string[] => {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const out: string[] = [];
  let c = categoryId ? byId.get(categoryId) : undefined;
  for (let guard = 0; c && guard < 6; guard++) {
    out.push(c.slug);
    c = c.parent_id ? byId.get(c.parent_id) : undefined;
  }
  return out;
};

/** The groups with their items (empty groups left out). */
export const kitchenGroups = <P extends { category_id: string | null }>(
  items: P[],
  categories: Pick<Category, "id" | "parent_id" | "slug">[],
): { label: string; items: P[] }[] =>
  KITCHEN_GROUPS.map((g) => ({ label: g.label, items: items.filter((p) => categoryUp(categories, p.category_id).some((s) => g.shelves.includes(s))) })).filter(
    (g) => g.items.length > 0,
  );

/** "₹57/kg" or "₹138/L" on a big pack (paise in, rupees out), null when the size is unknown. */
export const perUnitPrice = (pricePaise: number, unitLabel: string | null | undefined, packGrams?: number | null): string | null => {
  const grams = packGrams ?? null;
  if (!grams || grams <= 0 || !pricePaise) return null;
  const liquid = /\b(l|ltr|litre|liter|ml)\b/i.test(unitLabel ?? "");
  const perKg = Math.round(pricePaise / 100 / (grams / 1000));
  return `₹${perKg.toLocaleString("en-IN")}/${liquid ? "L" : "kg"}`;
};

/** "Popular in Kondapur this week.": the area of the delivery place, else "Popular here this week.". */
export const areaTitle = (title: string | null | undefined, area: string | null | undefined): string => {
  const t = title ?? "Popular in {area} this week.";
  return area?.trim() ? t.replace("{area}", area.trim()) : "Popular here this week.";
};

/** One tap's total for the top-up (paise). */
export const topUpTotal = (items: TopUpItem[]): number => items.reduce((sum, i) => sum + i.price * Math.max(1, i.quantity || 1), 0);

/** The store package kept on the phone opens Home for up to 24 hours. */
export const STORE_PACKAGE_MAX_AGE_MS = 24 * 3_600_000;

export const storedPackageUsable = (savedAt: number | null | undefined, now: number = Date.now()): boolean =>
  typeof savedAt === "number" && savedAt <= now + 60_000 && now - savedAt < STORE_PACKAGE_MAX_AGE_MS;

/** The search hint turns through these (the store's popular names first, then ours); one shows the assistant. */
export const searchHints = (store: Pick<HomeStorePackage, "places"> | null | undefined): string[] => {
  const names = (findPlace<HomeProduct>("popular", store)?.items ?? findPlace<HomeProduct>("kitchen", store)?.items ?? [])
    .slice(0, 4)
    .map((p) => p.name.toLowerCase());
  const base = names.length >= 2 ? names : ["toor dal", "sona masoori rice", "sunflower oil 5 L", "curd"];
  return [...base.map((n) => `Search for '${n}'`), "Ask for 'breakfast for 4'"];
};

/** "₹120 more for free delivery" under the cart bar on Home; null when free already or no rule. */
export const freeDeliveryLeft = (fees: HomeStorePackage["fees"] | null | undefined, cartPaise: number): number | null => {
  if (!fees || !fees.delivery_fee || !fees.free_delivery_from || cartPaise <= 0) return null;
  const left = fees.free_delivery_from - cartPaise;
  return left > 0 ? left : null;
};


// ---------------------------------------------------------------------------------------------
// The website
// ---------------------------------------------------------------------------------------------

/** A catalogue source a package can be asked for (as public.home_store checks it). */
export const isHomeSource = (s: string | null | undefined): s is string =>
  !!s && /^(list:(dark_store|godown)|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.test(s);

/**
 * How Cloudflare may keep the store's package on the website: 20 seconds, then 10 more while it
 * fetches a fresh one, so prices at the edge are never more than 30 seconds behind the server's
 * package (which follows a price change within the minute). The browser always asks again with
 * the version it has ("nothing changed" is a 304). The cart and checkout re-check every price.
 */
export const HOME_PACKAGE_CACHE_CONTROL = "public, max-age=0, s-maxage=20, stale-while-revalidate=10";

/** A package link as the website's address (the app's paths where the website differs). */
export const homeLinkForWeb = (link: string): string => {
  const [path, query] = link.split("?");
  const params = new URLSearchParams(query ?? "");
  switch (path) {
    case "/buy-again":
      return "/account/buy-again";
    case "/account/morning-book":
      return "/account/morning/book";
    case "/account/morning-calendar":
      return "/account/morning";
    case "/festival":
      return params.get("id") ? `/festival?f=${encodeURIComponent(params.get("id")!)}` : "/festival";
    default:
      return link;
  }
};
