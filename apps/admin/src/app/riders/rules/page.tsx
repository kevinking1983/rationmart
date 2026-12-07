"use client";

import { createTwoDayApi, describeTwoDayError, type DeliveryRules } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { BusyRulesCard } from "@/components/busy";
import { DoorRulesCard } from "@/components/door";
import { RiderRulesCard } from "@/components/riders-app";
import { CashRulesCard } from "@/components/cash";
import { OpsReportRulesCard } from "@/components/rider-report";
import { SettingChanges } from "@/components/setting-changes";
import { TwoDayRulesCard } from "@/components/two-day-order";
import { PageHead } from "@/components/page-head";
import { Button, Card, Checkbox, Field, Spinner, fmtDate } from "@/components/ui";
import { describeError } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

const twoDay = createTwoDayApi(supabase);
const rulesError = (e: unknown) => describeTwoDayError(e) ?? describeError(e);

type NumKey = { [K in keyof DeliveryRules]-?: DeliveryRules[K] extends number ? K : never }[keyof DeliveryRules];
type TimeKey = "cutoff_time" | "release_time";
type Row = { key: NumKey | TimeKey; label: string; unit?: string };

const GROUPS: { title: string; hint: string; rows: Row[] }[] = [
  {
    title: "Vehicles",
    hint: "The most a vehicle carries on one trip, and how many drops it makes in a 3-hour slot (longer slots get more in proportion).",
    rows: [
      { key: "bike_max_kg", label: "Bike, most weight", unit: "kg" },
      { key: "bike_drops", label: "Bike, drops per 3 hours" },
      { key: "auto_max_kg", label: "Auto, most weight", unit: "kg" },
      { key: "auto_drops", label: "Auto, drops per 3 hours" },
      { key: "van_max_kg", label: "Van, most weight", unit: "kg" },
      { key: "van_drops", label: "Van, drops per 3 hours" },
    ],
  },
  {
    title: "Weight and bulky orders",
    hint: "An item's weight comes from its unit (5 kg, 500 g, 1 L). Items sold by the piece or pack count the fallback weight each. Bulky orders count as more than one drop.",
    rows: [
      { key: "item_fallback_kg", label: "Fallback weight per item", unit: "kg" },
      { key: "bulky_two_kg", label: "Counts as 2 drops above", unit: "kg" },
      { key: "bulky_three_kg", label: "Counts as 3 drops above", unit: "kg" },
    ],
  },
  // heavy build (0150): the heavy-order rule (a fixed rule, not AI).
  {
    title: "Heavy orders",
    hint: "The order's weight comes from each product's weight, else its unit (5 kg, 500 g); items with neither are left out and the weight reads \"about\". Above this weight the delivery partner's floor, lift and weight line turns gold, and the order goes first to a free rider with an auto or a van (Riders: Vehicles and work). With none free nearby it goes to the usual rider and the order gets a note.",
    rows: [
      { key: "heavy_order_kg", label: "Heavy order above", unit: "kg" },
    ],
  },
  {
    title: "2-day slots",
    hint: "A slot takes the smallest of: the rostered riders' drops, packing (packers x orders per hour x slot hours) and the slot's own cap, times the share offered. A day's slots close at the cut-off the day before.",
    rows: [
      { key: "pack_orders_per_hour", label: "Orders one packer packs in an hour" },
      { key: "fill_pct", label: "Share of capacity offered", unit: "%" },
      { key: "few_left_pct", label: "Show \"Few left\" below", unit: "%" },
      { key: "cutoff_time", label: "Bookings close the day before at" },
    ],
  },
  {
    title: "2-day plan",
    hint: "The plan is made at the cut-off and goes to the riders at the release time, unless staff release it earlier. Plans use the road map on the PC only: while it is off or down no plan is saved or released, admins get an alert, and the plan is tried again while the slot has none.",
    rows: [
      { key: "release_time", label: "Plan goes to riders the day before at" },
      { key: "pickup_lead_min", label: "Riders leave the godown before the slot", unit: "min" },
      { key: "stop_min", label: "Minutes at each stop", unit: "min" },
      { key: "area_radius_m", label: "Area radius for grouping orders", unit: "m" },
      { key: "avg_speed_kmh", label: "Average speed without the road map", unit: "km/h" },
      { key: "road_factor", label: "Road factor without the road map" },
      { key: "conflict_min", label: "Riders doing both: no 10-minute orders before a 2-day pickup", unit: "min" },
    ],
  },
  {
    title: "10-minute grouping",
    hint: "When orders from one store are ready or packing with drops close together and in the same direction, one rider takes them on one trip, only if every order still arrives by its promised time.",
    rows: [
      { key: "group_max", label: "Most orders on one trip" },
      { key: "group_extra_min", label: "Most extra minutes for an order already on the trip", unit: "min" },
      { key: "group_radius_m", label: "Drops at most this far apart", unit: "m" },
      { key: "group_angle_deg", label: "Same direction: within", unit: "degrees" },
      { key: "group_wait_min", label: "Minutes to wait for an order still packing", unit: "min" },
    ],
  },
];

