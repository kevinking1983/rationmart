"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { LineExpiry } from "./freshness";
import { consoleAudio } from "./live";
import { supabase } from "./supabase";

// Store operations (0088): check items, cold chain, the 2-day slot view, shops' hours and pauses,
// items unavailable and clawbacks. The functions are newer than the generated types: an untyped
// client, with the shapes written out below.
const db = supabase as unknown as SupabaseClient;

const rpc = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export type ColdKind = "chilled" | "frozen";
export const COLD_LABEL: Record<ColdKind, string> = { chilled: "Chilled (2 to 8 °C)", frozen: "Frozen (−18 °C)" };

// ---------------------------------------------------------------------------------------------
// Check items
// ---------------------------------------------------------------------------------------------
export interface CheckLine {
  order_item_id: string;
  product_id: string;
  name: string;
  unit_label: string;
  quantity: number;
  barcode: string | null;
  item_code: string | null;
  cold: ColdKind | null;
  checked: number;
  cold_bag: boolean | null;
  /** Matched: counted, cold lines in the bag, and (0130) short-life lines with every unit's expiry. */
  matched: boolean;
  // freshness build (0130): a shelf life of 30 days or less (Settings > Stock and freshness).
  short_life: boolean;
  /** The packer types the printed expiry (short-life, not loose, at a dark store or godown). */
  expiry_needed: boolean;
  /** Units with a typed expiry so far. */
  expiry_units: number;
  expiries: LineExpiry[];
}

export interface OrderCheck {
  order_id: string;
  order_number: string;
  status: string;
  channel: "ten_min" | "two_day" | "b2b";
  required: boolean;
  complete: boolean;
  /** Checking happens while the order is with the store (placed to ready). */
  can_check: boolean;
  lines: CheckLine[];
}

export type CheckResult = "matched" | "wrong_item" | "too_many" | "scan_barcode";
export interface CheckAnswer {
  result: CheckResult;
  order_item_id?: string;
  name?: string | null;
  quantity?: number;
  checked?: number;
  complete?: boolean;
}

/** How a code came in: a USB or Bluetooth scanner (typed fast into the box), the camera, or by hand. */
export type CodeSource = "scan" | "camera" | "typed";

export const checks = {
  get: (orderId: string) => rpc<OrderCheck>("order_check", { p_order_id: orderId }),
  /** count: null adds one unit; a number sets the line's count (one scan and the count typed). */
  code: (orderId: string, code: string, how: CodeSource, count: number | null = null) =>
    rpc<CheckAnswer>("check_item_code", { p_order_id: orderId, p_code: code, p_how: how, p_count: count }),
  pick: (orderItemId: string, count: number | null = null) => rpc<CheckAnswer>("check_item_pick", { p_order_item_id: orderItemId, p_count: count }),
  coldBag: (orderItemId: string, packed: boolean) => rpc<CheckAnswer>("check_item_cold_bag", { p_order_item_id: orderItemId, p_packed: packed }),
  reset: (orderId: string, orderItemId?: string) => rpc<null>("check_items_reset", { p_order_id: orderId, p_order_item_id: orderItemId ?? null }),
  /** Admins: codes typed by hand and wrong items (or every scan). */
  log: (days: number, storeId: string | null, typedOnly: boolean) =>
    rpc<CheckLogRow[]>("admin_check_log", { p_days: days, p_store_id: storeId, p_typed_only: typedOnly }),
};

export interface CheckLogRow {
  at: string;
  order_id: string;
  order_number: string;
  store_code: string;
  store_name: string;
  item: string | null;
  how: "scan" | "camera" | "typed" | "list" | "cold_bag" | "reset";
  code: string | null;
  quantity: number | null;
  outcome: "matched" | "wrong_item" | "too_many" | "scan_barcode" | "set" | "cleared";
  checked_by_name: string | null;
}

/** Short-pick a line at a RATION location (0070): fewer found than ordered. */
export const shortPick = (orderItemId: string, found: number) => rpc<unknown>("staff_short_pick", { p_order_item_id: orderItemId, p_found: found });

// ---------------------------------------------------------------------------------------------
// Cold chain
// ---------------------------------------------------------------------------------------------
export interface OrderCold {
  frozen: number;
  chilled: number;
  items: { name: string; unit_label: string; quantity: number; cold: ColdKind }[];
}
export const orderCold = (orderId: string) => rpc<OrderCold>("order_cold", { p_order_id: orderId });

export interface StoreOpsSettings {
  cold_wait_min: number;
  updated_at: string;
}
export const storeOpsSettings = {
  get: () => rpc<StoreOpsSettings>("admin_store_ops_settings"),
  update: (patch: Partial<Omit<StoreOpsSettings, "updated_at">>) => rpc<StoreOpsSettings>("admin_update_store_ops_settings", { p_settings: patch }),
};

