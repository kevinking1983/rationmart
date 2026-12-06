import type { Client } from "./client";

/**
 * Demand forecasts, delivery-time estimates, unusual-pattern alerts and price sensitivity (migration
 * 0059). Each is an AI feature in the register (forecasting and analytics models count as AI): they
 * serve information and feed suggestions; a person decides. A feature that is not open answers
 * { off: true }. Money in paise.
 */
export type AnalyticsOff = { off: true; feature: string };
export const isOff = (v: unknown): v is AnalyticsOff => !!v && typeof v === "object" && (v as { off?: unknown }).off === true;

export interface ForecastItem {
  product_id: string;
  item_code: string | null;
  name: string;
  unit_label: string;
  next_7: number;
  next_14: number;
  per_day: number;
  /** Over the last 14 days, forecast from the 56 days before them: mean absolute % error (days with sales), weighted % error and bias (+ over, - under), as fractions. */
  mape: number | null;
  wape: number | null;
  bias: number | null;
  accuracy_days: number;
  observed_days: number;
  /** Days out of stock half the day or more: not counted as days of demand. */
  censored_days: number;
  /** Days partly out of stock: scaled to the hours in stock. */
  adjusted_days: number;
  wanted_while_out: number;
  units_history: number;
  /** forecast build (0188, point 147): what lifts its next 14 days ("month start", a festival's name). */
  boosts?: string[];
}

/** forecast build (0188, point 147): the boosted days of a forecast's next 14 days and where each factor came from. */
export type ForecastFactorBasis = "item" | "store" | "settings";
export interface ForecastCalendar {
  month?: { days_1_to: number; factor: number; basis: ForecastFactorBasis; days: string[] };
  /** day: the festival; on: a boosted day before it. */
  festivals?: { festival: string; day: string; on: string; factor: number; basis: ForecastFactorBasis }[];
}

/** Console > Settings: the forecast's calendar (forecast_settings, 0188). */
export interface ForecastSettings {
  month_start_days: number;
  month_start_pct: number;
  festival_days: number;
  festival_pct: number;
  learn_month_days: number;
  learn_festival_days: number;
  updated_at: string;
  updated_by_name?: string | null;
}

export interface ForecastHistoryDay {
  day: string;
  units: number;
  /** What the forecast counts: null when the day does not count (out of stock). */
  adjusted: number | null;
  censored: boolean;
  out_fraction: number;
  wanted_while_out: number;
  /** The forecast made for that day (one day ahead), when one was stored. */
  forecast: number | null;
}

export interface ForecastReport {
  store_id: string;
  as_of: string;
  made_at: string | null;
  method: string;
  /** Worked out now (with order lists) rather than read from the nightly forecasts. */
  live: boolean;
  /** forecast build (0188): the calendar's settings the forecast was made with. */
  settings?: Omit<ForecastSettings, "updated_by_name"> | null;
  items: ForecastItem[];
  item: (Pick<ForecastItem, "product_id" | "item_code" | "name" | "unit_label" | "mape" | "wape" | "bias" | "accuracy_days"> & {
    method: string;
    level: number | null;
    /** Monday .. Sunday. */
    dow_index: number[] | null;
    error_sd: number | null;
    month_factor?: number | null;
    month_basis?: ForecastFactorBasis | null;
    calendar?: ForecastCalendar | null;
    history: ForecastHistoryDay[];
    forecast: { day: string; units: number }[];
  }) | null;
}

export interface DeliveryEstimateHour {
  hour: number;
  minutes: number;
  p80: number;
  orders: number;
  basis: "hour" | "blend" | "location" | "promise";
}

export interface DeliveryEstimates {
  hour: number;
  made_at: string | null;
  stores: {
    store_id: string;
    code: string;
    name: string;
    promised_minutes: number;
    minutes_now: number;
    p80_now: number;
    basis_now: DeliveryEstimateHour["basis"];
    orders_now: number;
    orders: number | null;
    minutes: number | null;
    mae_minutes: number | null;
    within_5_pct: number | null;
    checked_orders: number | null;
    hours: DeliveryEstimateHour[];
  }[];
}

