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
  avg_order: number | null;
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

/** Admin reports with fixed definitions (metric_definitions). */
export const createReportsApi = (client: Client) => ({
  dashboard: async (storeId?: string | null): Promise<DashboardStats> =>
    (await ok(client.rpc("staff_dashboard", { p_store_id: storeId ?? undefined }))) as unknown as DashboardStats,
  margin: async (from: string, to: string, storeId?: string | null): Promise<MarginReport> =>
    (await ok(client.rpc("admin_margin_report", { p_from: from, p_to: to, p_store_id: storeId ?? undefined }))) as unknown as MarginReport,
  stockHealth: async (days: number, storeId?: string | null): Promise<StockHealth> =>
    (await ok(client.rpc("admin_stock_health", { p_days: days, p_store_id: storeId ?? undefined }))) as unknown as StockHealth,
  controlRoom: async (): Promise<ControlRoom> => (await ok(client.rpc("admin_control_room"))) as unknown as ControlRoom,
  definitions: async (): Promise<MetricDefinition[]> => (await ok(client.from("metric_definitions").select("key, name, definition").order("key"))) as unknown as MetricDefinition[],
});
