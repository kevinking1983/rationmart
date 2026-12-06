/**
 * The Business Home (b2bhome build, 0154): the household Home's two-package format (0148) for a business at its
 * chosen wholesale shop.
 *
 * The SHOP's package is `home_store` on a B2B shop (section "b2b"; only for those who may see the shop, 0099): the
 * categories, "Fresh in today.", bulk packs, popular this week (at the shop and per type of business), new on the
 * shelves, good value, brands, the coming festival's words, the Business section's banners and the shop's minimum.
 * It is gated, so it is never kept on the phone or at Cloudflare (memory only).
 *
 * The BUSINESS's package is `home_business` (login required): its type's words (hero, tiles, chips, search hints,
 * the bulk row's title), the standing order card, the day's arrangement and its own rows ("Kitchen basics, a tap
 * away." from Business orders only, and the items due in one tap). Before its first delivered Business order it
 * comes from its type's starting profile (an ESTIMATE the team edits in Console > Settings > Business Home); after,
 * from its own buying. Fixed rules, no AI.
 *
 * Console > Settings > Business Home: createB2bHomeApi(client).admin.
 */
import type { Client } from "./client";
import { clockWords, dateWords, rupees, windowWords } from "./b2bOrders";
import { categoryUp, findPlace, orderItems, type HomeAnswer, type HomeHeroDay, type HomePlace, type HomeProduct, type HomeStorePackage } from "./home";
import type { Banner, Category } from "./catalog";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

// ---------------------------------------------------------------------------------------------
// The business's package
// ---------------------------------------------------------------------------------------------

/** A Home card with the quantity a business buys (kitchen basics, in one tap). */
export type BusinessProduct = HomeProduct & { quantity?: number };

export interface BusinessStandingCard {
  id: string;
  store_id: string;
  store_name: string;
  frequency: "weekly" | "fortnightly" | "monthly";
  days: number[];
  month_day: number | null;
  /** The next date still open to changes (YYYY-MM-DD). */
  date: string;
  closes_at: string;
  window_from: string;
  window_to: string;
  items: number;
  /** At today's prices (paise); the bill is at the day's prices. */
  amount: number;
  payment: "cod" | "prepaid";
  changed: boolean;
}

export interface BusinessProfileWords {
  type: string;
  label: string;
  /** "kitchens", "bakeries", "shops". */
  noun: string;
  /** Every starting profile is an estimate (the Console says so). */
  estimate: boolean;
  hero: HomeHeroDay;
  chips: { kind: string; label: string; link: string }[];
  hints: string[];
  bulk_title: string;
}

export interface HomeBusinessPackage {
  format: 1;
  kind: "business";
  source: string;
  day: string;
  /** estimate: its type's starting profile (no delivered Business order yet); own: its own buying. */
  mode: "estimate" | "own";
  /** Null for RATION's people and a shop's own people (no business profile). */
  business: { name: string; type: string; type_label: string; receiving_days: number[]; receiving_times: { from: string; to: string }[] } | null;
  profile: BusinessProfileWords;
  standing: BusinessStandingCard | null;
  category_order: string[];
  tile_order: Record<string, string[]>;
  place_order: string[];
  order: Record<string, string[]>;
  /** kitchen (its Buy again, or its type's staples) and one_tap (title: the items' names; subtitle "In one tap"). */
  places: HomePlace<BusinessProduct>[];
  banners: Banner[];
  version: string;
}

/** The shop's package carries these on a B2B shop. */
export type HomeShopPackage = Omit<HomeStorePackage, "section" | "fees"> & {
  section: "b2b";
  fees: { delivery_fee: number; free_delivery_from: number; min_order: number } | null;
  /** "Til, jaggery and oil tins for festival orders." while a festival is near. */
  festival_banner?: string | null;
};

// ---------------------------------------------------------------------------------------------
// The arrangement
// ---------------------------------------------------------------------------------------------

/** The rows in the boards' order (core.home_b2b_row_kinds). */
export const BUSINESS_ROWS = ["kitchen", "bulk", "popular", "new", "deals", "brands"] as const;

