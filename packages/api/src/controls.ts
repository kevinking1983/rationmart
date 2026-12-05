/**
 * Console controls (0087): low-stock levels and the Console's alerts, payment options and payment
 * figures, an admin's wallet credit, the login-code ceiling with its hourly graph and AI card, and
 * the missing-item rule for agents. Fixed settings the team controls; the one AI card only suggests.
 */
import type { Client } from "./client";

type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** console build (r4): the support limits a Settings card changes (admin_update_support_rules). */
export type SupportRulesPatch = Partial<{
  approval_above: number;
  goodwill_limit: number;
  approve_full_order: boolean;
  repeat_claims: number;
  repeat_claims_days: number;
  first_response_minutes: number;
  resolution_hours: number;
}>;

/** console build (R26): the lists of customers' details the Console exports, each recorded (console_export_log). */
export type ExportKind = "orders" | "morning_bookings" | "morning_pick" | "waitlist" | "area_waitlist";

export interface StockLevelSettings {
  /** N: days of sales a level covers, on top of the supplier's lead time. */
  cover_days: number;
  /** The level of an item with no sales and no forecast (the old fixed 5). */
  default_level: number;
  alerts_on: boolean;
  updated_at: string;
}

export interface StockLevelItem {
  product_id: string;
  item_code: string | null;
  name: string;
  unit_label: string;
  /** A loose basin: free, level and leeway are in base units (base_unit). */
  loose: boolean;
  base_unit: string | null;
  free: number;
  level: number;
  override: number | null;
  effective: number;
  basis: "forecast" | "average" | "default";
  daily: number | null;
  lead_days: number;
  cover_days: number;
  leeway: number;
  computed_at: string;
  low: boolean;
}

export interface StockLevels {
  settings: StockLevelSettings;
  forecast_on: boolean;
  computed_at: string | null;
  items: StockLevelItem[];
}

export interface ConsoleAlert {
  id: string;
  /** extra_payment (build pay, 0160): money that came in and needs a look (details.what). */
  kind: "low_stock" | "login_codes" | "extra_payment";
  store_id: string | null;
  store_code: string | null;
  store_name: string | null;
  product_id: string | null;
  item_code: string | null;
  name: string | null;
  unit_label: string | null;
  free: number | null;
  level: number | null;
  /**
   * Login codes: why (half | unusual | ceiling), last_hour, ceiling, usual. Payments (extra_payment):
   * what (order_short | morning_twice | morning_amount | dues_extra | no_order | refund_failed | refund_twice), ref,
   * paid and refund in paise, due (order_short).
   */
  details: Record<string, unknown>;
  opened_at: string;
  updated_at: string;
  seen_at: string | null;
}

/** An alert that rings in the Console (0095). */
export interface RingingAlert {
  id: string;
  /** sos (riders build, 0163, R54): a rider's Emergency; id is the alert's own, rings until handled. */
  // money build (0161): refund_failed, a refund the gateway could not make (admins).
  kind: "cold_wait" | "road_map" | "no_rider" | "sos" | "refund_failed";
  store_id: string | null;
  store_code: string | null;
  store_name: string | null;
  /**
   * cold_wait: order_id, order_number, since, cold (chilled | frozen); road_map: why (off | down), slot_start;
   * no_rider (checkout build, 0156): order_id, order_number, channel, since, minutes;
   * sos (riders build, 0163): rider (name), order_id, order_number, since;
   * refund_failed (money build, 0161): refund_id, order_id, order_number, amount, error.
   */
  details: Record<string, unknown>;
  opened_at: string;
}

export interface PaymentSettings {
  online_on: boolean;
  upi_on: boolean;
  card_on: boolean;
  netbanking_on: boolean;
  cod_on: boolean;
  updated_at: string;
}

export interface PaymentFigures {
  from: string;
  to: string;
  online: { attempts: number; succeeded: number; failed: number; abandoned: number; pending: number; amount: number; success_rate: number | null };
  methods: { method: string; attempts: number; succeeded: number; failed: number; abandoned: number; amount: number; success_rate: number | null }[];
  mix: { method: string; orders: number; value: number; share: number | null }[];
  cod: { orders: number; delivered: number; collected: number };
  reasons: { reason: string; times: number }[];
  days: { day: string; attempts: number; succeeded: number; failed: number }[];
  recent_failures: { order_id: string; order_number: string; method: string; amount: number; at: string; reason: string }[];
}

export interface WalletCreditSettings {
  /** Paise: never more in one credit. */
  max_credit: number;
  /** Paise: above this the admin confirms a second time. */
  confirm_above: number;
}

export interface WalletLookup {
  id: string;
  full_name: string | null;
  phone: string | null;
  role: string;
  wallet_balance: number;
  settings: WalletCreditSettings;
  recent: { id: string; amount: number; kind: string; note: string | null; created_at: string; by: string | null }[];
}

export interface LoginCodeSettings {
  /** All customers together, in the last hour. */
  per_hour: number;
  /** Alert at this share of the ceiling (0.5). */
  alert_share: number;
  /** Or at this many times the usual rate for the hour (3). */
  alert_times_usual: number;
  updated_at: string;
}

export interface LoginCodeHour {
  hour: string;
  codes: number;
  refused: number;
  numbers: number;
  /** Filled once the hour is over. */
  verified: number | null;
  new_customers: number | null;
}

/** The AI card's suggestion (login_code_advice): a higher ceiling, or a warning. */
export interface LoginCodeAdvice {
  kind: "raise" | "warning";
  current: number;
  suggested?: number;
  reason: string;
  [k: string]: unknown;
}

