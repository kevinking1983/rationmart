"use client";

// aiwait build (0196, review point 149): Console > AI > Waiting for you and its setting. The functions are newer
// than the generated types: untyped calls, with their rows written out in ai-waiting-words.ts.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { AiWaiting } from "./ai-waiting-words";
import { supabase } from "./supabase";

const db = supabase as unknown as SupabaseClient;

export const AI_WAITING_KEY = ["ai-waiting"] as const;

/** Every AI suggestion waiting for a staff decision (admins; FORBIDDEN otherwise). */
export const aiWaiting = async (): Promise<AiWaiting> => {
  const { data, error } = await db.rpc("admin_ai_waiting");
  if (error) throw error;
  return data as AiWaiting;
};

/** Settings: the days before a suggestion nobody decided is marked Expired (3 to 90; BAD_DAYS otherwise). */
export const setAiWaitingDays = async (days: number): Promise<{ expire_days: number; updated_at: string }> => {
  const { data, error } = await db.rpc("admin_set_ai_waiting_settings", { p_expire_days: days });
  if (error) throw error;
  return data as { expire_days: number; updated_at: string };
};
