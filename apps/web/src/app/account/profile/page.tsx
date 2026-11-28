"use client";

import { LOCAL_ITEM_NAMES_SHOWN, PhoneError } from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { PageHead, Skeleton } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { Button, Card, Chip, TextField } from "@/components/ui";
import { launchApi, profileApi } from "@/lib/api";
import { formatIndianMobile, normaliseIndianMobile } from "@/lib/phone";
import { useAuth } from "@/stores/auth";
import { useNameLang, type NameLang } from "@/stores/language";

const NAME_LANGS: [NameLang, string][] = [["en", "English only"], ["te", "తెలుగు (Telugu)"], ["hi", "हिन्दी (Hindi)"]];

/** Item names also in another language: hidden until the language upgrade (LOCAL_ITEM_NAMES_SHOWN, decided 25 Nov 2026). */
function NameLanguage() {
  const { lang, setLang } = useNameLang();
  return (
    <Card>
      <h2 className="text-card-title font-extrabold">Item names</h2>
      <p className="mt-1 text-caption text-muted">Also show item names in another language.</p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Language for item names">
        {NAME_LANGS.map(([value, label]) => <Chip key={value} selected={lang === value} onClick={() => setLang(value)}>{label}</Chip>)}
      </div>
    </Card>
  );
}

function ProfileForm({ userId, initialName, initialEmail, onSaved }: { userId: string; initialName: string; initialEmail: string; onSaved: () => void }) {
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const save = useMutation({
    mutationFn: () => profileApi.update(userId, { full_name: name.trim(), email: email.trim() || null }),
    onSuccess: onSaved,
  });
  return (
    <Card>
      <h2 className="text-card-title font-extrabold">Your details</h2>
      <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextField label="Full name" name="full_name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        <TextField label="Link your email (optional)" name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        {save.isError ? <p className="text-caption text-danger-ink">{(save.error as Error).message}</p> : null}
        <Button type="submit" loading={save.isPending}>Save</Button>
      </form>
    </Card>
  );
}

/** An account made without a phone number (the event guests of before 0132) adds it here; the account stays the same. */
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
    <Card tone="cream">
      <h2 className="text-card-title font-extrabold">Add your phone number</h2>
      <p className="mt-1 text-caption text-muted">{sent ? `Enter the code we sent to ${formatIndianMobile(sent)}.` : "So you can log in with it and get order updates. Your account stays the same."}</p>
      {!sent ? (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <TextField label="Mobile number" name="phone" prefix="+91" inputMode="numeric" autoComplete="tel" maxLength={10} placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} error={error} />
          <Button type="submit" loading={loading}>Send code</Button>
        </form>
      ) : (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); verify(); }}>
          <TextField label="6-digit code" name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} error={error} className="tracking-[0.5em]" />
          <div className="flex gap-2">
            <Button type="submit" loading={loading} disabled={code.length !== 6}>Verify</Button>
            <Button type="button" variant="ghost" onClick={() => { setSent(null); setCode(""); setError(null); }}>Change number</Button>
          </div>
        </form>
      )}
    </Card>
  );
}

/** Account > Edit: name, e-mail, and the phone number for an account made without one. */
export default function ProfilePage() {
  const userId = useRequireLogin("/account/profile");
  const { profile, refreshProfile } = useAuth();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title="Your details" sub={profile?.phone ? `You log in with ${formatIndianMobile(profile.phone)}.` : undefined} back="/account" />
      {!profile ? <Skeleton className="h-64" /> : (
        <>
          {profile.phone ? null : <AddPhone onAdded={() => { void refreshProfile(); setMsg("Your phone number is added."); }} />}
          <ProfileForm key={`${profile.id}:${profile.full_name ?? ""}:${profile.email ?? ""}`} userId={userId} initialName={profile.full_name ?? ""} initialEmail={profile.email ?? ""} onSaved={() => { void refreshProfile(); setMsg("Saved."); }} />
          {LOCAL_ITEM_NAMES_SHOWN ? <NameLanguage /> : null}
          {msg ? <p className="text-label font-bold text-mint-ink" role="status">{msg}</p> : null}
        </>
      )}
    </div>
  );
}
