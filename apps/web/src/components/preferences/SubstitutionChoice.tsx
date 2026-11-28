"use client";

import { DEFAULT_PREFERENCES, SUBSTITUTION_LABEL, type CustomerPreferences, type SubstitutionMode } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { preferencesApi, queryKeys } from "@/lib/api";
import { useWalletOn } from "@/lib/wallet";
import { useAuth } from "@/stores/auth";

/** What to do if an item runs out: saved for every order (changeable any time). */
export function SubstitutionChoice({ title = "If an item runs out" }: { title?: string }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const prefs = useQuery({ queryKey: queryKeys.preferences(userId), queryFn: preferencesApi.get, enabled: !!userId });
  const current = prefs.data ?? DEFAULT_PREFERENCES;
  const walletOn = useWalletOn();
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
      <legend className="text-card-title font-extrabold">{title}</legend>
      <div className="mt-2 space-y-2">
        {(Object.keys(SUBSTITUTION_LABEL) as SubstitutionMode[]).map((m) => (
          <label key={m} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${current.substitution_mode === m ? "border-primary-ink bg-mint" : "border-line"}`}>
            <input type="radio" name="substitution" className="mt-1 accent-primary" checked={current.substitution_mode === m} onChange={() => save.mutate({ ...current, substitution_mode: m })} />
            <span><span className="block text-body font-semibold">{SUBSTITUTION_LABEL[m]}</span><span className="block text-caption text-muted">{hint(m)}</span></span>
          </label>
        ))}
      </div>
      {/* Money back goes back to how the customer paid; "use my wallet by default" is in the wallet's
          settings (Account), shown only while the Wallet switch is On (0114). */}
      <p className="mt-3 text-caption text-muted">Money back for missing items and cancellations goes back to how you paid{walletOn ? ", or to your RationMart wallet if you chose that in your wallet settings" : ""}.</p>
      {save.isError ? <p className="mt-1 text-caption text-danger-ink">Could not save your choice.</p> : null}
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
    <label className="mt-3 flex items-center gap-2 text-body text-muted">
      <input type="checkbox" className="h-4 w-4 accent-primary" checked={!!on.data} onChange={(e) => toggle.mutate(e.target.checked)} />
      Never replace this item if it runs out
    </label>
  );
}
