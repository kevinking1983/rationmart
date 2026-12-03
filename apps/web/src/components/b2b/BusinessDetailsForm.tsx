"use client";

import {
  BUSINESS_TYPES,
  businessDetailsProblem,
  clockWords,
  DAY_SHORT,
  describeBusinessDetailsError,
  emptyBusinessDetails,
  GST_STATES,
  GSTIN_EXAMPLE,
  HALF_HOURS,
  stateName,
  tidyGstin,
  type BusinessDetails,
  type BusinessProfile,
  type BusinessType,
} from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Card, Tag, TextField } from "@/components/ui";
import { b2bOrdersApi, queryKeys } from "@/lib/api";
import { useBusinessProfile } from "@/lib/b2b";
import { useAuth } from "@/stores/auth";

/** The saved details as the form starts (a business saved before 0151 brings its name and GSTIN). */
export const fromSaved = (x: BusinessProfile | null | undefined): BusinessDetails => {
  const base = emptyBusinessDetails();
  if (!x) return base;
  return {
    business_name: x.business_name ?? "",
    gstin: x.gstin ?? "",
    legal_name: x.legal_name ?? "",
    business_type: (x.business_type as BusinessType | null) ?? null,
    billing_same: x.billing_same ?? true,
    billing_line: x.billing_line ?? "",
    billing_city: x.billing_city ?? "",
    billing_pincode: x.billing_pincode ?? "",
    billing_state: x.billing_state ?? (x.gstin ? x.gstin.slice(0, 2) : null),
    receiving_days: x.receiving_days?.length ? x.receiving_days : base.receiving_days,
    receiving_times: x.receiving_times?.length ? x.receiving_times : base.receiving_times,
  };
};

const selectClass = "h-12 w-full rounded-xl border border-line bg-card px-3 text-body text-ink outline-none focus:border-primary-ink";

/**
 * b2border build (0151): the business form (the B2B-Business mockup). Business name and GSTIN (as
 * today, checked with its check character), the legal name, a must-fill type of business, the billing
 * address (or the delivery address), the state (it must match the GSTIN) and the receiving hours. The
 * same form opens from the Business gate (first time), the checkout's "Your business" card and
 * Account › Business details. Saved on the server only; nothing of it is kept in the browser.
 */
export function BusinessDetailsForm({ onSaved, submitLabel = "Save" }: { onSaved?: () => void; submitLabel?: string }) {
  const saved = useBusinessProfile();
  if (saved.isLoading) return null;
  if (saved.isError || !saved.isSuccess) {
    return (
      <Card>
        <p className="text-body text-muted">
          Could not load your business details. Check your internet connection.{" "}
          <button type="button" className="cursor-pointer text-primary-ink underline" onClick={() => void saved.refetch()}>Try again</button>
        </p>
      </Card>
    );
  }
  return <Form initial={fromSaved(saved.data)} onSaved={onSaved} submitLabel={submitLabel} />;
}

