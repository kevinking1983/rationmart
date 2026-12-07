// reports build (0192; next-level review points 153, 155 and 157): three Console reports, plain counting, no AI.
//   - Reports > Monthly ration scorecard: month-by-month cohorts of families (who ordered again in each of the next 12
//     months) and, each month, how many of the 17 staple groups each family bought from us, in three bands. Built on
//     Reports > Usage's weekly cohorts (0080) and the 17 staple groups (notify_item_groups, 0143).
//   - Reports > Complaints: complaints per 100 units sold per product, supplier and store, by type, worst first; the
//     complaint line (Settings) highlights; the supplier scorecard shows the same figure. Built on support_ticket_items
//     (0017), batches and supplier deliveries (0036, 0052) and the supplier scorecard (0130). A person decides.
//   - Stores > Where people want us: the rough cells (about 500 m) where a customer's location check found no store,
//     the waitlist spots, and today's orders in each store's area. Nothing personal is kept or shown.
// Each report takes Console 2's real-figures filter (its core takes the order lists).
import type { Client } from "./client";
import { errorMessage } from "./errors";

// ---------------------------------------------------------------------------------------------
// Point 153: the monthly ration scorecard
// ---------------------------------------------------------------------------------------------
export interface RationCohort {
  /** The first day of the month the families first ordered in. */
  month: string;
  families: number;
  /** How many ordered in each of the next 12 months (null: that month has not begun). */
  again: (number | null)[];
}

export interface RationBands {
  month: string;
  /** The families that ordered in the month. */
  families: number;
  /** Bought none of the staple groups. */
  none: number;
  /** 1 to 3 groups. */
  topping_up: number;
  /** 4 to 9 groups. */
  part: number;
  /** 10 or more. */
  full_ration: number;
  avg_groups: number | null;
}

export interface RationScorecard {
  /** The last month shown (its first day) and this month. */
  month: string;
  this_month: string;
  months: string[];
  store_id: string | null;
  lists: boolean;
  /** How many staple groups there are (17). */
  groups: number;
  cohorts: RationCohort[];
  bands: RationBands[];
}

export type RationScorecardArgs = { month: string | null; storeId: string | null };

export type RationBand = "none" | "topping_up" | "part" | "full_ration";

/** The bands, in order, with their names on screen. */
export const RATION_BANDS: readonly { key: RationBand; label: string; groups: string }[] = [
  { key: "topping_up", label: "Topping up", groups: "1 to 3" },
  { key: "part", label: "Part of the ration", groups: "4 to 9" },
  { key: "full_ration", label: "The full monthly ration", groups: "10 or more" },
  { key: "none", label: "No staples", groups: "0" },
];

/** The band a family is in, from how many of the staple groups it bought in a month (as the database counts). */
export const rationBandOf = (groups: number): RationBand => (groups >= 10 ? "full_ration" : groups >= 4 ? "part" : groups >= 1 ? "topping_up" : "none");

/** A share in whole percent with one decimal ("—" for nothing to share). */
export const sharePct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((1000 * part) / whole) / 10 : null);

/**
 * The trend of a band's share: this month's share against the month before, in percentage points (null when either
 * month had no families).
 */
export const bandTrend = (rows: RationBands[], key: RationBand, i: number): number | null => {
  if (i < 1 || !rows[i] || !rows[i - 1]) return null;
  const now = sharePct(rows[i][key], rows[i].families);
  const before = sharePct(rows[i - 1][key], rows[i - 1].families);
  return now === null || before === null ? null : Math.round((now - before) * 10) / 10;
};

