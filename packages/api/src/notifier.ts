/**
 * notify build (0143): reminders that reach a closed phone, and Console > Admin > Notifications.
 *
 * The database learns, per customer and item, the usual gap between their own buys (a fixed-rule
 * forecast: AI "serve"; the Console labels its learnt figures AI) and sends one approved sentence
 * when a natural occasion comes during the item's window (run_notifier, notify-order). A tap opens
 * what the message is about (notifierRoute): Search with the customer's usual items first under
 * "Ready for you", the smart monthly list, a festival, a dish, or what an admin chose.
 *
 * Customers: notifierApi.opened (the tap), notifierApi.monthlyList (the smart monthly list).
 * Console (admins): createNotifierAdminApi.
 */
import type { Client } from "./client";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

// ---------------------------------------------------------------------------------------------
// Where a tap opens
// ---------------------------------------------------------------------------------------------

/** What a reminder carries (notify-order nudge.ts: flat strings). */
export interface NotifierData {
  kind?: string;
  send_id?: string;
  open?: string;
  q?: string;
  ready?: string;
  festival_id?: string;
  dish_id?: string;
  slug?: string;
  /** b2bhome build (0154): "b2b" for a Business reminder; the app switches to the Business section before opening. */
  section?: string;
}

/** b2bhome build (0154): a Business reminder (it opens in the Business section). */
export const notifierSection = (d: NotifierData): "b2b" | null => (d.section === "b2b" ? "b2b" : null);

export const isNotifierData = (d: unknown): d is NotifierData => !!d && typeof d === "object" && (d as NotifierData).kind === "notifier";

/** A path with its query, for expo-router (app) or Next (website). */
export interface NotifierRoute {
  pathname: string;
  params: Record<string, string>;
}

/** The ids of "Ready for you", from the comma list in a link or a message (8 at most, uuids only). */
export const readyIds = (raw: string | string[] | null | undefined): string[] => {
  const s = Array.isArray(raw) ? raw.join(",") : raw ?? "";
  return s.split(",").map((x) => x.trim()).filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 8);
};

/**
 * Where a reminder (or an admin message) opens, in the app or on the website. The send id goes along
 * as `n`, so the screen can note the tap once (notifierApi.opened).
 */
export const notifierRoute = (d: NotifierData, target: "app" | "web"): NotifierRoute => {
  const n: Record<string, string> = d.send_id ? { n: d.send_id } : {};
  switch (d.open) {
    case "search":
      return d.q ? { pathname: "/search", params: { q: d.q, ...(d.ready ? { ready: readyIds(d.ready).join(",") } : {}), ...n } } : { pathname: "/", params: n };
    case "monthly":
      return { pathname: "/monthly", params: n };
    case "festival":
      return { pathname: "/festival", params: { ...(d.festival_id ? { [target === "app" ? "id" : "f"]: d.festival_id } : {}), ...n } };
    case "dish":
      return { pathname: "/cook", params: { ...(d.dish_id ? { dish: d.dish_id } : {}), ...n } };
    case "category":
      return d.slug ? { pathname: `/category/${d.slug}`, params: n } : { pathname: "/", params: n };
    case "product":
      return d.slug ? { pathname: `/product/${d.slug}`, params: n } : { pathname: "/", params: n };
    default:
      return { pathname: "/", params: n };
  }
};

/** The website's link for a route ("/search?q=rice&ready=...&n=..."). */
export const notifierHref = (r: NotifierRoute): string => {
  const q = new URLSearchParams(r.params).toString();
  return q ? `${r.pathname}?${q}` : r.pathname;
};

// ---------------------------------------------------------------------------------------------
// The customer's side
// ---------------------------------------------------------------------------------------------

export interface MonthlyLine {
  product_id: string;
  quantity: number;
  from: "list" | "usual";
  /** Their usual item was out of stock: this one is a similar one in stock. */
  similar_for?: { product_id: string; name: string; unit_label: string };
}
export interface MonthlyOther {
  product_id: string;
  name: string;
  unit_label: string;
  quantity?: number;
  bought_at?: string;
}
export interface SmartMonthlyList {
  lines: MonthlyLine[];
  /** Bought recently: left out this month (Add back puts it in). */
  left_out: MonthlyOther[];
  /** Over the monthly plan's budget. */
  over_budget: MonthlyOther[];
  /** Neither it nor anything similar is in stock now. */
  unavailable: MonthlyOther[];
  /** Seasonal extras, not in the total. */
  extras: { product_id: string; quantity: number; why: string }[];
  total: number;
  budget: number | null;
  people: number | null;
  /** A saved monthly plan exists (else the list comes from what they bought most months). */
  saved: boolean;
  section: string;
  month: string;
}