const shown = (r: DeliveryRules, k: NumKey | TimeKey) => (k === "cutoff_time" || k === "release_time" ? String(r[k]).slice(0, 5) : String(r[k]));

export default function DeliveryRulesPage() {
  const qc = useQueryClient();
  const admin = isAdmin(useAuth((s) => s.profile));
  const rules = useQuery({ queryKey: ["delivery-rules"], queryFn: twoDay.rules });
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (patch: Partial<DeliveryRules>) => twoDay.setRules(patch),
    onSuccess: (r) => { qc.setQueryData(["delivery-rules"], r); setEdit(null); setError(null); setDone("Saved."); },
    onError: (e) => { setDone(null); setError(rulesError(e)); },
  });
  const r = rules.data;
  if (rules.isLoading) return <Spinner />;
  if (rules.error || !r) return <p className="text-sm text-danger-ink">{rules.error ? rulesError(rules.error) : "Not available."}</p>;

  const submit = () => {
    if (!edit) return;
    const patch: Record<string, number | string> = {};
    for (const [k, v] of Object.entries(edit)) {
      if (k === "cutoff_time" || k === "release_time") {
        if (!/^\d{1,2}:\d{2}$/.test(v.trim())) return setError("Write times as HH:MM, for example 20:00.");
        patch[k] = v.trim();
      } else {
        if (v.trim() === "" || !Number.isFinite(Number(v))) return setError("Enter every value as a number.");
        patch[k] = Number(v);
      }
    }
    save.mutate(patch as Partial<DeliveryRules>);
  };

  return (
    <div className="space-y-4">
      <div>
        <PageHead crumbs={[{ label: "Riders", href: "/riders" }]} title="Delivery rules" sub={<>
          Fixed rules for rider limits, 2-day slots, the nightly plan, 10-minute grouping and busy times. They apply from the next booking or plan.
          {r.updated_by_name ? ` Last changed by ${r.updated_by_name}${r.updated_at ? `, ${fmtDate(r.updated_at)}` : ""}.` : ""}
        </>} actions={admin && !edit ? (
          <Button variant="secondary" onClick={() => { setDone(null); setEdit(Object.fromEntries(GROUPS.flatMap((g) => g.rows.map((row) => [row.key, shown(r, row.key)])))); }}>Change rules</Button>
        ) : null} />
        <SettingChanges setting="delivery_rules" className="mt-2" />
      </div>
      {/* Mockup: the five cards under one Change rules on the left; the cards with their own Change in a second column. */}
      <div className="grid items-start gap-4 xl:grid-cols-2">
      <div className="min-w-0 space-y-4">
      <p className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-muted">Orders and vehicles (one &ldquo;Change rules&rdquo;)</p>
      {GROUPS.map((g) => (
        <Card key={g.title} title={g.title}>
          <p className="mb-3 text-xs text-muted">{g.hint}</p>
          {g.title === "10-minute grouping" ? (
            <div className="mb-3">
              <Checkbox label="Group 10-minute orders on one trip" checked={r.group_on} disabled={!admin || save.isPending}
                        onChange={(e) => save.mutate({ group_on: e.target.checked })} />
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            {g.rows.map((row) => (
              <div key={row.key}>
                {edit ? (
                  <Field label={`${row.label}${row.unit ? ` (${row.unit})` : ""}`} value={edit[row.key] ?? ""} inputMode={row.key.endsWith("_time") ? "text" : "decimal"}
                         onChange={(e) => setEdit({ ...edit, [row.key]: e.target.value })} />
                ) : (
                  <p className="text-sm"><span className="text-muted">{row.label}: </span><span className="font-semibold">{shown(r, row.key)}{row.unit ? ` ${row.unit}` : ""}</span></p>
                )}
              </div>
            ))}
          </div>
        </Card>
      ))}
      {edit ? (
        <div className="flex gap-3">
          <Button loading={save.isPending} onClick={submit}>Save rules</Button>
          <Button variant="ghost" onClick={() => { setEdit(null); setError(null); }}>Cancel</Button>
        </div>
      ) : null}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      {done ? <p className="text-sm text-mint-ink">{done}</p> : null}
      </div>
      <div className="min-w-0 space-y-4">
      <p className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-muted">Each card has its own &ldquo;Change&rdquo;</p>
      <BusyRulesCard admin={admin} />
      <DoorRulesCard admin={admin} />
      {/* twoday build (0194): slot change, redelivery fee and the delivery window. */}
      <TwoDayRulesCard admin={admin} />
      <RiderRulesCard admin={admin} />
      {/* cash build (0171): the rider cash limit, the store alert amount and the two handover times. */}
      <CashRulesCard admin={admin} />
      {/* opsreports build (0179): the "reached the store" distance of the rider scorecard (and the 2-day bag size). */}
      <OpsReportRulesCard />
      </div>
      </div>
    </div>
  );
}
