"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { NeedsYouToday, ServerSetup, SetupWaiting } from "./needs-words";
import { supabase } from "./supabase";

// needs build (0178; review points 211 and 209): "Needs you today" (the morning page) and "Built, waiting for
// you" (the Console home page). Both only read; a person does each thing on its own page. Built once here, so
// Console 2 has them too.
const db = supabase as unknown as SupabaseClient;

const rpc = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const needsKey = (storeId: string | null) => ["needs-you-today", storeId ?? ""] as const;
export const setupKey = ["setup-waiting"] as const;
export const serverSetupKey = ["server-setup"] as const;

export const needs = {
  today: (storeId: string | null) => rpc<NeedsYouToday>("admin_needs_you_today", { p_store_id: storeId }),
  setup: () => rpc<SetupWaiting>("admin_setup_waiting"),
  /** The server's part (Edge Function setup-status): keys as present or missing, functions deployed. */
  server: async (): Promise<ServerSetup> => {
    const { data, error } = await db.functions.invoke<ServerSetup>("setup-status", { body: {} });
    if (error || !data) throw error ?? new Error("No answer");
    return data;
  },
};

/** A database without 0178 (an older system): the cards stay away. */
export const notThereYet = (e: unknown): boolean =>
  /admin_needs_you_today|admin_setup_waiting|PGRST202|does not exist|Could not find the function/i.test(
    String((e as { message?: string })?.message ?? e) + String((e as { code?: string })?.code ?? ""),
  );
