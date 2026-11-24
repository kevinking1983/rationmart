/**
 * The admin assistant's intents (fixed rules, not AI): cleaning the AI's reading, the periods, the
 * locations, what each role may ask, the pages and, when no AI can answer, a few fixed phrases.
 * Nothing here reads or changes anything.
 */
import { ADMIN_INTENTS, ADMIN_LANGUAGES, ADMIN_PAGES, ADMIN_PERIODS, ADMIN_TOPICS } from "./prompts.ts";

export type AdminIntent = keyof typeof ADMIN_INTENTS;
export type AdminPeriod = (typeof ADMIN_PERIODS)[number];
export const ADMIN_INTENT_KEYS = Object.keys(ADMIN_INTENTS);
export const TOPIC_INTENT: Record<string, string> = Object.fromEntries(
  Object.entries(ADMIN_TOPICS).flatMap(([intent, topics]) => Object.keys(topics).map((t) => [t, intent])),
);

export type AdminSlots = {
  page: string | null;
  location: string | null;
  period: AdminPeriod | null;
  from: string | null;
  to: string | null;
  product: string | null;
  supplier: string | null;
  order_number: string | null;
  ticket_number: string | null;
  po_number: string | null;
  days: number | null;
  percent: number | null;
  budget_rupees: number | null;
  language: "en" | "te" | "hi" | null;
  details: string | null;
};
export type AdminRead = { intent: string; topic: string | null; slots: AdminSlots; unclear: string[] };

export const EMPTY_ADMIN_SLOTS: AdminSlots = {
  page: null, location: null, period: null, from: null, to: null, product: null, supplier: null, order_number: null, ticket_number: null,
  po_number: null, days: null, percent: null, budget_rupees: null, language: null, details: null,
};

const oneOf = <T extends string>(v: unknown, options: readonly T[]): T | null => (typeof v === "string" && (options as readonly string[]).includes(v) ? (v as T) : null);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const code = (v: unknown, max: number): string | null => text(v, max)?.toUpperCase().replace(/[^A-Z0-9-]/g, "") || null;
export const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Cleans the AI's slots: known values only, sensible numbers, short texts. Anything else is null. */
export const cleanAdminSlots = (raw: unknown): AdminSlots => {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);
  const days = num(s.days, 1, 365);
  return {
    page: oneOf(s.page, Object.keys(ADMIN_PAGES)),
    location: text(s.location, 40),
    period: oneOf(s.period, ADMIN_PERIODS),
    from: isDay(s.from) ? s.from : null,
    to: isDay(s.to) ? s.to : null,
    product: text(s.product, 80),
    supplier: text(s.supplier, 80),
    order_number: code(s.order_number, 30),
    ticket_number: code(s.ticket_number, 30),
    po_number: code(s.po_number, 30),
    days: days === null ? null : Math.round(days),
    percent: num(s.percent, 0.5, 90),
    budget_rupees: num(s.budget_rupees, 1, 100_000_000),
    language: oneOf(s.language, ADMIN_LANGUAGES),
    details: text(s.details, 400),
  };
};

/**
 * Cleans the whole answer. A topic of another intent decides the intent (topics are unique); a
 * topic that does not fit is dropped; an intent that needs a topic and has none stays, and RATION
 * asks what they meant.
 */
export const cleanAdminRead = (raw: Record<string, unknown>): AdminRead => {
  let intent = oneOf(raw.intent, ADMIN_INTENT_KEYS) ?? "unknown";
  let topic = typeof raw.topic === "string" && raw.topic in TOPIC_INTENT ? raw.topic : null;
  // The topic is the more specific answer: it decides the intent, except for "open a page".
  if (topic && TOPIC_INTENT[topic] !== intent) {
    if (intent === "navigate") topic = null;
    else intent = TOPIC_INTENT[topic];
  }
  if (!(intent in ADMIN_TOPICS)) topic = null;
  const slots = cleanAdminSlots(raw.slots);
  if (intent !== "navigate") slots.page = null;
  return { intent, topic, slots, unclear: (Array.isArray(raw.unclear) ? raw.unclear : []).map((u) => String(u).slice(0, 80)).slice(0, 10) };
};

// ---------------------------------------------------------------------------------------------
// Periods (India time)
// ---------------------------------------------------------------------------------------------
export type Range = { from: string; to: string; label: string };

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dayCount = (r: { from: string; to: string }) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;

/** Today in India (the reports' days). */
export const indiaToday = (now = Date.now()) => new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10);

