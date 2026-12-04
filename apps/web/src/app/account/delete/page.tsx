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

/** What goes and what stays (the same words as the apps). */
function WhatHappens({ graceDays }: { graceDays: number | null }) {
  const walletOn = useWalletOn();
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <h2 className="text-card-title font-extrabold">Deleted</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-body">
          {DELETION_ERASED.map((t) => <li key={t}>{t}</li>)}
          <li>Your login: the phone number can start a new, empty account later</li>
        </ul>
      </Card>
      <Card>
        <h2 className="text-card-title font-extrabold">Kept, as the privacy policy says</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-body">
          {deletionKept(walletOn).map((t) => <li key={t}>{t}</li>)}
        </ul>
      </Card>
      <p className="text-body text-muted md:col-span-2">
        {graceDays ? `Your account is deleted ${graceDays} days after you ask` : "Your account is deleted a few days after you ask (the exact date is shown before you confirm)"}, once any order on its way is delivered.
        Until then you can log in and press Keep my account. Delivery partners: ask in the RationMart Delivery app; we close the account after your last pay.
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
      <PageHead title="Delete my RationMart account" back="/account/data" backLabel="Your data" />

      {doneOn !== null || (ask.isSuccess && status !== "signed_in") ? (
        <Card tone="mint" className="space-y-2">
          <p className="font-semibold">We have your request.</p>
          <p className="text-body">{doneOn ? `Your account will be deleted on ${formatDate(doneOn)}.` : "Your account will be deleted soon."} You are logged out on this browser.</p>
          <p className="text-body text-muted">Changed your mind? Log in before then and press Keep my account.</p>
        </Card>
      ) : status === "loading" || (status === "signed_in" && mine.isLoading) ? (
        <div className="py-10 text-center"><Spinner /></div>
      ) : status !== "signed_in" ? (
        <>
          <p>You can delete your account here without the app. First log in with your phone number, so we know it is you.</p>
          <Link href="/login?next=/account/delete" className="inline-block rounded-xl bg-primary px-4 py-2 font-semibold text-on-primary">Log in to continue</Link>
          <WhatHappens graceDays={null} />
          <p className="text-body text-muted">Cannot log in any more (lost the phone number)? Write to us from the <Link href="/contact" className="text-primary-ink underline">contact page</Link> and we will check it is you.</p>
        </>
      ) : mine.error ? (
        <p className="text-danger-ink">{describeDeletionError(mine.error)} <button type="button" className="underline" onClick={() => void mine.refetch()}>Try again</button></p>
      ) : !d?.can_delete ? (
        <Card><p>This account works in the RationMart Console or runs a shop, so it is closed by an admin. Ask the admin who added you.</p></Card>
      ) : d.waiting ? (
        <div className="space-y-3 rounded-box bg-danger-tint p-4">
          <p className="font-semibold">
            {d.erase_after ? `Your account will be deleted on ${formatDate(d.erase_after)}.` : "Your request is with RationMart. An admin closes the account after your last pay."}
          </p>
          {d.waiting_for === "open_orders" ? <p className="text-body text-ink">An order is still on its way: it is delivered first, then the account is deleted.</p> : null}
          {d.waiting_for === "refunds" ? <p className="text-body text-ink">A refund is still being paid: it finishes first, then the account is deleted.</p> : null}
          {d.waiting_for === "dues" ? <p className="text-body text-ink">You owe {formatInr(d.dues)} from a failed delivery: the account is deleted once it is paid.</p> : null}
          {keep.isError ? <p className="text-body text-danger-ink">{describeDeletionError(keep.error)}</p> : null}
          <Button loading={keep.isPending} onClick={() => keep.mutate()}>Keep my account</Button>
        </div>
      ) : (
        <>
          <WhatHappens graceDays={d.grace_days} />
          <Card className="space-y-3">
            {walletOn && d.wallet_balance > 0 ? <p className="text-body font-semibold text-danger-ink">Your wallet has {formatInr(d.wallet_balance)}. Use it before you delete: it cannot be used after.</p> : null}
            {d.dues > 0 ? <p className="text-body">You owe {formatInr(d.dues)} from a failed delivery. The account is deleted once it is paid.</p> : null}
            {d.waiting_for === "open_orders" ? <p className="text-body">An order is still on its way. You can ask now; the account is deleted after it is delivered.</p> : null}
            <label className="block text-body font-semibold" htmlFor="delete-reason">Why are you leaving? (optional)</label>
            <textarea id="delete-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3}
              className="w-full rounded-lg border border-line bg-card p-2 text-body outline-none focus:border-primary-ink" />
            <label className="flex items-start gap-2 text-body">
              <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-1" />
              <span>I understand my account is deleted{d.erase_if_asked_now ? ` on ${formatDate(d.erase_if_asked_now)}` : ` after ${d.grace_days} days`} and cannot be brought back after that.</span>
            </label>
            {ask.isError ? <p className="text-body text-danger-ink" role="alert">{describeDeletionError(ask.error)}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" disabled={!sure} loading={ask.isPending} onClick={() => ask.mutate()}>Delete my account</Button>
              <Link href="/account" className="inline-flex h-11 items-center rounded-xl px-4 font-semibold text-primary-ink hover:bg-mint">Back to my account</Link>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
