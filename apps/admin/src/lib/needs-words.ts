// needs build (0178; review points 211 and 209): the words of "Needs you today" and of "Built, waiting for
// you". Plain functions with no Console imports, so scripts/needs-words.test.mjs checks them. The database
// sends each line's key, count, oldest time and link (core.needs_you_today); the Console words it here.

export type NeedGroup = "money" | "orders" | "stock" | "customers" | "stores" | "checks";
export type NeedKey =
  | "refunds_failed" | "dues_open" | "b2b_prices_held" | "cash_unconfirmed" | "cash_over"
  | "approvals" | "failed_deliveries" | "b2b_late"
  | "low_stock" | "falling_short" | "complaints_above" | "purchase_orders" | "transfers_on_the_way" | "transfer_gaps" | "packing_mismatch"
  | "tickets_overdue" | "messages_not_reached"
  | "paused_stores"
  | "pricing_to_review" | "deletions_stuck" | "purges_stuck"
  // aiwait build (0196, point 149).
  | "ai_waiting";

export interface NeedLine {
  group: NeedGroup;
  key: NeedKey;
  count: number;
  /** When the oldest of them started waiting (null when it cannot be told). */
  oldest_at: string | null;
  /** Money lines: the rupees involved, in paise. */
  amount?: number | null;
  /** The list already filtered to these items. */
  href: string;
  /** forecast build (0188, point 144): "falling short" names the item, the store and the shortfall (the five largest). */
  items?: { name: string; unit_label: string | null; store_code: string; short_by: number }[] | null;
}

export interface NeedsYouToday {
  at: string;
  store_id: string | null;
  lines: NeedLine[];
}

/** The groups, the most urgent first (the owner's order). */
export const NEED_GROUPS: { key: NeedGroup; title: string }[] = [
  { key: "money", title: "Money" },
  { key: "orders", title: "Orders and delivery" },
  { key: "stock", title: "Stock" },
  { key: "customers", title: "Customers" },
  { key: "stores", title: "Stores" },
  { key: "checks", title: "Checks" },
];

/** Each line in plain words: what it is (one and many) and the list it opens. */
export const NEED_WORDS: Record<NeedKey, { one: string; many: string; list: string }> = {
  refunds_failed: { one: "refund failed: the gateway could not pay it back", many: "refunds failed: the gateway could not pay them back", list: "Failed refunds" },
  dues_open: { one: "customer's dues not paid yet", many: "customers' dues not paid yet", list: "Dues" },
  b2b_prices_held: { one: "B2B price move held by the 30% check", many: "B2B price moves held by the 30% check", list: "B2B prices" },
  cash_unconfirmed: { one: "cash handover not confirmed in time", many: "cash handovers not confirmed in time", list: "Cash" },
  cash_over: { one: "rider or store holding cash above the limit", many: "riders or stores holding cash above the limit", list: "Cash" },
  approvals: { one: "refund or missing-item claim waiting for approval", many: "refund and missing-item claims waiting for approval", list: "Approvals" },
  failed_deliveries: { one: "failed delivery waiting for approval", many: "failed deliveries waiting for approval", list: "Approvals" },
  b2b_late: { one: "B2B order the shop has not confirmed, due within 30 minutes or late", many: "B2B orders the shop has not confirmed, due within 30 minutes or late", list: "Orders" },
  low_stock: { one: "item at or below its stock level", many: "items at or below their stock level", list: "Low-stock levels" },
  // forecast build (0188, point 144): booked mornings plus the forecast pass stock and what is on order before the supplier can deliver.
  falling_short: { one: "item falling short before the supplier can deliver", many: "items falling short before the supplier can deliver", list: "What to buy" },
  // reports build (0192, point 155): the last 30 days, the complaint line from Settings.
  complaints_above: { one: "product above the complaint line", many: "products above the complaint line", list: "Complaints" },
  purchase_orders: { one: "supplier order due and not received", many: "supplier orders due and not received", list: "Purchase orders" },
  transfers_on_the_way: { one: "transfer not received yet", many: "transfers not received yet", list: "Transfers" },
  transfer_gaps: { one: "transfer line received short, to settle", many: "transfer lines received short, to settle", list: "Transfer gaps" },
  packing_mismatch: { one: "item found out of stock while packing, to recount", many: "items found out of stock while packing, to recount", list: "Stock checks" },
  tickets_overdue: { one: "support ticket past its first-reply time", many: "support tickets past their first-reply time", list: "Support inbox" },
  // messages build (0186): the last 24 hours.
  messages_not_reached: { one: "message that didn't reach the customer's phone (no push, no SMS)", many: "messages that didn't reach customers' phones (no push, no SMS)", list: "Messages in Account" },
  paused_stores: { one: "store paused for new 10-minute orders", many: "stores paused for new 10-minute orders", list: "Store log" },
  pricing_to_review: { one: "Pricing and margins value still to review", many: "Pricing and margins values still to review", list: "Pricing and margins" },
  deletions_stuck: { one: "account deletion past its date", many: "account deletions past their date", list: "Account deletions" },
  purges_stuck: { one: "catalogue page stuck at Cloudflare", many: "catalogue pages stuck at Cloudflare", list: "Speed" },
  // aiwait build (0196, point 149): Console > AI > Waiting for you.
  ai_waiting: { one: "AI suggestion waiting for a person to decide", many: "AI suggestions waiting for a person to decide", list: "Waiting for you" },
};

