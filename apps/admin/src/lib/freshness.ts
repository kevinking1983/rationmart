"use client";

import { errorMessage } from "@ration/api";
import type { SupabaseClient } from "@supabase/supabase-js";

import { describeError } from "./api";
import { supabase } from "./supabase";

// Freshness (0130): the expiry typed at packing for short-life items, throwing out spoiled or
// expired stock by batch, the Freshness and wastage report and its settings. Fixed rules the team
// sets in Settings, not AI. The functions are newer than the generated types: an untyped client,
// with the shapes written out below.
const db = supabase as unknown as SupabaseClient;

const rpc = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const PHOTO_BUCKET = "wastage-photos";

// ---------------------------------------------------------------------------------------------
// Dates: the packer types DD/MM/YYYY (India), the database takes YYYY-MM-DD
// ---------------------------------------------------------------------------------------------
/** Today in India as YYYY-MM-DD. */
export const indiaToday = (now = new Date()): string => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/** "2026-12-05" → "05/12/2026". */
export const toDmy = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

/**
 * The expiry from what the packer typed: a day (with the month chosen beside it, "YYYY-MM"), or a
 * whole date "DD/MM/YYYY" (also "DD-MM-YY", "DD.MM.YYYY"). Null when it is not a real date.
 */
export const parseExpiry = (typed: string, month: string): string | null => {
  const t = typed.trim();
  let d: number, m: number, y: number;
  const full = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (full) {
    d = Number(full[1]);
    m = Number(full[2]);
    y = Number(full[3].length === 2 ? `20${full[3]}` : full[3]);
  } else if (/^\d{1,2}$/.test(t) && /^\d{4}-\d{2}$/.test(month)) {
    d = Number(t);
    y = Number(month.slice(0, 4));
    m = Number(month.slice(5, 7));
  } else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
};

/** The month choices for the quick date field: this month first, then the next eleven. */
export const monthChoices = (today = indiaToday()): { value: string; label: string }[] => {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m + i, 1));
    const value = d.toISOString().slice(0, 7);
    return { value, label: `${value.slice(5, 7)}/${value.slice(0, 4)}` };
  });
};

/** Days between two YYYY-MM-DD dates. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** "5 days left", "Expires today", "1 day left". */
export const daysLeftText = (days: number) => (days <= 0 ? "Expires today" : days === 1 ? "1 day left" : `${days} days left`);

// ---------------------------------------------------------------------------------------------
// Expiry at packing
// ---------------------------------------------------------------------------------------------
export type ExpiryOutcome = "matched" | "filled" | "mismatch" | "no_batch_date";
export interface LineExpiry {
  batch_id: string | null;
  batch_code: string | null;
  expiry_date: string;
  days_left: number;
  quantity: number;
  outcome: ExpiryOutcome;
  batch_expiry: string | null;
}
export interface ExpiryAnswer {
  result: "matched";
  order_item_id: string;
  name: string;
  expiry_date: string;
  days_left: number;
  outcome: ExpiryOutcome;
  batch_code: string | null;
  batch_expiry: string | null;
  covered: number;
  quantity: number;
  complete: boolean;
}

export const expiries = {
  /** batchId null: the next batch the stock rules take; quantity null: the rest of the line. */
  type: (orderItemId: string, expiry: string, batchId: string | null = null, quantity: number | null = null) =>
    rpc<ExpiryAnswer>("check_item_expiry", { p_order_item_id: orderItemId, p_expiry: expiry, p_batch_id: batchId, p_quantity: quantity }),
  clear: (orderItemId: string) => rpc<null>("check_item_expiry_clear", { p_order_item_id: orderItemId }),
};

// ---------------------------------------------------------------------------------------------
// Throw out
// ---------------------------------------------------------------------------------------------
export type WasteReason = "spoiled" | "expired" | "damaged" | "other";
export const REASON_LABEL: Record<WasteReason, string> = { spoiled: "Spoiled", expired: "Expired", damaged: "Damaged", other: "Other" };

export interface ThrowOutItem {
  product_id: string;
  name: string;
  unit_label: string;
  item_code: string | null;
  /** A loose basin (stock of a loose item, in its base unit). */
  loose: boolean;
  units_left: number;
  batches: number;
  oldest_at: string;
}
export interface ThrowOutBatch {
  batch_id: string;
  batch_code: string | null;
  received_at: string;
  expiry_date: string | null;
  quantity_left: number;
  expired: boolean;
  days_held: number;
  supplier: string | null;
}
export interface ThrowOutRow {
  id: string;
  recorded_at: string;
  store: string;
  store_id: string;
  product: string;
  unit_label: string;
  item_code: string | null;
  batch_code: string | null;
  arrived_at: string;
  expiry_date: string | null;
  quantity: number;
  reason: WasteReason;
  note: string | null;
  photo_path: string | null;
  days_held: number;
  recorded_by_name: string | null;
}

