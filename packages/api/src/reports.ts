import type { Client } from "./client";

/** The dashboard's tiles (staff_dashboard): every location the person works at, or one. Money in paise. */
export interface DashboardStats {
  active_orders: number;
  orders_today: number;
  revenue_today: number;
  delivered_today: number;
  /** Null when the numbers are limited to a list of orders (they are about no order). */
  low_stock: number | null;
  /** Admins only (null for staff, and when the numbers are limited to a list of orders). */
  customers: number | null;
  /** Failed deliveries approved today, and their orders' value (served, no income). */
  failed_today?: number;
  failed_value_today?: number;
}

export interface MarginStoreRow {
  store_id: string;
  name: string;
  code: string;
  kind: string;
  orders: number;
  /** Paise unless noted. */
  item_sales: number;
  cogs: number;
  gross_margin: number;
  margin_pct: number | null;
  /** Share of item sales that had a cost recorded. */
  cost_coverage_pct: number | null;
  fees: number;
  tips: number;
  discounts: number;
  refunds: number;
  write_offs: number;
  /** Failed deliveries in the period and their orders' value: served, no income. */
  failed_orders?: number;
  served_no_income?: number;
  avg_order: number | null;
  /** pricing build (0141): the location's true profit, and how many of its orders had an item cost missing. */
  true_profit?: number;
  profit_cost_unknown?: number;
  /** recall build (0195, point 216): refunds made at the instant speed in the period, and their gateway fees (a cost). */
  instant_refunds?: number;
  instant_refund_fees?: number;
}

/** pricing build (0141): one delivered order's true profit (Reports > Margin, lowest first). Paise. */
export interface OrderProfitRow {
  order_id: string;
  order_number: string;
  store_id: string;
  store_code: string;
  channel: string;
  delivered_at: string;
  items: number;
  fees: number;
  bag_charge: number;
  discount: number;
  item_cost: number;
  cost_known: boolean;
  /** money build (0161): GST to pay on this order (on the sale, less the GST in the item costs). */
  gst: number;
  delivery_cost: number;
  shared_trip: boolean;
  bag_cost: number;
  profit: number;
}

export interface ItemMarginRow {
  product_id: string;
  name: string;
  item_code: string | null;
  units: number;
  sales: number;
  margin: number;
  margin_pct: number | null;
}

export interface MarginReport {
  from: string;
  to: string;
  stores: MarginStoreRow[];
  top_items: ItemMarginRow[];
  bottom_items: ItemMarginRow[];
  /** pricing build (0141): every delivered order's true profit, lowest first (at most 2000; orders_count is how many). */
  orders?: OrderProfitRow[];
  orders_count?: number;
}

export interface StockHealth {
  availability: { store_id: string; name: string; listed: number; in_stock: number; pct: number | null }[];
  hours_out: { store: string; product_id: string; name: string; item_code: string | null; hours: number; out_now: boolean }[];
  waste_by_reason: { reason: string; units: number; value: number }[];
  waste_items: { name: string; item_code: string | null; units: number; value: number }[];
}

export interface ControlRoomItem {
  kind: string;
  title: string;
  count: number;
  examples: { label: string; href: string }[];
  /** The India day a list is about (YYYY-MM-DD): "Customers looked for it" today, and yesterday until noon (0101). */
  day?: string;
}

/** What needs a person now (admin_control_room). */
export interface ControlRoom {
  at: string;
  items: ControlRoomItem[];
}

export interface MetricDefinition {
  key: string;
  name: string;
  definition: string;
}

const ok = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

