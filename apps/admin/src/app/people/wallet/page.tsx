"use client";

import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { NotForRole, PageHead } from "@/components/page-head";
import { Button, Card, Field, fmtDate, rupees, toPaise } from "@/components/ui";
import { useWalletOn } from "@/components/wallet-switch";
import { controls, describeControlError } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

/**
 * People > Wallet credit (0087): an admin credits a customer's RATION wallet (goodwill, a
 * correction) with a reason; the ledger and the balance change together and the credit is recorded
 * under the admin. A sanity limit and a second yes above an amount, both in Settings.
 */
export default function WalletCreditPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  // No credit while Settings > Wallet is Off (0114): goodwill goes as a coupon from the help request.
  const wallet = useWalletOn();
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<string | null>(null);
  // hunt-console: after a credit the same customer is read again (by their own number, not what is
  // in the box now) and the "Credited" line stays; only a new Find clears it.
  const find = useMutation({ mutationFn: (v: { phone: string; refresh?: boolean }) => controls.wallet.lookup(v.phone), onSuccess: (_, v) => { if (!v.refresh) setDone(null); } });
  const who = find.data;
  const ask = useDialog();
  const credit = useMutation({
    mutationFn: (v: { userId: string; paise: number; confirmed: boolean }) => controls.wallet.credit(v.userId, v.paise, reason.trim(), v.confirmed),
    onSuccess: (balance, v) => { setDone(`Credited. Their wallet now has ${formatInr(balance)}.`); setAmount(""); setReason(""); find.mutate({ phone: (who?.id === v.userId ? who.phone : null) ?? phone, refresh: true }); },
  });
  const [formError, setFormError] = useState<string | null>(null);
  // console3 build (p30): the checks first, then the second yes above the limit in the Console's own
  // dialog (it was the browser's confirm), and only then the credit.
  const submit = async () => {
    setFormError(null);
    if (!who) return setFormError("Find the customer first");
    const paise = toPaise(amount);
    if (paise <= 0) return setFormError("Enter an amount");
    if (reason.trim().length < 3) return setFormError("Write the reason (the customer's ticket, what happened)");
    if (paise > who.settings.max_credit) return setFormError(`One credit can be at most ₹${rupees(who.settings.max_credit)} (Settings › Wallet credit).`);
    let confirmed = false;
    if (paise > who.settings.confirm_above) {
      confirmed = await ask.confirm({ title: `Credit ₹${rupees(paise)} to ${who.full_name ?? who.phone}?`, body: `This is above ₹${rupees(who.settings.confirm_above)}.`, confirmLabel: "Credit the wallet" });
      if (!confirmed) return setFormError("Not credited.");
    }
    credit.mutate({ userId: who.id, paise, confirmed });
  };
  if (!adminUser) return <NotForRole crumbs={[{ label: "People", href: "/people" }]} title="Wallet credit" />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={[{ label: "People", href: "/people" }]} title="Wallet credit" sub={<>Money into a customer&apos;s RATION wallet, outside a help request (refunds for an order go through the ticket). Every credit needs a reason and is recorded under your name. Limits are in <Link href="/settings#wallet-credit" className="font-bold text-primary-ink">Settings › Wallet credit</Link>.</>} />
      {/* console3 build (p30): the customer (and the wallet-Off note) left, the credit right; the limits link goes to the card itself. */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
      <div className="space-y-4">
      <Card title="Customer">
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); find.mutate({ phone }); }}>
          <div className="flex-1"><Field label="Mobile number" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="98765 43210" /></div>
          <Button type="submit" variant="secondary" loading={find.isPending}>Find</Button>
        </form>
        {find.error ? <p className="mt-2 text-sm text-danger-ink">{describeControlError(find.error)}</p> : null}
        {find.isSuccess && !who ? <p className="mt-2 text-sm text-muted">No one with that number.</p> : null}
        {who ? (
          <div className="mt-3 space-y-2 text-sm">
            <p><b>{who.full_name ?? "No name"}</b> · {who.phone} · {who.role} · wallet <b>{formatInr(who.wallet_balance)}</b></p>
            {who.recent.length ? (
              <ul className="divide-y divide-line-soft rounded-lg border border-line text-xs">
                {who.recent.map((t) => <li key={t.id} className="flex gap-2 px-3 py-1"><span className="w-28 text-muted">{fmtDate(t.created_at)}</span><span className="flex-1">{t.note ?? t.kind}{t.by ? ` · by ${t.by}` : ""}</span><span className={t.amount < 0 ? "text-danger-ink" : "text-mint-ink"}>{formatInr(t.amount)}</span></li>)}
              </ul>
            ) : null}
          </div>
        ) : null}
      </Card>
      {!wallet.loading && !wallet.on ? (
        <Card title="The wallet is Off" tone="cream">
          <p className="text-sm text-muted">Customers do not see the wallet and no credit can be given while <Link href="/settings#wallet" className="font-bold text-primary-ink">Settings › Wallet</Link> is Off. Give goodwill as a coupon from the customer&apos;s help request.</p>
        </Card>
      ) : null}
      </div>
      {who && who.role === "customer" && wallet.on ? (
        <Card title="Credit">
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <Field label={`Amount (₹, at most ₹${rupees(who.settings.max_credit)})`} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
            <Field label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Goodwill for ticket RTT260001234, delivery 2 hours late" />
            <Button type="submit" loading={credit.isPending}>Credit the wallet</Button>
          </form>
          {formError ? <p className="mt-2 text-sm text-danger-ink">{formError}</p> : credit.error ? <p className="mt-2 text-sm text-danger-ink">{describeControlError(credit.error)}</p> : done ? <p className="mt-2 text-sm text-mint-ink">{done}</p> : null}
        </Card>
      ) : null}
      </div>
    </div>
  );
}