export const createNotifierApi = (client: Client) => ({
  /** A tap on a reminder: noted once; returns where it opens (null when it is not this customer's). */
  opened: (sendId: string) => call<(NotifierData & { products?: string[] }) | null>(client, "notify_opened", { p_send_id: sendId }),
  /** The smart monthly list for the store and section. */
  monthlyList: (storeId: string, section: string) => call<SmartMonthlyList>(client, "monthly_list_smart", { p_store_id: storeId, p_section: section }),
});

// ---------------------------------------------------------------------------------------------
// Console > Admin > Notifications
// ---------------------------------------------------------------------------------------------

export type NotifierOccasion = "store_news" | "morning" | "weekend" | "month" | "festival" | "cooking" | "dates";
export type NotifierOpens = "search" | "monthly" | "festival" | "dish";

export interface NotifierSettings {
  is_on: boolean;
  min_buys: number;
  window_days: number;
  habit_factor: number;
  pack_adjust: boolean;
  per_occasion: number;
  min_gap_hours: number;
  no_same_hook: boolean;
  group_items: boolean;
  store_hours_only: boolean;
  morning_from: string;
  morning_to: string;
  weekend_from_dow: number;
  weekend_from: string;
  weekend_to_dow: number;
  weekend_to: string;
  month_days: number;
  festival_days: number;
  monthly_recent_days: number;
  skip_offers_off: boolean;
  updated_at: string;
  updated_by_name: string | null;
}

export interface NotifierItemGroup {
  key: string;
  label: string;
  phrase: string;
  search_word: string;
  sort_order: number;
}

export interface NotifierCounts {
  sent: number;
  opened: number;
  bought: number;
  sales: number;
}

export interface NotifierTopic {
  id: string;
  key: string;
  name: string;
  occasion: NotifierOccasion;
  date_from: string | null;
  date_to: string | null;
  time_from: string | null;
  time_to: string | null;
  mentions: string[];
  extra_words: string[];
  opens: NotifierOpens;
  status: "on" | "paused";
  is_system: boolean;
  /** b2bhome build (0154): who it reaches: households (10 minutes and 2-day) or businesses (Business). */
  audience?: "household" | "business";
  phrases: number;
  example: string | null;
  week: NotifierCounts;
  created_by_name: string | null;
}

export interface NotifierPhrase {
  id: string;
  topic_id: string;
  body: string;
  names: string[];
  status: "approved" | "retired";
  source: "owner" | "seed" | "admin" | "ai";
  added_by_name: string | null;
  retired_by_name: string | null;
  created_at: string;
  retired_at: string | null;
  week_sent: number;
  week_opened: number;
  ever_sent: boolean;
}

export interface NotifierSuggestion {
  id: string;
  recommendation_id: string;
  kind: "topic" | "phrase";
  topic_id: string | null;
  topic_name: string | null;
  topic: { name: string; date_from: string; date_to: string; time_from?: string | null; time_to?: string | null; mentions: string[]; opens: NotifierOpens } | null;
  phrase: string;
  why: string | null;
  problems: string[];
  /** expired: aiwait build (0196), nobody decided it within Settings' days. */
  status: "pending" | "accepted" | "edited" | "rejected" | "expired";
  decided_by_name: string | null;
  decided_at: string | null;
  service_version: string | null;
  created_at: string;
}

export type NotifierAudience = "all" | "store" | "section" | "category";
export type NotifierDestinationKind = "search" | "category" | "product" | "festival" | "dish" | "monthly" | "home";
export interface NotifierDestination {
  kind: NotifierDestinationKind;
  q?: string;
  slug?: string;
  festival_id?: string;
  dish_id?: string;
  /** What the admin saw ("Dairy and bread"), for the list. */
  label?: string;
}

export interface NotifierMessage {
  id: string;
  body: string;
  audience: NotifierAudience;
  store_id: string | null;
  store_name: string | null;
  section: "ten_min" | "two_day" | null;
  category_id: string | null;
  category_name: string | null;
  opens: NotifierDestination;
  send_at: string;
  status: "scheduled" | "sending" | "sent" | "cancelled";
  reach: number;
  created_by_name: string | null;
  cancelled_by_name: string | null;
  counts: NotifierCounts;
}

