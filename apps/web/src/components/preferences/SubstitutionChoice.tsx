"use client";

import { DEFAULT_PREFERENCES, REFUND_TO_LABEL, SUBSTITUTION_LABEL, type CustomerPreferences, type SubstitutionMode } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { preferencesApi, queryKeys } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/** What to do if an item runs out: saved for every order (changeable any time). */
export function SubstitutionChoice({ title = "If an item runs out" }: { title?: string }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const prefs = useQuery({ queryKey: queryKeys.preferences(userId), queryFn: preferencesApi.get, enabled: !!userId });
  const current = prefs.data ?? DEFAULT_PREFERENCES;
  const save = useMutation({
    mutationFn: (next: CustomerPreferences) => preferencesApi.save(next),
    onMutate: (next) => qc.setQueryData(queryKeys.preferences(userId), next),
    onSettled: () => void qc.invalidateQueries({ queryKey: queryKeys.preferences(userId) }),
  });
  if (!userId) return null;
  const hint = (m: SubstitutionMode) =>
    m === "call_me" ? "The store calls you before changing anything"
      : m === "replace_similar" ? `Same item in another size or brand${current.same_brand_only ? ", same brand only" : ""}. You never pay more than for the original`
        : "You are not charged for it";
  return (
    <fieldset>
      <legend className="font-semibold">{title}</legend>
      <div className="mt-2 space-y-2">
        {(Object.keys(SUBSTITUTION_LABEL) as SubstitutionMode[]).map((m) => (
          <label key={m} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${current.substitution_mode === m ? "border-primary bg-primary-tint" : "border-border"}`}>
            <input type="radio" name="substitution" className="mt-1 accent-primary" checked={current.substitution_mode === m} onChange={() => save.mutate({ ...current, substitution_mode: m })} />
            <span><span className="block text-sm font-semibold">{SUBSTITUTION_LABEL[m]}</span><span className="block text-xs text-muted">{hint(m)}</span></span>
          </label>
        ))}
      </div>
      <p className="mt-3 text-sm font-semibold">Money back on paid orders (missing items, cancellations)</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {(["original", "wallet"] as const).map((r) => (
          <label key={r} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${(current.refund_to ?? "original") === r ? "border-primary bg-primary-tint" : "border-border"}`}>
            <input type="radio" name="refund_to" className="accent-primary" checked={(current.refund_to ?? "original") === r} onChange={() => save.mutate({ ...current, refund_to: r })} />
            {REFUND_TO_LABEL[r]}
          </label>
        ))}
      </div>
      {save.isError ? <p className="mt-1 text-xs text-danger">Could not save your choice.</p> : null}
    </fieldset>
  );
}

/** "If this runs out, don't replace it": kept in What RATION remembers. */
export function NeverReplace({ productId }: { productId: string }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const key = queryKeys.neverSubstitute(userId, productId);
  const on = useQuery({ queryKey: key, queryFn: () => preferencesApi.neverSubstitute(productId), enabled: !!userId });
  const toggle = useMutation({
    mutationFn: (v: boolean) => preferencesApi.setNeverSubstitute(productId, v),
    onMutate: (v) => qc.setQueryData(key, v),
    onSettled: () => { void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: queryKeys.memory(userId) }); },
  });
  if (!userId) return null;
  return (
    <label className="mt-3 flex items-center gap-2 text-sm text-muted">
      <input type="checkbox" className="h-4 w-4 accent-primary" checked={!!on.data} onChange={(e) => toggle.mutate(e.target.checked)} />
      Never replace this item if it runs out
    </label>
  );
}
