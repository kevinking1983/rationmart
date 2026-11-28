"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

import { storeControl } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

import { LoginCard, LoginFrame, LoginIcon, LoginNote, shownPhone } from "./login-frame";
import { Button, Field, Spinner } from "./ui";

const describe = (message: string) =>
  /invalid totp|invalid code|verification/i.test(message) ? "That code did not match. Enter the 6 digits your authenticator app shows now."
    : /disabled/i.test(message) ? "Two-step login is not switched on for this system yet. Ask the company owner."
      : /expired/i.test(message) ? "That took too long. Enter the code your app shows now."
        : message;

/** An admin with an authenticator: the 6-digit code it shows. */
function Verify() {
  const refresh = useAuth((s) => s.refreshTwoStep);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const verify = async () => {
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code from your authenticator app.");
    setLoading(true);
    setError(null);
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    const factor = factors?.totp[0];
    if (listError || !factor) {
      setLoading(false);
      return setError(listError ? describe(listError.message) : "No authenticator found. Log out and log in again.");
    }
    const { error: e } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    setLoading(false);
    if (e) return setError(describe(e.message));
    await refresh();
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void verify(); }} className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-card bg-mint text-primary-ink"><LoginIcon name="phone" className="h-6 w-6" /></span>
        <h1 className="text-[22px] font-black leading-tight">Enter your authenticator code</h1>
      </div>
      <p className="text-sm text-muted">Open your authenticator app and enter the 6-digit code for RATION.</p>
      <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "")); if (error) setError(null); }} error={error} autoFocus className="h-12 text-lg tracking-[0.4em]" />
      <Button type="submit" variant="accent" className="h-12 w-full text-base" loading={loading}>Verify</Button>
      <LoginNote tone="cream">Lost your phone? Ask another admin to remove your authenticator in People. You then set up a new one here.</LoginNote>
    </form>
  );
}

/** An admin without one: scan the QR code (or type the key), then confirm with a code. */
function Setup() {
  const refresh = useAuth((s) => s.refreshTwoStep);
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // An unfinished setup from before is dropped first (a new QR code each time).
      const { data: list } = await supabase.auth.mfa.listFactors();
      for (const f of list?.all ?? []) if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
      // The authenticator entry is named after the account's email; an account that logs in by phone
      // only gets a hidden name for it first (0092), or the set-up is refused ("AccountName must be set").
      try {
        await storeControl.twoStepName();
      } catch (e) {
        if (cancelled) return;
        return setError(describe(e instanceof Error ? e.message : (e as { message?: string })?.message ?? "Could not start the setup. Refresh to try again."));
      }
      const { data, error: e } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `RATION Console ${new Date().toISOString().slice(0, 16)}`, issuer: "RATION" });
      if (cancelled) return;
      if (e || !data) return setError(describe(e?.message ?? "Could not start the setup. Refresh to try again."));
      setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    })();
    return () => { cancelled = true; };
  }, []);

  const verify = async () => {
    if (!factor) return;
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code your authenticator app shows.");
    setLoading(true);
    setError(null);
    const { error: e } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    setLoading(false);
    if (e) return setError(describe(e.message));
    await refresh();
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); void verify(); }} className="space-y-4">
      <h1 className="text-[22px] font-black leading-tight">Set up two-step login</h1>
      <p className="text-sm text-muted">Admins need an authenticator app (Google Authenticator, Microsoft Authenticator or similar) on their phone. You enter its code each time you log in.</p>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <ol className="flex-1 list-decimal space-y-1 pl-5 text-sm">
          <li>Open the app and add an account.</li>
          <li>Scan this QR code, or type the key below.</li>
          <li>Enter the 6-digit code the app shows.</li>
        </ol>
        {/* The QR code (white behind it so phones read it), or why it is missing. */}
        {factor ? <Image src={factor.qr} alt="QR code for your authenticator app" width={176} height={176} unoptimized className="mx-auto h-44 w-44 rounded-card border border-line bg-white p-2" /> : null}
      </div>
      {factor ? (
        <>
          <p className="text-center text-xs text-muted">Key: <code className="select-all break-all rounded-tag border border-line bg-card px-2 py-1 font-mono text-sm text-ink">{factor.secret}</code></p>
          <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "")); if (error) setError(null); }} error={error} autoFocus className="h-12 text-lg tracking-[0.4em]" />
          <Button type="submit" variant="accent" className="h-12 w-full text-base" loading={loading}>Turn on two-step login</Button>
        </>
      ) : error ? <p className="text-sm font-semibold text-danger-ink">{error}</p> : <div className="py-8 text-center"><Spinner /></div>}
      <p className="text-xs text-muted">There are no backup codes. If you lose your phone, another admin removes your authenticator in People and you set up a new one.</p>
    </form>
  );
}

/** Shown instead of the Console to an admin whose login has not passed the second step. */
export function TwoStepLogin() {
  const { twoStep, signOut, profile } = useAuth();
  return (
    <LoginFrame step={3}>
      <LoginCard className="space-y-4">
        <p className="text-xs font-extrabold uppercase tracking-widest text-gold-ink">RATION Business Console · admin login</p>
        {twoStep === "setup" ? <Setup /> : twoStep === "verify" ? <Verify /> : <div className="py-8 text-center"><Spinner /></div>}
        <button type="button" className="w-full cursor-pointer border-t border-line pt-4 text-center text-sm font-semibold text-muted hover:text-primary-ink" onClick={() => void signOut()}>Log out{profile?.phone ? ` (${shownPhone(profile.phone)})` : ""}</button>
      </LoginCard>
    </LoginFrame>
  );
}
