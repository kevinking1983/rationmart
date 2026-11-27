"use client";

import { LOCAL_ITEM_NAMES_SHOWN, PhoneError } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useAiFeature } from "@/components/ai";
import { SavedAddresses } from "@/components/location/SavedAddresses";
import { Button, Card, Spinner, TextField, formatDate } from "@/components/ui";
import { accountApi, launchApi, profileApi, queryKeys } from "@/lib/api";
import { useMyDues } from "@/lib/door";
import { formatIndianMobile, normaliseIndianMobile } from "@/lib/phone";
import { useAuth } from "@/stores/auth";
import { useNameLang, type NameLang } from "@/stores/language";
import { formatInr } from "@ration/shared";

const NAME_LANGS: [NameLang, string][] = [["en", "English only"], ["te", "తెలుగు (Telugu)"], ["hi", "हिन्दी (Hindi)"]];

/** Item names also in another language: hidden until the language upgrade (LOCAL_ITEM_NAMES_SHOWN, decided 25 Nov 2026). */
function NameLanguage() {
  const { lang, setLang } = useNameLang();
  return (
    <Card>
      <h2 className="font-semibold">Item names</h2>
      <p className="mt-1 text-sm text-muted">Also show item names in another language.</p>
      <fieldset className="mt-3 flex flex-wrap gap-2">
        <legend className="sr-only">Language for item names</legend>
        {NAME_LANGS.map(([value, label]) => (
          <label key={value} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${lang === value ? "border-primary bg-primary-tint font-semibold text-primary" : "border-border"}`}>
            <input type="radio" name="name-lang" value={value} checked={lang === value} onChange={() => setLang(value)} className="sr-only" />
            {label}
          </label>
        ))}
      </fieldset>
    </Card>
  );
}

const KIND: Record<string, string> = { refund: "Refund", referral: "Referral reward", cashback: "Cashback", order_debit: "Order payment", adjustment: "Adjustment", penalty: "Penalty: failed delivery", dues: "Dues paid" };

function ProfileForm({ userId, initialName, initialEmail, onSaved }: { userId: string; initialName: string; initialEmail: string; onSaved: () => void }) {
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const save = useMutation({
    mutationFn: () => profileApi.update(userId, { full_name: name.trim(), email: email.trim() || null }),
    onSuccess: onSaved,
  });
  return (
    <Card>
      <h2 className="font-semibold">Profile</h2>
      <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextField label="Full name" name="full_name" value={name} onChange={(e) => setName(e.target.value)} />
        <TextField label="Link your email (optional)" name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        {save.isError ? <p className="text-sm text-danger">{(save.error as Error).message}</p> : null}
        <Button type="submit" loading={save.isPending}>Save</Button>
      </form>
    </Card>
  );
}

/** Event guests sign up without a phone number: they add it here (the account stays the same). */
function AddPhone({ onAdded }: { onAdded: () => void }) {
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setLoading(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof PhoneError ? e.message : "Something went wrong. Check your internet connection and try again.");
    } finally {
      setLoading(false);
    }
  };
  const send = () => {
    const e164 = normaliseIndianMobile(phone);
    if (!e164) return setError("Enter a valid 10-digit Indian mobile number");
    void run(async () => {
      await launchApi.addPhone(e164);
      setSent(e164);
    });
  };
  const verify = () => {
    if (!sent || code.length !== 6) return;
    void run(async () => {
      await launchApi.verifyPhone(sent, code);
      onAdded();
    });
  };
  return (
    <Card>
      <h2 className="font-semibold">Add your phone number</h2>
      <p className="mt-1 text-sm text-muted">{sent ? `Enter the code we sent to ${formatIndianMobile(sent)}.` : "So you can log in with it and get order updates. Your account stays the same."}</p>
      {!sent ? (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <TextField label="Mobile number" name="phone" prefix="+91" inputMode="numeric" autoComplete="tel" maxLength={10} placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} error={error} />
          <Button type="submit" loading={loading}>Send code</Button>
        </form>
      ) : (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); verify(); }}>
          <TextField label="6-digit code" name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} error={error} className="tracking-[0.5em] text-xl" />
          <div className="flex gap-2">
            <Button type="submit" loading={loading} disabled={code.length !== 6}>Verify</Button>
            <Button type="button" variant="ghost" onClick={() => { setSent(null); setCode(""); setError(null); }}>Change number</Button>
          </div>
        </form>
      )}
    </Card>
  );
}

export default function AccountPage() {
  const assistantOn = useAiFeature("voice_order");
  const router = useRouter();
  const { status, profile, signOut, refreshProfile } = useAuth();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const qc = useQueryClient();
  const [referral, setReferral] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (status === "signed_out") router.replace("/login?next=/account");
  }, [status, router]);

  const wallet = useQuery({ queryKey: queryKeys.wallet(userId), queryFn: profileApi.walletTransactions, enabled: !!userId });
  // A deletion asked for (here, in the app or by support) waits the grace days: "Keep my account" stops it (0112).
  const deletion = useQuery({ queryKey: ["account-deletion", userId], queryFn: accountApi.mine, enabled: !!userId });
  const keep = useMutation({ mutationFn: accountApi.cancel, onSuccess: () => void deletion.refetch() });
  const dues = useMyDues();
  const apply = useMutation({
    mutationFn: () => profileApi.applyReferral(referral),
    onSuccess: (ok) => setMsg(ok ? "Referral applied. You both get ₹50 after your first delivered order." : "That code is not valid or you already used one."),
  });

  if (!profile) return <div className="py-20 text-center"><Spinner /></div>;

  return (
    <div className="grid gap-6 py-6 md:grid-cols-2">
      <div className="space-y-6">
        <h1 className="text-2xl font-bold">{profile.full_name ?? "Your account"}</h1>
        <p className="-mt-4 text-muted">{profile.phone ? formatIndianMobile(profile.phone) : ""}</p>
        {deletion.data?.waiting ? (
          <Card className="space-y-2 border-danger">
            <p className="font-semibold">{deletion.data.erase_after ? `Your account will be deleted on ${formatDate(deletion.data.erase_after)}.` : "You asked us to delete your account."}</p>
            <p className="text-sm text-muted">Changed your mind? Keep it and nothing is deleted.</p>
            <Button size="sm" loading={keep.isPending} onClick={() => keep.mutate()}>Keep my account</Button>
          </Card>
        ) : null}
        {profile.phone ? null : <AddPhone onAdded={() => { void refreshProfile(); setMsg("Your phone number is added."); }} />}
        <ProfileForm key={`${profile.id}:${profile.full_name ?? ""}:${profile.email ?? ""}`} userId={userId} initialName={profile.full_name ?? ""} initialEmail={profile.email ?? ""} onSaved={() => { void refreshProfile(); setMsg("Saved."); }} />
        <Card>
          <h2 className="font-semibold">Refer friends, earn rewards</h2>
          <p className="mt-1 text-sm text-muted">Share your code <b className="text-ink">{profile.referral_code}</b>. They get ₹50 off their first order and you get ₹50 after it is delivered.</p>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); apply.mutate(); }}>
            <div className="flex-1"><TextField name="referral" placeholder="Have a code? Enter it" value={referral} onChange={(e) => setReferral(e.target.value.toUpperCase())} /></div>
            <Button type="submit" variant="secondary" loading={apply.isPending}>Apply</Button>
          </form>
        </Card>
        <SavedAddresses userId={userId} />
        {LOCAL_ITEM_NAMES_SHOWN ? <NameLanguage /> : null}
        {msg ? <p className="text-sm text-primary">{msg}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Link href="/account/orders" className="rounded-xl bg-primary px-4 py-2 font-semibold text-white">Your orders</Link>
          <Link href="/account/buy-again" className="rounded-xl border border-primary px-4 py-2 font-semibold text-primary">Buy again</Link>
          <Link href="/account/plan" className="rounded-xl border border-primary px-4 py-2 font-semibold text-primary">Monthly ration plan</Link>
          <Link href="/help" className="rounded-xl border border-primary px-4 py-2 font-semibold text-primary">Your help requests</Link>
          <Link href="/account/memory" className="rounded-xl border border-primary px-4 py-2 font-semibold text-primary">What RationMart remembers</Link>
          {assistantOn ? <Link href="/account/assistant" className="rounded-xl border border-primary px-4 py-2 font-semibold text-primary">Shopping assistant</Link> : null}
          <Link href="/contact" className="rounded-xl border border-primary px-4 py-2 font-semibold text-primary">Help and support</Link>
          {deletion.data?.can_delete && !deletion.data.waiting ? <Link href="/account/delete" className="rounded-xl px-4 py-2 font-semibold text-danger hover:bg-danger-tint">Delete my account</Link> : null}
          <Button variant="ghost" onClick={() => signOut().then(() => { qc.clear(); router.replace("/"); })} title="Your cart and delivery location are cleared from this browser">Log out</Button>
        </div>
      </div>
      <div className="space-y-6">
        {dues.data?.dues.length ? (
          <Card className={dues.data.open_total > 0 ? "border-danger" : ""}>
            <h2 className="font-semibold">Dues</h2>
            <p className="mt-1 text-sm text-muted">{dues.data.open_total > 0 ? `${formatInr(dues.data.open_total)} is due. Cash on delivery is off until it is paid.` : "Nothing is due."}</p>
            <Link href="/account/dues" className="mt-2 inline-block text-sm font-semibold text-primary">{dues.data.open_total > 0 ? "Pay dues" : "See dues"}</Link>
          </Card>
        ) : null}
        <Card className="bg-primary-dark text-ivory">
          <p className="text-xs uppercase tracking-wide text-accent">RationMart wallet</p>
          <p className="text-3xl font-bold">{formatInr(profile.wallet_balance)}</p>
          <p className="text-sm text-ivory/80">Refunds and rewards land here instantly. Use it at checkout.</p>
        </Card>
        <Card>
          <h2 className="font-semibold">Wallet activity</h2>
          <ul className="mt-2 divide-y divide-divider">
            {(wallet.data ?? []).map((t) => (
              <li key={t.id} className="flex items-center justify-between py-2 text-sm">
                <span><span className="block font-medium">{KIND[t.kind] ?? t.kind}</span><span className="text-xs text-muted">{t.note ?? ""} · {formatDate(t.created_at)}</span></span>
                <span className={`font-bold ${t.amount >= 0 ? "text-success" : ""}`}>{t.amount >= 0 ? "+" : "-"}{formatInr(Math.abs(t.amount))}</span>
              </li>
            ))}
            {wallet.data?.length === 0 ? <li className="py-4 text-center text-sm text-muted">No wallet activity yet.</li> : null}
          </ul>
        </Card>
      </div>
    </div>
  );
}