export const periodRange = (slots: Pick<AdminSlots, "period" | "from" | "to" | "days">, fallback: AdminPeriod, today: string): Range => {
  const period = slots.period ?? (slots.from || slots.to ? "custom" : fallback);
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday 0
  const monthStart = `${today.slice(0, 8)}01`;
  switch (period) {
    case "today":
      return { from: today, to: today, label: "today" };
    case "yesterday": {
      const y = addDays(today, -1);
      return { from: y, to: y, label: "yesterday" };
    }
    case "this_week":
      return { from: addDays(today, -weekday), to: today, label: "this week" };
    case "last_week":
      return { from: addDays(today, -weekday - 7), to: addDays(today, -weekday - 1), label: "last week" };
    case "this_month":
      return { from: monthStart, to: today, label: "this month" };
    case "last_month": {
      const end = addDays(monthStart, -1);
      return { from: `${end.slice(0, 8)}01`, to: end, label: "last month" };
    }
    case "last_30_days":
      return { from: addDays(today, -29), to: today, label: "the last 30 days" };
    case "custom": {
      const from = slots.from ?? slots.to ?? today;
      const to = slots.to ?? today;
      return from <= to ? { from, to, label: from === to ? from : `${from} to ${to}` } : { from: to, to: from, label: `${to} to ${from}` };
    }
    default:
      return { from: addDays(today, -6), to: today, label: "the last 7 days" };
  }
};

/** The same number of days just before a range ("versus the week before"). */
export const previousRange = (r: Range): Range => {
  const n = dayCount(r);
  return { from: addDays(r.from, -n), to: addDays(r.from, -1), label: n === 7 ? "the 7 days before" : `the ${n} days before` };
};

// ---------------------------------------------------------------------------------------------
// Who may ask what
// ---------------------------------------------------------------------------------------------
export type Store = { id: string; code: string; name: string; kind: string };
export type Who = { role: string; admin: boolean; support: boolean; stores: Store[] };

/** Pages each role works in (the console's own menus). */
export const PAGE_PATHS: Record<string, string> = {
  dashboard: "/", orders: "/orders", failed_deliveries: "/orders/failed", inventory: "/inventory", registers: "/inventory/registers",
  stock_register: "/stock", batches: "/stock/batches", stock_checks: "/stock/checks", products: "/products", categories: "/categories",
  coupons: "/coupons", banners: "/banners", stores: "/stores", people: "/people", photo_orders: "/ops/photo-orders", cash: "/ops/cash",
  reorder_suggestions: "/buying/suggestions", purchase_orders: "/buying/orders", suppliers: "/buying/suppliers", supplier_claims: "/buying/claims",
  supplier_scorecard: "/buying/scorecard", control_room: "/control-room", margin: "/reports/margin", stock_health: "/reports/stock-health",
  unmet_demand: "/reports/unmet-demand", ask_data: "/reports/ask", ai_features: "/ai", settings: "/settings", support_inbox: "/support",
  approvals: "/support/approvals", store_support: "/store-support", forecast: "/reports/forecast", alerts: "/reports/alerts",
};
/** Pages that take ?from=&to= (and the location). */
export const DATED_PAGES = new Set(["failed_deliveries", "margin", "registers"]);
const STAFF_PAGES = new Set(["dashboard", "orders", "photo_orders", "cash", "store_support"]);
const SUPPORT_PAGES = new Set(["support_inbox", "orders"]);

/** Topics each role may use. Admins: everything. The database checks again in every read function. */
const STAFF_TOPICS = new Set(["sales", "orders", "rider_performance", "rider_for_order"]);
const SUPPORT_TOPICS = new Set(["tickets", "ticket_themes", "support_reply", "ticket_priority"]);

export const pageAllowed = (who: Who, page: string) =>
  who.admin || (who.role === "store_staff" && STAFF_PAGES.has(page)) || (who.role === "support" && SUPPORT_PAGES.has(page));

export const topicAllowed = (who: Who, read: AdminRead): boolean => {
  if (who.admin) return true;
  if (read.intent === "help" || read.intent === "unknown") return true;
  if (read.intent === "navigate") return !read.slots.page || pageAllowed(who, read.slots.page);
  const topics = who.role === "store_staff" ? STAFF_TOPICS : who.role === "support" ? SUPPORT_TOPICS : new Set<string>();
  return !!read.topic && topics.has(read.topic);
};

/** The location said ("HYD01", "rc 01", "Kondapur"), among the person's own. */
export const findStore = (said: string | null, stores: Store[]): Store | null | "not_found" => {
  if (!said) return null;
  const s = said.toLowerCase().replace(/[\s_-]+/g, "");
  return stores.find((x) => x.code.toLowerCase().replace(/[\s_-]+/g, "") === s)
    ?? stores.find((x) => x.name.toLowerCase().replace(/[\s_-]+/g, "").includes(s))
    ?? "not_found";
};