/** A customer's served estimate for their active 10-minute order (order_delivery_estimate). */
export interface OrderDeliveryEstimate {
  minutes: number;
  minutes_p80: number;
  expected_at: string;
  latest_at: string;
  basis: DeliveryEstimateHour["basis"];
  made_at: string;
  estimate: true;
}

export type AlertKind = "refund_abuse" | "stock_lost" | "failed_rider" | "failed_area" | "demand_spike";
export interface AnalyticsAlert {
  key: string;
  kind: AlertKind;
  severity: "medium" | "high";
  title: string;
  detail: string;
  subject: Record<string, string | null>;
  figures: Record<string, number | string | null>;
  href: string;
  review?: { by: string | null; at: string; note: string | null };
}

export interface AlertSettings {
  refund_window_days: number;
  refund_min_claims: number;
  refund_ratio: number;
  refund_min_rate: number;
  recent_days: number;
  baseline_days: number;
  stock_lost_ratio: number;
  stock_lost_min_value: number;
  failed_ratio: number;
  failed_min: number;
  demand_ratio: number;
  demand_min_units: number;
  updated_at: string;
}

export interface AnalyticsAlerts {
  as_of: string;
  settings: AlertSettings;
  alerts: AnalyticsAlert[];
}

export interface PriceChange {
  product_id: string;
  item_code: string | null;
  name: string;
  unit_label: string;
  changed_on: string;
  price_before: number;
  price_after: number;
  price_change_pct: number;
  units_before: number;
  units_after: number;
  units_change_pct: number | null;
  days_before: number;
  days_after: number;
  elasticity: number | null;
  confidence: "low" | "medium";
}

const ok = async <T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

export const createAnalyticsApi = (client: Client) => ({
  /** Reports > Forecast: every item at a RATION location, and one item's history and next 14 days. */
  forecast: (storeId: string, productId?: string | null): Promise<ForecastReport | AnalyticsOff> =>
    ok(client.rpc("admin_demand_forecast", { p_store_id: storeId, p_product_id: productId ?? undefined })),
  /** Works out the forecasts and delivery estimates now (features that are not off). */
  refresh: (): Promise<{ forecasts: number | null; delivery_estimates: number | null; at: string }> => ok(client.rpc("admin_refresh_analytics")),
  /** The control room's delivery-time estimates per dark store. */
  deliveryEstimates: (): Promise<DeliveryEstimates | AnalyticsOff> => ok(client.rpc("admin_delivery_estimates")),
  /** Reports > Alerts (admins): information only. */
  alerts: (asOf?: string | null): Promise<AnalyticsAlerts | AnalyticsOff> => ok(client.rpc("admin_analytics_alerts", { p_as_of: asOf ?? undefined })),
  /** Marks an alert as seen, with a note. It changes nothing else. */
  reviewAlert: (key: string, note?: string | null): Promise<void> => ok(client.rpc("admin_review_alert", { p_key: key, p_note: note ?? undefined })),
  updateAlertSettings: (patch: Partial<Omit<AlertSettings, "updated_at">>): Promise<void> =>
    ok(client.rpc("admin_update_alert_settings", { p_patch: patch as unknown as Record<string, number> })),
  priceSensitivity: (storeId: string, productId?: string | null): Promise<{ store_id: string; changes: PriceChange[] } | AnalyticsOff> =>
    ok(client.rpc("admin_price_sensitivity", { p_store_id: storeId, p_product_id: productId ?? undefined })),
});

/** The customer's estimate for their order (null when the feature is not On, or none applies). */
export const orderDeliveryEstimate = async (client: Client, orderId: string): Promise<OrderDeliveryEstimate | null> =>
  ((await ok<OrderDeliveryEstimate | null>(client.rpc("order_delivery_estimate", { p_order_id: orderId }))) ?? null);
