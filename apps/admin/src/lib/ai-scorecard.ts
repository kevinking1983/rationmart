"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "./supabase";

// admin_ai_scorecard (migration 0091) is newer than the generated types: an untyped call, with its row written out.
const db = supabase as unknown as SupabaseClient;

/** One assistant (AI feature) in the period: the same definitions as ai/service/scorecard.py. */
export interface AiScorecardRow {
  feature: string;
  name: string;
  /** Suggestions made in the period (tasks). */
  suggestions: number;
  /** Share answered (not failed): the assistant did its part. 0 to 1. */
  task_completion: number;
  /** Share a person decided (accepted, edited or rejected). */
  decided: number;
  /** Of those decided, share accepted or edited (the person used it); null when none was decided. */
  acceptance: number | null;
  /** Of those decided, share accepted as suggested. */
  accepted_unchanged: number | null;
  /** The model's answer time, median, milliseconds. */
  ai_ms_median: number | null;
  /** A person's time from suggestion to decision, median, minutes. */
  decide_min_median: number | null;
  /** Rejections with a note (the person said what was wrong), per 100 suggestions. */
  complaints_per_100: number;
  /** aiwait build (0196): share nobody decided within Settings' days (marked Expired). 0 to 1. */
  expired: number;
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

/** The AI scorecard for the last `days` days (admins only; FORBIDDEN otherwise). */
export const aiScorecard = async (days: number): Promise<AiScorecardRow[]> => {
  const { data, error } = await db.rpc("admin_ai_scorecard", { p_days: days });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    feature: String(r.feature),
    name: String(r.name ?? r.feature),
    suggestions: Number(r.suggestions ?? 0),
    task_completion: num(r.task_completion) ?? 0,
    decided: num(r.decided) ?? 0,
    acceptance: num(r.acceptance),
    accepted_unchanged: num(r.accepted_unchanged),
    ai_ms_median: num(r.ai_ms_median),
    decide_min_median: num(r.decide_min_median),
    complaints_per_100: num(r.complaints_per_100) ?? 0,
    expired: num(r.expired) ?? 0,
  }));
};

/** The figures as the page shows them (and as ai/service/scorecard.py's report writes them). */
export const scorecardText = {
  pct: (v: number | null): string => (v === null ? "—" : `${Math.round(v * 100)} %`),
  seconds: (ms: number | null): string => (ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`),
  minutes: (m: number | null): string => (m === null ? "—" : m >= 120 ? `${(m / 60).toFixed(1)} h` : `${m.toFixed(1)} min`),
};
