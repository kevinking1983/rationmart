"use client";

import { referralCodeFromLink, referralLink } from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import { formatInr } from "@ration/shared";
import { useState } from "react";

import { PageHead, Skeleton } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { Button, TextField } from "@/components/ui";
import { profileApi } from "@/lib/api";
import { env } from "@/lib/env";
import { shareMessage, shareNote, whatsappLink, type ShareResult } from "@/lib/share";
import { useReferralReward, useWalletOn } from "@/lib/wallet";
import { useAuth } from "@/stores/auth";

/** Account > Refer friends: the reward is wallet money, so the page works only while the Wallet switch is On (0114). */
export default function ReferPage() {
  // customer build (R41): a friend's invite link carries their code (?code=): kept through the login and filled in below.
  // (Read on the client so the page needs no Suspense boundary; the box shows only once the profile is in.)
  const [linkCode] = useState(() => referralCodeFromLink(typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("code")));
  useRequireLogin(linkCode ? `/account/refer?code=${linkCode}` : "/account/refer");
  const on = useWalletOn();
  // money build (0161): the reward is a setting (Console > Settings > Wallet).
  const rewardPaise = useReferralReward();
  const reward = rewardPaise ? formatInr(rewardPaise) : "a reward";
  const profile = useAuth((s) => s.profile);
  const [code, setCode] = useState(linkCode);
  const [msg, setMsg] = useState<string | null>(null);
  const [shared, setShared] = useState<ShareResult | null>(null);
  const apply = useMutation({
    mutationFn: () => profileApi.applyReferral(code),
    onSuccess: (ok) => setMsg(ok ? `Referral applied. You both get ${reward} after your first delivered order.` : "That code isn't valid, or you've already used one."),
  });
  const invite = profile?.referral_code ? `Shop daily needs on RationMart and get ${reward} off your first order with my code ${profile.referral_code}: ${referralLink(env.siteUrl, profile.referral_code)}` : "";
  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title="Refer friends" back="/account" />
      {!profile ? <Skeleton className="h-40" /> : !on || !profile.referral_code ? (
        <p className="rounded-box border border-line bg-card p-4 text-body text-muted">Referral rewards aren&apos;t on right now.</p>
      ) : (
        <>
          <div className="rounded-tile bg-primary-dark p-5 text-on-primary">
            <p className="text-small font-extrabold uppercase tracking-wide text-gold-on-green">Your code</p>
            <p className="mt-1 text-display font-black tracking-wider">{profile.referral_code}</p>
            <p className="mt-1 text-caption text-on-primary-muted">They get {reward} off their first order, and you get {reward} after it&apos;s delivered.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="accent" size="sm" onClick={async () => setShared(await shareMessage(invite))}>Share your code</Button>
              <a href={whatsappLink(invite)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-xl bg-white/15 px-3 text-label font-extrabold text-on-primary hover:bg-white/25">WhatsApp</a>
            </div>
            {shareNote(shared) ? <p className="mt-2 text-caption text-on-primary-muted" role="status">{shareNote(shared)}</p> : null}
          </div>
          <form className="space-y-3 rounded-box border border-line bg-card p-4" onSubmit={(e) => { e.preventDefault(); apply.mutate(); }}>
            <TextField label="Have a friend's code?" name="referral" placeholder="Enter it here" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
            <Button type="submit" variant="secondary" loading={apply.isPending} disabled={!code.trim()}>Apply</Button>
            {msg ? <p className="text-label text-ink" role="status">{msg}</p> : null}
          </form>
        </>
      )}
    </div>
  );
}