/** Our blocks between the rows (after the row in that slot, counted in the business's order). */
export type BusinessOurs = "order_your_way" | "invoice" | "festival";
const BUSINESS_OURS_AFTER: Record<number, BusinessOurs[]> = { 3: ["order_your_way", "invoice"], 6: ["festival"] };

/** Easy mode keeps kitchen basics, bulk packs, good value, the banners and the end. */
const BUSINESS_EASY_HIDES = new Set<string>(["popular", "new", "brands"]);

export type BusinessBlock = { type: "place"; place: HomePlace<BusinessProduct> } | { type: "ours"; name: BusinessOurs };

/** The popular row for the business's type when two or more of its type ordered here, else the shop's. */
export const businessPopular = (shop: Pick<HomeShopPackage, "places"> | null | undefined, type: string | null | undefined): HomePlace<HomeProduct> | null => {
  const places = (shop?.places ?? []).filter((p) => p.kind === "popular") as (HomePlace<HomeProduct> & { type?: string | null })[];
  return places.find((p) => type && p.type === type) ?? places.find((p) => !p.type) ?? null;
};

/** "Popular with Kondapur kitchens this week." (the area of the delivery place), "Popular with kitchens here this week." without one. */
export const businessPopularTitle = (title: string | null | undefined, area: string | null | undefined, noun: string | null | undefined): string => {
  const t = title ?? "Popular at the shop this week.";
  if (!t.includes("{area}") && !t.includes("{noun}")) return t;
  const who = noun?.trim() || "businesses";
  return area?.trim() ? t.replace("{area}", area.trim()).replace("{noun}", who) : `Popular with ${who} here this week.`;
};

/** "Ordered more by kitchens here this week". */
export const businessPopularLine = (subtitle: string | null | undefined, noun: string | null | undefined): string | null =>
  subtitle ? subtitle.replace("{noun}", noun?.trim() || "businesses") : null;

/**
 * The rows and our blocks in order: the business's place order (or the boards'), its own kitchen basics in place of
 * the shop's, the shop's items in its order, the popular row for its type, the bulk row under its type's title, rows
 * too thin to fill left out.
 */
export const arrangeBusinessHome = (
  shop: HomeShopPackage,
  mine: HomeBusinessPackage | null | undefined,
  opts: { easy?: boolean; area?: string | null; ours?: Partial<Record<BusinessOurs, boolean>> } = {},
): BusinessBlock[] => {
  const own = new Map((mine?.places ?? []).map((p) => [p.kind, p]));
  const order = mine?.place_order?.length ? mine.place_order : [...BUSINESS_ROWS];
  const min = Math.max(1, shop.row_min_items ?? 3);
  const out: BusinessBlock[] = [];
  order.forEach((kind, i) => {
    const theirs = kind === "popular" ? businessPopular(shop, mine?.profile.type) : (shop.places.find((p) => p.kind === kind) as HomePlace<HomeProduct> | undefined);
    let place: HomePlace<BusinessProduct> | null = (own.get(kind) as HomePlace<BusinessProduct> | undefined) ?? (theirs ? { ...theirs, items: orderItems(theirs.items, mine?.order?.[kind]) } : null);
    if (place && kind === "bulk" && mine?.profile.bulk_title) place = { ...place, title: mine.profile.bulk_title };
    if (place && kind === "popular")
      place = { ...place, title: businessPopularTitle(place.title, opts.area, mine?.profile.noun), subtitle: businessPopularLine(place.subtitle, mine?.profile.noun) };
    const enough = place && place.items.length >= (own.has(kind) ? 1 : kind === "brands" ? Math.min(2, min) : min);
    if (place && enough && !(opts.easy && BUSINESS_EASY_HIDES.has(kind))) out.push({ type: "place", place });
    for (const name of BUSINESS_OURS_AFTER[i + 1] ?? []) {
      if (opts.ours?.[name] === false) continue;
      out.push({ type: "ours", name });
    }
  });
  return out;
};

