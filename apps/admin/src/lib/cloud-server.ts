"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "./supabase";

// Production on the cloud server (0115): the fixed laptop rule for the customers' AI buttons, and the
// backups the owner's PC copies. Admins only (the database checks it on every call).
const db = supabase as unknown as SupabaseClient;

export interface ServerSettings {
  laptop_ai_rule: boolean;
  laptop_ai_features: string[];
  backup_copy_warn_days: number;
  /** runner build (0164): warn when no backup was made for this many hours (0 = off). Older databases leave it out. */
  backup_made_warn_hours?: number;
}

export interface ServerStatus {
  settings: ServerSettings;
  laptop_ai: {
    /** False until the server's check has run once (the laptop itself, the test system). */
    checked: boolean;
    up: boolean;
    checked_at: string | null;
    changed_at: string | null;
    other_providers: string[];
    /** The features hidden from customers right now. */
    hidden: string[];
  };
  customer_features: { key: string; name: string; mode: string; route: string[] }[];
  backups: {
    warn_days: number;
    /** Backups made on the Linux server wait for the PC's copy; on the laptop they do not. */
    expects_copies: boolean;
    last_made_name: string | null;
    last_made_at: string | null;
    last_copied_name: string | null;
    last_copied_made_at: string | null;
    last_copied_at: string | null;
    copied_to: string | null;
    warn: boolean;
    /** runner build (0164): the newest backup made is older than made_warn_hours (a nightly backup failed). */
    made_warn?: boolean;
    made_warn_hours?: number;
  };
}

export const serverStatusKey = ["server-status"] as const;

export const serverStatus = async (): Promise<ServerStatus> => {
  const { data, error } = await db.rpc("admin_server_status");
  if (error) throw error;
  return data as ServerStatus;
};

export const saveServerSettings = async (patch: Partial<ServerSettings>): Promise<ServerStatus> => {
  const { data, error } = await db.rpc("admin_server_settings_set", { p_patch: patch });
  if (error) throw error;
  return data as ServerStatus;
};

/** A database without 0115 (an older system): the card and the warning stay away. */
export const notThereYet = (e: unknown): boolean => /admin_server_status|PGRST202|does not exist|Could not find the function/i.test(String((e as { message?: string; code?: string })?.message ?? e) + String((e as { code?: string })?.code ?? ""));

export const describeServerError = (e: unknown): string => {
  const m = String((e as { message?: string })?.message ?? e);
  if (m.includes("FORBIDDEN")) return "Only admins can change this.";
  if (m.includes("BAD_SETTING")) return "That value is not allowed (warning days: 1 to 30).";
  return "Could not save. Try again.";
};