function Form({ initial, onSaved, submitLabel }: { initial: BusinessDetails; onSaved?: () => void; submitLabel: string }) {
  const qc = useQueryClient();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const [d, setD] = useState<BusinessDetails>(initial);
  const [done, setDone] = useState(false);
  const set = (patch: Partial<BusinessDetails>) => {
    setDone(false);
    setD((v) => ({ ...v, ...patch }));
  };

  const save = useMutation({
    mutationFn: async () => {
      const problem = businessDetailsProblem({ ...d, gstin: tidyGstin(d.gstin ?? "") });
      if (problem) throw new Error(problem);
      try {
        await b2bOrdersApi.saveBusinessDetails(d);
      } catch (e) {
        throw new Error(describeBusinessDetailsError(e));
      }
    },
    onSuccess: async () => {
      setDone(true);
      await qc.invalidateQueries({ queryKey: queryKeys.business(userId) });
      // The wholesale shops open with the saved GSTIN and type; the delivery times follow the hours.
      await qc.invalidateQueries({ queryKey: ["retailers"] });
      await qc.invalidateQueries({ queryKey: ["b2b-times"] });
      onSaved?.();
    },
  });

  const toggleDay = (day: number) => set({ receiving_days: d.receiving_days.includes(day) ? d.receiving_days.filter((x) => x !== day) : [...d.receiving_days, day].sort() });
  const setTime = (i: number, end: "from" | "to", v: string) => set({ receiving_times: d.receiving_times.map((t, n) => (n === i ? { ...t, [end]: v } : t)) });
  const matches = !!d.billing_state && tidyGstin(d.gstin ?? "").slice(0, 2) === d.billing_state;

  return (
    <Card>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} noValidate>
        <div>
          <h2 className="text-card-title font-extrabold">Your business</h2>
          <p className="text-caption text-muted">Saved once; every Business order and tax invoice uses it.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Business name" name="business_name" value={d.business_name} onChange={(e) => set({ business_name: e.target.value })} maxLength={120} />
          <TextField label="GSTIN" name="gstin" placeholder={`For example ${GSTIN_EXAMPLE}`} autoComplete="off" value={d.gstin ?? ""} maxLength={20}
            onChange={(e) => {
              const g = e.target.value.toUpperCase();
              // The state follows a GSTIN typed in full, until the business chooses another.
              const code = tidyGstin(g).slice(0, 2);
              set({ gstin: g, ...(tidyGstin(g).length === 15 && !d.billing_state && /^\d{2}$/.test(code) ? { billing_state: code } : {}) });
            }} />
        </div>
        <p className="text-caption text-muted">B2B orders are billed with GST, so the shop needs your GSTIN (15 letters and numbers, on your GST certificate).</p>
        <TextField label="Legal name, as on the GST certificate" name="legal_name" value={d.legal_name ?? ""} onChange={(e) => set({ legal_name: e.target.value })} maxLength={160} />

        <fieldset>
          <legend className="flex items-center gap-2 text-label font-extrabold text-ink">Type of business <Tag label="Must fill" tone="gold" /></legend>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Type of business">
            {BUSINESS_TYPES.map((t) => {
              const on = d.business_type === t.value;
              return (
                <button key={t.value} type="button" role="radio" aria-checked={on} onClick={() => set({ business_type: t.value })}
                  className={`min-h-10 cursor-pointer rounded-full border px-3 text-label ${on ? "border-primary-ink bg-mint font-extrabold text-primary-ink" : "border-line bg-card text-ink hover:bg-sunken"}`}>
                  {t.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-label font-extrabold text-ink">Billing address</legend>
          <p className="text-caption text-muted">Printed on every tax invoice.</p>
          <label className="flex cursor-pointer items-center gap-2 text-label">
            <input type="checkbox" className="h-5 w-5 accent-primary" checked={d.billing_same} onChange={(e) => set({ billing_same: e.target.checked })} />
            Same as the delivery address
          </label>
          {d.billing_same ? null : (
            <>
              <TextField label="Shop, building and street" name="billing_line" value={d.billing_line ?? ""} onChange={(e) => set({ billing_line: e.target.value })} maxLength={200} />
              <div className="grid grid-cols-2 gap-3">
                <TextField label="City" name="billing_city" value={d.billing_city ?? ""} onChange={(e) => set({ billing_city: e.target.value })} maxLength={80} />
                <TextField label="PIN code" name="billing_pincode" inputMode="numeric" value={d.billing_pincode ?? ""} onChange={(e) => set({ billing_pincode: e.target.value.replace(/\D/g, "") })} maxLength={6} />
              </div>
            </>
          )}
          <label className="block space-y-1">
            <span className="text-label font-extrabold text-ink">State</span>
            <select value={d.billing_state ?? ""} onChange={(e) => set({ billing_state: e.target.value || null })} className={selectClass}>
              <option value="">Choose your state</option>
              {GST_STATES.map((st) => <option key={st.code} value={st.code}>{st.name} ({st.code})</option>)}
            </select>
          </label>
          {matches ? <p className="text-caption text-muted">Matches your GSTIN ({d.billing_state} is {stateName(d.billing_state)}). The invoice&apos;s place of supply comes from the delivery address.</p> : null}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-label font-extrabold text-ink">Receiving hours</legend>
          <p className="text-caption text-muted">We deliver only inside these hours. Checkout and standing orders offer times inside them.</p>
          <div className="flex flex-wrap gap-1.5" aria-label="Days">
            {DAY_SHORT.map((label, i) => {
              const on = d.receiving_days.includes(i + 1);
              return (
                <button key={label} type="button" role="checkbox" aria-checked={on} onClick={() => toggleDay(i + 1)}
                  className={`min-h-10 min-w-12 cursor-pointer rounded-xl border px-2 text-label ${on ? "border-primary-ink bg-mint font-extrabold text-primary-ink" : "border-line bg-card text-ink hover:bg-sunken"}`}>
                  {label}
                </button>
              );
            })}
          </div>
          {d.receiving_times.map((t, i) => (
            <div key={i} className="flex items-center gap-2">
              <select aria-label="From" value={t.from} onChange={(e) => setTime(i, "from", e.target.value)} className={selectClass}>
                {HALF_HOURS.map((h) => <option key={h} value={h}>{clockWords(h)}</option>)}
              </select>
              <span className="text-label">to</span>
              <select aria-label="Until" value={t.to} onChange={(e) => setTime(i, "to", e.target.value)} className={selectClass}>
                {HALF_HOURS.map((h) => <option key={h} value={h}>{clockWords(h)}</option>)}
              </select>
              {d.receiving_times.length > 1 ? (
                <button type="button" aria-label="Remove this time" className="h-10 cursor-pointer rounded-full px-2 text-muted hover:bg-sunken"
                  onClick={() => set({ receiving_times: d.receiving_times.filter((_, n) => n !== i) })}>✕</button>
              ) : null}
            </div>
          ))}
          {d.receiving_times.length < 3 ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => set({ receiving_times: [...d.receiving_times, { from: "14:00", to: "17:00" }] })}>+ Add another time</Button>
          ) : null}
        </fieldset>

        {save.error ? <p className="text-body text-danger-ink" role="alert">{save.error instanceof Error ? save.error.message : "Could not save"}</p> : null}
        {done ? <p className="text-body text-mint-ink" role="status">✓ Saved. Every Business order and tax invoice uses these details.</p> : null}
        <Button type="submit" full loading={save.isPending}>{submitLabel}</Button>
      </form>
    </Card>
  );
}
