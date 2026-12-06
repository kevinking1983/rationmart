import type { AnalyticsOff } from "./forecast";
import type { Client } from "./client";

/**
 * The shelf guide (0079), for Console > Ops > Shelf guide. Each week, per dark store, which items
 * to keep within easy reach, in the middle or far, and which go in the fridge. It is AI-style
 * analytics (CLAUDE.md): stored as a recommendation, which an admin accepts, changes or rejects with
 * the reasons in front of them; store staff see only the accepted lists, with no reasons or numbers.
 */

// Newer than the generated database types: called through a narrow untyped rpc.
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export type ShelfList = "easy" | "middle" | "far" | "fridge";
export const SHELF_LISTS: readonly ShelfList[] = ["easy", "middle", "far", "fridge"];
export const SHELF_LIST_LABEL: Record<ShelfList, string> = { easy: "Easy reach", middle: "Middle", far: "Far", fridge: "Fridge and freezer" };
export type ShelfCold = "chilled" | "frozen";
export type ShelfGuideStatus = "pending" | "accepted" | "edited" | "rejected" | "replaced" | "expired";
export const SHELF_STATUS_LABEL: Record<ShelfGuideStatus, string> = {
  pending: "Waiting for you",
  accepted: "Accepted",
  edited: "Accepted with changes",
  rejected: "Rejected",
  replaced: "Replaced by a newer guide",
  // aiwait build (0196): nobody decided it within Settings' days.
  expired: "Expired: nobody decided it in time",
};

/** Why an item is where it is (admins only). */
export interface ShelfReasons {
  basis: "own" | "average";
  weeks: number;
  /** Orders with the item in the weeks counted (with the average: per Hyderabad store). */
  picks: number;
  per_week: number;
  rank: number;
  of: number;
  share_before?: number;
  by_size?: { size: string; picks: number }[];
  bought_with?: { name: string; orders: number }[];
  forecast_next_7?: number;
  /** Next week's forecast against the last weeks' units, e.g. 0.4 = 40 % more (kept between -50 % and +100 %). */
  forecast_change?: number;
  peak?: boolean;
  weight_g?: number;
  heavy: boolean;
  cold?: ShelfCold;
  cold_set?: "admin" | "guess";
  /** The list by picks and the forecast, before the bought-together move. */
  list_by_picks: ShelfList;
  /** Moved one list nearer to sit by the item it is bought with. */
  together?: { name: string; orders: number; of: number };
}

export interface ShelfGuideItem {
  key: string;
  group_id: string | null;
  product_ids: string[];
  name: string;
  sizes: string[];
  category: string | null;
  suggested: ShelfList;
  chosen: ShelfList | null;
  final: ShelfList | null;
  /** What applies: the accepted list, the admin's change, or the suggestion. */
  list: ShelfList;
  /** In the guide accepted before (null: not in it). */
  previous: ShelfList | null;
  cold: ShelfCold | null;
  heavy: boolean;
  rank: number;
  score: number;
  reasons: ShelfReasons;
  /** The admin's word on fridge or shelf for the next guides (null: the guess). */
  cold_now: "none" | ShelfCold | null;
}

export interface ShelfGuideHead {
  id: string;
  store_id: string;
  week_start: string;
  status: ShelfGuideStatus;
  basis: "own" | "average";
  average_from: { id: string; name: string; code: string }[];
  orders_counted: number;
  weeks: number;
  method: string;
  recommendation_id: string | null;
  made_at: string;
  made_by: string | null;
  by_schedule: boolean;
  decided_at: string | null;
  decided_by: string | null;
  decision_note: string | null;
  previous_guide_id: string | null;
}

export interface ShelfSettings {
  weeks: number;
  easy_share: number;
  middle_share: number;
  min_orders: number;
  average_place: string;
  heavy_grams: number;
  together_share: number;
  peak_rise: number;
  updated_at: string;
}