/** Goods in for a cold item: the answer to "arrived cold?" (no: refused, nothing enters). */
export const recordColdIntake = (a: { storeId: string; productId: string; quantity: number; arrivedCold: boolean; note?: string; reference?: string; unitCost?: number | null; batchCode?: string | null; expiry?: string | null }) =>
  rpc<number>("staff_record_stock", {
    p_store_id: a.storeId, p_product_id: a.productId, p_kind: "intake", p_quantity: a.quantity, p_note: a.note || null, p_reference: a.reference || null,
    p_unit_cost: a.unitCost ?? null, p_force: false, p_batch_code: a.batchCode || null, p_expiry: a.expiry || null, p_arrived_cold: a.arrivedCold,
  });

/** The cold chain of a set of products (the product rows from the generated types do not carry it yet). */
export const productsCold = async (ids: string[]): Promise<Map<string, ColdKind>> => {
  if (!ids.length) return new Map();
  const { data, error } = await db.from("products").select("id, cold_chain").in("id", ids).not("cold_chain", "is", null);
  if (error) throw error;
  return new Map(((data ?? []) as { id: string; cold_chain: ColdKind }[]).map((r) => [r.id, r.cold_chain]));
};

// ---------------------------------------------------------------------------------------------
// 2-day slot view
// ---------------------------------------------------------------------------------------------
export interface CalendarSlot {
  day: string;
  slot_start: string;
  slot_end: string;
  cutoff_at: string;
  capacity: number;
  used: number;
  booked: number;
  offered: boolean;
  reason: string | null;
  riders: number;
  packers: number;
  rostered: { rider_id: string; name: string | null; vehicle_type: string }[];
  orders: { id: string; order_number: string; status: string; rider_id: string | null }[];
  plan: { id: string; status: "draft" | "released"; travel: "osrm" | "straight_line"; release_at: string } | null;
}
export interface TwoDayCalendar {
  store_id: string;
  from: string;
  days: number;
  slots_from_roster: boolean;
  slots: CalendarSlot[];
}
export const twoDayCalendar = (storeId: string, from: string, days: number) =>
  rpc<TwoDayCalendar>("admin_two_day_calendar", { p_store_id: storeId, p_from: from, p_days: days });

// ---------------------------------------------------------------------------------------------
// Shops (Partner area)
// ---------------------------------------------------------------------------------------------
export interface ShopExtras {
  paused_until: string | null;
  item_check: boolean;
  opens_at: string;
  closes_at: string;
  alert_checked_at: string | null;
  alert_checked_by_name: string | null;
  holidays: { day: string; note: string | null }[];
}
export interface Clawback {
  id: string;
  order_id: string | null;
  order_number: string;
  amount: number;
  items: { name: string; unit_label: string; quantity: number }[];
  status: "open" | "waived" | "settled";
  note: string | null;
  created_at: string;
  decided_at: string | null;
  store_id?: string;
  store_name?: string;
  store_code?: string;
  ticket_id?: string | null;
  ticket_number?: string | null;
  decided_by_name?: string | null;
}

export const shops = {
  extras: (storeId: string) => rpc<ShopExtras>("partner_shop_extras", { p_store_id: storeId }),
  update: (storeId: string, settings: Record<string, unknown>) => rpc<null>("partner_update_shop", { p_store_id: storeId, p_settings: settings }),
  /** minutes: 30 or 60; null for the rest of the day. */
  pause: (storeId: string, minutes: 30 | 60 | null) => rpc<string>("partner_pause_shop", { p_store_id: storeId, p_minutes: minutes }),
  resume: (storeId: string) => rpc<null>("partner_resume_shop", { p_store_id: storeId }),
  holiday: (storeId: string, day: string, on: boolean, note?: string) => rpc<null>("partner_set_holiday", { p_store_id: storeId, p_day: day, p_on: on, p_note: note ?? null }),
  alertChecked: (storeId: string) => rpc<null>("partner_alert_check_done", { p_store_id: storeId }),
  itemUnavailable: (orderItemId: string, found: number) => rpc<{ total: number; refunded: number }>("partner_item_unavailable", { p_order_item_id: orderItemId, p_found: found }),
  clawbacks: (storeId: string) => rpc<Clawback[]>("partner_clawbacks", { p_store_id: storeId }),
};

export const clawbacks = {
  list: (status: "open" | "waived" | "settled" | null) => rpc<Clawback[]>("admin_clawbacks", { p_status: status }),
  decide: (id: string, status: "open" | "waived" | "settled", note?: string) => rpc<null>("admin_decide_clawback", { p_id: id, p_status: status, p_note: note ?? null }),
};

// ---------------------------------------------------------------------------------------------
// Sounds: a low beep for a wrong item, a short tick for a match (Web Audio, no files).
// ---------------------------------------------------------------------------------------------
export const beep = (kind: "ok" | "wrong") => {
  // The Console's one audio context (lib/live.ts), so "Turn on sounds" covers these too.
  const ctx = consoleAudio();
  if (!ctx) return;
  void ctx.resume().catch(() => undefined);
  const tone = (freq: number, at: number, length: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === "wrong" ? "square" : "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.25, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + length + 0.01);
  };
  const t = ctx.currentTime;
  if (kind === "ok") tone(1320, t, 0.08);
  else [0, 0.22, 0.44].forEach((d) => tone(220, t + d, 0.18));
};
