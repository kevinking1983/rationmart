"use client";

import { createVegHomeAdminApi, type VegHomeSettings } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { admin as adminApi, describeError, qk } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { SettingChanges, settingChangesKey } from "./setting-changes";
import { Button, Card, Select, Spinner, fmtDate } from "./ui";

// veg build (0180, point 136): "My home is vegetarian". Customers choose it in What RationMart remembers;
// here the team sees the numbers and keeps the list of shelves without food (their items with no veg mark
// are not non-veg). A fixed rule the team controls, built once here so Console 2 has it too.

const api = createVegHomeAdminApi(supabase);
const KEY = ["veg-home-settings"] as const;

const n = (x: number) => x.toLocaleString("en-IN");

/** Settings > Vegetarian home: the counts and the shelves without food. */
export function VegHomeSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: KEY, queryFn: api.settings, enabled: admin });
  if (!admin) return null;
  return (
    <Card title="Vegetarian home">
      <p className="mb-3 text-xs text-muted">
        Customers who choose &ldquo;My home is vegetarian&rdquo; see non-veg items at the bottom or not at all: on Home, in categories, search, suggestions,
        reminders and the smart monthly list. An item with no veg mark counts as non-veg, unless it is on a shelf without food below. Not used at B2B shops.
      </p>
      {q.isLoading ? <Spinner /> : q.data ? <VegHomeForm key={q.data.updated_at} v={q.data} /> : <p className="text-sm text-danger-ink">{describeError(q.error)}</p>}
    </Card>
  );
}

function VegHomeForm({ v }: { v: VegHomeSettings }) {
  const qc = useQueryClient();
  const categories = useQuery({ queryKey: qk.categories, queryFn: adminApi.categories.list });
  const [slugs, setSlugs] = useState(v.no_food.map((s) => s.slug));
  const [pick, setPick] = useState("");
  const save = useMutation({
    mutationFn: () => api.save(slugs),
    onSuccess: (s) => { qc.setQueryData(KEY, s); void qc.invalidateQueries({ queryKey: settingChangesKey("veg_home") }); },
  });
  const names = new Map([...(categories.data ?? []).map((c) => [c.slug, c.name] as const), ...v.no_food.map((s) => [s.slug, s.name ?? s.slug] as const)]);
  const open = (categories.data ?? []).filter((c) => !slugs.includes(c.slug));
  const changed = [...slugs].sort().join() !== v.no_food.map((s) => s.slug).sort().join();
  return (
    <div className="space-y-3">
      <ul className="grid gap-1 text-sm sm:grid-cols-2">
        <li>{n(v.products)} products in the catalogue</li>
        <li>{n(v.non_veg)} marked non-veg</li>
        <li>{n(v.no_mark)} without a veg mark, {n(v.no_mark_food)} of them counted as non-veg</li>
        <li>Customers: {n(v.customers.bottom)} at the bottom, {n(v.customers.hide)} hide completely</li>
      </ul>
      <div>
        <p className="mb-1 text-xs font-bold text-muted">Shelves without food (and everything under them)</p>
        {!slugs.length ? <p className="text-sm text-muted">None: every item without a veg mark counts as non-veg.</p> : (
          <ul className="flex flex-wrap gap-2">
            {slugs.map((s) => (
              <li key={s} className="flex items-center gap-1 rounded-full border border-line px-3 py-1 text-sm">
                {names.get(s) ?? s}
                <button type="button" className="ml-1 font-bold text-muted hover:text-danger-ink" aria-label={`Remove ${names.get(s) ?? s}`} onClick={() => setSlugs(slugs.filter((x) => x !== s))}>×</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Select label="Add a shelf without food" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Choose a category…</option>
          {open.map((c) => <option key={c.id} value={c.slug}>{c.parent_id ? "— " : ""}{c.name}</option>)}
        </Select>
        <Button type="button" variant="secondary" disabled={!pick} onClick={() => { setSlugs([...slugs, pick]); setPick(""); }}>Add</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!changed} onClick={() => save.mutate()}>Save</Button>
        {save.error ? <span className="text-sm text-danger-ink">{describeError(save.error)}</span> : null}
        <span className="text-xs text-muted">Last changed {fmtDate(v.updated_at)}</span>
      </div>
      <SettingChanges setting="veg_home" className="" />
    </div>
  );
}