export interface NotifierView {
  settings: NotifierSettings;
  state: { learned_at: string | null; planned_at: string | null };
  item_groups: NotifierItemGroup[];
  topics: NotifierTopic[];
  phrases: NotifierPhrase[];
  suggestions: NotifierSuggestion[];
  messages: NotifierMessage[];
  festival: { id: string; name: string; day: string } | null;
  log: { at: string; action: string; admin_name: string | null; topic_name: string | null; detail: Record<string, unknown> | null }[];
}

export interface NotifierOverview {
  totals: NotifierCounts & { in_window: number; phones: number; admin_messages: number };
  by_topic: (NotifierCounts & { topic_id: string; name: string; key: string; occasion: NotifierOccasion })[];
  admin: NotifierCounts;
  back_in_stock: number;
  by_store: (NotifierCounts & { store_id: string; name: string; kind: string; opens_at: string; closes_at: string; in_window: number; held: number })[];
  days: { day: string; sent: number; opened: number }[];
}

export interface NotifierServing {
  on: boolean;
  windows_customers: number;
  windows_items: number;
  sent_today: number;
  opened_today: number;
  queued: number;
  held: number;
  next: { at: string | null; topic: string; topic_key: string; store_id: string; store: string; customers: number; groups: string[]; phrase: string | null;
          status: "scheduled" | "held" | "waiting_stock" | "paused" }[];
}

export interface NotifierLearnt {
  service: string;
  customers: number;
  habits: number;
  learning: number;
  open: number;
  in_window_30: { yes: number; of: number };
  stopped_month: number;
  relearned_month: number;
  groups: { key: string; label: string; habits: number; median_gap: number | null; open: number; in_window_yes: number; in_window_of: number;
            stopped_month: number; relearned_month: number }[];
}

export interface NotifierTopicInput {
  name: string;
  date_from?: string | null;
  date_to?: string | null;
  time_from?: string | null;
  time_to?: string | null;
  mentions: string[];
  extra_words?: string[];
  opens?: NotifierOpens;
}

export interface NotifierMessageInput {
  body: string;
  audience: NotifierAudience;
  store_id?: string | null;
  section?: "ten_min" | "two_day" | null;
  category_id?: string | null;
  opens: NotifierDestination;
  /** ISO time; null sends now (store hours kept). */
  send_at: string | null;
}

export const createNotifierAdminApi = (client: Client) => ({
  view: () => call<NotifierView>(client, "admin_notifier"),
  overview: (from: string, to: string, storeId: string | null, topicId: string | null) =>
    call<NotifierOverview>(client, "admin_notifier_overview", { p_from: from, p_to: to, p_store: storeId, p_topic: topicId }),
  serving: (storeId: string | null) => call<NotifierServing>(client, "admin_notifier_serving", { p_store: storeId }),
  learnt: () => call<NotifierLearnt>(client, "admin_notifier_learnt"),
  /** The section 8 check as the database runs it (admin messages may mention an offer). */
  check: (body: string, adminMessage = false) =>
    call<{ ok: boolean; problems: string[]; names: string[] }>(client, "notify_phrase_check", { p_body: body, p_admin: adminMessage }),
  saveRules: (rules: Partial<NotifierSettings>) => call<NotifierView>(client, "admin_notifier_save_rules", { p_rules: rules }),
  addPhrase: (topicId: string, body: string) => call<string>(client, "admin_notifier_add_phrase", { p_topic: topicId, p_body: body }),
  editPhrase: (id: string, body: string) => call<string>(client, "admin_notifier_edit_phrase", { p_id: id, p_body: body }),
  retirePhrase: (id: string) => call<void>(client, "admin_notifier_retire_phrase", { p_id: id }),
  saveTopic: (id: string | null, topic: NotifierTopicInput, phrases: string[] = []) =>
    call<string>(client, "admin_notifier_save_topic", { p_id: id, p: topic, p_phrases: phrases }),
  setTopicOn: (id: string, on: boolean) => call<void>(client, "admin_notifier_topic_status", { p_id: id, p_on: on }),
  // b2bhome build (0154): an admin's topic reaches households or businesses (the built-in topics keep theirs).
  setTopicAudience: (id: string, audience: "household" | "business") => call<void>(client, "admin_notifier_topic_audience", { p_id: id, p_audience: audience }),
  decide: (id: string, decision: "accepted" | "edited" | "rejected", phrase?: string | null, topic?: NotifierTopicInput | null) =>
    call<{ topic_id: string | null; phrase_id: string | null }>(client, "admin_notifier_decide", { p_id: id, p_decision: decision, p_phrase: phrase ?? null, p_topic: topic ?? null }),
  reach: (storeId: string | null, section: string | null, categoryId: string | null) =>
    call<number>(client, "admin_notifier_reach", { p_store: storeId, p_section: section, p_category: categoryId }),
  sendMessage: (m: NotifierMessageInput) => call<string>(client, "admin_notifier_send_message", { p: m }),
  cancelMessage: (id: string) => call<void>(client, "admin_notifier_cancel_message", { p_id: id }),
});

