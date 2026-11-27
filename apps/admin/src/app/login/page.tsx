"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { humanCheckOn, loginCodeError, otpOptions } from "@ration/api";
import { useEffect, useState } from "react";

import { HumanCheck } from "@/components/human-check";
import { Button, Field } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { homeFor, useAuth } from "@/stores/auth";
import { TEST_NUMBERS, env } from "@/lib/env";

const normalise = (input: string) => {
  const d = input.replace(/\D/g, "");
  const local = d.length === 12 && d.startsWith("91") ? d.slice(2) : d;
  return (TEST_NUMBERS ? /^[5-9]\d{9}$/ : /^[6-9]\d{9}$/).test(local) ? `91${local}` : null;
};

export default function LoginPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const profile = useAuth((s) => s.profile);
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // "Are you human?" (Turnstile) before a code is sent; off without a site key.
  const checkOn = humanCheckOn(env.turnstileSiteKey);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [checkRun, setCheckRun] = useState(0);

  useEffect(() => {
    // Staff and admins land on the console, support agents on the inbox, retailer partners on their
    // shop's orders; the shell refuses everyone else.
    if (status === "signed_in") router.replace(homeFor(profile));
  }, [status, profile, router]);

  const send = async () => {
    const e164 = normalise(phone);
    if (!e164) return setError("Enter a valid 10-digit mobile number");
    if (checkOn && !captchaToken) return setError("Please finish the check that you are human first.");
    setLoading(true);
    setError(null);
    const { error: e } = await supabase.auth.signInWithOtp({ phone: e164, options: otpOptions({ captchaToken, shouldCreateUser: false }) });
    setLoading(false);
    // A token works once: the check runs again for the next request.
    if (checkOn) setCheckRun((n) => n + 1);
    if (e) return setError(e.message.includes("Signups not allowed") ? "This number has no RationMart account. Retailer staff: log in to the RationMart app or website once, then ask RationMart to add you to your shop." : loginCodeError(e));
    setSent(e164);
  };

  // For a code the person was given (for example by an admin, from People > Login codes): asking
  // for a new one would replace it.
  const haveCode = () => {
    const e164 = normalise(phone);
    if (!e164) return setError("Enter a valid 10-digit mobile number");
    setError(null);
    setSent(e164);
  };

  const verify = async () => {
    if (!sent) return;
    setLoading(true);
    const { error: e } = await supabase.auth.verifyOtp({ phone: sent, token: code, type: "sms" });
    setLoading(false);
    if (e) setError("That code did not match.");
  };

  return (
    <div className="grid min-h-screen place-items-center bg-primary-dark p-4">
      <form onSubmit={(e) => { e.preventDefault(); void (sent ? verify() : send()); }} className="w-full max-w-sm space-y-4 rounded-box border border-line bg-card p-6 shadow-[0_12px_40px_-12px_var(--shadow)]">
        <Image src="/logo.png" alt="RationMart" width={96} height={96} priority className="mx-auto h-24 w-24" />
        <div><p className="text-xs font-semibold text-muted">RationMart Business Console</p><h1 className="text-[22px] font-black leading-tight">{sent ? "Enter the code" : "Staff, support and partner login"}</h1></div>
        {!sent ? <Field label="Mobile number" inputMode="numeric" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} error={error} autoFocus /> : <Field label="6-digit OTP" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} error={error} autoFocus />}
        {checkOn && !sent ? <HumanCheck siteKey={env.turnstileSiteKey} onToken={setCaptchaToken} resetKey={checkRun} className="min-h-[65px]" /> : null}
        <Button type="submit" className="w-full" loading={loading} disabled={!sent && checkOn && !captchaToken}>{sent ? "Verify" : "Send OTP"}</Button>
        {sent ? <button type="button" className="w-full text-center text-xs text-muted" onClick={() => { setSent(null); setCode(""); }}>Change number</button> : <button type="button" className="w-full text-center text-xs text-muted" onClick={haveCode}>I already have a code</button>}
      </form>
    </div>
  );
}
