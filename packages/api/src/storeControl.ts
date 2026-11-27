import type { Client } from "./client";

/** For database functions newer than the generated types. */
type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const rpc = (client: Client) => (client as unknown as { rpc: UntypedRpc }).rpc.bind(client);

/**
 * A location's state (0066): open (it follows its hours), closed by its opening hours (it opens
 * again by itself), or closed now by a RATION admin or by the shop itself (until it is opened).
 */
export type StoreState = "open" | "closed_hours" | "closed_admin" | "closed_shop";

export const STORE_STATE_LABEL: Record<StoreState, string> = {
  open: "Open",
  closed_hours: "Closed by hours",
  closed_admin: "Closed by RationMart",
  closed_shop: "Closed by the shop",
};

/** Why an admin closed a location (optional). "other" needs a note. */
export const CLOSE_REASONS = {
  rain: "Rain or flood",
  no_riders: "No riders",
  power_cut: "Power cut",
  stock_count: "Stock count",
  staff_shortage: "Staff shortage",
  other: "Other",
} as const;
export type CloseReason = keyof typeof CLOSE_REASONS;

/** "07:00" → "7 am", "19:30" → "7:30 pm", "00:00" → "12 am". */
export const timeLabel = (t: string): string => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  if (!m) return t;
  const h = Number(m[1]);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m[2] === "00" ? "" : `:${m[2]}`} ${h < 12 ? "am" : "pm"}`;
};

/** Opening hours as people read them: "6 am to 11:59 pm", or "Open all day". */
export const hoursLabel = (opensAt: string, closesAt: string): string =>
  opensAt.slice(0, 5) === closesAt.slice(0, 5) ? "Open all day" : `${timeLabel(opensAt)} to ${timeLabel(closesAt)}`;

/** A location's state from its row (the same rule as public.store_state, India time). */
export const storeStateOf = (
  s: { is_open: boolean; closed_by?: string | null; opens_at: string; closes_at: string },
  at: Date = new Date(),
): StoreState => {
  if (!s.is_open) return s.closed_by === "shop" ? "closed_shop" : "closed_admin";
  const opens = s.opens_at.slice(0, 5), closes = s.closes_at.slice(0, 5);
  if (opens === closes) return "open";
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
  const within = opens < closes ? now >= opens && now < closes : now >= opens || now < closes;
  return within ? "open" : "closed_hours";
};

export interface StoreLogRow {
  id: number;
  at: string;
  store_id: string;
  store_name: string;
  store_code: string;
  from_state: StoreState;
  to_state: StoreState;
  /** admin, shop (its owner or staff), hours (its opening hours), system (the database itself). */
  actor: "admin" | "shop" | "staff" | "hours" | "system";
  changed_by: string | null;
  actor_name: string | null;
  reason: CloseReason | null;
  note: string | null;
}

/** Who made a change, for the log. */
export const logActorLabel = (r: Pick<StoreLogRow, "actor" | "actor_name">): string =>
  r.actor === "hours" ? "Hours" : r.actor === "system" ? "System" : r.actor === "shop" ? `${r.actor_name ?? "Shop"} (shop)` : (r.actor_name ?? "Admin");

// ---------------------------------------------------------------------------------------------
// The busy rule (0081): a fixed rule the team sets (Delivery rules), not AI.
// ---------------------------------------------------------------------------------------------
/** A dark store's state under the busy rule. */
export type BusyLogState = "normal" | "stretched" | "paused_busy" | "paused_no_riders";

export const BUSY_STATE_LABEL: Record<BusyLogState, string> = {
  normal: "Normal",
  stretched: "Longer promise",
  paused_busy: "Paused: riders busy",
  paused_no_riders: "Paused: no rider online",
};

export type BusyReason = "rule_off" | "not_ten_min" | "no_riders" | "over_pause" | "over_stretch" | "clear";

/** Why a store changed state (with the counts and the limit from the log row). */
export const busyReasonLabel = (r: { reason: BusyReason; open_orders: number | null; riders: number | null; per_rider_limit: number | null }): string => {
  const counts = r.open_orders !== null && r.riders !== null ? `${r.open_orders} open order${r.open_orders === 1 ? "" : "s"}, ${r.riders} rider${r.riders === 1 ? "" : "s"} online` : "";
  switch (r.reason) {
    case "rule_off": return "The rule was switched off";
    case "no_riders": return `No rider online${r.open_orders !== null ? ` (${r.open_orders} open order${r.open_orders === 1 ? "" : "s"})` : ""}`;
    case "over_pause":
    case "over_stretch": return `${counts}: over ${Number(r.per_rider_limit)} per rider`;
    case "clear": return counts ? `${counts}: within the limits` : "Within the limits";
    default: return "";
  }
};

export interface BusyRules {
  is_on: boolean;
  /** Over this many open 10-minute orders per online rider: the stretched promise. */
  stretch_per_rider: number;
  /** Over this many: new 10-minute orders pause. */
  pause_per_rider: number;
  stretch_from_min: number;
  stretch_to_min: number;
  /** "Try again in about N minutes", riders busy and no rider online. */
  busy_retry_min: number;
  no_riders_retry_min: number;
  updated_at: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
}

export interface BusyNowRow {
  store_id: string;
  store_name: string;
  store_code: string;
  state: BusyLogState;
  reason: BusyReason;
  open_orders: number | null;
  riders: number | null;
  promise_from: number;
  promise_to: number;
  /** When the store last changed state (null: never). */
  since: string | null;
}

export interface BusyLogRow {
  id: number;
  at: string;
  store_id: string;
  store_name: string;
  store_code: string;
  from_state: BusyLogState;
  to_state: BusyLogState;
  reason: BusyReason;
  open_orders: number | null;
  riders: number | null;
  per_rider_limit: number | null;
}

/** The rule's own errors. */
export const describeBusyError = (message: string): string | null =>
  message.startsWith("BAD_RULES") ? "Those numbers do not fit: the longer promise must start before it ends, the pause limit must be above the stretch limit, and every number must be within its range."
    : message.startsWith("FORBIDDEN") ? "Only admins change the busy rule."
      : null;

export interface TwoStepPerson {
  user_id: string;
  full_name: string | null;
  phone: string | null;
  is_owner: boolean;
  has_authenticator: boolean;
  since: string | null;
}

/** Admins: close and open locations now, the store open/close log, and lost authenticators. */
export const createStoreControlApi = (client: Client) => ({
  /**
   * Each location's open state and, for a shop closed by its own pause or holiday, when it takes
   * orders again (store_open_states, 0095): what customers are told ("Paused · back at 3:30 pm").
   */
  openStates: async (storeIds: string[]): Promise<{ id: string; state: "open" | "closed_now" | "closed_hours"; reopens_at: string | null }[]> => {
    if (!storeIds.length) return [];
    const { data, error } = await rpc(client)("store_open_states", { p_ids: storeIds });
    if (error) throw error;
    return (data ?? []) as { id: string; state: "open" | "closed_now" | "closed_hours"; reopens_at: string | null }[];
  },
  /** Close now (stays closed, whatever the hours, until an admin opens it). Returns the new state. */
  close: async (storeId: string, reason: CloseReason | null, note?: string): Promise<StoreState> => {
    const { data, error } = await rpc(client)("admin_close_store", { p_store_id: storeId, p_reason: reason, p_note: note?.trim() || null });
    if (error) throw error;
    return data as StoreState;
  },
  /** Open now: the location follows its hours again. */
  open: async (storeId: string): Promise<StoreState> => {
    const { data, error } = await rpc(client)("admin_open_store", { p_store_id: storeId });
    if (error) throw error;
    return data as StoreState;
  },
  /** Every change, newest first; dates are YYYY-MM-DD (India time, both included). */
  log: async (filters: { storeId?: string | null; from?: string | null; to?: string | null }): Promise<StoreLogRow[]> => {
    const { data, error } = await rpc(client)("admin_store_log", { p_store_id: filters.storeId || null, p_from: filters.from || null, p_to: filters.to || null });
    if (error) throw error;
    return (data ?? []) as StoreLogRow[];
  },
  /** The busy rule (admins, store staff and support read it; admins change it). */
  busyRules: async (): Promise<BusyRules> => {
    const { data, error } = await rpc(client)("admin_busy_rules");
    if (error) throw error;
    return data as BusyRules;
  },
  setBusyRules: async (patch: Partial<Omit<BusyRules, "updated_at" | "updated_by" | "updated_by_name">>): Promise<BusyRules> => {
    const { data, error } = await rpc(client)("admin_set_busy_rules", { p_rules: patch });
    if (error) throw error;
    return data as BusyRules;
  },
  /** Each dark store now (admins). */
  busyNow: async (): Promise<BusyNowRow[]> => {
    const { data, error } = await rpc(client)("admin_store_busy_now");
    if (error) throw error;
    return (data ?? []) as BusyNowRow[];
  },
  /** The busy log, newest first; dates are YYYY-MM-DD (India time, both included). */
  busyLog: async (filters: { storeId?: string | null; from?: string | null; to?: string | null }): Promise<BusyLogRow[]> => {
    const { data, error } = await rpc(client)("admin_store_busy_log", { p_store_id: filters.storeId || null, p_from: filters.from || null, p_to: filters.to || null });
    if (error) throw error;
    return (data ?? []) as BusyLogRow[];
  },
  /** The admins (and the owner), with whether each has set up an authenticator. */
  twoStepPeople: async (): Promise<TwoStepPerson[]> => {
    const { data, error } = await rpc(client)("admin_two_step_people");
    if (error) throw error;
    return (data ?? []) as TwoStepPerson[];
  },
  /** Removes a person's lost authenticator; they set up a new one at their next login. */
  removeTwoStep: async (userId: string): Promise<number> => {
    const { data, error } = await rpc(client)("admin_remove_two_step", { p_user_id: userId });
    if (error) throw error;
    return data as number;
  },
  /**
   * The name the authenticator entry gets (0092): the account's email, or for an admin or the
   * accountant who logs in by phone only, a hidden name used for nothing else. Called before setting up.
   */
  twoStepName: async (): Promise<string> => {
    const { data, error } = await rpc(client)("two_step_name");
    if (error) throw error;
    return data as string;
  },
});
