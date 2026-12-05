"use client";

import { DELETION_ERASED, deletionKept, describeDeletionError } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { PageHead } from "@/components/account/parts";
import { Button, Card, Spinner, formatDate } from "@/components/ui";
import { accountApi } from "@/lib/api";
import { useWalletOn } from "@/lib/wallet";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

/** What goes and what stays (the same words as the apps). */
function WhatHappens({ graceDays }: { graceDays: number | null }) {
  const walletOn = useWalletOn();
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <h2 className="text-card-title font-extrabold">{word("account.deleted")}</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-body">
          {DELETION_ERASED.map((t) => <li key={t}>{t}</li>)}
          <li>{word("account.yourLoginThePhone")}</li>
        </ul>
      </Card>
      <Card>
        <h2 className="text-card-title font-extrabold">{word("account.keptAsThePrivacy")}</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-body">
          {deletionKept(walletOn).map((t) => <li key={t}>{t}</li>)}
        </ul>
      </Card>
      <p className="text-body text-muted md:col-span-2">
        {graceDays ? word("account.yourAccountIsDeletedDays", { graceDays }) : word("account.yourAccountIsDeletedA")}{word("account.onceAnyOrderOn")}
      </p>
    </div>
  );
}

/**
 * Delete my account (0112). The web page Google Play asks for: it works without the app, after
 * logging in with the phone number (so nobody can delete someone else's account).
 */
export default function DeleteAccountPage() {
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const signOut = useAuth((s) => s.signOut);
  const walletOn = useWalletOn();
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const [doneOn, setDoneOn] = useState<string | null>(null);
  const mine = useQuery({ queryKey: ["account-deletion", userId], queryFn: accountApi.mine, enabled: status === "signed_in" && !!userId });
  const ask = useMutation({
    mutationFn: () => accountApi.request("website", reason),
    onSuccess: async (r) => {
      setDoneOn(r.erase_after);
      qc.clear();
      await signOut();
    },
  });
  const keep = useMutation({
    mutationFn: accountApi.cancel,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["account-deletion", userId] }),
  });
  const d = mine.data;

  return (
    <div className="mx-auto max-w-3xl space-y-5 py-6">
      <PageHead title={word("account.deleteMyRationmartAccount")} back="/account/data" backLabel={word("account.yourData")} />

      {doneOn !== null || (ask.isSuccess && status !== "signed_in") ? (
        <Card tone="mint" className="space-y-2">
          <p className="font-semibold">{word("account.weHaveYourRequest2")}</p>
          <p className="text-body">{doneOn ? word("account.yourAccountWillBe", { doneOn: formatDate(doneOn) }) : word("account.yourAccountWillBeDeletedSoon")}{word("account.youAreLoggedOut")}</p>
          <p className="text-body text-muted">{word("account.changedYourMindLog")}</p>
        </Card>
      ) : status === "loading" || (status === "signed_in" && mine.isLoading) ? (
        <div className="py-10 text-center"><Spinner /></div>
      ) : status !== "signed_in" ? (
        <>
          <p>{word("account.youCanDeleteYour")}</p>
          <Link href="/login?next=/account/delete" className="inline-block rounded-xl bg-primary px-4 py-2 font-semibold text-on-primary">{word("account.logInToContinue")}</Link>
          <WhatHappens graceDays={null} />
          <p className="text-body text-muted">{word("account.cannotLogInAny")}<Link href="/contact" className="text-primary-ink underline">{word("account.contactPage")}</Link>{word("account.andWeWillCheck")}</p>
        </>
      ) : mine.error ? (
        <p className="text-danger-ink">{describeDeletionError(mine.error)} <button type="button" className="underline" onClick={() => void mine.refetch()}>{word("common.tryAgain")}</button></p>
      ) : !d?.can_delete ? (
        <Card><p>{word("account.thisAccountWorksIn")}</p></Card>
      ) : d.waiting ? (
        <div className="space-y-3 rounded-box bg-danger-tint p-4">
          <p className="font-semibold">
            {d.erase_after ? word("account.yourAccountWillBeDeleted", { erase_after: formatDate(d.erase_after) }) : word("account.yourRequestIsWith")}
          </p>
          {d.waiting_for === "open_orders" ? <p className="text-body text-ink">{word("account.anOrderIsStillOn")}</p> : null}
          {d.waiting_for === "refunds" ? <p className="text-body text-ink">{word("account.aRefundIsStill")}</p> : null}
          {d.waiting_for === "dues" ? <p className="text-body text-ink">{word("account.youOwe")}{formatInr(d.dues)}{word("account.fromAFailedDeliveryThe")}</p> : null}
          {keep.isError ? <p className="text-body text-danger-ink">{describeDeletionError(keep.error)}</p> : null}
          <Button loading={keep.isPending} onClick={() => keep.mutate()}>{word("account.keepMyAccount")}</Button>
        </div>
      ) : (
        <>
          <WhatHappens graceDays={d.grace_days} />
          <Card className="space-y-3">
            {walletOn && d.wallet_balance > 0 ? <p className="text-body font-semibold text-danger-ink">{word("account.yourWalletHas")}{formatInr(d.wallet_balance)}{word("account.useItBeforeYou")}</p> : null}
            {d.dues > 0 ? <p className="text-body">{word("account.youOwe")}{formatInr(d.dues)}{word("account.fromAFailedDelivery")}</p> : null}
            {d.waiting_for === "open_orders" ? <p className="text-body">{word("account.anOrderIsStill")}</p> : null}
            <label className="block text-body font-semibold" htmlFor="delete-reason">{word("account.whyAreYouLeaving")}</label>
            <textarea id="delete-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3}
              className="w-full rounded-lg border border-line bg-card p-2 text-body outline-none focus:border-primary-ink" />
            <label className="flex items-start gap-2 text-body">
              <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-1" />
              <span>{word("account.iUnderstandMyAccountIs")}{d.erase_if_asked_now ? word("account.on", { erase_if_asked_now: formatDate(d.erase_if_asked_now) }) : word("account.afterDays", { grace_days: d.grace_days })}{word("account.andCannotBeBrought")}</span>
            </label>
            {ask.isError ? <p className="text-body text-danger-ink" role="alert">{describeDeletionError(ask.error)}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" disabled={!sure} loading={ask.isPending} onClick={() => ask.mutate()}>{word("account.deleteMyAccount")}</Button>
              <Link href="/account" className="inline-flex h-11 items-center rounded-xl px-4 font-semibold text-primary-ink hover:bg-mint">{word("account.backToMyAccount")}</Link>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
