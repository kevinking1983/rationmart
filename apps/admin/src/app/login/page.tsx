"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { humanCheckOn, loginCodeError, requestLoginCode } from "@ration/api";
import { useEffect, useState } from "react";

import { HumanCheck } from "@/components/human-check";
import { LoginCard, LoginFrame, LoginNote, PhoneField, shownPhone } from "@/components/login-frame";
import { Button, Field } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { homeFor, useAuth } from "@/stores/auth";
import { TEST_NUMBERS, env } from "@/lib/env";

const RESEND_SECONDS = 30;

const normalise = (input: string) => {
  const d = input.replace(/\D/g, "");
  const local = d.length === 12 && d.startsWith("91") ? d.slice(2) : d;
  return (TEST_NUMBERS ? /^[5-9]\d{9}$/ : /^[6-9]\d{9}$/).test(local) ? `91${local}` : null;
};

const NO_ACCOUNT = "This number has no RationMart account. Retailer staff: log in to the RationMart app or website once, then ask RationMart to add you to your shop.";

/**
 * The Console's login (mockups Login-Console-Phone and -Code): the work number, then the SMS code,
 * with Resend after 30 seconds, all 6 digits before Verify, and the number it was sent to. Who lands
 * where after login is unchanged (homeFor). Console 2 shows this same page.
 */
export default function LoginPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const profile = useAuth((s) => s.profile);
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  // The code was given (People > Login codes), not sent by SMS just now.
  const [given, setGiven] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [seconds, setSeconds] = useState(0);
  // "Are you human?" (Turnstile) before a code is sent; off without a site key.
  const checkOn = humanCheckOn(env.turnstileSiteKey);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [checkRun, setCheckRun] = useState(0);

  useEffect(() => {
    // Staff and admins land on the console, support agents on the inbox, retailer partners on their
    // shop's orders; the shell refuses everyone else.
    if (status === "signed_in") router.replace(homeFor(profile));
  }, [status, profile, router]);

  useEffect(() => {
    if (seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);

  /** Asks for a code (the Console never makes accounts); true when it is on its way. */
  const ask = async (e164: string): Promise<boolean> => {
    const { error: e } = await requestLoginCode(supabase, e164, { captchaToken, shouldCreateUser: false });
    // A token works once: the check runs again for the next request.
    if (checkOn) setCheckRun((n) => n + 1);
    if (e) {
      setError(/signups not allowed/i.test(e.message) ? NO_ACCOUNT : loginCodeError(e));
      return false;
    }
    return true;
  };

  const send = async () => {
    const e164 = normalise(phone);
    if (!e164) return setError("Enter a valid 10-digit mobile number");
    if (checkOn && !captchaToken) return setError("Please finish the check that you are human first.");
    setLoading(true);
    setError(null);
    const ok = await ask(e164);
    setLoading(false);
    if (!ok) return;
    setSent(e164);
    setGiven(false);
    setSeconds(RESEND_SECONDS);
  };

  const resend = async () => {
    if (!sent || seconds > 0 || sending) return;
    if (checkOn && !captchaToken) return setError("Please finish the check that you are human first.");
    setSending(true);
    setError(null);
    setNotice(null);
    const ok = await ask(sent);
    setSending(false);
    if (!ok) return;
    setGiven(false);
    setSeconds(RESEND_SECONDS);
    setNotice("A new code is on its way.");
  };

  // For a code the person was given (for example by an admin, from People > Login codes): asking
  // for a new one would replace it.
  const haveCode = () => {
    const e164 = normalise(phone);
    if (!e164) return setError("Enter a valid 10-digit mobile number");
    setError(null);
    setSent(e164);
    setGiven(true);
    setSeconds(0);
  };

  const verify = async () => {
    if (!sent || code.length !== 6) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const { error: e } = await supabase.auth.verifyOtp({ phone: sent, token: code, type: "sms" });
      if (e) {
        setError((e as { status?: number }).status === 0 ? "Could not check the code. Check your internet connection and try again." : "That code did not match.");
        setCode("");
      }
    } catch {
      setError("Could not check the code. Check your internet connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const changeNumber = () => {
    setSent(null);
    setCode("");
    setError(null);
    setNotice(null);
  };

  return (
    <LoginFrame step={sent ? 2 : 1}>
      <LoginCard>
        <form onSubmit={(e) => { e.preventDefault(); void (sent ? verify() : send()); }} className="space-y-4">
          {/* The coin as it is, with its clear space around it. */}
          <span className="mx-auto block w-fit p-4"><Image src="/logo.png" alt="RationMart" width={72} height={72} priority className="h-[72px] w-[72px]" /></span>
          <div>
            <p className="text-xs font-semibold text-muted">RationMart Business Console</p>
            <h1 className="text-[22px] font-black leading-tight">{sent ? "Enter the code" : "Staff, support and partner login"}</h1>
            {sent ? <p className="mt-0.5 text-sm text-muted">{given ? "For" : "Sent to"} <b className="font-extrabold text-ink">{shownPhone(sent)}</b></p> : null}
          </div>
          {!sent ? (
            <>
              <PhoneField label="Mobile number" inputMode="numeric" autoComplete="tel" maxLength={10} placeholder="98480 12345" value={phone} onChange={(e) => { setPhone(e.target.value.replace(/\D/g, "")); if (error) setError(null); }} error={error} autoFocus />
              <LoginNote icon="sms">Your work number: we send a 6-digit code by SMS.</LoginNote>
              {checkOn ? <HumanCheck siteKey={env.turnstileSiteKey} onToken={setCaptchaToken} resetKey={checkRun} className="min-h-[65px]" /> : null}
            </>
          ) : (
            <Field label="6-digit OTP" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); if (error) setError(null); }} error={error} autoFocus className="h-12 text-lg tracking-[0.4em]" />
          )}
          <Button type="submit" className="h-12 w-full text-base" loading={loading} disabled={sent ? code.length !== 6 : checkOn && !captchaToken}>{sent ? "Verify" : "Send OTP"}</Button>
          {sent ? (
            <>
              <div className="flex items-center justify-between text-sm">
                <button type="button" className="cursor-pointer py-1.5 font-semibold text-muted hover:text-primary-ink" onClick={changeNumber}>Change number</button>
                <button type="button" className="cursor-pointer py-1.5 font-bold text-primary-ink disabled:cursor-not-allowed disabled:text-muted" disabled={seconds > 0 || sending || (checkOn && !captchaToken)} onClick={() => void resend()}>
                  {sending ? "Sending…" : seconds > 0 ? `Resend in ${seconds}s` : given ? "Send me a code" : "Resend code"}
                </button>
              </div>
              {notice ? <p className="text-center text-sm font-bold text-mint-ink" role="status">{notice}</p> : null}
              {checkOn && seconds <= 0 ? <HumanCheck siteKey={env.turnstileSiteKey} onToken={setCaptchaToken} resetKey={checkRun} className="min-h-[65px]" /> : null}
            </>
          ) : (
            <button type="button" className="w-full cursor-pointer py-1.5 text-center text-sm font-semibold text-muted hover:text-primary-ink" onClick={haveCode}>I already have a code</button>
          )}
        </form>
      </LoginCard>
    </LoginFrame>
  );
}