/** The hero: festival weeks first (every type), else the type's own. */
export const businessHero = (shop: Pick<HomeShopPackage, "hero"> | null | undefined, mine: Pick<HomeBusinessPackage, "profile"> | null | undefined, at: Date = new Date()): HomeHeroDay | null => {
  const fest = shop?.hero.days.festival;
  const day = shop?.hero.festival_day;
  if (fest && day) {
    const today = new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
    const last = new Date(Date.parse(`${today}T00:00:00Z`) + (shop?.hero.week_days ?? 7) * 86_400_000).toISOString().slice(0, 10);
    if (day >= today && day <= last) return fest;
  }
  return mine?.profile.hero ?? null;
};

/** The chips: the type's, then the coming festival's. */
export const businessChips = (shop: Pick<HomeShopPackage, "chips"> | null | undefined, mine: Pick<HomeBusinessPackage, "profile"> | null | undefined) => [
  ...(mine?.profile.chips ?? [{ kind: "type", label: "Bulk packs", link: "/row/bulk" }]),
  ...(shop?.chips ?? []).filter((c) => c.kind === "festival"),
];

/** The search hint turns through the type's ("Search for 'idli rava 25 kg'"). */
export const businessHints = (mine: Pick<HomeBusinessPackage, "profile"> | null | undefined): string[] => {
  const h = mine?.profile.hints?.length ? mine.profile.hints : ["rice 25 kg", "sunflower oil 15 L", "toor dal", "sugar"];
  return h.map((x) => `Search for '${x}'`);
};

/** Kitchen basics' groups for a business (3 at most on the board), by the shelves above each item. */
export const BUSINESS_KITCHEN_GROUPS: { label: string; shelves: string[] }[] = [
  { label: "Staples", shelves: ["atta-rice-dal", "dry-fruits-cereals"] },
  { label: "Oils and masalas", shelves: ["oil-ghee-masala"] },
  { label: "Fresh and dairy", shelves: ["vegetables-fruits", "dairy-bread-eggs"] },
  { label: "Cleaning and packing", shelves: ["cleaners-repellents", "kitchenware-appliances", "household-essentials"] },
];

export const businessKitchenGroups = <P extends { category_id: string | null }>(items: P[], categories: Pick<Category, "id" | "parent_id" | "slug">[]) =>
  BUSINESS_KITCHEN_GROUPS.map((g) => ({ label: g.label, items: items.filter((p) => categoryUp(categories, p.category_id).some((s) => g.shelves.includes(s))) }))
    .filter((g) => g.items.length > 0)
    .slice(0, 3);

/** In one tap's total at today's prices (paise). */
export const oneTapTotal = (items: readonly BusinessProduct[]): number => items.reduce((sum, p) => sum + p.price * Math.max(1, p.quantity ?? 1), 0);

/** The kitchen basics and in-one-tap places (null when absent). */
export const businessKitchen = (mine: Pick<HomeBusinessPackage, "places"> | null | undefined) => ({
  kitchen: findPlace<BusinessProduct>("kitchen", mine),
  oneTap: findPlace<BusinessProduct>("one_tap", mine),
});

// ---------------------------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------------------------

/** "Pay at delivery" / "Paid online". */
export const standingPaymentWords = (p: "cod" | "prepaid"): string => (p === "prepaid" ? "Pay online" : "Pay at delivery");

/** The card's eyebrow: "STANDING ORDER · MON AND THU" / "STANDING ORDER · MONTHLY". */
export const standingEyebrow = (s: Pick<BusinessStandingCard, "frequency" | "days">): string => {
  const short = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
  if (s.frequency === "monthly") return "STANDING ORDER · MONTHLY";
  const d = [...s.days].sort((a, b) => a - b).map((x) => short[x - 1]);
  const days = d.length === 7 ? "EVERY DAY" : d.length > 1 ? `${d.slice(0, -1).join(", ")} AND ${d[d.length - 1]}` : (d[0] ?? "");
  return `STANDING ORDER · ${s.frequency === "fortnightly" ? "EVERY 2 WEEKS, " : ""}${days}`;
};

