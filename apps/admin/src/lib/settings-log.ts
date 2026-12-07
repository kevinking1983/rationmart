"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "./supabase";

// Every settings change, logged under the admin who made it (0101, admin_settings_log): who, which
// setting, before and after, when. Written by the database for every settings table, so this only reads.
const db = supabase as unknown as SupabaseClient;

export interface SettingChange {
  id: number;
  setting: string;
  at: string;
  admin_name: string | null;
  admin_phone: string | null;
  /** No login made it: a timed job or an update shipped with the code. */
  by_system: boolean;
  /** Only the values that changed (and, for a setting with many rows, which row); null when a row was added. */
  before: Record<string, unknown> | null;
  /** Null when a row was removed. */
  after: Record<string, unknown> | null;
}

export interface SettingChangesFilter {
  setting?: string | null;
  from?: string | null;
  to?: string | null;
  beforeId?: number | null;
  limit?: number;
}

/** Admins: newest first; dates are India days, both included. */
export const settingChanges = async (f: SettingChangesFilter = {}): Promise<SettingChange[]> => {
  const { data, error } = await db.rpc("admin_settings_changes", {
    p_setting: f.setting || null,
    p_from: f.from || null,
    p_to: f.to || null,
    p_before_id: f.beforeId ?? null,
    p_limit: f.limit ?? 50,
  });
  if (error) throw error;
  return (data ?? []) as SettingChange[];
};

/** The settings by their name in the log, as the Console's cards call them. */
export const SETTING_LABEL: Record<string, string> = {
  payment_options: "Payment options",
  // notify build (0143).
  notifier: "Notifications (the reminders' rules)",
  cloud_server: "Cloud server (laptop AI rule, backup warning)",
  login_codes: "Login codes",
  wallet_credit: "Wallet credit by admins",
  wallet: "Wallet (On / Off for customers, referral reward)",
  // photocall build (0121).
  photo_orders: "Handwritten lists (try again after no answer)",
  // console build (r4): the support limits card too.
  support: "Support rules (refund and goodwill limits, reply times, missing-item refunds)",
  stock_levels: "Low-stock levels",
  // forecast build (0188).
  forecast: "Forecast: month start and festivals",
  cold_chain: "Cold chain",
  busy_rule: "When riders are busy",
  delivery_rules: "Delivery rules",
  door_rules: "At the door",
  // twoday build (0194): the slot change, the redelivery fee and the delivery window.
  two_day_rules: "2-day customers (slot change, redelivery, delivery window)",
  catalogue: "Ratings and the area waitlist",
  rider_rules: "Rider app rules",
  rider_pay: "Rider pay rates",
  order_wait: "Orders nobody accepts",
  pricing: "Price guard limits",
  staffing: "Staffing",
  shelf_guide: "Shelf guide",
  sizes: "Sizes",
  alerts: "Alert thresholds",
  freshness_days: "Freshness promise days",
  shelf_life: "Shelf life by kind (best before)",
  console_options: "Console options (freshness promise, owner options)",
  customer_ordering: "Customer ordering",
  app_versions: "App versions",
  ai_features: "AI features",
  app_download: "App download on the website",
  account_deletion: "Account deletions",
  // SMS messages ready for DLT (numbers build, 0111).
  sms_messages: "SMS messages",
  // morning build (0144).
  morning_deliveries: "Morning deliveries",
  morning_items: "Items on the morning list",
  // b2border build (0151).
  b2b_orders: "Business orders (standing orders' times)",
  // messages build (0186): how many days messages stay in Account > Messages.
  account_messages: "Messages in Account (days kept)",
  // standing build (0173): standing orders on or off.
  standing_orders: "Standing orders (on or off)",
  // b2bhome build (0154).
  b2b_home: "Business Home (bulk packs, popular, festival words)",
  b2b_profiles: "Business Home: starting profiles per type of business",
  // b2bprice build (0174).
  b2b_auto_prices: "Automatic B2B prices (On / Off, how often, at what time, the move held)",
  b2b_price_groups: "Automatic B2B prices: the formula per group",
  sms_sender: "SMS sender ID",
  // opensoon build (0116).
  opening_soon: "Opening soon",
  reviewer_logins: "Reviewer logins and the demo store",
  // waitlist build (0139).
  waitlist_open: "Area waitlist (daily limit)",
  banned_goods: "Banned goods (the word lists)",
  // discover build (0118).
  home_rows: "Home rows",
  // console build (r4): the hero card by day (0148) had no label.
  home_hero_days: "Home hero by day (festival, new month, morning, weekend)",
  combo_names: "Combo names",
  // forothers build (0120).
  for_others: "Order for someone else",
  // familycart build (0122).
  family_cart: "Family cart",
  // freshness build (0130).
  stock_freshness: "Short-life items and expiry",
  // dishes build (0119).
  dishes: "Dishes and festivals (You're close to these dishes, the season row)",
  // pricing build (0141).
  pricing_margins: "Pricing and margins",
  // reports build (0142): the morning page's levels, the scorecard's targets, the What-if assumptions.
  morning_levels: "Morning page levels",
  scorecard_targets: "Store scorecard targets",
  // speed build (0152).
  speed_targets: "Speed targets",
  speed_settings: "Speed (report pages, catalogue purge alert, signal lines)",
  what_if_assumptions: "What-if assumptions",
  // cash build (0171).
  cash_rules: "Cash (rider cash limit, store alert amount, rider handover time)",
  // closeday build (0187, point 146).
  close_day: "Close the day (the alert time)",
  // veg build (0180).
  veg_home: "Vegetarian home (shelves without food)",
  // signals build (0181): the real figures' settings and the bag purchases.
  real_figures: "Real figures (days looked back, the fewest cases)",
  bag_purchases: "Bag purchases",
  // opsreports build (0179).
  ops_report_rules: "2-day bags and the rider report (bag size, reached the store)",
  // sources build (0190).
  welcome_rules: "One welcome offer per home (the switch, the same spot within)",
  // search build (0191): customer words added, changed or removed (by hand, or an AI suggestion accepted), and the AI's settings.
  customer_words: "Customer words",
  search_word_ai: "AI words for searches that find nothing",
  // aiwait build (0196, point 149): the days before an AI suggestion nobody decided is marked Expired.
  ai_waiting: "AI suggestions nobody decides (days before Expired)",
  // reports build (0192).
  complaint_settings: "Complaint line (per 100 sold, at least sold)",
  // recall build (0195, point 216).
  instant_refunds: "Small refunds in minutes (the switch, up to how much, the instant fee)",
};