export interface ShelfGuideView {
  store: { id: string; name: string; code: string };
  settings: ShelfSettings;
  current_guide_id: string | null;
  guide: ShelfGuideHead | null;
  guides: { id: string; week_start: string; status: ShelfGuideStatus; made_at: string }[];
  items: ShelfGuideItem[];
  /** The accepted guide the changes are measured against. */
  compared_with: string | null;
}

/** Store staff's view: the accepted lists only (names and sizes; no reasons or numbers). */
export interface StaffShelfItem {
  key: string;
  name: string;
  sizes: string[];
  heavy: boolean;
  cold: ShelfCold | null;
  change: "new" | "moved" | null;
  from: ShelfList | null;
  done: boolean;
  done_by: string | null;
}
export interface StaffShelfLists {
  store: { id: string; name: string };
  guide: { id: string; week_start: string; approved_at: string; first: boolean } | null;
  lists: { list: ShelfList; done: boolean; done_by: string | null; done_at: string | null; changes: number; items: StaffShelfItem[] }[];
}

export const createShelfApi = (client: Client) => ({
  /** Admins: a store's guide (the one waiting, else the newest; or the one asked for) with its reasons. */
  guide: (storeId: string, guideId?: string | null) =>
    call<ShelfGuideView | AnalyticsOff>(client, "admin_shelf_guide", { p_store_id: storeId, p_guide_id: guideId ?? null }),
  /** Admins: make this week's guide now (replaces one still waiting). */
  make: (storeId: string) => call<string>(client, "admin_shelf_make", { p_store_id: storeId }),
  /** Admins: change one item's list before accepting (null: back to the suggestion). */
  setList: (guideId: string, itemKey: string, list: ShelfList | null) =>
    call<void>(client, "admin_shelf_set_list", { p_guide_id: guideId, p_item_key: itemKey, p_list: list }),
  /** Admins: accept (Accepted, or Edited with changes) or reject. */
  decide: (guideId: string, decision: "accept" | "reject", note?: string | null) =>
    call<"accepted" | "edited" | "rejected">(client, "admin_shelf_decide", { p_guide_id: guideId, p_decision: decision, p_note: note ?? null }),
  /** Admins: fridge, freezer or shelf for an item from the next guide (null: back to the guess). */
  setCold: (itemKey: string, cold: "none" | ShelfCold | null) => call<void>(client, "admin_shelf_set_cold", { p_item_key: itemKey, p_cold: cold }),
  updateSettings: (patch: Partial<Omit<ShelfSettings, "updated_at">>) => call<void>(client, "admin_shelf_settings_update", { p_patch: patch }),
  /** Store staff (and admins): the accepted lists of a store they work at. */
  lists: (storeId: string) => call<StaffShelfLists | AnalyticsOff>(client, "staff_shelf_lists", { p_store_id: storeId }),
  /** Store staff: Done (or not) for one change, or a whole list (itemKey null). */
  done: (guideId: string, list: ShelfList, itemKey: string | null, done: boolean) =>
    call<void>(client, "staff_shelf_done", { p_guide_id: guideId, p_list: list, p_item_key: itemKey, p_done: done }),
});

export type ShelfApi = ReturnType<typeof createShelfApi>;

/** The database's refusals, in the Console's words. */
export const describeShelfError = (code: string): string | null =>
  (
    {
      AI_OFF: "The shelf guide is switched off. Turn it on in AI features.",
      NOT_A_DARK_STORE: "Shelf guides are for dark stores.",
      INVALID_TRANSITION: "This guide has already been decided, or a newer one replaced it. Refresh the page.",
      INVALID_SETTING: "That setting is not allowed. Easy and middle together can cover at most all of the picks.",
      BAD_REQUEST: "That cannot be ticked. Refresh the page.",
      FORBIDDEN: "You do not work at this store.",
    } as Record<string, string>
  )[code] ?? null;
