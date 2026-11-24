"use client";

import type { PromoSection } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Checkbox, Field } from "@/components/ui";
import { admin, qk } from "@/lib/api";

/** What coupons and banners share (0087): dates, and who they reach. Empty means everyone. */
export interface PromoReach {
  starts_at: string | null;
  ends_at: string | null;
  store_ids: string[];
  pincodes: string[];
  sections: PromoSection[];
  /** Coupons: first order only; banners: customers with no order yet. */
  new_customers: boolean;
  inactive_days: number | null;
}

const SECTIONS: [PromoSection, string][] = [["ten_min", "10 min"], ["two_day", "2 day"], ["b2b", "B2B"]];

/** ISO time to the date-and-time box (the admin's own clock) and back. */
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

/** "From ... until ..." in words for a list. */
export const promoDates = (starts: string | null, ends: string | null) => {
  const f = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  const now = Date.now();
  const state = starts && Date.parse(starts) > now ? "starts later" : ends && Date.parse(ends) < now ? "ended" : "running";
  if (!starts && !ends) return "Always";
  return `${starts ? `From ${f(starts)}` : "Now"}${ends ? ` until ${f(ends)}` : ""} (${state})`;
};

/** Who it reaches, in words. */
export const promoReachText = (r: Pick<PromoReach, "store_ids" | "pincodes" | "sections" | "new_customers" | "inactive_days">, storeName: (id: string) => string, newLabel: string) => {
  const parts: string[] = [];
  if (r.store_ids.length) parts.push(r.store_ids.map(storeName).join(", "));
  if (r.pincodes.length) parts.push(`PIN ${r.pincodes.join(", ")}`);
  if (r.sections.length) parts.push(r.sections.map((s) => SECTIONS.find((x) => x[0] === s)?.[1] ?? s).join(", "));
  if (r.new_customers) parts.push(newLabel);
  if (r.inactive_days) parts.push(`no order for ${r.inactive_days} days`);
  return parts.length ? parts.join(" · ") : "Everyone";
};

/** The dates and targeting fields of the coupon and banner forms. */
export function PromoTargeting({ value, onChange, newLabel }: { value: PromoReach; onChange: (v: PromoReach) => void; newLabel: string }) {
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const set = (patch: Partial<PromoReach>) => onChange({ ...value, ...patch });
  // The PIN codes as typed (a trailing comma stays while typing the next one).
  const [pins, setPins] = useState(value.pincodes.join(", "));
  return (
    <div className="space-y-3 rounded-lg border border-border p-3 md:col-span-3">
      <p className="text-xs text-muted">It switches on and off by itself on these dates (blank: from now, no end). Leave the rest empty to reach everyone; each choice narrows it.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Starts" type="datetime-local" value={toLocal(value.starts_at)} onChange={(e) => set({ starts_at: fromLocal(e.target.value) })} />
        <Field label="Ends" type="datetime-local" value={toLocal(value.ends_at)} onChange={(e) => set({ ends_at: fromLocal(e.target.value) })} />
      </div>
      <div>
        <p className="mb-1 text-sm">Stores (none ticked: every store)</p>
        <div className="flex max-h-32 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">
          {(stores.data ?? []).map((s) => (
            <Checkbox key={s.id} label={`${s.name} (${s.code})`} checked={value.store_ids.includes(s.id)}
              onChange={(e) => set({ store_ids: e.target.checked ? [...value.store_ids, s.id] : value.store_ids.filter((x) => x !== s.id) })} />
          ))}
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="PIN codes (comma separated; blank: every area)" value={pins}
          onChange={(e) => { setPins(e.target.value); set({ pincodes: e.target.value.split(/[\s,]+/).map((x) => x.trim()).filter((x) => /^[1-9]\d{5}$/.test(x)) }); }} placeholder="500081, 500032" />
        <Field label="Only customers with no order for (days; blank: anyone)" value={value.inactive_days === null ? "" : String(value.inactive_days)}
          onChange={(e) => set({ inactive_days: e.target.value.trim() === "" ? null : Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) })} inputMode="numeric" />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <span className="text-sm">Sections:</span>
        {SECTIONS.map(([k, l]) => (
          <Checkbox key={k} label={l} checked={value.sections.includes(k)} onChange={(e) => set({ sections: e.target.checked ? [...value.sections, k] : value.sections.filter((x) => x !== k) })} />
        ))}
        <Checkbox label={newLabel} checked={value.new_customers} onChange={(e) => set({ new_customers: e.target.checked })} />
      </div>
    </div>
  );
}