export const settingLabel = (key: string) => SETTING_LABEL[key] ?? key.replace(/_/g, " ");

// Names for values where the column name alone would puzzle; the rest are read from the name.
const FIELD_LABEL: Record<string, string> = {
  online_on: "Online payment",
  upi_on: "UPI",
  card_on: "Card",
  netbanking_on: "Net banking",
  cod_on: "Cash on delivery",
  is_on: "On",
  customer_ordering_open: "Customer ordering open",
  freshness_promise: "Keep the freshness promise",
  cold_wait_min: "Cold items wait at most (min)",
  // checkout build (0156).
  no_rider_alert_min: "Alert when an order has no rider for (min)",
  // b2bfix build (0162).
  rider_before_min: "Business order: look for a rider from (min before its delivery time)",
  max_credit: "Most credit at once",
  confirm_above: "Second confirmation above",
  per_hour: "Codes per hour",
  category_slug: "Category",
  key: "Feature",
  app: "App",
  link: "Link",
  missing_claims: "Missing-item claims allowed",
  missing_claims_days: "In days",
  // opensoon build (0116).
  planned_areas: "Planned areas",
  demo_store: "Demo for reviewers",
  word: "Word",
  // freshness build (0130).
  short_life_days: "Short-life: shelf life at most (days)",
  near_expiry_days: "Sold near expiry: at most (days left)",
  // dishes build (0119).
  recent_days: "Bought within (days) counts as at home",
  max_to_add: "Most items to add",
  min_have: "Fewest ingredients at home",
  festival_days: "Show a festival (days before)",
  laptop_ai_rule: "Hide customers' AI buttons while the laptop's AI does not answer",
  laptop_ai_features: "AI buttons the laptop rule hides",
  backup_copy_warn_days: "Backup warning after (days)",
  // runner build (0164).
  backup_made_warn_hours: "No-backup warning after (hours)",
  // reports build (0142).
  level: "Level",
  target: "Target",
  amber: "Amber up to",
  // pricing build (0141): the value's name ("10-minute · Delivery fee · city-wide"), its value, the review mark.
  value_name: "Value",
  value: "Value",
  to_review: "To review",
  from: "From",
  // forothers build (0120).
  new_address_m: "Ask \"for someone else?\" beyond (m)",
  share_hours: "Shared order link works after delivery (hours)",
  location_request_hours: "Location request link works (hours)",
  // speed build (0152).
  goal_ms: "Goal (ms)",
  report_build_ms: "Report pages slow above (ms)",
  purge_alert_minutes: "Catalogue purge alert after (minutes)",
  // cash build (0171).
  rider_cash_limit: "Rider cash limit",
  store_alert_amount: "Alert when a store's uncollected cash passes",
  rider_handover_hours: "Rider hands cash to a store within (hours)",
  // Gone since the money build (0189); kept for the changes logged before.
  store_handover_hours: "Store hands rider cash to the admin within (hours)",
  // money build (0189): automatic B2B prices, the hour the readings count from.
  every_hours: "Read the sources every (hours)",
  at_hour: "Read the sources from (hour of the day, India time)",
  // veg build (0180).
  no_food_slugs: "Shelves without food",
  // signals build (0181).
  repeat_search_pct: "Repeated searches: line (%)",
  place_order_share_pct: "Place-order's share of checkout: line (%)",
  signal_min_samples: "Fewest samples before a signal counts",
  window_days: "Stop cost and shelf life: days looked back",
  profile_days: "Business profiles: days looked back",
  min_orders: "Fewest orders for a real cost",
  min_businesses: "Fewest businesses for a real profile item",
  min_batches: "Fewest batches for a real shelf life",
  bought_on: "Bought on",
  bags: "Bags",
  amount: "Paid",
  // opsreports build (0179).
  bag_kg: "A 2-day bag holds (kg)",
  store_reach_m: "Reached the store within (m)",
  // sources build (0190).
  per_home_on: "One welcome offer per home",
  home_metres: "The same home: within (m)",
  // reports build (0192).
  line_per_100: "Complaints per 100 sold above",
  min_sold: "Once at least sold",
  // recall build (0195, point 216).
  max_paise: "Instant up to",
  fee_paise: "Instant fee (each)",
};

