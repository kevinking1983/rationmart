// signals build (0181, review point 215): estimates that hand over to real figures. Console 1 = Console 2.
//
// Four estimates were set by hand: the morning stop cost (Rs 20), the bags' cost (Rs 0 until set), the business-type
// starting profiles and the shelf-life rows. Beside each, the real figure once there is enough data ("Guess Rs 20, real
// average from 40 days: Rs 26"). A person presses "Use the real figure"; it goes through the same setter they would use
// by hand and is logged under them. Never automatic. Plain sums and middles of what happened: no AI here.
import type { Client } from "./client";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const rpc = (client: Client): Rpc => (fn, args) => (client as unknown as { rpc: Rpc }).rpc(fn, args);
const ok = async <T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

export type RealFigureKind = "stop_cost" | "bag_cost" | "profile_item" | "shelf_life";
export type RealFigurePart = "stop_cost" | "bag_cost" | "profiles" | "shelf_life";

/** The last time a person used the real figure: what they set, when, who. */
export interface RealFigureUse {
  value: Record<string, number>;
  used_at: string;
  used_by_name: string | null;
}

/** What every figure carries. real: null until there is enough data; so_far: the figure from what there is. */
interface FigureBase<V> {
  guess: V;
  real: V | null;
  so_far: V | null;
  cases: number;
  min_cases: number;
  enough: boolean;
  /** The value in use is not the real figure a person last used (or no one ever has). */
  is_guess: boolean;
  used: RealFigureUse | null;
}

/** Paise. Rider pay plus the bags of a delivered morning door, on average over the window. */
export interface StopCostFigure extends FigureBase<number> {
  key: "city";
  rider_pay: number | null;
  bags: number | null;
  days: number;
}

/** Paise per order with carry bags: what was spent on the purchases before the latest, over the orders in between. */
export interface BagCostFigure extends FigureBase<number> {
  key: "city";
  purchases: number;
  spent: number;
  bags_bought: number;
  per_bag: number | null;
  bags_per_order: number | null;
  from: string | null;
  to: string | null;
}

export interface ProfileItemFigure extends FigureBase<{ amount: number; every_days: number }> {
  n: number;
  /** "<business_type>|<item label in small letters>" */
  key: string;
  label: string;
  unit: "kg" | "L" | "pcs";
  days: number;
}

export interface ShelfLifeFigure extends FigureBase<number> {
  category_slug: string;
  category: string | null;
  days: number;
}

export interface RealFigureSettings {
  /** Days back for the stop cost and the shelf life. */
  window_days: number;
  /** Days back for the business profiles. */
  profile_days: number;
  min_orders: number;
  min_businesses: number;
  min_batches: number;
  updated_at: string | null;
  updated_by_name?: string | null;
}

export interface RealFigures {
  settings: RealFigureSettings;
  /** Console 2: how many orders its list left out (0 in Console 1). */
  left_out: number;
  only: boolean;
  stop_cost?: StopCostFigure;
  bag_cost?: BagCostFigure;
  profiles?: { business_type: string; label: string; items: ProfileItemFigure[] }[];
  shelf_life?: ShelfLifeFigure[];
  /** Console 2 only: the lists its filter used, passed back to "Use the real figure" so it checks the same figure. */
  lists?: RealFigureLists | null;
}

/** Which values in use are still guesses (the reports mark them). */
export interface GuessMarks {
  stop_cost: { value: number; guess: boolean };
  bag_cost: { value: number; guess: boolean };
  profiles: { items: number; guesses: number };
  shelf_life: { rows: number; guesses: number };
}

export interface BagPurchase {
  id: string;
  bought_on: string;
  bags: number;
  /** Paise. */
  amount: number;
  note: string | null;
  recorded_at: string;
  recorded_by_name: string | null;
}

/** Console 2 passes its real-figures lists (orders left out, or only these) so "Use" checks the same figure. */
export interface RealFigureLists {
  exclude?: string[] | null;
  only?: string[] | null;
}

export const describeRealFigureError = (e: unknown): string => {
  const msg = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e);
  if (/FORBIDDEN/.test(msg)) return "Only admins can do this.";
  if (/NOT_ENOUGH_DATA/.test(msg)) return "There is not enough data for a real figure yet.";
  if (/FIGURE_CHANGED/.test(msg)) return "The real figure changed since this page loaded. Look again and press Use once more.";
  if (/NOT_FOUND/.test(msg)) return "That estimate is no longer there. Reload the page.";
  if (/BAD_VALUE/.test(msg)) return "Check the numbers: a date not in the future (and within two years), bags and amount above 0.";
  return msg || "Could not save. Try again.";
};

export const createRealFiguresApi = (client: Client) => {
  const call = rpc(client);
  return {
    figures: (parts?: RealFigurePart[] | null) => ok<RealFigures>(call("admin_real_figures", { p_parts: parts ?? null })),
    /** Sets the value through the Console's own setter, logged under the person. value: {value} | {amount, every_days} | {days}. */
    use: (kind: RealFigureKind, key: string, value: Record<string, number>, lists?: RealFigureLists | null) =>
      ok<StopCostFigure | BagCostFigure | ProfileItemFigure | ShelfLifeFigure>(
        call("admin_use_real_figure", { p_kind: kind, p_key: key, p_value: value, p_exclude: lists?.exclude ?? null, p_only: lists?.only ?? null }),
      ),
    guessMarks: () => ok<GuessMarks>(call("admin_guess_marks")),
    settings: () => ok<RealFigureSettings>(call("admin_real_figure_settings")),
    setSettings: (patch: Partial<Pick<RealFigureSettings, "window_days" | "profile_days" | "min_orders" | "min_businesses" | "min_batches">>) =>
      ok<RealFigureSettings>(call("admin_set_real_figure_settings", { p: patch })),
    bagPurchases: () => ok<BagPurchase[]>(call("admin_bag_purchases")),
    addBagPurchase: (v: { boughtOn: string; bags: number; amount: number; note?: string | null }) =>
      ok<BagPurchase[]>(call("admin_add_bag_purchase", { p_bought_on: v.boughtOn, p_bags: v.bags, p_amount: v.amount, p_note: v.note ?? null })),
    removeBagPurchase: (id: string) => ok<BagPurchase[]>(call("admin_remove_bag_purchase", { p_id: id })),
  };
};
export type RealFiguresApi = ReturnType<typeof createRealFiguresApi>;

/** The value "Use the real figure" sends for a figure. */
export const realFigureValue = (kind: RealFigureKind, real: number | { amount: number; every_days: number }): Record<string, number> =>
  kind === "profile_item" && typeof real === "object"
    ? { amount: real.amount, every_days: real.every_days }
    : kind === "shelf_life"
      ? { days: real as number }
      : { value: real as number };
