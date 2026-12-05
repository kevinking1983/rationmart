"use client";

import { DEFAULT_PREFERENCES, WALLET_OFF_CUSTOMER, WALLET_STORE_CREDIT, describeWalletError, type CustomerPreferences } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Card, formatDate } from "@/components/ui";
import { preferencesApi, profileApi, queryKeys } from "@/lib/api";
import { useWalletOn } from "@/lib/wallet";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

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
        <p className="text-caption font-extrabold uppercase tracking-wide text-gold-on-green">{word("common.rationmartWallet")}</p>
        <p className="text-display font-black">{formatInr(profile.wallet_balance)}</p>
        <p className="text-body text-on-primary-muted">{word("wallet.useItAtCheckout")}</p>
        <p className="mt-1 text-caption text-on-primary-muted">{WALLET_STORE_CREDIT}</p>
      </Card>
      <RefundDefault />
      <Card>
        <h2 className="text-card-title font-extrabold">{word("wallet.walletActivity")}</h2>
        <ul className="mt-2 divide-y divide-line-soft">
          {(wallet.data ?? []).map((t) => (
            <li key={t.id} className="flex items-center justify-between py-2 text-body">
              <span><span className="block font-medium">{KIND[t.kind] ?? t.kind}</span><span className="text-caption text-muted">{t.note ?? ""} · {formatDate(t.created_at)}</span></span>
              <span className={`font-bold ${t.amount >= 0 ? "text-mint-ink" : ""}`}>{t.amount >= 0 ? "+" : "-"}{formatInr(Math.abs(t.amount))}</span>
            </li>
          ))}
          {wallet.data?.length === 0 ? <li className="py-4 text-center text-body text-muted">{word("common.noWalletActivityYet")}</li> : null}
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
      <h2 className="text-card-title font-extrabold">{word("wallet.walletSettings")}</h2>
      <label className="mt-2 flex cursor-pointer items-start gap-3 text-body">
        <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={walletDefault} disabled={!prefs.data || save.isPending}
          onChange={(e) => save.mutate({ ...current, refund_to: e.target.checked ? "wallet" : "original" })} />
        <span>
          <span className="block font-semibold">{word("common.useMyWalletBy")}</span>
          <span className="block text-caption text-muted">
            {word("wallet.automaticRefundsAnItem")}
          </span>
          {current.refund_to_set_at ? <span className="block text-caption text-muted">{word("wallet.chosenOn")}{formatDate(current.refund_to_set_at)}.</span> : null}
        </span>
      </label>
      {save.isError ? <p className="mt-1 text-caption text-danger-ink">{describeWalletError(save.error) ? WALLET_OFF_CUSTOMER : word("wallet.couldNotSaveYour")}</p> : null}
    </Card>
  );
}
