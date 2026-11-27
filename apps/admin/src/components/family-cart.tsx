"use client";

import { createFamilyCartApi, describeFamilyCartError, type FamilyCartSettings } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ChangeEvent } from "react";

import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { SettingChanges, settingChangesKey } from "./setting-changes";
import { Button, Card, Field, Spinner, fmtDate } from "./ui";

// familycart build (0122): the family cart's limits. Fixed settings the team controls (not AI),
// built once here so Console 2 has them too. Only counts are shown: who is in which family is theirs.

const api = createFamilyCartApi(supabase);
const key = ["family-cart-settings"] as const;

/** Settings > Family cart: most people in a family, days an invite link works, most lines on a list. */
export function FamilyCartSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: key, queryFn: api.settings, enabled: admin });
  if (!admin) return null;
  return (
    <Card title="Family cart">
      <p className="mb-3 text-xs text-muted">
        Everyone at home adds to one list; the person who started it checks and pays. They invite the others with a link they share on WhatsApp or any
        app. Members see each other&rsquo;s first names only.
      </p>
      {q.isLoading ? <Spinner /> : q.data ? <FamilyCartForm key={q.data.updated_at} v={q.data} /> : <p className="text-sm text-danger-ink">{describeFamilyCartError(q.error)}</p>}
    </Card>
  );
}

const inRange = (s: string, lo: number, hi: number) => /^\d{1,3}$/.test(s) && Number(s) >= lo && Number(s) <= hi;

function FamilyCartForm({ v }: { v: FamilyCartSettings }) {
  const qc = useQueryClient();
  const [members, setMembers] = useState(String(v.max_members));
  const [days, setDays] = useState(String(v.invite_days));
  const [lines, setLines] = useState(String(v.max_lines));
  const ok = inRange(members, 2, 20) && inRange(days, 1, 30) && inRange(lines, 10, 200);
  const changed = Number(members) !== v.max_members || Number(days) !== v.invite_days || Number(lines) !== v.max_lines;
  const save = useMutation({
    mutationFn: () => api.saveSettings({ max_members: Number(members), invite_days: Number(days), max_lines: Number(lines) }),
    onSuccess: (s) => { qc.setQueryData(key, s); void qc.invalidateQueries({ queryKey: settingChangesKey("family_cart") }); },
  });
  const digits = (set: (s: string) => void) => (e: ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/\D/g, "").slice(0, 3));
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Most people in a family (2-20)" inputMode="numeric" value={members} onChange={digits(setMembers)} error={inRange(members, 2, 20) ? null : "2 to 20"} />
        <Field label="Days an invite link works (1-30)" inputMode="numeric" value={days} onChange={digits(setDays)} error={inRange(days, 1, 30) ? null : "1 to 30"} />
        <Field label="Most items on a list (10-200)" inputMode="numeric" value={lines} onChange={digits(setLines)} error={inRange(lines, 10, 200) ? null : "10 to 200"} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!ok || !changed} onClick={() => save.mutate()}>Save</Button>
        {save.error ? <span className="text-sm text-danger-ink">{describeFamilyCartError(save.error)}</span> : null}
        <span className="text-xs text-muted">
          {v.households} family cart{v.households === 1 ? "" : "s"}, {v.members} people
          {v.updated_by_name ? ` · last changed by ${v.updated_by_name}, ${fmtDate(v.updated_at)}` : ""}
        </span>
      </div>
      <p className="text-xs text-muted">Families already bigger than a new limit keep everyone; links already shared keep their date.</p>
      <SettingChanges setting="family_cart" className="" />
    </div>
  );
}
