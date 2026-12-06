import type { Client } from "./client";
import type { ListToCart } from "./ai";
import type { FoodAtHome, Grain } from "./firstList";
import type { Section } from "./stores";

/**
 * What makes RATION different for customers. None of this is AI: each suggestion comes from a
 * fixed rule (shown with its reason) and the customer decides.
 */
export type LocalLang = "te" | "hi";

export interface BasketSuggestion {
  product_id: string;
  kind: "usual" | "together";
  reason: string;
}

export interface PlanItem {
  product_id: string;
  name: string;
  unit: string;
  price: number;
  quantity: number;
  reason: string;
}

export interface PlanSuggestion {
  items: PlanItem[];
  left_out: { label: string; why: string }[];
  total: number;
  budget: number | null;
}

export interface SavedPlan {
  section: Section;
  /** Paise; null when the customer left the budget empty (firstlist build, 0149). */
  monthly_budget: number | null;
  people: number;
  items: { product_id: string; quantity: number }[];
  updated_at: string;
  /** The first list's answers (0149); null on lists saved before. */
  grain?: Grain | null;
  food?: FoodAtHome | null;
}

export interface Freshness {
  /** Days before expiry the item has at least when delivered. */
  days: number;
  /** The earliest expiry date the customer can get now, when batches are tracked. */
  fresh_until: string | null;
}

export interface SearchWord {
  id: string;
  term: string;
  lang: "te" | "hi" | "en";
  means: string;
  show_as_name: boolean;
}

export interface RationStaple {
  id: string;
  label: string;
  category_slug: string;
  name_like: string | null;
  per_person_month: number;
  base: "g" | "ml" | "pc";
  priority: number;
  active: boolean;
  /** firstlist build (0149): the rice line or the atta line of "Rice or wheat, mostly?", with its amounts per answer. */
  grain?: "rice" | "wheat" | null;
  grain_mostly?: number | null;
  grain_half?: number | null;
  grain_other?: number | null;
  /** Who the line is for: every home, Egg and Non-veg homes, or Non-veg homes only. */
  food?: "all" | "egg" | "non_veg";
}

export const LOCAL_LANG_LABEL: Record<LocalLang, string> = { te: "తెలుగు (Telugu)", hi: "हिन्दी (Hindi)" };

/**
 * Whether customers can choose to see item names in Telugu or Hindi: not until the language upgrade
 * (decided 25 Nov 2026, see OFFERED_LANGUAGES). The names the team types stay, and search finds items
 * by them, without saying so.
 */
export const LOCAL_ITEM_NAMES_SHOWN = false;

const ok = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

// firstlist build (0149): the new answers and columns are not in the generated database types yet: narrow untyped calls.
type UntypedResult = PromiseLike<{ data: unknown; error: unknown }>;
type UntypedQuery = UntypedResult & { eq: (c: string, v: unknown) => UntypedQuery; order: (c: string, o?: { ascending: boolean }) => UntypedQuery };
interface Untyped {
  rpc: (fn: string, args?: Record<string, unknown>) => UntypedResult;
  from: (t: string) => {
    select: (cols: string) => UntypedQuery;
    update: (v: Record<string, unknown>) => UntypedQuery;
    insert: (v: Record<string, unknown>) => UntypedResult;
  };
}
const untyped = (client: Client) => client as unknown as Untyped;
const PLAN_COLUMNS = "section, monthly_budget, people, items, updated_at, grain, food";