export const throwOuts = {
  items: (storeId: string, search: string) => rpc<ThrowOutItem[]>("staff_throw_out_items", { p_store_id: storeId, p_search: search || null }),
  batches: (storeId: string, productId: string) => rpc<ThrowOutBatch[]>("staff_throw_out_batches", { p_store_id: storeId, p_product_id: productId }),
  record: (batchId: string, quantity: number, reason: WasteReason, note: string | null, photoPath: string | null) =>
    rpc<{ id: string; reason: WasteReason; days_held: number; quantity_left: number; short_for_orders?: number }>("staff_throw_out", {
      p_batch_id: batchId, p_quantity: quantity, p_reason: reason, p_note: note, p_photo_path: photoPath,
    }),
  recent: (storeId: string | null, limit = 30) => rpc<ThrowOutRow[]>("staff_throw_outs", { p_store_id: storeId, p_limit: limit }),
  /** The photo goes to our own storage, in the store's folder (only its staff and admins read it). */
  uploadPhoto: async (storeId: string, file: File): Promise<string> => {
    const type = file.type || "image/jpeg";
    const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : type === "image/heic" ? "heic" : "jpg";
    const path = `${storeId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await db.storage.from(PHOTO_BUCKET).upload(path, file, { contentType: type });
    if (error) throw error;
    return path;
  },
  photoUrl: async (path: string): Promise<string> => {
    const { data, error } = await db.storage.from(PHOTO_BUCKET).createSignedUrl(path, 600);
    if (error) throw error;
    return data.signedUrl;
  },
};

// ---------------------------------------------------------------------------------------------
// Report and settings
// ---------------------------------------------------------------------------------------------
interface WasteSplit {
  units: number;
  value: number;
  avg_days_held: number | null;
  spoiled: number;
  expired: number;
  damaged: number;
  other: number;
}
export interface FreshnessReport {
  from: string;
  to: string;
  near_expiry_days: number;
  wasted: WasteSplit & { throw_outs: number; spoiled_value: number; expired_value: number; damaged_value: number; other_value: number };
  by_item: (WasteSplit & { product_id: string; name: string; unit_label: string; item_code: string | null })[];
  by_store: (WasteSplit & { store_id: string; name: string; code: string })[];
  by_supplier: (WasteSplit & { supplier_id: string | null; name: string; avg_days_left_at_sale: number | null })[];
  weekly: { week: string; units: number; value: number; spoiled: number; expired: number; damaged: number; other: number }[];
  sold: { lines: number; units: number; avg_days_left: number | null; near_units: number; mismatches: number; filled: number };
  sold_by_item: { product_id: string; name: string; unit_label: string; item_code: string | null; units: number; avg_days_left: number | null; min_days_left: number; near_units: number; mismatches: number }[];
  near_expiry: { typed_at: string; order_id: string; order_number: string; store: string; product: string; unit_label: string; expiry_date: string; days_left: number; quantity: number }[];
  mismatches: { typed_at: string; order_id: string; order_number: string; store: string; product: string; unit_label: string; batch_code: string | null; batch_expiry: string | null; expiry_date: string; typed_by_name: string | null }[];
  rows: {
    recorded_at: string; store: string; store_code: string; product: string; unit_label: string; item_code: string | null; batch_code: string | null;
    supplier: string | null; arrived_at: string; expiry_date: string | null; days_held: number; reason: WasteReason; note: string | null;
    quantity: number; value: number; photo_path: string | null; recorded_by_name: string | null;
  }[];
  sold_rows: {
    typed_at: string; order_number: string; store: string; product: string; unit_label: string; item_code: string | null; batch_code: string | null;
    supplier: string | null; quantity: number; expiry_date: string; batch_expiry: string | null; days_left: number; outcome: ExpiryOutcome; typed_by_name: string | null;
  }[];
}

export const freshnessReport = (from: string, to: string, storeId: string | null, supplierId: string | null) =>
  rpc<FreshnessReport>("admin_freshness_report", { p_from: from, p_to: to, p_store_id: storeId, p_supplier_id: supplierId });

export interface FreshnessSettings {
  short_life_days: number;
  near_expiry_days: number;
  updated_at: string;
  updated_by_name: string | null;
  kinds_with_shelf_life: number;
  short_life_kinds: number;
}
export const freshnessSettings = {
  get: () => rpc<FreshnessSettings>("admin_freshness_settings"),
  update: (shortLifeDays: number, nearExpiryDays: number) =>
    rpc<FreshnessSettings>("admin_update_freshness_settings", { p_short_life_days: shortLifeDays, p_near_expiry_days: nearExpiryDays }),
};

/** Plain words for this area's refusals, then the Console's general ones. */
export const describeFreshnessError = (e: unknown): string => {
  const m = errorMessage(e);
  const left = /^MORE_THAN_LEFT:(\d+)$/.exec(m);
  if (left) return `Only ${left[1]} left in this batch.`;
  const map: Record<string, string> = {
    EXPIRY_REQUIRED: "Type the expiry printed on the pack.",
    EXPIRY_PASSED: "That date has passed: this one has expired. Put it aside for Throw out and take a fresh one.",
    EXPIRY_TOO_FAR: "That date is more than two years away. Check the day, month and year on the pack.",
    NO_EXPIRY_NEEDED: "This item does not need its expiry typed.",
    TOO_MANY_UNITS: "That is more units than the line has. Lower the units, or Clear dates and type them again.",
    BATCH_NOT_ACTIVE: "This batch is blocked or written off already: an admin handles it in Batches and expiry.",
    NOT_EXPIRED_YET: "This batch's expiry has not passed yet. Choose Spoiled, Damaged or Other.",
    NOTE_REQUIRED: "Say what happened (a few words) for Other.",
    NOT_A_RATION_LOCATION: "Throw out is for RATION dark stores and godowns.",
    INVALID_QUANTITY: "Enter how many units, 1 or more.",
    BAD_REQUEST: "Check the details and try again.",
  };
  if (map[m]) return map[m];
  if (/mime type|Payload too large|exceeded the maximum/i.test(m)) return "Attach a JPG, PNG or WebP photo under 8 MB.";
  return describeError(e);
};
