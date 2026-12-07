/**
 * messages build (0186, review point 150): Account > Messages, every message we send a customer kept in the app and
 * on the website as a backup to push and SMS (notify_sends). The screens read from the server each time (the phone
 * keeps nothing); a tap notes the message opened (notify_opened, 0143) and opens what it is about: the order, the
 * product, the standing orders, or what a reminder names (notifierRoute).
 *
 * Customers: createMessagesApi. Console (admins): createMessagesAdminApi (Admin > Notifications > Messages in
 * Account: "didn't reach the phone"; Settings > Customers > Messages in Account: how many days they are kept).
 */
import type { Client } from "./client";
import { notifierRoute, type NotifierRoute } from "./notifier";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** What a message is about (notify_sends.kind). Later builds add their own words; an unknown one shows as a plain message. */
export type MessageKind = "order" | "standing" | "product" | "open" | "reminder" | "admin" | (string & Record<never, never>);

/** What a tap opens, as the database keeps it. */
export interface MessageOpens {
  kind?: string;
  order_id?: string;
  order_number?: string;
  product_id?: string;
  slug?: string;
  q?: string;
  ready?: string[];
  festival_id?: string;
  dish_id?: string;
  section?: string;
}

export interface AccountMessage {
  id: string;
  kind: MessageKind;
  title: string;
  body: string;
  /** When it was sent (ISO). */
  at: string;
  /** Opened (tapped) already: no unread dot. */
  read: boolean;
  opens: MessageOpens;
}

export interface MessagesPage {
  messages: AccountMessage[];
  /** Older messages remain (ask with the last one's `at`). */
  more: boolean;
  unread: number;
  /** How long messages are kept (Console > Settings). */
  keep_days: number;
}

/** How many to ask for at a time. */
export const MESSAGES_PAGE = 30;

export const createMessagesApi = (client: Client) => ({
  /** The caller's own messages, newest first; `before`: the last shown message's `at`, for older ones. */
  list: (before?: string | null) => call<MessagesPage>(client, "my_messages", { p_before: before ?? null, p_limit: MESSAGES_PAGE }),
  /** How many are not opened yet (the dot on Account). */
  unread: () => call<number>(client, "my_messages_unread"),
  /** A tap: noted once (the unread dot goes). */
  open: (id: string) => call<unknown>(client, "notify_opened", { p_send_id: id }),
});

/** The pages of the list, one after the other, as one list (each message once). */
export const joinMessagePages = (pages: MessagesPage[] | undefined): AccountMessage[] => {
  const seen = new Set<string>();
  const out: AccountMessage[] = [];
  for (const p of pages ?? []) for (const m of p.messages ?? []) if (!seen.has(m.id)) (seen.add(m.id), out.push(m));
  return out;
};

/** The next page's `before` (null when there is none). */
export const nextMessagesBefore = (page: MessagesPage | undefined): string | null =>
  page?.more && page.messages.length ? page.messages[page.messages.length - 1].at : null;

/**
 * The kind's label above the title, as a key: order, standing, product, open, news (reminders and admin messages),
 * statement (a business's monthly statement, statement build 0193), safety (a recall's safety notice, recall build
 * 0195), message.
 */
export type MessageKindLabel = "order" | "standing" | "product" | "open" | "news" | "statement" | "safety" | "message";
export const messageKindLabel = (kind: string): MessageKindLabel => {
  if (kind === "order" || kind === "standing" || kind === "product" || kind === "open" || kind === "statement") return kind;
  // recall build (0195, point 221): a recall's safety notice.
  if (kind === "recall") return "safety";
  // twoday build (0194): the 2-day window and the redelivery offer are order updates.
  if (kind === "delivery_window" || kind === "redelivery") return "order";
  if (kind === "reminder" || kind === "admin") return "news";
  return "message";
};

/**
 * Where a tap on a message opens, in the app or on the website; null: nothing to open (the message is all there is).
 * The order, the product, the standing orders, "We're now open" Home, or what a reminder names.
 */