/** "3 refunds failed: the gateway could not pay them back" (an unknown key keeps its key, never breaks the card). */
export const needText = (l: Pick<NeedLine, "key" | "count">): string => {
  const w = NEED_WORDS[l.key];
  if (!w) return `${l.count} ${String(l.key).replace(/_/g, " ")}`;
  return `${l.count.toLocaleString("en-IN")} ${l.count === 1 ? w.one : w.many}`;
};

/** forecast build (0188): "Toned Milk at HYD01, 12 short" for each item a "falling short" line names. */
export const shortItemsText = (l: Pick<NeedLine, "items">): string[] =>
  (l.items ?? []).map((i) => `${i.name}${i.unit_label ? ` ${i.unit_label}` : ""} at ${i.store_code}, ${i.short_by.toLocaleString("en-IN")} short`);

/** How long the oldest has waited: "40 min", "3 h", "2 days" ("just now" under a minute; null when unknown). */
export const waitedText = (oldestAt: string | null | undefined, now: number = Date.now()): string | null => {
  if (!oldestAt) return null;
  const t = new Date(oldestAt).getTime();
  if (Number.isNaN(t)) return null;
  const min = Math.floor(Math.max(0, now - t) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} days`;
};

/** The lines in their groups, the most urgent group first; a group only when it has something. */
export const groupNeeds = (lines: NeedLine[]): { key: NeedGroup; title: string; lines: NeedLine[]; count: number }[] =>
  NEED_GROUPS.map((g) => {
    const ls = lines.filter((l) => l.group === g.key && l.count > 0);
    return { ...g, lines: ls, count: ls.reduce((t, l) => t + l.count, 0) };
  }).filter((g) => g.lines.length > 0);

// ---------------------------------------------------------------------------------------------
// Built, waiting for you (point 209)
// ---------------------------------------------------------------------------------------------
export interface SetupWaiting {
  at: string;
  /** Ready features still Off, each with what it does and where it is turned on. */
  switches: { key: string; label: string; does: string; href: string }[];
  ai_off: { key: string; name: string }[];
  /** False: the database has no timed jobs at all (pg_cron off). */
  cron: boolean;
  jobs: { name: string; label: string; does: string; state: "missing" | "paused" | "failing"; since: string | null }[];
}

/** What the Edge Function setup-status answers: only Present or Missing for a key, never its value. */
export interface ServerSetup {
  /** waiting: Missing and needed (an optional key, or one another key stands in for, is never waiting). */
  keys: { name: string; label: string; does: string; present: boolean; waiting: boolean }[];
  functions: { name: string; does: string; deployed: boolean | null }[];
}

export const JOB_STATE_TEXT: Record<SetupWaiting["jobs"][number]["state"], string> = {
  missing: "not set up",
  paused: "paused",
  failing: "its last run failed",
};

/** How many things are waiting on the card (the AI features count as one line). */
export const setupCount = (s: SetupWaiting | null | undefined, server: ServerSetup | null | undefined): number =>
  (s ? s.switches.length + (s.ai_off.length ? 1 : 0) + (s.cron ? s.jobs.length : 1) : 0) +
  (server ? server.keys.filter((k) => k.waiting).length + server.functions.filter((f) => f.deployed === false).length : 0);