/** The card's lines: "Monday, 7 Dec", "6:30 to 8 am · 8 items · Pay at delivery", "₹18,420 at today's prices". */
export const standingCardLines = (s: BusinessStandingCard): { date: string; line: string; amount: string } => ({
  date: dateWords(s.date),
  line: `${windowWords(s.window_from, s.window_to)} · ${s.items} ${s.items === 1 ? "item" : "items"} · ${standingPaymentWords(s.payment)}`,
  amount: `${rupees(s.amount)} at today's prices`,
});

/** "Change or skip by 9 pm on Sunday." from the card's closing time. */
export const standingClosesWords = (closesAt: string): string => {
  const d = new Date(new Date(closesAt).getTime() + 330 * 60_000);
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const hh = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  return `Change or skip by ${clockWords(hh)} on ${days[d.getUTCDay()]}.`;
};

/** The line under the header: "To Shop 4, Main Road · receiving 6 to 9:30 am". */
export const businessReceivingLine = (address: string | null | undefined, times: readonly { from: string; to: string }[] | null | undefined): string | null => {
  const t = (times ?? []).filter((x) => x.from < x.to);
  const recv = t.length ? `receiving ${t.map((x) => windowWords(x.from, x.to)).join(" and ")}` : null;
  const to = address?.trim() ? `To ${address.trim()}` : null;
  return [to, recv].filter(Boolean).join(" · ") || null;
};

/** The words when it has no standing order yet. */
export const STANDING_NONE = "The week's stock, on the same day every week.";

/** The tax invoice banner (place 10). */
export const INVOICE_BANNER = {
  eyebrow: "GST TAX INVOICE",
  title: "A tax invoice with every order.",
  line: "GSTIN, HSN and place of supply on each one, as a PDF from the order page.",
} as const;

/** leftovers build: "See a sample" opens the website's sample tax invoice, made by the real invoice code
 *  (supabase/functions/tax-invoice/sample.ts). The app opens it on the website's address. */
export const SAMPLE_INVOICE_PATH = "/sample-tax-invoice.pdf";

/** What a tax invoice holds, for "See a sample" (the parts, as the order page's PDF has them). */
export const INVOICE_SAMPLE_PARTS: readonly { label: string; value: string }[] = [
  { label: "Seller", value: "The shop's name, address and GSTIN, made on RationMart" },
  { label: "Buyer", value: "Your legal name, billing address and GSTIN" },
  { label: "Invoice", value: "Number, date and place of supply" },
  { label: "Each item", value: "HSN code, quantity, taxable value and the GST rate" },
  { label: "Tax", value: "CGST and SGST in your state, or IGST from another state" },
  { label: "Total", value: "In figures and in words" },
];

/** The promises at the end of the Business Home. */
export const BUSINESS_PROMISES: readonly { h: string; b: string }[] = [
  { h: "GST tax invoice", b: "With every order" },
  { h: "In your hours", b: "Delivered while you receive stock" },
  { h: "Pay your way", b: "Online, or cash or UPI at the door" },
];

/** "Sri Balaji Wholesale's ₹1,500 minimum reached" / "₹350 more for Sri Balaji Wholesale's ₹1,500 minimum". */
export const shopMinimumLine = (shopName: string | null | undefined, minPaise: number | null | undefined, cartPaise: number): string | null => {
  if (!minPaise || minPaise <= 0 || !shopName) return null;
  const whose = `${shopName}'s ${rupees(minPaise)} minimum`;
  return cartPaise >= minPaise ? `${whose} reached` : `${rupees(minPaise - cartPaise)} more for ${whose}`;
};

// ---------------------------------------------------------------------------------------------
// Console > Settings > Business Home
// ---------------------------------------------------------------------------------------------

export interface B2bProfileItem {
  label: string;
  words: string[];
  amount: number;
  unit: "kg" | "L" | "pcs";
  every_days: number;
}