/** One stock register, every line (0137: a list answer would stop at the API's 1,000 rows). */
const registerRows = async (client: Client, view: "inward" | "outward" | "net", a: RegisterArgs): Promise<unknown[]> => {
  const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc("stock_register_rows", {
    p_view: view, p_from: a.from, p_to: a.to, p_store_id: a.storeId ?? null, p_product_id: a.productId ?? null,
  });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export type FailedReason = "customer_not_responding" | "refused" | "problem_on_the_way";
export type FailedGoods = "back_in_stock" | "lost";

export const FAILED_REASON_LABEL: Record<FailedReason, string> = {
  customer_not_responding: "Customer not responding",
  refused: "Refused at the door",
  problem_on_the_way: "Problem on the way",
};
export const FAILED_GOODS_LABEL: Record<FailedGoods, string> = { back_in_stock: "Back in stock", lost: "Lost" };

/** Failed deliveries in a period (admin_failed_deliveries). Money in paise. */
export interface FailedDeliveriesReport {
  from: string;
  to: string;
  totals: {
    orders: number;
    /** Served, no income. */
    order_value: number;
    refunds: number;
    refunds_online: number;
    refunds_wallet: number;
    back_in_stock: number;
    lost: number;
    lost_units: number;
    /** Lost goods at their last cost. */
    lost_value: number;
  };
  reasons: { reason: FailedReason; label: string; orders: number; order_value: number }[];
  stores: { store_id: string; name: string; code: string; orders: number; order_value: number; refunds: number; lost: number; lost_value: number }[];
  riders: { rider_id: string | null; name: string | null; orders: number; order_value: number; lost: number }[];
  orders: {
    order_id: string;
    order_number: string;
    failed_at: string;
    store: string;
    rider: string | null;
    reason: FailedReason;
    goods: FailedGoods;
    order_total: number;
    refund: number;
    lost_units: number;
    ticket_id: string | null;
    ticket_number: string | null;
    note: string | null;
  }[];
}

/** One line of the inward or outward stock register (stock_inward_register / stock_outward_register). */
export interface StockRegisterLine {
  movement_id: string;
  created_at: string;
  store_id: string;
  store_code: string;
  store_name: string;
  product_id: string;
  item_code: string | null;
  product_name: string;
  unit_label: string;
  kind: string;
  /** Signed: in above 0, out below. */
  quantity: number;
  recorded_quantity: number;
  stock_after: number;
  unit_cost: number | null;
  influx_id: string | null;
  reference: string | null;
  note: string | null;
  order_id: string | null;
  order_number: string | null;
  ticket_id: string | null;
  ticket_number: string | null;
  supplier: string | null;
  po_number: string | null;
  bill: string | null;
  /** Out: the deliveries (Influx IDs) the units were taken from. */
  taken_from: string[] | null;
  batch_codes: string[] | null;
  recorded_by: string | null;
  raised_by: string | null;
  entered_by: string | null;
  approved_by: string | null;
}

/** Opening + in - out = closing per item and location; matches is false where it differs from the stock held. */
export interface StockNetLine {
  store_id: string;
  store_code: string;
  store_name: string;
  product_id: string;
  item_code: string | null;
  product_name: string;
  unit_label: string;
  opening: number;
  inward: number;
  outward: number;
  closing: number;
  held: number;
  matches: boolean;
}

/** Reports > Usage: the channel filter (a visit that touched the B2B section is B2B). */
export type UsageChannel = "app" | "web" | "b2b";
export const USAGE_CHANNEL_LABEL: Record<UsageChannel, string> = { app: "App", web: "Website", b2b: "B2B" };
export type UsageStep = "opened" | "viewed" | "cart" | "checkout" | "ordered";
export interface UsageArgs {
  from: string;
  to: string;
  storeId: string | null;
  channel: UsageChannel | null;
}

/**
 * The usage funnel and returning customers (admin_usage_report), from the apps' own usage events
 * and the orders. Counted by visit (one app or browser session) and person (account or visit); no
 * personal details.
 */
export interface UsageReport {
  from: string;
  to: string;
  channel: UsageChannel | null;
  /** Visits by the furthest step reached; a visit counts at every step before it too. */
  funnel: {
    step: UsageStep;
    label: string;
    visits: number;
    people: number;
    of_opened_pct: number | null;
    of_previous_pct: number | null;
    /** Visits that stopped at this step (null for the last). */
    dropped: number | null;
  }[];
  checkouts: {
    /** Visits with a checkout that failed, all failures, those that were a failed payment, and failed visits that still ordered. */
    failed_visits: number;
    failures: number;
    payment_failed: number;
    ordered_after_failing: number;
    /** Visits that had a cart but never pressed Place order. */
    carts_left: number;
    codes: { code: string; times: number }[];
  };
  channels: { channel: UsageChannel; visits: number; people: number; carts: number; checkouts: number; ordered: number; ordered_pct: number | null }[];
  days: { day: string; visits: number; carts: number; ordered: number }[];
  returning: {
    weeks_shown: number;
    /** Orders in the dates: first orders and repeat orders, and the customers who placed them. */
    orders: number;
    first_orders: number;
    repeat_orders: number;
    customers: number;
    returning_customers: number;
    /** By the week (Monday, India time) of each customer's first order; again[k] is week k+1 after (null: not begun yet). */
    cohorts: { week: string; customers: number; came_back: number; again: (number | null)[] }[];
  };
}

export type RegisterView = "inward" | "outward" | "net";
export interface RegisterArgs {
  from: string;
  to: string;
  storeId: string | null;
  productId: string | null;
}

/** Admin reports with fixed definitions (metric_definitions). */
export const createReportsApi = (client: Client) => ({
  dashboard: async (storeId?: string | null): Promise<DashboardStats> =>
    (await ok(client.rpc("staff_dashboard", { p_store_id: storeId ?? undefined }))) as unknown as DashboardStats,
  margin: async (from: string, to: string, storeId?: string | null): Promise<MarginReport> =>
    (await ok(client.rpc("admin_margin_report", { p_from: from, p_to: to, p_store_id: storeId ?? undefined }))) as unknown as MarginReport,
  stockHealth: async (days: number, storeId?: string | null): Promise<StockHealth> =>
    (await ok(client.rpc("admin_stock_health", { p_days: days, p_store_id: storeId ?? undefined }))) as unknown as StockHealth,
  controlRoom: async (): Promise<ControlRoom> => (await ok(client.rpc("admin_control_room"))) as unknown as ControlRoom,
  failedDeliveries: async (from: string, to: string, storeId?: string | null): Promise<FailedDeliveriesReport> =>
    (await ok(client.rpc("admin_failed_deliveries", { p_from: from, p_to: to, p_store_id: storeId ?? undefined }))) as unknown as FailedDeliveriesReport,
  /** Reports > Usage: the funnel and returning customers. Dates as YYYY-MM-DD, both included. */
  usage: async (a: UsageArgs): Promise<UsageReport> =>
    (await ok(client.rpc("admin_usage_report", { p_from: a.from, p_to: a.to, p_store_id: a.storeId ?? undefined, p_channel: a.channel ?? undefined }))) as unknown as UsageReport,
  /** The stock registers (read-only). Dates as YYYY-MM-DD, both included. */
  // hunt-server (0137): every line in one value (stock_register_rows), because a list answer stops
  // at the API's 1,000 rows and a busy register has many more.
  inward: async (a: RegisterArgs): Promise<StockRegisterLine[]> => (await registerRows(client, "inward", a)) as StockRegisterLine[],
  outward: async (a: RegisterArgs): Promise<StockRegisterLine[]> => (await registerRows(client, "outward", a)) as StockRegisterLine[],
  net: async (a: RegisterArgs): Promise<StockNetLine[]> => (await registerRows(client, "net", a)) as StockNetLine[],
  definitions: async (): Promise<MetricDefinition[]> => (await ok(client.from("metric_definitions").select("key, name, definition").order("key"))) as unknown as MetricDefinition[],
});