const NOTIFIER_ERRORS: Record<string, string> = {
  FORBIDDEN: "Only admins can change the notifications.",
  PHRASE_FAILS_CHECK: "That sentence does not pass the section 8 check. Change the words shown and try again.",
  PHRASE_EXISTS: "That sentence is already in the library for this topic.",
  PHRASE_NEEDED: "A topic needs at least one approved sentence.",
  BAD_TOPIC: "Check the topic's name, dates and times.",
  BAD_RULES: "One of the values is out of range. Check the numbers and times.",
  BAD_DESTINATION: "Choose where a tap opens (a search needs a word).",
  BAD_TIME: "Choose a time from now to 60 days ahead.",
  // rv-notify review (0146): the audience needs its store, section or category.
  BAD_AUDIENCE: "Choose the store, section or category for this audience.",
  INVALID_TRANSITION: "That has already been decided or sent. Refresh the page.",
  NOT_FOUND: "That is no longer there. Refresh the page.",
  // b2bhome build (0154).
  SYSTEM_TOPIC: "A built-in topic keeps who it reaches.",
  BAD_REQUEST: "Choose households or businesses.",
};

export const describeNotifierError = (e: unknown): string => {
  const m = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  return NOTIFIER_ERRORS[m.split(":")[0].trim()] ?? "Something went wrong. Please try again.";
};

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** "07:00:00" -> "7 am", "17:30:00" -> "5:30 pm". */
export const clockText = (t: string | null | undefined): string => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "12-01" -> "1 Dec". */
export const monthDayText = (md: string | null | undefined): string => {
  if (!md) return "";
  const [m, d] = md.split("-").map(Number);
  return `${d} ${MONTHS[m - 1] ?? ""}`;
};

/** When a topic applies, in words, from its occasion and the rules. */
export const topicWhen = (t: Pick<NotifierTopic, "occasion" | "date_from" | "date_to" | "time_from" | "time_to">, s: NotifierSettings): string => {
  const time = t.time_from && t.time_to ? `, ${clockText(t.time_from)} to ${clockText(t.time_to)}` : "";
  switch (t.occasion) {
    case "store_news":
      return "New stock reaches the customer's store for an item in their window";
    case "morning":
      return `${clockText(s.morning_from)} to ${clockText(s.morning_to)}, store open`;
    case "weekend":
      return `${DAY_NAMES[s.weekend_from_dow]} ${clockText(s.weekend_from)} to ${DAY_NAMES[s.weekend_to_dow]} ${clockText(s.weekend_to)}`;
    case "month":
      return `The first ${s.month_days} ${s.month_days === 1 ? "day" : "days"} of the month, for everyone`;
    case "festival":
      return `${s.festival_days} days before a festival in Catalogue › Festivals`;
    case "cooking":
      return `A dish in Catalogue › Dishes that uses a window item${time}`;
    case "dates":
      return `${monthDayText(t.date_from)} to ${monthDayText(t.date_to)} every year${time}`;
  }
};

export const OPENS_LABEL: Record<NotifierOpens, string> = {
  search: "Search for the word; their regular first under “Ready for you”",
  monthly: "The smart monthly list",
  festival: "The festival's page",
  dish: "The dish page",
};

const COUNT_WORDS = ["No", "One", "Two", "Three", "Four", "Five"];
/**
 * The line under a dish on Home's "Dishes for this week" (design guide section 8: about the food, not
 * the person's buying): the recipe's own line, else how many items it needs.
 */
export const dishCardLine = (d: { short_line: string | null; items_to_add: number }): string =>
  d.short_line?.trim() ||
  (d.items_to_add > 0 ? `${COUNT_WORDS[d.items_to_add] ?? d.items_to_add} ${d.items_to_add === 1 ? "item" : "items"} and it is ready` : "Everything for it is a tap away");
