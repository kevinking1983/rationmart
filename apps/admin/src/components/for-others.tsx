"use client";

import { createForOthersApi, describeForOthersError, type ForOthersSettings } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Field, Spinner, fmtDate } from "./ui";

// forothers build (0120): Settings > Order for someone else. Fixed rules the team controls (not AI),
// built once here so Console 2 has them too.

const api = createForOthersApi(supabase);
const key = ["for-others-settings"] as const;

export function ForOthersSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: key, queryFn: api.admin.settings, enabled: admin });
  if (!admin) return null;
  return (
    <Card title="Order for someone else">
      <p className="mb-3 text-xs text-muted">
        At checkout customers choose who an order is for: themselves, family or someone else. When they pick a new address farther than the
        distance below from every saved address of their own, checkout asks &ldquo;Is this order for someone else?&rdquo;. Customers share an
        order (or ask someone for their location) through WhatsApp or any app; the receiver opens the link in the RationMart app. Riders see
        &ldquo;For someone else&rdquo; with the receiver&rsquo;s and the orderer&rsquo;s numbers only until the order is delivered.
      </p>
      {q.isLoading ? <Spinner /> : q.data ? <ForOthersForm key={q.data.updated_at} v={q.data} /> : <p className="text-sm text-danger-ink">{describeForOthersError(q.error)}</p>}
    </Card>
  );
}

const inRange = (v: string, min: number, max: number) => /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max;

function ForOthersForm({ v }: { v: ForOthersSettings }) {
  const qc = useQueryClient();
  const [metres, setMetres] = useState(String(v.new_address_m));
  const [shareHours, setShareHours] = useState(String(v.share_hours));
  const [requestHours, setRequestHours] = useState(String(v.location_request_hours));
  const ok = inRange(metres, 50, 5000) && inRange(shareHours, 1, 168) && inRange(requestHours, 1, 168);
  const changed = metres !== String(v.new_address_m) || shareHours !== String(v.share_hours) || requestHours !== String(v.location_request_hours);
  const save = useMutation({
    mutationFn: () => api.admin.save({ new_address_m: Number(metres), share_hours: Number(shareHours), location_request_hours: Number(requestHours) }),
    onSuccess: (s) => qc.setQueryData(key, s),
  });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Ask when a new address is farther than (m)" inputMode="numeric" value={metres} onChange={(e) => setMetres(e.target.value.trim())} error={inRange(metres, 50, 5000) ? null : "50 to 5,000 m."} />
        <Field label="Shared order links work after delivery for (hours)" inputMode="numeric" value={shareHours} onChange={(e) => setShareHours(e.target.value.trim())} error={inRange(shareHours, 1, 168) ? null : "1 to 168 hours."} />
        <Field label="Location request links work for (hours)" inputMode="numeric" value={requestHours} onChange={(e) => setRequestHours(e.target.value.trim())} error={inRange(requestHours, 1, 168) ? null : "1 to 168 hours."} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!changed || !ok} onClick={() => save.mutate()}>Save</Button>
        {save.error ? <span className="text-sm text-danger-ink">{describeForOthersError(save.error)}</span> : null}
        {v.updated_by_name ? <span className="text-xs text-muted">Last changed by {v.updated_by_name}, {fmtDate(v.updated_at)}</span> : null}
      </div>
      <SettingChanges setting="for_others" className="" />
    </div>
  );
}
