"use client";

import { DUES_PAID_VIA_LABEL, DUES_REASON_LABEL, DUES_STATUS_LABEL, describeDoorError, penaltyLines, type Dues } from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { PageHead } from "@/components/account/parts";
import { Button, Card, Spinner, formatDate } from "@/components/ui";
import { doorApi, duesKey, useMyDues } from "@/lib/door";
import { openDuesCheckout, usePaymentOptions } from "@/lib/payments";
import { useWalletOn } from "@/lib/wallet";
import { useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

/**
 * Dues (0073): a penalty for an order the customer could not be reached for, or refused at the
 * door, that the refund did not cover. Cash on delivery is off until they are paid: online
 * (Cashfree) or from the RATION wallet.
 */
export default function DuesPage() {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const balance = useAuth((s) => s.profile?.wallet_balance ?? 0);
  const refreshProfile = useAuth((s) => s.refreshProfile);
  const options = usePaymentOptions();
  // Paying from the wallet only while the Wallet switch is On (0114).
  const walletOn = useWalletOn();
  const dues = useMyDues();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = () => {
    void qc.invalidateQueries({ queryKey: duesKey(userId) });
    void refreshProfile();
  };
  const online = useMutation({
    mutationFn: async (d: Dues) => {
      setError(null);
      const r = await doorApi.customer.payOnline(d.id);
      if (r.checkout) await openDuesCheckout(r.checkout);
      return doorApi.customer.checkOnline(d.id);
    },
    onSuccess: (r) => setMessage(r.status === "paid" ? "Paid. Cash on delivery is back once nothing else is due." : r.payment === "pending" ? "Your payment is still being confirmed. Do not pay again: check here in a few minutes." : "The payment did not go through. You can try again."),
    onError: (e) => setError(describeDoorError(e)),
    onSettled: done,
  });
  const wallet = useMutation({
    mutationFn: (d: Dues) => doorApi.customer.payFromWallet(d.id),
    onSuccess: () => setMessage("Paid from your RationMart wallet."),
    onError: (e) => setError(describeDoorError(e)),
    onSettled: done,
  });

  if (dues.isLoading || !userId) return <div className="py-20 text-center"><Spinner /></div>;
  const d = dues.data;
  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title="Dues" back="/account" />
      <p className="text-muted">{d?.cod_blocked ? `Cash on delivery is off until ${formatInr(d.open_total)} is paid. It comes back as soon as you pay.` : "Nothing is due. Cash on delivery is on."}</p>
      {message ? <p className="text-body text-mint-ink">{message}</p> : null}
      {error ? <p className="text-body text-danger-ink">{error}</p> : null}
      {(d?.dues ?? []).map((x) => (
        <Card key={x.id}>
          <div className="flex items-center justify-between">
            <h2 className="text-card-title font-extrabold">Order #{x.order_number}</h2>
            <span className={`text-body font-semibold ${x.status === "open" ? "text-danger-ink" : "text-mint-ink"}`}>{DUES_STATUS_LABEL[x.status]}</span>
          </div>
          <p className="text-body text-muted">{DUES_REASON_LABEL[x.reason]} · {formatDate(x.created_at)}</p>
          <dl className="mt-2 space-y-1 text-body">
            {penaltyLines(x.breakdown).map((l) => <div key={l.label} className="flex justify-between"><dt>{l.label}</dt><dd>{formatInr(l.amount)}</dd></div>)}
            <div className="flex justify-between font-semibold"><dt>Penalty</dt><dd>{formatInr(x.amount)}</dd></div>
          </dl>
          {x.from_refund > 0 ? <p className="mt-1 text-body text-muted">{formatInr(x.from_refund)} kept from your refund.</p> : null}
          {x.status === "open" ? (
            <div className="mt-3 space-y-2">
              <p className="text-body font-semibold text-danger-ink">Due: {formatInr(x.owed)}</p>
              <div className="flex flex-wrap gap-2">
                {options.online ? <Button variant="accent" loading={online.isPending && online.variables?.id === x.id} onClick={() => online.mutate(x)}>Pay online · {formatInr(x.owed)}</Button> : null}
                {walletOn ? <Button variant="secondary" disabled={balance < x.owed} loading={wallet.isPending && wallet.variables?.id === x.id} onClick={() => wallet.mutate(x)}>Pay from wallet (balance {formatInr(balance)})</Button> : null}
              </div>
            </div>
          ) : x.owed > 0 ? (
            <p className="mt-2 text-body text-mint-ink">{x.status === "waived" ? "Waived by RationMart." : `Paid${x.paid_via ? `, ${DUES_PAID_VIA_LABEL[x.paid_via]}` : ""}.`}</p>
          ) : null}
        </Card>
      ))}
      <p className="text-caption text-muted">Think a penalty is wrong? Open the order and use Get help with this order.</p>
    </div>
  );
}
