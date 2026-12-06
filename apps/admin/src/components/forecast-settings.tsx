"use client";

import type { ForecastSettings } from "@ration/api";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { AiBadge, Button, Card, Field, Spinner } from "@/components/ui";
import { describeError } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { SettingChanges } from "./setting-changes";

// forecast build (0188, point 147): Settings > Stock and freshness > "Forecast: month start and festivals". The
// demand forecast (AI, Off until switched on) lifts days 1 to N of each month and a festival's own items in the
// days before it by these values until it has learned the real lift from orders (3 months for the month start, a
// year for festivals). The forecast only serves: a person still decides every order to a supplier.
const db = supabase as unknown as SupabaseClient;
const KEY = ["forecast-settings"] as const;

const forecastSettings = {
  get: async (): Promise<ForecastSettings> => {
    const { data, error } = await db.rpc("admin_forecast_settings");
    if (error) throw error;
    return data as ForecastSettings;
  },
  set: async (patch: Partial<Record<FieldKey, number>>): Promise<ForecastSettings> => {
    const { data, error } = await db.rpc("admin_set_forecast_settings", { p: patch });
    if (error) throw error;
    return data as ForecastSettings;
  },
};

type FieldKey = "month_start_days" | "month_start_pct" | "festival_days" | "festival_pct" | "learn_month_days" | "learn_festival_days";
const FIELDS: { key: FieldKey; label: string; hint: string }[] = [
  { key: "month_start_days", label: "Month start: days 1 to", hint: "1 to 10 (salary days; the monthly ration)" },
  { key: "month_start_pct", label: "Month start: more by (%)", hint: "until learned; 0 to 200" },
  { key: "festival_days", label: "Festival: days before it", hint: "the festival's own items; 1 to 14" },
  { key: "festival_pct", label: "Festival: more by (%)", hint: "until learned; 0 to 400" },
  { key: "learn_month_days", label: "Learn the month start after (days)", hint: "of a store's orders; 90 is 3 months" },
  { key: "learn_festival_days", label: "Learn festivals after (days)", hint: "and last year's day in the calendar; 365 is a year" },
];

const describe = (e: unknown) => (/BAD_VALUE/.test(String((e as { message?: string })?.message ?? e)) ? "A number is outside what is allowed (see each hint)." : describeError(e));

export function ForecastSettingsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: forecastSettings.get });
  const [typed, setTyped] = useState<Partial<Record<FieldKey, string>>>({});
  const save = useMutation({
    mutationFn: () => forecastSettings.set(Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, Number(String(v).trim())]))),
    onSuccess: (v) => {
      qc.setQueryData(KEY, v);
      setTyped({});
    },
  });
  return (
    <Card title="Forecast: month start and festivals">
      <p className="mb-3 text-xs text-muted">
        <AiBadge /> The demand forecast (<Link href="/reports/forecast" className="font-bold text-primary-ink">Reports &gt; Forecast</Link>) expects more on the first days of the month and more of a festival&apos;s own items (Catalogue &gt; Festivals) in the days before it. It starts from these values and learns the real lift from orders once there is enough history. It feeds What to buy and the low-stock levels; it orders nothing.
      </p>
      {q.isLoading ? <Spinner /> : q.error ? <p className="text-sm text-danger-ink">{describe(q.error)}</p> : q.data ? (
        <>
          <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            {FIELDS.map((f) => (
              <div key={f.key}>
                <Field label={f.label} inputMode="numeric" value={typed[f.key] ?? String(q.data[f.key])} onChange={(e) => setTyped({ ...typed, [f.key]: e.target.value.replace(/[^\d.]/g, "") })} />
                <p className="mt-0.5 text-[11px] text-muted">{f.hint}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-3">
            <Button disabled={!Object.keys(typed).length} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
            {Object.keys(typed).length ? <Button variant="ghost" onClick={() => setTyped({})}>Cancel</Button> : null}
            {save.error ? <p className="text-xs text-danger-ink">{describe(save.error)}</p> : null}
          </div>
          <p className="mt-2 text-xs text-muted">Used from the next forecast (every night, or Refresh now on the forecast page).</p>
        </>
      ) : null}
      <SettingChanges setting="forecast" />
    </Card>
  );
}
