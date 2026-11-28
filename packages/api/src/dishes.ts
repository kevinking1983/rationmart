/**
 * Recipes from what customers buy, Cook tonight and the festival planner (0119, dishes build).
 *
 * Not AI: fixed rules on the customer's own purchases and a recipe book the team writes and reviews
 * (Console > Catalogue > Dishes and Festivals). The customer reads each list and taps Add; nothing
 * reaches the cart by itself.
 *
 * - "You're close to these dishes" (home, after Buy again): dishes where the customer's recent
 *   purchases cover most of the main ingredients, with why, what they have and the 1 to 3 items to add.
 * - Cook tonight: a dish for N people, pantry-aware ("Probably already in your kitchen"); a week of
 *   meals in one list.
 * - Festival planner: the festival's list for N people, its recipes, last year's festival buying,
 *   and the next festival within the days set in Settings for the home "season" row.
 *
 * Money is in paise. Words on screen stay warm and true: "Sankranti is coming up", never a countdown.
 */
import type { Client } from "./client";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export type Meal = "breakfast" | "lunch" | "dinner" | "snack";
export type DishUnit = "g" | "ml" | "piece" | "bunch";

export const MEAL_LABEL: Record<Meal, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };
export const DISH_UNIT_LABEL: Record<DishUnit, string> = { g: "grams", ml: "millilitres", piece: "pieces", bunch: "bunches" };
export const MEALS: Meal[] = ["breakfast", "lunch", "dinner", "snack"];
export const DISH_UNITS: DishUnit[] = ["g", "ml", "piece", "bunch"];
/** The cuisines the recipe book starts with (the Console accepts others). */
export const DISH_CUISINES = ["Telangana and Andhra", "South Indian", "North Indian", "Everyday"] as const;

/** A dish as the screens show it. */
export interface DishCard {
  dish_id: string;
  slug: string;
  name: string;
  short_line: string | null;
  cuisine: string;
  meals: Meal[];
  is_veg: boolean;
  /** The number of people it starts at. */
  serves: number;
  minutes: number | null;
  photo_url: string | null;
}

/** A product in stock at the location, as a list line offers it. */
export interface DishProduct {
  product_id: string;
  name: string;
  unit_label: string;
  image: string | null;
  price: number;
  mrp: number;
}

/** One item to add on a "You're close" card. */
export interface DishNeed extends DishProduct {
  /** What the recipe calls it ("Curry leaves"). */
  label: string;
  /** Packs. */
  quantity: number;
  line_total: number;
}

export interface CloseDish extends DishCard {
  /** "You often buy paneer", "Goes with your moong dal", "You have most of it already". */
  why: string;
  /** Ingredient names the customer probably has (ticked on the card). */
  have: string[];
  need: DishNeed[];
  items_to_add: number;
  total: number;
}

/** A line of Cook tonight or the festival planner. */
export interface PlanLine {
  label: string;
  /** For the people chosen: "250 g", "1.5 kg", "1 bunch". */
  amount: string;
  /** Garnish (dishes) or not every home buys it (festivals): listed, not ticked. */
  optional: boolean;
  /** Kitchen basics most homes have (salt, oil): listed, not ticked. Dishes only. */
  basic?: boolean;
  /** Bought recently and probably still at home. */
  have: boolean;
  /** Ticked on screen: not at home, not garnish, not a basic. */
  suggested: boolean;
  /** Null when nothing matching is in stock here. */
  product: DishProduct | null;
  /** Packs (null without a product). */
  quantity: number | null;
  line_total: number | null;
  /** False when the location has fewer packs than the amount needs. */
  enough: boolean | null;
}

export interface CookTonight extends DishCard {
  people: number;
  lines: PlanLine[];
  /** Labels probably at home ("you already have rice"). */
  have: string[];
  /** Ticked lines with nothing in stock here. */
  unavailable: string[];
  /** Ticked lines with a product, and their total. */
  items: number;
  total: number;
}

/** A line of a week of meals: one product for every dish that needs it. */
export interface MealPlanLine extends DishProduct {
  /** The ingredient names it covers. */
  for: string[];
  dishes: string[];
  suggested: boolean;
  quantity: number;
  line_total: number;
  enough: boolean;
}

export interface MealPlan {
  people: number;
  dishes: (DishCard & { times: number })[];
  lines: MealPlanLine[];
  have: string[];
  unavailable: string[];
  total: number;
}