export interface B2bProfile {
  business_type: string;
  label: string;
  noun: string;
  hero_title: string;
  hero_line: string | null;
  hero_tiles: { label: string; link: string; image: string | null }[];
  hero_link: string;
  chips: { label: string; link: string }[];
  hints: string[];
  bulk_title: string;
  items: B2bProfileItem[];
  sort_order: number;
  updated_at: string;
  updated_by_name: string | null;
  estimate: boolean;
  businesses: number;
  /** What each item finds at the chosen shop now: [{n (1-based item), product_id, quantity, name, unit_label}]. */
  found: { n: number; product_id: string; quantity: number; name: string; unit_label: string }[] | null;
}

export interface B2bHomeSettings {
  bulk_min_g: number;
  bulk_line: string;
  popular_min_orders: number;
  festival_title: string;
  festival_line: string;
  festival_banner: string;
  updated_at: string;
  updated_by_name: string | null;
}

export interface B2bHomeAdmin {
  settings: B2bHomeSettings;
  store: { id: string; name: string } | null;
  stores: { id: string; name: string }[];
  profiles: B2bProfile[];
  patterns: { own: number; estimate: number; items_own: number; items_estimate: number; weekly: number; month_start: number };
}

export type B2bProfileEdit = Pick<B2bProfile, "label" | "noun" | "hero_title" | "hero_line" | "hero_tiles" | "hero_link" | "chips" | "hints" | "bulk_title" | "items">;

/** The problems the database sent back (BAD_PROFILE / BAD_WORDS carry them in the error's details), else a plain line. */
export const b2bHomeProblems = (e: unknown): string[] => {
  const err = e as { message?: string; details?: string | null } | null;
  if (err?.message === "BAD_PROFILE" || err?.message === "BAD_WORDS") {
    try {
      const list = JSON.parse(err.details ?? "[]") as unknown;
      if (Array.isArray(list) && list.length) return list.map(String);
    } catch {
      /* fall through */
    }
    return ["Check the words and the items."];
  }
  if (err?.message === "BAD_REQUEST") return ["A number is out of range."];
  if (err?.message === "FORBIDDEN") return ["Only admins can change this."];
  return ["Could not save. Try again."];
};

export const profileForEdit = (p: B2bProfile): B2bProfileEdit => ({
  label: p.label,
  noun: p.noun,
  hero_title: p.hero_title,
  hero_line: p.hero_line,
  hero_tiles: p.hero_tiles.map((t) => ({ ...t })),
  hero_link: p.hero_link,
  chips: p.chips.map((c) => ({ ...c })),
  hints: [...p.hints],
  bulk_title: p.bulk_title,
  items: p.items.map((i) => ({ ...i, words: [...i.words] })),
});

/** "10 kg every 7 days" for an item. */
export const profileItemWords = (i: Pick<B2bProfileItem, "amount" | "unit" | "every_days">): string =>
  `${i.amount} ${i.unit === "pcs" ? "pieces" : i.unit} every ${i.every_days === 1 ? "day" : `${i.every_days} days`}`;

export const createB2bHomeApi = (client: Client) => ({
  /** The business's package (login required; a B2B shop it may see); `have` is the version already held. */
  business: (source: string, have?: string | null) => call<HomeAnswer<HomeBusinessPackage>>(client, "home_business", { p_source: source, p_have: have ?? null }),
  /** The shop's package (the same call as the household's; a B2B shop needs the login and GSTIN). */
  shop: (source: string, have?: string | null) => call<HomeAnswer<HomeShopPackage>>(client, "home_store", { p_source: source, p_have: have ?? null }),
  admin: {
    get: (store?: string | null) => call<B2bHomeAdmin>(client, "admin_b2b_home", { p_store: store ?? null }),
    saveProfile: (type: string, p: B2bProfileEdit) => call<B2bHomeAdmin>(client, "admin_set_b2b_profile", { p_type: type, p }),
    saveSettings: (patch: Partial<Pick<B2bHomeSettings, "bulk_min_g" | "bulk_line" | "popular_min_orders" | "festival_title" | "festival_line" | "festival_banner">>) =>
      call<B2bHomeAdmin>(client, "admin_set_b2b_home_settings", { p: patch }),
  },
});
