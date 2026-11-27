// Rider tabs (0060): RATION's riders are paid in person from a tab that adds up as deliveries are
// allotted to them: per drop + per km (straight line x road factor), at least a minimum, plus the
// tip; own bike or RATION's bike. Pending on allotment, earned on delivery or a failed delivery.
// Admins set the rates and bikes and record payments, bonuses and deductions; a rider reads their
// own tab. A B2B shop's own delivery partners have no tab. Amounts in paise.
import type { Client } from "./client";
import { errorMessage } from "./errors";

export type RiderVehicle = "own" | "company";
export type RiderTabLineStatus = "pending" | "earned" | "void";
export type RiderTabEntryKind = "payment" | "bonus" | "deduction";
export type RiderPayMethod = "cash" | "upi" | "bank";

export const VEHICLE_LABEL: Record<RiderVehicle, string> = { own: "Own bike", company: "RationMart bike" };
export const PAY_METHOD_LABEL: Record<RiderPayMethod, string> = { cash: "Cash", upi: "UPI", bank: "Bank transfer" };
export const TAB_ENTRY_LABEL: Record<RiderTabEntryKind, string> = { payment: "Paid", bonus: "Bonus", deduction: "Deduction" };
export const VOID_REASON_LABEL: Record<string, string> = {
  cancelled: "Order cancelled before delivery",
  reassigned: "Given to another rider",
  unassigned: "Taken off the rider",
  order_removed: "Order removed",
  no_tab: "Shop's own delivery partner",
};

export interface RiderPayRates {
  own_per_drop: number;
  own_per_km: number;
  own_minimum: number;
  company_per_drop: number;
  company_per_km: number;
  company_minimum: number;
  road_factor: number;
  updated_at?: string;
  updated_by_name?: string | null;
}

/** The rates a line keeps from when it was allotted. */
export interface LineRates {
  per_drop: number;
  per_km: number;
  minimum: number;
  road_factor: number;
}

export interface RiderTabRow {
  rider_id: string;
  name: string | null;
  phone: string | null;
  vehicle: RiderVehicle;
  has_tab: boolean;
  pending_count: number;
  pending: number;
  earned: number;
  bonuses: number;
  deductions: number;
  paid: number;
  balance: number;
  last_paid_on: string | null;
  last_delivery_at: string | null;
}

export interface RiderTabLine {
  id: string;
  order_id: string;
  order_number: string;
  store_id: string | null;
  store_name: string | null;
  status: RiderTabLineStatus;
  void_reason: string | null;
  vehicle: RiderVehicle;
  rates: LineRates;
  km: number;
  drop_pay: number;
  km_pay: number;
  pay: number;
  tip: number;
  amount: number;
  allotted_at: string;
  earned_at: string | null;
}

export interface RiderTabEntry {
  id: string;
  kind: RiderTabEntryKind;
  amount: number;
  method: RiderPayMethod | null;
  paid_on: string;
  note: string | null;
  created_by_name: string | null;
  created_at: string;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  cancel_reason: string | null;
}

export interface RiderTabSummary {
  earned: number;
  earned_count: number;
  pending: number;
  pending_count: number;
  tips: number;
  bonuses: number;
  deductions: number;
  paid: number;
  /** earned + bonuses - deductions - paid: what the company owes the rider (negative: paid ahead). */
  balance: number;
  last_paid_on: string | null;
}

export interface RiderTab {
  rider?: { id: string; name: string | null; phone: string | null; vehicle: RiderVehicle; has_tab: boolean };
  summary: RiderTabSummary;
  from: string;
  to: string;
  /** Lines delivered (or allotted, while pending) in the period, and every pending line. */
  lines: RiderTabLine[];
  /** Payments, bonuses and deductions dated in the period. */
  entries: RiderTabEntry[];
}

/** The rider's own tab (RATION Delivery app). */
export interface MyRiderTab extends RiderTab {
  has_tab: boolean;
  vehicle: RiderVehicle;
  rates: LineRates;
}

// 0060 is not in the generated database types yet: called through a narrow untyped rpc.
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const createRiderTabsApi = (client: Client) => ({
  /** Admins: every rider with a tab, their bike, pending, earned, paid and balance. */
  list: (): Promise<RiderTabRow[]> => call<RiderTabRow[] | null>(client, "admin_rider_tabs").then((r) => r ?? []),
  /** Admins: one rider's tab; the period (YYYY-MM-DD, India time) defaults to the last 30 days. */
  tab: (riderId: string, from?: string, to?: string): Promise<RiderTab> =>
    call<RiderTab>(client, "admin_rider_tab", { p_rider_id: riderId, p_from: from || undefined, p_to: to || undefined }),
  rates: (): Promise<RiderPayRates> => call<RiderPayRates>(client, "admin_rider_pay_rates"),
  /** New rates reach deliveries allotted from now on. */
  setRates: (rates: RiderPayRates): Promise<RiderPayRates> =>
    call<RiderPayRates>(client, "admin_set_rider_pay_rates", {
      p_rates: {
        own_per_drop: rates.own_per_drop, own_per_km: rates.own_per_km, own_minimum: rates.own_minimum,
        company_per_drop: rates.company_per_drop, company_per_km: rates.company_per_km, company_minimum: rates.company_minimum,
        road_factor: rates.road_factor,
      },
    }),
  /** The rider's bike; their pending deliveries take it too. */
  setVehicle: (riderId: string, vehicle: RiderVehicle): Promise<void> =>
    call<unknown>(client, "admin_set_rider_vehicle", { p_rider_id: riderId, p_vehicle: vehicle }).then(() => undefined),
  /** A payment made in person (method and date), a bonus or a deduction (a note is needed). */
  record: (riderId: string, kind: RiderTabEntryKind, amount: number, opts: { method?: RiderPayMethod; paidOn?: string; note?: string } = {}): Promise<void> =>
    call<unknown>(client, "admin_rider_tab_record", {
      p_rider_id: riderId, p_kind: kind, p_amount: amount,
      p_method: kind === "payment" ? opts.method : undefined, p_paid_on: opts.paidOn || undefined, p_note: opts.note?.trim() || undefined,
    }).then(() => undefined),
  /** An entry recorded by mistake: kept, marked cancelled with the reason. */
  cancelEntry: (entryId: string, reason: string): Promise<void> =>
    call<unknown>(client, "admin_rider_tab_cancel_entry", { p_entry_id: entryId, p_reason: reason }).then(() => undefined),
  /** The signed-in rider's own tab. */
  mine: (from?: string, to?: string): Promise<MyRiderTab> => call<MyRiderTab>(client, "rider_my_tab", { p_from: from || undefined, p_to: to || undefined }),
});

export const describeRiderTabError = (e: unknown): string | null => {
  const m = errorMessage(e);
  const map: Record<string, string> = {
    NO_TAB: "This person is a shop's own delivery partner: they have no RationMart tab.",
    NOTE_NEEDED: "Write a short note saying why.",
    BAD_RATES: "Rates must be 0 or more (up to ₹1,000), and the road factor between 1 and 3.",
    BAD_PERIOD: "Choose a period of up to 400 days, the start before the end.",
    BAD_REQUEST: "Check the amount (more than ₹0), the way it was paid and the date (not in the future).",
    NOT_FOUND: "That rider or entry was not found. Refresh the page.",
  };
  return map[m] ?? null;
};