export interface FestivalPlan {
  festival_id: string;
  slug: string;
  name: string;
  short_line: string | null;
  region: string;
  /** The next date (YYYY-MM-DD, India), or null when none is set. */
  day: string | null;
  people: number;
  lines: PlanLine[];
  have: string[];
  unavailable: string[];
  items: number;
  total: number;
  /** Its recipes, for "Festival recipes". */
  dishes: DishCard[];
  /** What the customer bought for it last time (their own orders in the 21 days up to it). */
  last_time: { day: string; items: { product_id: string; name: string; unit_label: string; quantity: number; price: number | null; available: boolean }[] } | null;
}

export interface FestivalSoon {
  festival_id: string;
  slug: string;
  name: string;
  short_line: string | null;
  region: string;
  day: string;
}

/** The home "season" row. */
export interface UpcomingFestival extends FestivalSoon {
  /** "Sankranti is coming up". */
  title: string;
  /** "Shall we get your festive list ready?" */
  line: string;
  /** The first few ticked items in stock here (chips on the card). */
  preview: (DishProduct & { label: string; quantity: number })[];
  items: number;
  total: number;
}

/** "Make it into" on a product page (0124, m-shop build): a dish that uses the product, and as what. */
export interface DishUsing extends DishCard {
  /** The recipe's name for the ingredient ("Toor dal"). */
  uses: string;
  /** Only as garnish in this dish (listed after the dishes it is a main ingredient of). */
  garnish: boolean;
}

/** The cart lines a plan's ticked lines make ({product_id, quantity}), for the screens' one Add. */
export const planCartLines = (lines: PlanLine[], ticked?: ReadonlySet<string>): { product_id: string; quantity: number }[] =>
  lines
    .filter((l) => l.product && l.quantity && (ticked ? ticked.has(l.label) : l.suggested))
    .map((l) => ({ product_id: l.product!.product_id, quantity: l.quantity! }));

/** "Add the 2 · ₹55" on a close-to card. */
export const closeDishCta = (d: Pick<CloseDish, "items_to_add" | "total">): string =>
  `Add the ${d.items_to_add} · ₹${Math.round(d.total / 100).toLocaleString("en-IN")}`;

export const createDishesApi = (client: Client) => ({
  /** The recipe book (switched-on dishes), optionally one meal. Works before login. */
  list: (meal?: Meal | null) => call<DishCard[]>(client, "dishes_list", { p_meal: meal ?? null }),
  /** "You're close to these dishes": logged-in customers only; [] when nothing is close (the row hides). */
  closeTo: (storeId: string, limit = 6) => call<CloseDish[]>(client, "dishes_close_to", { p_store_id: storeId, p_limit: limit }),
  /** Cook tonight for that many people (the dish's own number when null). */
  cookTonight: (dishId: string, people: number | null, storeId: string | null) =>
    call<CookTonight>(client, "cook_tonight", { p_dish_id: dishId, p_people: people, p_store_id: storeId }),
  /** Several dishes in one list (a dish chosen twice counts twice; at most 21). */
  planMeals: (dishIds: string[], people: number, storeId: string | null) =>
    call<MealPlan>(client, "plan_meals", { p_dish_ids: dishIds, p_people: people, p_store_id: storeId }),
  festivalPlan: (festivalId: string, people: number, storeId: string | null) =>
    call<FestivalPlan>(client, "festival_plan", { p_festival_id: festivalId, p_people: people, p_store_id: storeId }),
  /** The next festivals, nearest first. */
  festivalsComing: (limit = 6) => call<FestivalSoon[]>(client, "festivals_coming", { p_limit: limit }),
  /** The next festival within the days set in Settings, or null (the row hides). */
  upcomingFestival: (storeId: string | null) => call<UpcomingFestival | null>(client, "upcoming_festival", { p_store_id: storeId }),
  /** "Make it into" (product page, 0124): the dishes that use this product, main ingredient first. Works before login. */
  withProduct: (productId: string, limit = 6) => call<DishUsing[]>(client, "dishes_with_product", { p_product_id: productId, p_limit: limit }),
});

// ---------------------------------------------------------------------------------------------
// Console > Catalogue > Dishes and Festivals (admins)
// ---------------------------------------------------------------------------------------------

export interface DishIngredient {
  id?: string;
  label: string;
  words: string[];
  category_slug: string | null;
  not_words: string[];
  per_person: number;
  unit: DishUnit;
  optional: boolean;
  basic: boolean;
  keeps_days: number | null;
}

