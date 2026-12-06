// search build (0191, review point 148): search measured, and AI words for searches that find nothing.
// Reports > Search quality (plain counts, no AI) and the AI's customer-word suggestions, which an admin accepts, edits
// or rejects in Words, plan and freshness. Accept and Edit add the word through admin_save_word, the same function the
// Words card uses, under the admin. Console 1 = Console 2.
import type { Client } from "./client";
import type { SearchWord } from "./usp";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const rpc = (client: Client): Rpc => (fn, args) => (client as unknown as { rpc: Rpc }).rpc(fn, args);
const ok = async <T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

/** Where an add to cart came from, as the report counts them ("other": no source, or before sources were sent). */
export type AddSourceKey = "search" | "home" | "mira" | "dish" | "list" | "other";
export const ADD_SOURCE_LABEL: Record<AddSourceKey, string> = {
  search: "Search",
  home: "Home",
  mira: "Mira",
  dish: "Dishes",
  list: "Lists",
  other: "Elsewhere",
};
export const ADD_SOURCE_HINT: Record<AddSourceKey, string> = {
  search: "the results of a search, or an AI search",
  home: "a row, shelf or tile on Home (the Business Home too)",
  mira: "the shopping assistant",
  dish: "Cook tonight, a week of meals, a dish on Home or in the cart",
  list: "the monthly list, the ration plan, a typed or photographed list, the festival list",
  other: "a category, the product page, the cart, buy again, or an app older than this",
};

export type SearchSection = "customer" | "b2b";

export interface SearchQuality {
  days: number;
  section: SearchSection;
  searches: number;
  nothing: number;
  nothing_pct: number | null;
  out_only: number;
  out_only_pct: number | null;
  typed_again: number;
  typed_again_pct: number | null;
  led_to_add: number;
  led_to_add_pct: number | null;
  adds: number;
  adds_by_source: Record<AddSourceKey, number>;
  adds_by_position: { position: string; adds: number }[];
  home_places: { place: string; adds: number }[];
  top_nothing: { query: string; times: number; visits: number }[];
  top_again: { from: string; to: string; times: number }[];
  word_suggestions_waiting: number;
}

/** The word the AI suggests (term = the search, cleaned of personal details), or null when no word was close. */
export type SuggestedWord = Pick<SearchWord, "term" | "lang" | "means" | "show_as_name">;

export interface WordSuggestion {
  id: string;
  created_at: string;
  query: string;
  searches: number | null;
  visits: number | null;
  days: number | null;
  word: SuggestedWord | null;
  why: string;
  service_version: string | null;
}

export interface WordDecided {
  id: string;
  query: string;
  status: "accepted" | "edited" | "rejected";
  word: (SuggestedWord & { search_word_id?: string }) | null;
  decided_at: string;
  decided_by: string | null;
  note: string | null;
}

export interface WordSuggestions {
  mode: "off" | "admins_only" | "on";
  every_days: number;
  last_run: string | null;
  waiting: WordSuggestion[];
  decided: WordDecided[];
}

export interface SearchWordSettings {
  every_days: number;
  look_back_days: number;
  top_searches: number;
  min_searches: number;
  min_closeness: number;
  updated_at: string;
  updated_by: string | null;
  mode: "off" | "admins_only" | "on";
  last_run: string | null;
}
export type SearchWordSettingsPatch = Partial<Pick<SearchWordSettings, "every_days" | "look_back_days" | "top_searches" | "min_searches" | "min_closeness">>;

export const createSearchQualityApi = (client: Client) => {
  const call = rpc(client);
  return {
    report: (days: number, storeId: string | null, section: SearchSection = "customer") =>
      ok<SearchQuality>(call("admin_search_quality", { p_days: days, p_store_id: storeId, p_section: section })),
    suggestions: () => ok<WordSuggestions>(call("admin_search_word_suggestions")),
    /** accept: the AI's word; edit: the admin's word; reject. Accept and Edit add it through admin_save_word. */
    decide: (id: string, action: "accept" | "edit" | "reject", word: SuggestedWord | null = null, note: string | null = null) =>
      ok<{ status: string; word?: SuggestedWord }>(call("admin_search_word_decide", { p_id: id, p_action: action, p_word: word, p_note: note })),
    settings: () => ok<SearchWordSettings>(call("admin_search_word_settings")),
    saveSettings: (patch: SearchWordSettingsPatch) => ok<SearchWordSettings>(call("admin_set_search_word_settings", { p_patch: patch })),
  };
};

/** The database's refusals in words. */
export const describeSearchWordError = (code: string): string | null =>
  ({
    WORD_EXISTS: "That word is already a customer word in that language.",
    NO_SUGGESTION: "The AI found no word for this search: use Edit to write the word it means, or Reject.",
    INVALID_TRANSITION: "That suggestion was already decided. Refresh the page.",
    INVALID_SETTING: "That number is outside what the setting allows.",
  })[code] ?? null;

/** "12.5%" or "–" when there was nothing to count. */
export const pctText = (v: number | null | undefined): string => (v === null || v === undefined ? "–" : `${v}%`);
