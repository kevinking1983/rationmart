"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { CloseDayBoard, CloseDayStatus, DayClose } from "./close-day-words";
import { supabase } from "./supabase";

// closeday build (0187; review point 146): Close the day for each store. A record only: closing changes no order,
// stock or money. Built once here, so Console 2 has it too.
const db = supabase as unknown as SupabaseClient;

const rpc = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const closeDayKey = (storeId: string) => ["close-day", storeId] as const;
export const closeBoardKey = (day: string | null) => ["close-day-board", day ?? ""] as const;
export const closeSettingsKey = ["close-day-settings"] as const;

export const closeDay = {
  /** One store's day: closed or not, the open lines now, yesterday and the last two weeks (its staff, or an admin). */
  status: (storeId: string) => rpc<CloseDayStatus>("close_day_status", { p_store_id: storeId }),
  /** Close the store's day; a note is needed when lines are open. */
  close: (storeId: string, note: string) => rpc<DayClose>("close_store_day", { p_store_id: storeId, p_note: note.trim() || null }),
  /** Each store on a day, yesterday by default (admins). */
  board: (day: string | null) => rpc<CloseDayBoard>("admin_close_day_board", { p_day: day }),
  settings: () => rpc<{ alert_at: string; started_on: string; updated_at: string; updated_by_name: string | null }>("admin_close_day_settings"),
  setAlertAt: (hhmm: string) => rpc<{ alert_at: string }>("admin_set_close_day_settings", { p_alert_at: hhmm }),
};

/** A database without 0187 (an older system): the cards stay away. */
export const closeDayNotThereYet = (e: unknown): boolean =>
  /close_day_status|admin_close_day_board|admin_close_day_settings|PGRST202|Could not find the function/i.test(
    String((e as { message?: string })?.message ?? e) + String((e as { code?: string })?.code ?? ""),
  );