// ---------------------------------------------------------------------------------------------
// When no AI can answer: a few fixed phrases (English and Hindi/Telugu in Latin letters)
// ---------------------------------------------------------------------------------------------
const RULES: [string, string | null, RegExp][] = [
  ["help", null, /\b(what can you do|help me|how do i use|kya kar sakte|emi cheyagalavu)\b/],
  ["recommend", "reorder", /\b(reorder|what (should|to) (we )?(order|buy)|purchase orders? to (place|raise)|kya mangana|emi order cheyali)\b/],
  ["recommend", "expiry_price_cut", /\b(expir\w*.*(price|discount|cut|sasta)|(price|discount) cut.*expir)/],
  ["recommend", "ticket_priority", /\b(which tickets? first|tickets? to (handle|do) first|prioriti[sz]e tickets?)\b/],
  ["recommend", "merge_duplicates", /\bduplicate/],
  ["recommend", "rider_for_order", /\b(rider for|assign (a )?rider|which rider)\b/],
  ["recommend", "staffing", /\b(staffing|how many (people|staff|packers)|busy hours)\b/],
  ["summarise", "daily_brief", /\b(daily brief|today'?s brief|brief (me|of today)|aaj ka (brief|summary)|ivala summary)\b/],
  ["summarise", "ticket_themes", /\b(ticket (themes|trends)|what are customers complaining)\b/],
  ["summarise", "supplier_performance", /\bsupplier (performance|scorecard)\b|\bhow are (our )?suppliers\b/],
  ["explain", "register_mismatch", /\b(register|stock) (does not|doesn'?t|not) (match|add up)\b/],
  ["explain", "margin_drop", /\bwhy (did|has|is) (the )?margin\b|\bmargin (fell|drop|down)\b/],
  ["explain", "week_change", /\bwhat changed\b|\bversus last week\b|\bvs last week\b/],
  ["ask_data", "forecast", /\b(forecast|expected (sales|demand)|how much will (we|it) sell|kitna bikega|entha ammudu)/],
  ["ask_data", "failed_deliveries", /\bfailed deliver/],
  ["ask_data", "expiring_batches", /\bexpir/],
  ["ask_data", "low_stock", /\blow stock|running (low|out)|stock thakkuva|stock kam\b/],
  ["ask_data", "margin", /\b(margin|profit|munafa)\b/],
  ["ask_data", "tickets", /\btickets?\b/],
  ["ask_data", "sales", /\b(sales|revenue|bikri|ammakalu)\b/],
  ["ask_data", "orders", /\b(how many orders|orders (today|aaj|ivala|yesterday|kal))\b|\bkitne orders\b|\bentha orders\b/],
];
const PAGE_WORDS: [string, RegExp][] = [
  ["failed_deliveries", /failed deliver/], ["forecast", /forecast/], ["alerts", /alerts?\b/], ["control_room", /control room/], ["margin", /margin|profit/], ["registers", /register/],
  ["batches", /batch|expiry/], ["purchase_orders", /purchase orders?/], ["reorder_suggestions", /reorder/], ["suppliers", /suppliers?/],
  ["support_inbox", /tickets?|inbox/], ["approvals", /approvals?/], ["inventory", /inventory/], ["products", /products?/],
  ["orders", /orders?/], ["dashboard", /dashboard|home/],
];

const PERIOD_WORDS: [AdminPeriod, RegExp][] = [
  ["today", /\b(today|aaj|ivala|eroju|ee roju)\b/], ["yesterday", /\b(yesterday|kal|ninna)\b/],
  ["last_week", /\b(last week|pichle hafte|poyina vaaram)\b/], ["this_week", /\b(this week|is hafte|ee vaaram)\b/],
  ["last_month", /\blast month|pichle mahine\b/], ["this_month", /\bthis month|is mahine|ee nela\b/],
];

/** The intent by fixed phrases, with the slots fixed rules can read (location, order, period). */
export const adminRuleRead = (said: string): AdminRead => {
  const t = said.toLowerCase();
  const slots: AdminSlots = { ...EMPTY_ADMIN_SLOTS };
  // RATION's numbers arrive as RATION writes them (util.ts redact): RT26-0100231 or RT100231,
  // RTT26-0000012, PO2611-00012. A location is a code that is not part of one of them.
  slots.ticket_number = /\b(RTT\d{2}-\d{7})\b/i.exec(said)?.[1]?.toUpperCase() ?? null;
  slots.po_number = /\b(PO\d{4}-\d{5})\b/i.exec(said)?.[1]?.toUpperCase() ?? null;
  slots.order_number = /\b(RT\d{2}-\d{12}|RT\d{2}-\d{7}|RT\d{6,7})\b/i.exec(said)?.[1]?.toUpperCase() ?? null;
  const rest = said.replace(/\b(RT\d{2}-\d{12}|RT[TIC]?\d{2}-\d{7}|RT\d{6,7}|PO\d{4}-\d{5}|IN-[A-Z0-9]+-\d{4}-\d+)\b/gi, " ");
  slots.location = /\b([a-z]{2,6}\d{1,3})\b/i.exec(rest)?.[1]?.toUpperCase() ?? null;
  slots.period = PERIOD_WORDS.find(([, re]) => re.test(t))?.[0] ?? null;
  if (/^\s*(open|show|go to|take me to|kholo|dikhao|chupinchu|teru)\b/.test(t) || /\b(kholo|dikhao|chupinchu)\s*$/.test(t)) {
    const page = PAGE_WORDS.find(([, re]) => re.test(t))?.[0];
    if (page) return { intent: "navigate", topic: null, slots: { ...slots, page }, unclear: [] };
  }
  for (const [intent, topic, re] of RULES) if (re.test(t)) return { intent, topic, slots, unclear: [] };
  return { intent: "unknown", topic: null, slots, unclear: [] };
};
