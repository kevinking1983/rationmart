"use client";

import { WALLET_SWITCH_STALE_MS, createWalletApi, describeWalletError, referralLink, type WalletSettings } from "@ration/api";
import { COMPANY, formatInr } from "@ration/shared";
// leftovers build (point 16): the customers' share message, from the shared words list.
import { word } from "@ration/shared/src/words";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { describeError } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Field, Spinner, fmtDate, rupees, toPaise } from "./ui";
import { useDialog } from "@/components/dialog";

// The Wallet switch (0114, decided 26 Nov 2026): a fixed setting the team controls (not AI). Built once
// here, so Console 2 has it too.

export const walletApi = createWalletApi(supabase);
const settingsKey = ["wallet-settings"] as const;
const switchKey = ["wallet-switch"] as const;

/** Whether the wallet is On, for the Console's forms (support refunds, wallet credit): Off hides the wallet choices. */
export const useWalletOn = (): { on: boolean; loading: boolean } => {
  const q = useQuery({ queryKey: switchKey, queryFn: walletApi.isOn, staleTime: WALLET_SWITCH_STALE_MS });
  return { on: q.data === true, loading: q.isLoading };
};

/** Settings > Wallet: On or Off; every change logged under the admin. */
export function WalletSwitchCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const s = useQuery({ queryKey: settingsKey, queryFn: walletApi.settings, enabled: admin });
  if (!admin) return null;
  return (
    <Card title="Wallet">
      <p className="mb-3 text-xs text-muted">
        Off (the start): customers see nothing of the RATION wallet on the website or either app: no balance, no &ldquo;Use wallet&rdquo; at
        checkout, no wallet choice on refunds or help requests, no wallet settings and no wallet lines. Every refund goes back to how the customer paid
        (an order paid in cash by the manual bank or UPI transfer with a reference), and staff cannot give wallet credit: goodwill goes as a coupon.
        On: all of it comes back, refunds go to the wallet only when the customer chose &ldquo;use my wallet by default&rdquo; or answers so on a help
        request, and the wallet screens say it is store credit (no cash-out, no transfer). Keep it Off until the payment gateway has approved the
        account and agreed to the wallet. Changes reach customers within a minute.
      </p>
      {s.isLoading ? <Spinner /> : s.data ? <WalletSwitchForm v={s.data} /> : <p className="text-sm text-danger">{describeError(s.error)}</p>}
      <SettingChanges setting="wallet" />
    </Card>
  );
}

function WalletSwitchForm({ v }: { v: WalletSettings }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (on: boolean) => walletApi.update(on),
    onSuccess: (next) => {
      qc.setQueryData(settingsKey, next);
      void qc.invalidateQueries({ queryKey: switchKey });
      void qc.invalidateQueries({ queryKey: ["setting-changes"] });
    },
  });
  // console3 build (p30): asks in the Console's own dialog (was the browser's confirm).
  const ask = useDialog();
  const flip = async () => {
    const next = !v.is_on;
    const yes = next
      ? await ask.confirm({ title: "Switch the wallet On for every customer?", confirmLabel: "Switch On" })
      : await ask.confirm({ title: "Switch the wallet Off?", body: "Customers stop seeing it at once and every refund goes back to how they paid.", confirmLabel: "Switch Off", danger: true });
    if (yes) save.mutate(next);
  };
  return (
    <div className="space-y-2 text-sm">
      <p>
        The wallet is <b>{v.is_on ? "On" : "Off"}</b>
        {v.updated_by_name ? <span className="text-xs text-muted"> · last changed by {v.updated_by_name}, {fmtDate(v.updated_at)}</span> : null}
      </p>
      <p className="text-xs text-muted">
        {v.customers_with_balance} customer{v.customers_with_balance === 1 ? "" : "s"} hold {formatInr(v.balances)} in the wallet;
        {" "}{v.wallet_by_default} chose &ldquo;use my wallet by default&rdquo;{v.is_on ? "" : " (kept, used only while On)"}.
      </p>
      <Button variant={v.is_on ? "secondary" : "primary"} loading={save.isPending} onClick={() => void flip()}>{v.is_on ? "Switch Off" : "Switch On"}</Button>
      {save.error ? <p className="text-sm text-danger">{describeWalletError(save.error) ?? describeError(save.error)}</p> : null}
      <ReferralRewardForm v={v} />
    </div>
  );
}

/**
 * money build (0161): the referral reward (was fixed at ₹50 in the code), to the friend and to the
 * customer who referred them at the friend's first delivery. Logged with the wallet's changes. While
 * the wallet is Off a reward earned is kept owed and paid when the wallet is switched On.
 */
function ReferralRewardForm({ v }: { v: WalletSettings }) {
  const qc = useQueryClient();
  const [text, setText] = useState(rupees(v.referral_reward));
  const paise = toPaise(text);
  const valid = text.trim() !== "" && Number.isFinite(paise) && paise >= 0 && paise <= 100_000;
  const save = useMutation({
    mutationFn: () => walletApi.updateReferralReward(paise),
    onSuccess: (next) => {
      qc.setQueryData(settingsKey, next);
      void qc.invalidateQueries({ queryKey: ["setting-changes"] });
    },
  });
  return (
    <div className="mt-3 space-y-2 border-t border-line-soft pt-3">
      <p className="font-bold">Referral reward</p>
      <p className="text-xs text-muted">
        Each side gets this in the wallet at the friend&apos;s first delivered order (₹0 to ₹1,000; ₹0 stops the reward). The website and apps show the amount.
        {v.referral_owed ? ` ${v.referral_owed} reward${v.referral_owed === 1 ? "" : "s"} earned while the wallet was Off (${formatInr(v.referral_owed_amount)} in all) ${v.is_on ? "are" : "will be"} paid when the wallet is switched On.` : ""}
      </p>
      <div className="flex items-end gap-2">
        <div className="w-32"><Field label="₹ to each side" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} error={valid ? null : "₹0 to ₹1,000"} /></div>
        <Button size="sm" disabled={!valid || paise === v.referral_reward} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
      </div>
      {/* leftovers build (point 16): what a customer's share message says with the saved reward. */}
      {v.referral_reward > 0 ? (
        <p className="text-xs text-muted">
          A customer&apos;s share message: &ldquo;{word("account.useMyCodeFor", { value: word("account.getGroceriesInMinutes"), code: "ABCD12", reward: formatInr(v.referral_reward), SITE_URL: referralLink(COMPANY.website, "ABCD12") })}&rdquo;
        </p>
      ) : null}
      {save.error ? <p className="text-sm text-danger">{describeError(save.error)}</p> : null}
    </div>
  );
}
