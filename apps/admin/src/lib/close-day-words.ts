// closeday build (0187; review point 146): the words of "Close the day". Plain functions with no Console imports,
// so scripts/close-day-words.test.mjs checks them. A store's open lines are Needs you today's (0178, worded in
// needs-words.ts) and two of closing's own: rider cash still at the store and orders not delivered yet.

import { NEED_WORDS, needText, type NeedLine } from "./needs-words";

/** The two lines only closing the day adds (core.close_day_lines). */
export type CloseOnlyKey = "cash_at_store" | "orders_open";

export interface CloseLine extends Omit<NeedLine, "key"> {
  key: NeedLine["key"] | CloseOnlyKey;
}

export interface DayClose {
  id: string;
  /** The store's day (India), YYYY-MM-DD. */
  day: string;
  closed_at: string;
  closed_by_name: string;
  closed_as: "admin" | "staff";
  open_count: number;
  open_lines: CloseLine[];
  note: string | null;
}

/** One store's Close the day (close_day_status). */
export interface CloseDayStatus {
  at: string;
  store_id: string;
  store: string;
  code: string;
  day: string;
  alert_at: string;
  started_on: string;
  closed: DayClose | null;
  yesterday: DayClose | null;
  /** The open lines now (empty once the day is closed). */
  lines: CloseLine[];
  /** The closed days of the last two weeks, newest first. */
  log: DayClose[];
}

/** The morning page: each store on a day (admin_close_day_board). */
export interface CloseDayBoard {
  day: string;
  before_start: boolean;
  alert_at: string;
  stores: { store_id: string; name: string; code: string; kind: "dark_store" | "godown"; close: DayClose | null }[];
}

export const CLOSE_WORDS: Record<CloseOnlyKey, { one: string; many: string; list: string }> = {
  cash_at_store: { one: "rider cash still at the store, not handed to the admin", many: "rider cash still at the store, not handed to the admin", list: "Cash" },
  orders_open: { one: "order not delivered yet", many: "orders not delivered yet", list: "Orders" },
};

/** "2 orders not delivered yet"; the cash line has no count (its amount follows it). */
export const closeLineText = (l: Pick<CloseLine, "key" | "count">): string => {
  if (l.key === "cash_at_store") return "Rider cash still at the store, not handed to the admin";
  const w = CLOSE_WORDS[l.key as CloseOnlyKey];
  if (w) return `${l.count.toLocaleString("en-IN")} ${l.count === 1 ? w.one : w.many}`;
  return needText(l as Pick<NeedLine, "key" | "count">);
};

/** The list a line opens ("Cash", "Orders", "Approvals"). */
export const closeLineList = (key: CloseLine["key"]): string => CLOSE_WORDS[key as CloseOnlyKey]?.list ?? NEED_WORDS[key as NeedLine["key"]]?.list ?? "";

/** "Closed with 2 open", "Closed, nothing open", "Not closed". */
export const closeStatusText = (c: Pick<DayClose, "open_count"> | null | undefined): string =>
  !c ? "Not closed" : c.open_count > 0 ? `Closed with ${c.open_count.toLocaleString("en-IN")} open` : "Closed, nothing open";

/**
 * The lists store staff can open (their menu: orders, ops and cash). The other lines' Open links go to admins' pages
 * and stay as they are for admins until To-discuss #312 is answered; staff see those lines without a link.
 */
export const staffCanOpen = (href: string): boolean => /^\/(orders|ops)(\/|\?|#|$)/.test(href);

/** The database's answers, in words (null: not one of closing's own). */
export const closeDayErrorText = (message: string): string | null => {
  const map: Record<string, string> = {
    NOTE_REQUIRED: "Some lines are still open: add a short note to close the day anyway.",
    BAD_NOTE: "The note needs 3 to 300 characters.",
    ALREADY_CLOSED: "This store's day is already closed.",
    BAD_TIME: "Choose a time from 12:00 to 23:59.",
  };
  const code = Object.keys(map).find((k) => message.includes(k));
  return code ? map[code] : null;
};

/** HH:MM to "11 pm" / "10:30 pm" (India time, as Settings says it). */
export const clockText = (hhmm: string): string => {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm);
  if (!m) return hhmm;
  const h = Number(m[1]);
  const mins = m[2];
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${mins === "00" ? "" : `:${mins}`} ${h < 12 ? "am" : "pm"}`;
};