export const createUspApi = (client: Client) => ({
  /** Telugu or Hindi names for products (their own, or the everyday word for what they are). */
  localNames: async (lang: LocalLang, ids: string[]): Promise<Record<string, string>> => {
    if (!ids.length) return {};
    const rows = (await ok(client.rpc("local_names", { p_lang: lang, p_ids: ids.slice(0, 200) }))) as { product_id: string; name: string | null }[];
    return Object.fromEntries(rows.filter((r) => r.name).map((r) => [r.product_id, r.name as string]));
  },
  /** A typed or pasted list matched line by line by fixed rules (works without AI). Same shape as the AI's. */
  matchList: async (storeId: string, text: string): Promise<ListToCart> =>
    (await ok(client.rpc("match_shopping_list", { p_store_id: storeId, p_text: text }))) as unknown as ListToCart,
  basket: async (storeId: string, cartProductIds: string[], limit = 8): Promise<BasketSuggestion[]> =>
    (await ok(client.rpc("basket_suggestions", { p_store_id: storeId, p_product_ids: cartProductIds, p_limit: limit }))) as unknown as BasketSuggestion[],
  freshness: async (storeId: string, productId: string): Promise<Freshness | null> =>
    (await ok(client.rpc("product_freshness", { p_store_id: storeId, p_product_id: productId }))) as unknown as Freshness | null,

  plan: {
    get: async (section: Section): Promise<SavedPlan | null> =>
      ((await ok(untyped(client).from("ration_plans").select(PLAN_COLUMNS).eq("section", section))) as SavedPlan[] | null)?.[0] ?? null,
    /** Every saved list of the customer, newest first (firstlist: the questions show while there is none). */
    list: async (): Promise<SavedPlan[]> =>
      ((await ok(untyped(client).from("ration_plans").select(PLAN_COLUMNS).order("updated_at", { ascending: false }))) as SavedPlan[] | null) ?? [],
    /** A month for this home (0149: the budget may be null, and the two answers are optional for older callers). */
    suggest: async (storeId: string, budgetPaise: number | null, people: number, grain: Grain | null = null, food: FoodAtHome | null = null): Promise<PlanSuggestion> =>
      (await ok(untyped(client).rpc("ration_plan_suggest", { p_store_id: storeId, p_budget: budgetPaise, p_people: people, p_grain: grain, p_food: food }))) as PlanSuggestion,
    save: async (section: Section, budgetPaise: number | null, people: number, items: { product_id: string; quantity: number }[], grain: Grain | null = null, food: FoodAtHome | null = null): Promise<void> => {
      await ok(untyped(client).rpc("ration_plan_save", { p_section: section, p_budget: budgetPaise, p_people: people, p_items: items, p_grain: grain, p_food: food }));
    },
    remove: async (section: Section): Promise<void> => {
      await ok(client.rpc("ration_plan_delete", { p_section: section }));
    },
  },

  // Admins: the rules behind it
  admin: {
    words: async (): Promise<SearchWord[]> => (await ok(client.from("search_words").select("id, term, lang, means, show_as_name").order("means").order("lang"))) as unknown as SearchWord[],
    // search build (0191): through admin_save_word, the one function a person and an accepted AI suggestion both use
    // (logged under the admin in the settings log).
    saveWord: async (w: Omit<SearchWord, "id"> & { id?: string }): Promise<void> => {
      await ok(untyped(client).rpc("admin_save_word", { p_term: w.term, p_lang: w.lang, p_means: w.means, p_show_as_name: w.show_as_name, p_id: w.id ?? null }));
    },
    removeWord: async (id: string): Promise<void> => {
      await ok(client.from("search_words").delete().eq("id", id));
    },
    productNames: async (productId: string): Promise<Partial<Record<LocalLang, string>>> => {
      const rows = (await ok(client.from("product_names").select("lang, name").eq("product_id", productId))) as { lang: LocalLang; name: string }[];
      return Object.fromEntries(rows.map((r) => [r.lang, r.name]));
    },
    setProductName: async (productId: string, lang: LocalLang, name: string): Promise<void> => {
      await ok(name.trim()
        ? client.from("product_names").upsert({ product_id: productId, lang, name: name.trim() })
        : client.from("product_names").delete().eq("product_id", productId).eq("lang", lang));
    },
    staples: async (): Promise<RationStaple[]> => (await ok(client.from("ration_staples").select("*").order("priority").order("label"))) as unknown as RationStaple[],
    saveStaple: async (s: Omit<RationStaple, "id"> & { id?: string }): Promise<void> => {
      const t = untyped(client).from("ration_staples");
      await ok(s.id ? t.update({ ...s }).eq("id", s.id) : t.insert({ ...s }));
    },
    removeStaple: async (id: string): Promise<void> => {
      await ok(client.from("ration_staples").delete().eq("id", id));
    },
    freshnessRules: async (): Promise<{ category_slug: string; days: number }[]> =>
      (await ok(client.from("freshness_rules").select("category_slug, days").order("category_slug"))) as unknown as { category_slug: string; days: number }[],
    setFreshness: async (categorySlug: string, days: number | null): Promise<void> => {
      await ok(days ? client.from("freshness_rules").upsert({ category_slug: categorySlug, days }) : client.from("freshness_rules").delete().eq("category_slug", categorySlug));
    },
  },
});