/** Columns kept in paise: shown in rupees. */
const MONEY = new Set([
  "max_credit", "confirm_above", "code_cash_above", "code_any_above", "packing_cost", "approval_above", "goodwill_limit",
  "stock_lost_min_value", "rating_band_low", "rating_band_high", "own_per_drop", "own_per_km", "own_minimum",
  "company_per_drop", "company_per_km", "company_minimum",
  // cash build (0171).
  "rider_cash_limit", "store_alert_amount",
  // signals build (0181): a bag purchase's amount.
  "amount",
  // recall build (0195, point 216).
  "max_paise", "fee_paise",
]);

export const fieldLabel = (key: string): string => {
  if (FIELD_LABEL[key]) return FIELD_LABEL[key];
  const s = key
    .replace(/_pct$/, " (%)")
    .replace(/_min$/, " (min)")
    .replace(/_kg$/, " (kg)")
    .replace(/_m$/, " (m)")
    .replace(/_s$/, " (s)")
    .replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const fieldValue = (key: string, v: unknown): string => {
  if (v === null || v === undefined) return "not set";
  if (typeof v === "boolean") return v ? "on" : "off";
  if (typeof v === "number" && MONEY.has(key)) return `₹${(v / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  if (Array.isArray(v)) return v.length ? v.map((x) => String(x)).join(", ") : "none";
  if (typeof v === "object") return JSON.stringify(v);
  const s = String(v);
  return s.length > 80 ? `${s.slice(0, 79)}…` : s;
};

/** What changed, one line per value: "Cash on delivery: on → off" (an added or removed row says so). */
export const describeChange = (c: SettingChange): string[] => {
  const before = c.before ?? {};
  const after = c.after ?? {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  // The row's name (a category, an app, a feature) leads, unchanged, when the setting has many rows.
  const rowKey = keys.find((k) => k === "category_slug" || k === "app" || k === "key" || k === "word" || k === "value_name");
  // pricing build (0141): a value of Pricing and margins leads with its own name.
  const row = rowKey === "value_name" ? String(after[rowKey] ?? before[rowKey]) : rowKey ? `${fieldLabel(rowKey)} ${String(after[rowKey] ?? before[rowKey])}` : null;
  if (!c.before) return [`${row ?? "Added"}: added`, ...keys.filter((k) => k !== rowKey).map((k) => `${fieldLabel(k)}: ${fieldValue(k, after[k])}`)];
  if (!c.after) return [`${row ?? "Removed"}: removed`];
  const lines = keys
    .filter((k) => k !== rowKey && JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    .map((k) => `${fieldLabel(k)}: ${fieldValue(k, before[k])} → ${fieldValue(k, after[k])}`);
  return row ? [row, ...lines] : lines;
};

/** Who made it: the admin's name (or phone), else the system. */
export const changedBy = (c: SettingChange) => (c.by_system ? "System" : c.admin_name ?? c.admin_phone ?? "An admin");
