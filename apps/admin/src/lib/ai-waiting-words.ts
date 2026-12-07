// aiwait build (0196, review point 149): the words of Console > AI > Waiting for you. Plain functions with no
// Console imports, so scripts/ai-waiting.test.mjs checks them. The database sends each suggestion's feature, page
// and what it is about (public.admin_ai_waiting, core.ai_waiting_about); the Console words it here.

/** What a waiting suggestion is about (each key only where it applies). */
export interface WaitingAbout {
  /** Price lines still to decide (Inventory > Prices). */
  prices?: number;
  /** The notifier's ideas still to decide. */
  ideas?: number;
  /** A shelf guide's store code. */
  store?: string;
  /** The search that found nothing. */
  search?: string;
  /** The login-code advice: raise the ceiling, or a warning. */
  advice?: string;
  /** The assistant's recommendation: its title and kind. */
  title?: string;
  kind?: string;
}

export interface WaitingItem {
  id: string;
  created_at: string;
  /** The Console page where a person accepts, edits or rejects it. */
  href: string;
  about: WaitingAbout;
  /** Who asked (the assistant's suggestions wait for that person). */
  asked_by: string | null;
  expires_at: string;
}

export interface WaitingGroup {
  feature: string;
  name: string;
  count: number;
  oldest_at: string;
  items: WaitingItem[];
}

export interface AiWaiting {
  expire_days: number;
  settings: { expire_days: number; updated_at: string; updated_by_name: string | null };
  total: number;
  oldest_at: string | null;
  groups: WaitingGroup[];
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

/** One line on what the suggestion is (never empty). */
export const aboutText = (a: WaitingAbout | null | undefined): string => {
  if (!a) return "A suggestion";
  if (a.prices) return plural(a.prices, "price to decide", "prices to decide");
  if (a.ideas) return plural(a.ideas, "idea for the reminders", "ideas for the reminders");
  if (a.store) return `This week's shelf guide for ${a.store}`;
  if (a.search) return `A customer word for "${a.search}"`;
  if (a.advice) return a.advice === "warning" ? "A warning about login codes" : "A higher ceiling for login codes";
  if (a.title) return a.title;
  return "A suggestion";
};

/** Where the Open button goes, in words. */
export const pageText = (href: string): string => {
  const path = href.split(/[?#]/)[0];
  const PAGES: Record<string, string> = {
    "/inventory": "Inventory › Prices",
    "/notifications": "Notifications › Add a topic",
    "/ops/shelves": "Shelf guide",
    "/rules": "Words, plan and freshness",
    "/reports/login-codes": "Login codes",
    "/assistant": "Assistant",
  };
  return PAGES[path] ?? path;
};

/** "in 3 days", "today", "overdue": when it will be marked Expired. */
export const expiresText = (expiresAt: string, now = Date.now()): string => {
  const t = Date.parse(expiresAt);
  if (!Number.isFinite(t)) return "";
  const days = Math.floor((t - now) / 86_400_000);
  if (t <= now) return "expires tonight";
  if (days < 1) return "expires within a day";
  return `expires in ${plural(days, "day", "days")}`;
};
