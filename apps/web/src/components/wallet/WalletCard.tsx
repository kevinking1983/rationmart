"use client";

import { DEFAULT_PREFERENCES, WALLET_OFF_CUSTOMER, WALLET_STORE_CREDIT, describeWalletError, type CustomerPreferences } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Card, formatDate } from "@/components/ui";
import { preferencesApi, profileApi, queryKeys } from "@/lib/api";
import { useWalletOn } from "@/lib/wallet";
import { useAuth } from "@/stores/auth";

const KIND: Record<string, string> = { refund: "Refund", referral: "Referral reward", cashback: "Cashback", order_debit: "Order payment", adjustment: "Adjustment", penalty: "Penalty: failed delivery", dues: "Dues paid", admin_credit: "Credit from RationMart" };

/**
 * Account > the RATION wallet (0114): balance, the store-credit line, the wallet settings ("use my
 * wallet by default", with when it was chosen) and the activity. Nothing shows while the Wallet switch
 * is Off.
 */
export function WalletCard() {
  const on = useWalletOn();
  const profile = useAuth((s) => s.profile);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const wallet = useQuery({ queryKey: queryKeys.wallet(userId), queryFn: profileApi.walletTransactions, enabled: !!userId && on });
  if (!on || !profile) return null;
  return (
    <>
      <Card tone="deep">
        <p className="text-caption font-extrabold uppercase tracking-wide text-gold-on-green">RationMart wallet</p>
        <p className="text-display font-black">{formatInr(profile.wallet_balance)}</p>
        <p className="text-body text-on-primary-muted">Use it at checkout. Refunds come here only when you choose it.</p>
        <p className="mt-1 text-caption text-on-primary-muted">{WALLET_STORE_CREDIT}</p>
      </Card>
      <RefundDefault />
      <Card>
        <h2 className="text-card-title font-extrabold">Wallet activity</h2>
        <ul className="mt-2 divide-y divide-line-soft">
          {(wallet.data ?? []).map((t) => (
            <li key={t.id} className="flex items-center justify-between py-2 text-body">
              <span><span className="block font-medium">{KIND[t.kind] ?? t.kind}</span><span className="text-caption text-muted">{t.note ?? ""} · {formatDate(t.created_at)}</span></span>
              <span className={`font-bold ${t.amount >= 0 ? "text-mint-ink" : ""}`}>{t.amount >= 0 ? "+" : "-"}{formatInr(Math.abs(t.amount))}</span>
            </li>
          ))}
          {wallet.data?.length === 0 ? <li className="py-4 text-center text-body text-muted">No wallet activity yet.</li> : null}
        </ul>
      </Card>
    </>
  );
}

/** Wallet settings: automatic refunds (missing items, cancellations, failed deliveries) to the wallet only when the customer ticks it. */
function RefundDefault() {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const prefs = useQuery({ queryKey: queryKeys.preferences(userId), queryFn: preferencesApi.get, enabled: !!userId });
  const current = prefs.data ?? DEFAULT_PREFERENCES;
  const save = useMutation({
    mutationFn: (next: CustomerPreferences) => preferencesApi.save(next),
    onSettled: () => void qc.invalidateQueries({ queryKey: queryKeys.preferences(userId) }),
  });
  const walletDefault = (current.refund_to ?? "original") === "wallet";
  return (
    <Card>
      <h2 className="text-card-title font-extrabold">Wallet settings</h2>
      <label className="mt-2 flex cursor-pointer items-start gap-3 text-body">
        <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={walletDefault} disabled={!prefs.data || save.isPending}
          onChange={(e) => save.mutate({ ...current, refund_to: e.target.checked ? "wallet" : "original" })} />
        <span>
          <span className="block font-semibold">Use my wallet by default</span>
          <span className="block text-caption text-muted">
            Automatic refunds (an item missing at packing, a cancelled order, a failed delivery) go to your wallet at once. Unticked, they go back to how you paid
            (UPI, card or bank, in 5 to 7 working days). For a help request you are always asked.
          </span>
          {current.refund_to_set_at ? <span className="block text-caption text-muted">Chosen on {formatDate(current.refund_to_set_at)}.</span> : null}
        </span>
      </label>
      {save.isError ? <p className="mt-1 text-caption text-danger-ink">{describeWalletError(save.error) ? WALLET_OFF_CUSTOMER : "Could not save your choice."}</p> : null}
    </Card>
  );
}