/** "Dec 2026" for a month's first day. */
export const monthLabel = (iso: string): string =>
  new Date(`${iso.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

// ---------------------------------------------------------------------------------------------
// Point 155: complaints per 100 units sold
// ---------------------------------------------------------------------------------------------
export type ComplaintType = "damaged" | "stale" | "wrong" | "missing" | "quality";

/** The types, from the ticket's playbook category, with their names on screen. */
export const COMPLAINT_TYPES: readonly { key: ComplaintType; label: string }[] = [
  { key: "damaged", label: "Damaged" },
  { key: "stale", label: "Stale or expired" },
  { key: "wrong", label: "Wrong item" },
  { key: "missing", label: "Missing" },
  { key: "quality", label: "Quality" },
];

export interface ComplaintFigure {
  sold: number;
  complained: number;
  /** Orders with a complaint. */
  orders: number;
  per_100: number | null;
  /** Above the complaint line (with enough sold). */
  above: boolean;
  types: Record<ComplaintType, number>;
}

export interface ComplaintsReport {
  from: string;
  to: string;
  store_id: string | null;
  lists: boolean;
  line_per_100: number;
  min_sold: number;
  totals: { sold: number; complained: number; per_100: number | null; products_sold: number; types: Record<ComplaintType, number> };
  products_above: number;
  products: (ComplaintFigure & { product_id: string; name: string; unit_label: string; item_code: string | null })[];
  /** supplier_id null: "No supplier on record" (stock added by hand). */
  suppliers: (ComplaintFigure & { supplier_id: string | null; name: string })[];
  stores: (ComplaintFigure & { store_id: string; name: string; code: string })[];
}

export type ComplaintsArgs = { from: string | null; to: string | null; storeId: string | null };

export interface ComplaintSettings {
  line_per_100: number;
  min_sold: number;
  updated_at: string;
  updated_by_name: string | null;
}

/** Whether a figure is above the line, as the database decides it (at least min_sold sold, more than line per 100). */
export const aboveComplaintLine = (sold: number, complained: number, line: number, minSold: number): boolean =>
  sold >= minSold && sold > 0 && (100 * complained) / sold > line;

/** "2.5 per 100" (one decimal at most; "—" when nothing was sold). */
export const per100Text = (v: number | null | undefined): string =>
  v === null || v === undefined ? "—" : `${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 1 })} per 100`;

// ---------------------------------------------------------------------------------------------
// Point 157: where people want us
// ---------------------------------------------------------------------------------------------
/** A cell's side in degrees (about 500 m), as the database keeps it. */
export const CELL_DEGREES = 0.0045;

/** The cell a point falls in, and its centre: what the database notes (never the point itself). */
export const cellOf = (lat: number, lng: number) => {
  const row = Math.floor(lat / CELL_DEGREES);
  const col = Math.floor(lng / CELL_DEGREES);
  return { row, col, lat: Math.round((row + 0.5) * CELL_DEGREES * 1e5) / 1e5, lng: Math.round((col + 0.5) * CELL_DEGREES * 1e5) / 1e5 };
};

export interface ExpansionCell {
  /** The cell's centre. */
  lat: number;
  lng: number;
  /** The days someone checked here and found no store (either section). */
  days: number;
  ten_min: number;
  two_day: number;
}

export interface ExpansionStore {
  id: string;
  name: string;
  code: string;
  kind: "dark_store" | "godown";
  lat: number;
  lng: number;
  /** The store's area as GeoJSON (its drawn area, or its radius as a circle). */
  area: { type: string; coordinates: unknown } | null;
  orders_today: number;
}

export interface ExpansionMap {
  from: string;
  to: string;
  today: string;
  lists: boolean;
  cell_degrees: number;
  cells: ExpansionCell[];
  totals: { cells: number; ten_min: number; two_day: number };
  /** Households on the waitlist: the spot only, and whether a store's opening has told them. */
  waitlist: { lat: number; lng: number; at: string; told: boolean }[];
  stores: ExpansionStore[];
}

export type ExpansionArgs = { from: string | null; to: string | null };

/** The heat map's points: each cell's centre weighted by its days (for one section, or both). */
export const heatPoints = (cells: ExpansionCell[], section: "all" | "ten_min" | "two_day") => ({
  type: "FeatureCollection" as const,
  features: cells
    .map((c) => ({ c, w: section === "all" ? c.days : c[section] }))
    .filter((x) => x.w > 0)
    .map(({ c, w }) => ({ type: "Feature" as const, properties: { w }, geometry: { type: "Point" as const, coordinates: [c.lng, c.lat] } })),
});

/** How busy a store's area is today, for its shading: 0 (none) to 1 (the busiest store today). */
export const busyShare = (stores: Pick<ExpansionStore, "orders_today">[], s: Pick<ExpansionStore, "orders_today">): number => {
  const top = Math.max(0, ...stores.map((x) => x.orders_today));
  return top > 0 ? Math.round((100 * s.orders_today) / top) / 100 : 0;
};

// ---------------------------------------------------------------------------------------------
// The calls
// ---------------------------------------------------------------------------------------------
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const createRationReportsApi = (client: Client) => ({
  /** Reports > Monthly ration scorecard: the 12 months up to `month` (YYYY-MM-DD, any day; this month when null). */
  scorecard: (a: RationScorecardArgs): Promise<RationScorecard> => call(client, "admin_ration_scorecard", { p_month: a.month, p_store_id: a.storeId }),
  /** Reports > Complaints: India days of delivery (the last 30 days when null). */
  complaints: (a: ComplaintsArgs): Promise<ComplaintsReport> => call(client, "admin_complaints_report", { p_from: a.from, p_to: a.to, p_store_id: a.storeId }),
  complaintSettings: (): Promise<ComplaintSettings> => call(client, "admin_complaint_settings"),
  setComplaintSettings: (linePer100: number, minSold: number): Promise<ComplaintSettings> =>
    call(client, "admin_set_complaint_settings", { p_line_per_100: linePer100, p_min_sold: minSold }),
  /** Stores > Where people want us: India days (the last 30 days when null). */
  expansionMap: (a: ExpansionArgs): Promise<ExpansionMap> => call(client, "admin_expansion_map", { p_from: a.from, p_to: a.to }),
});

export const describeRationReportsError = (e: unknown): string | null => {
  const map: Record<string, string> = {
    FORBIDDEN: "Only admins can see this.",
    BAD_REQUEST: "Check the dates (the start before the end, at most a year) and the numbers.",
  };
  return map[errorMessage(e).split(":")[0]] ?? null;
};