export interface AdminDish {
  id: string;
  slug: string;
  name: string;
  short_line: string | null;
  cuisine: string;
  meals: Meal[];
  is_veg: boolean;
  serves: number;
  minutes: number | null;
  photo_url: string | null;
  sort_order: number;
  active: boolean;
  /** Null while the seeded recipe waits for a person's check ("To review"). */
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  updated_at: string;
  updated_by_name: string | null;
  ingredients: DishIngredient[];
}

export interface DishSettings {
  recent_days: number;
  max_to_add: number;
  min_have: number;
  festival_days: number;
  updated_at: string;
  updated_by_name: string | null;
}

export type DishInput = Omit<AdminDish, "id" | "updated_at" | "updated_by_name" | "reviewed_at" | "reviewed_by_name" | "ingredients"> & { id?: string; ingredients: DishIngredient[] };

export interface DishMatches {
  count: number;
  products: { product_id: string; name: string; unit_label: string; in_stock: boolean }[];
}

export interface FestivalItem {
  id?: string;
  label: string;
  words: string[];
  category_slug: string | null;
  not_words: string[];
  /** For a family of 4. */
  quantity: number;
  unit: DishUnit;
  optional: boolean;
}

export interface AdminFestival {
  id: string;
  slug: string;
  name: string;
  short_line: string | null;
  region: string;
  sort_order: number;
  active: boolean;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  updated_at: string;
  updated_by_name: string | null;
  dates:  { day: string; note: string | null }[];
  items: FestivalItem[];
  dish_ids: string[];
}

export type FestivalInput = Omit<AdminFestival, "id" | "updated_at" | "updated_by_name" | "reviewed_at" | "reviewed_by_name"> & { id?: string };

const DISH_ERRORS: Record<string, string> = {
  FORBIDDEN: "Only admins change the recipe book and festivals.",
  NOT_FOUND: "That dish or festival is no longer there. Refresh the page.",
  SLUG_TAKEN: "Another dish or festival already uses that short name (slug). Choose another.",
  NO_INGREDIENTS: "Add at least one ingredient.",
  UNKNOWN_SHELF: "One of the shelves is not in the catalogue. Choose it from the list.",
  ONE_DATE_A_YEAR: "A festival has one main day a year. Remove the extra date.",
  BAD_REQUEST: "Check the details: a name, a slug of small letters and dashes, at least one meal, quantities above 0 and units in g, ml, pieces or bunches.",
};

/** Plain words for the Console's errors (null when it is not one of these). */
export const describeDishesError = (message: string): string | null => DISH_ERRORS[message.split(":")[0]] ?? null;

/** A slug from a name: "Tomato pappu" -> "tomato-pappu". */
export const dishSlug = (name: string): string =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

/** "toor dal, arhar dal" -> ["toor dal", "arhar dal"]. */
export const splitWords = (text: string): string[] =>
  [...new Set(text.split(/[,;\n]+/).map((w) => w.trim().toLowerCase()).filter(Boolean))];

export const createDishesAdminApi = (client: Client) => ({
  dishes: () => call<{ dishes: AdminDish[]; settings: DishSettings }>(client, "admin_dishes"),
  saveDish: (d: DishInput) => call<AdminDish>(client, "admin_dish_save", { p: d }),
  setDishActive: (id: string, active: boolean) => call<void>(client, "admin_dish_set_active", { p_id: id, p_active: active }),
  /** A person checked the dish as it is (saving a change counts too). */
  markDishReviewed: (id: string) => call<void>(client, "admin_dish_reviewed", { p_id: id }),
  /** What an ingredient's words and shelf match (in stock at the location first). */
  matches: (words: string[], categorySlug: string | null, notWords: string[], storeId: string | null) =>
    call<DishMatches>(client, "admin_dish_matches", { p_words: words, p_category_slug: categorySlug, p_not_words: notWords, p_store_id: storeId }),
  saveSettings: (s: Pick<DishSettings, "recent_days" | "max_to_add" | "min_have" | "festival_days">) =>
    call<DishSettings>(client, "admin_dish_settings_set", {
      p_recent_days: s.recent_days, p_max_to_add: s.max_to_add, p_min_have: s.min_have, p_festival_days: s.festival_days,
    }),
  festivals: () => call<AdminFestival[]>(client, "admin_festivals"),
  saveFestival: (f: FestivalInput) => call<AdminFestival>(client, "admin_festival_save", { p: f }),
  setFestivalActive: (id: string, active: boolean) => call<void>(client, "admin_festival_set_active", { p_id: id, p_active: active }),
  markFestivalReviewed: (id: string) => call<void>(client, "admin_festival_reviewed", { p_id: id }),
});