export interface LoginCodes {
  settings: LoginCodeSettings;
  last_hour: number;
  usual_now: number | null;
  advice_open: boolean;
  suggestion: { id: string; output: LoginCodeAdvice; created_at: string } | null;
  hours: LoginCodeHour[];
}

/** Plain words for the Console's control errors. */
export const describeControlsError = (code: string): string | null => {
  const [head, arg] = code.split(":");
  const rupees = (p?: string) => `₹${(Number(p ?? 0) / 100).toLocaleString("en-IN")}`;
  switch (head) {
    case "NO_ONLINE_METHOD":
      return "Keep at least one online method (UPI, cards or netbanking) while online payment is on.";
    case "NO_PAYMENT_METHOD":
      return "Keep online payment or cash on delivery on: customers need a way to pay.";
    case "CREDIT_TOO_BIG":
      return `One credit can be at most ${rupees(arg)} (Settings > Wallet credit).`;
    case "CONFIRM_NEEDED":
      return `Credits above ${rupees(arg)} need a second yes.`;
    case "NOT_A_CUSTOMER":
      return "Wallet credit is only for customers.";
    case "WALLET_OFF":
      return "The wallet is switched off (Settings > Wallet): no credit can be given. Give goodwill as a coupon from the customer's help request.";
    default:
      return null;
  }
};

export const createControlsApi = (client: Client) => ({
  stockLevels: {
    /** Admins: the levels at a location (lowOnly: at or below their level); without one, only the settings. */
    list: (storeId: string | null, opts: { query?: string; lowOnly?: boolean } = {}): Promise<StockLevels> =>
      call(client, "admin_stock_levels", { p_store_id: storeId, p_query: opts.query || null, p_low_only: !!opts.lowOnly }),
    /** Admins: an item's own level; null goes back to the worked-out one. */
    setOwn: (storeId: string, productId: string, level: number | null): Promise<void> =>
      call(client, "admin_set_stock_level", { p_store_id: storeId, p_product_id: productId, p_level: level }),
    settings: (patch: Partial<Pick<StockLevelSettings, "cover_days" | "default_level" | "alerts_on">>): Promise<StockLevelSettings> =>
      call(client, "admin_update_stock_level_settings", { p_patch: patch }),
    /** Admins: work the levels out now (one location, or all). */
    refresh: (storeId?: string | null): Promise<number> => call(client, "admin_refresh_stock_levels", { p_store_id: storeId ?? null }),
  },

  alerts: {
    /**
     * Open cold-wait and road-map alerts nobody has marked seen (0095), for the Console's sound and
     * pop-up: admins both kinds, store staff their locations' cold waits.
     */
    toRing: (): Promise<RingingAlert[]> => call(client, "console_alerts_to_ring"),
    /** Open alerts: admins every one; store staff their locations' low stock. */
    open: (storeId?: string | null): Promise<ConsoleAlert[]> => call(client, "console_alerts_open", { p_store_id: storeId ?? null }),
    seen: (id: string): Promise<void> => call(client, "console_alert_seen", { p_id: id }),
  },

  payments: {
    settings: (): Promise<PaymentSettings> => call(client, "admin_payment_settings"),
    update: (patch: Partial<Omit<PaymentSettings, "updated_at">>): Promise<PaymentSettings> => call(client, "admin_update_payment_settings", { p_patch: patch }),
    /** Reports > Payments; dates as YYYY-MM-DD (India), both included. */
    figures: (from: string, to: string, storeId?: string | null): Promise<PaymentFigures> =>
      call(client, "admin_payment_figures", { p_from: from, p_to: to, p_store_id: storeId ?? null }),
  },

  wallet: {
    lookup: (phone: string): Promise<WalletLookup | null> => call(client, "admin_wallet_lookup", { p_phone: phone }),
    /** Paise; confirmed: the admin said yes a second time (above confirm_above). Returns the new balance. */
    credit: (userId: string, amount: number, reason: string, confirmed = false): Promise<number> =>
      call(client, "admin_credit_wallet", { p_user_id: userId, p_amount: amount, p_reason: reason, p_confirmed: confirmed }),
    settings: (maxCredit: number, confirmAbove: number): Promise<WalletCreditSettings> =>
      call(client, "admin_update_wallet_credit_settings", { p_max_credit: maxCredit, p_confirm_above: confirmAbove }),
  },

  loginCodes: {
    /** Reports > Login codes: the hours, settings, and the AI card's suggestion when it is open. */
    get: (days = 7): Promise<LoginCodes> => call(client, "admin_login_codes", { p_days: days }),
    /** The admin's own path for the ceiling (accepting the AI card's suggestion comes through here too). */
    update: (patch: Partial<Pick<LoginCodeSettings, "per_hour" | "alert_share" | "alert_times_usual">>): Promise<LoginCodeSettings> =>
      call(client, "admin_update_login_code_settings", { p_patch: patch }),
  },

  /** console build (r4, 0165): the support limits (paise; times in minutes and hours). Returns the settings as saved. */
  supportRules: (patch: SupportRulesPatch): Promise<Record<string, unknown>> => call(client, "admin_update_support_rules", { p_patch: patch }),
  /** console build (R26, 0165): an export of customers' details, recorded before the file is made (names of the filters only). */
  recordExport: (what: ExportKind, rows: number, filters?: Record<string, unknown>): Promise<void> =>
    call(client, "console_record_export", { p_what: what, p_rows: rows, p_filters: filters ?? null }),
  /** Missing-item claims (this many in these days) after which an admin decides. */
  missingItemRules: (claims: number, days: number): Promise<void> => call(client, "admin_update_missing_item_rules", { p_claims: claims, p_days: days }),
});