export const messageRoute = (m: Pick<AccountMessage, "kind" | "opens">, target: "app" | "web"): NotifierRoute | null => {
  const o = m.opens ?? {};
  if (o.kind === "order" && o.order_id) {
    return target === "app" ? { pathname: "/order/[id]", params: { id: o.order_id } } : { pathname: `/account/orders/${o.order_id}`, params: {} };
  }
  if (o.kind === "product" && o.slug) return { pathname: `/product/${o.slug}`, params: {} };
  if (m.kind === "standing") return { pathname: "/account/standing", params: {} };
  if (m.kind === "open") return { pathname: "/", params: {} };
  // statement build (0193): "Your <month> statement is ready" opens Account > Statements (the same address in both).
  if (m.kind === "statement") return { pathname: "/account/statements", params: {} };
  if (m.kind === "reminder" || m.kind === "admin") {
    if (!o.kind || o.kind === "home") return { pathname: "/", params: {} };
    return notifierRoute({ open: o.kind, q: o.q, ready: o.ready?.join(","), festival_id: o.festival_id, dish_id: o.dish_id, slug: o.slug, section: o.section }, target);
  }
  return null;
};

/** India time as the list shows it: "10:42 am" today, "Yesterday", else "4 Dec". */
export const messageWhen = (at: string, now: Date = new Date()): string => {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const day = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  if (day(d) === day(now)) return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toLowerCase();
  if (day(d) === day(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata", ...(day(d).slice(0, 4) === day(now).slice(0, 4) ? {} : { year: "numeric" }) });
};

// ---------------------------------------------------------------------------------------------
// Console
// ---------------------------------------------------------------------------------------------

export interface MessagesNotReached {
  id: string;
  at: string;
  kind: string;
  title: string;
  /** The push: failed (no phone took it) or dropped (never reported back). */
  status: string;
  error: string | null;
  sms: "sent" | "failed" | "skipped" | null;
  customer_id: string;
  customer_name: string | null;
  store_name: string | null;
  order_id: string | null;
  order_number: string | null;
}

export interface MessagesKindFigures {
  kind: string;
  messages: number;
  pushed: number;
  sms: number;
  not_reached: number;
}

export interface MessagesAdminView {
  settings: { keep_days: number; updated_at: string; updated_by_name: string | null };
  /** Every message kept now (all dates). */
  kept: number;
  totals: { messages: number; pushed: number; sms: number; not_reached: number };
  by_kind: MessagesKindFigures[];
  /** The newest 100 that didn't reach the phone. */
  not_reached: MessagesNotReached[];
}

export const createMessagesAdminApi = (client: Client) => ({
  view: (from: string | null, to: string | null, storeId: string | null) =>
    call<MessagesAdminView>(client, "admin_account_messages", { p_from: from, p_to: to, p_store: storeId }),
  setKeepDays: (days: number) => call<{ keep_days: number; updated_at: string }>(client, "admin_set_account_messages_settings", { p_keep_days: days }),
});

/** The Console's words for a kind. */
export const MESSAGE_KIND_NAME: Record<string, string> = {
  order: "Order updates",
  standing: "Standing orders (business)",
  product: "Back in stock and \"It's in\"",
  open: "We're now open",
  reminder: "Reminders",
  admin: "Admin messages",
  // statement build (0193).
  statement: "Monthly statements (business)",
  // recall build (0195, point 221).
  recall: "Recall safety notices",
};
export const messageKindName = (kind: string): string => MESSAGE_KIND_NAME[kind] ?? kind.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Why a message didn't reach the phone, in plain words. */
export const notReachedWhy = (m: Pick<MessagesNotReached, "status" | "error" | "sms">): string => {
  const push = m.status === "dropped"
    ? "push never confirmed"
    : m.error === "no phone" ? "no app on a phone" : m.error === "DeviceNotRegistered" ? "the app was removed from the phone" : `push failed${m.error ? ` (${m.error})` : ""}`;
  const sms = m.sms === "failed" ? "SMS failed" : m.sms === "skipped" ? "SMS not set up yet" : "no SMS";
  return `${push}; ${sms}`;
};

export const describeMessagesError = (e: unknown): string => {
  const msg = String((e as { message?: string })?.message ?? e);
  if (/BAD_DAYS/.test(msg)) return "Choose between 30 and 365 days.";
  if (/FORBIDDEN/.test(msg)) return "Only admins can see this.";
  if (/admin_account_messages|PGRST202|does not exist|Could not find the function/i.test(msg)) return "This database does not have Messages yet (migration 0186).";
  return "Something went wrong. Try again.";
};
