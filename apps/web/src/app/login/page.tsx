"use client";

import { EventSignUpError, humanCheckOn, loginCodeError, otpOptions, verifyLoginCode } from "@ration/api";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { HumanCheck } from "@/components/auth/HumanCheck";
import { Button, TextField } from "@/components/ui";
import { launchApi } from "@/lib/api";
import { env } from "@/lib/env";
import { safeNextPath } from "@/lib/next-path";
import { formatIndianMobile, normaliseIndianMobile } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

function LoginForm() {
  const router = useRouter();
  // Only a path on this website (never another site: an open redirect).
  const next = safeNextPath(useSearchParams().get("next"));
  const status = useAuth((s) => s.status);
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [seconds, setSeconds] = useState(0);
  // The launch event: guests sign up with a name and the event code, without a phone number.
  const [event, setEvent] = useState(false);
  const [name, setName] = useState("");
  const [eventCode, setEventCode] = useState("");
  // "Are you human?" (Turnstile) before a code is sent or an event guest signs up; off without a site key.
  const checkOn = humanCheckOn(env.turnstileSiteKey);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [checkRun, setCheckRun] = useState(0);
  const needCheck = checkOn && !captchaToken;

  useEffect(() => {
    if (status === "signed_in") router.replace(next);
  }, [status, next, router]);

  useEffect(() => {
    if (seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);

  const sendOtp = async () => {
    const e164 = normaliseIndianMobile(phone);
    if (!e164) return setError("Enter a valid 10-digit Indian mobile number");
    if (needCheck) return setError("Please finish the check that you are human first.");
    setError(null);
    setLoading(true);
    const { error: e } = await supabase.auth.signInWithOtp({ phone: e164, options: otpOptions({ captchaToken }) });
    setLoading(false);
    // A token works once: the check runs again for the next request.
    if (checkOn) setCheckRun((n) => n + 1);
    if (e) return setError(loginCodeError(e));
    setSent(e164);
    setSeconds(30);
  };

  // For a code the person was given (for example by RATION): asking for a new one would replace it.
  const haveCode = () => {
    const e164 = normaliseIndianMobile(phone);
    if (!e164) return setError("Enter a valid 10-digit Indian mobile number");
    setError(null);
    setSent(e164);
    setSeconds(0);
  };

  const verify = async () => {
    if (!sent || code.length !== 6) return;
    setLoading(true);
    setError(null);
    try {
      // A reviewer login (Console > Settings, production only) is tried when the code is not an SMS code.
      const { error: e } = await verifyLoginCode(supabase, sent, code, "customer");
      if (e) {
        setError("That code did not match. Try again.");
        setCode("");
      }
    } catch {
      // Not a wrong code: the login service could not be reached (verifyLoginCode throws it).
      setError("Could not check the code. Check your internet connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const eventSignUp = async () => {
    if (name.trim().length < 2) return setError("Enter your name");
    if (!eventCode.trim()) return setError("Enter the event code");
    if (needCheck) return setError("Please finish the check that you are human first.");
    setError(null);
    setLoading(true);
    try {
      await launchApi.eventSignUp({ code: eventCode, name, captchaToken });
      // The auth listener signs the guest in and the page moves on.
    } catch (e) {
      setError(e instanceof EventSignUpError ? e.message : "Could not sign up. Try again in a moment.");
    } finally {
      setLoading(false);
      if (checkOn) setCheckRun((n) => n + 1);
    }
  };

  if (event) {
    return (
      <div className="mx-auto max-w-md py-10">
        <div className="rounded-tile border border-line bg-card p-6">
          <h1 className="text-display font-black">Join with an event code</h1>
          <p className="mt-1 text-body text-muted">No phone number needed. You can add it later in your account.</p>
          <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); void eventSignUp(); }}>
            <TextField label="Your name" name="name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <TextField label="Event code" name="event-code" autoComplete="off" autoCapitalize="characters" maxLength={40} value={eventCode} onChange={(e) => setEventCode(e.target.value)} error={error} />
            {checkOn ? <HumanCheck siteKey={env.turnstileSiteKey} onToken={setCaptchaToken} resetKey={checkRun} className="min-h-[65px]" /> : null}
            <Button type="submit" variant="accent" size="lg" full loading={loading} disabled={needCheck}>Join</Button>
            <button type="button" className="w-full text-center text-body font-semibold text-primary-ink" onClick={() => { setEvent(false); setError(null); }}>Log in with your phone number instead</button>
            <p className="text-center text-caption text-muted">By continuing you agree to the RationMart Terms of Service and Privacy Policy.</p>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md py-10">
      <div className="rounded-tile border border-line bg-card p-6">
        <h1 className="text-display font-black">{sent ? "Enter the code" : "Log in or sign up"}</h1>
        <p className="mt-1 text-body text-muted">{sent ? `For ${formatIndianMobile(sent)}` : "We will send a one-time password to your number."}</p>
        {!sent ? (
          <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); void sendOtp(); }}>
            <TextField label="Mobile number" name="phone" prefix="+91" inputMode="numeric" autoComplete="tel" maxLength={10} placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} error={error} autoFocus />
            {checkOn ? <HumanCheck siteKey={env.turnstileSiteKey} onToken={setCaptchaToken} resetKey={checkRun} className="min-h-[65px]" /> : null}
            <Button type="submit" variant="accent" size="lg" full loading={loading} disabled={needCheck}>Continue</Button>
            <button type="button" className="w-full text-center text-body font-semibold text-primary-ink" onClick={haveCode}>I already have a code</button>
            <button type="button" className="w-full text-center text-body font-semibold text-primary-ink" onClick={() => { setEvent(true); setError(null); }}>Have an event code?</button>
            <p className="text-center text-caption text-muted">By continuing you agree to the RationMart Terms of Service and Privacy Policy.</p>
          </form>
        ) : (
          <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); void verify(); }}>
            <TextField label="6-digit code" name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); setCode(v); }} error={error} autoFocus className="tracking-[0.5em] text-title" />
            <Button type="submit" variant="accent" size="lg" full loading={loading} disabled={code.length !== 6}>Verify</Button>
            <div className="flex justify-between text-body">
              <button type="button" className="text-muted hover:text-primary-ink" onClick={() => { setSent(null); setCode(""); setError(null); }}>Change number</button>
              <button type="button" className="font-semibold text-primary-ink disabled:text-muted" disabled={seconds > 0 || needCheck} onClick={sendOtp}>{seconds > 0 ? `Resend in ${seconds}s` : "Resend code"}</button>
            </div>
            {checkOn && seconds <= 0 ? <HumanCheck siteKey={env.turnstileSiteKey} onToken={setCaptchaToken} resetKey={checkRun} className="min-h-[65px]" /> : null}
          </form>
        )}
      </div>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
