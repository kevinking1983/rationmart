"use client";

import { humanCheckOn, loginCodeError, requestLoginCode, verifyLoginCode } from "@ration/api";
import { brandMark } from "@ration/shared";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { HumanCheck } from "@/components/auth/HumanCheck";
import { Button, TextField } from "@/components/ui";
import { useCompany } from "@/lib/discover";
import { env } from "@/lib/env";
import { safeNextPath } from "@/lib/next-path";
import { formatIndianMobile, normaliseIndianMobile } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const RESEND_SECONDS = 30;

/** Line icons in the text colour (decorative: the words beside them say it). */
const ICONS = {
  sms: "M4 5h16v11H8l-4 4V5Zm4 5h.01M12 10h.01M16 10h.01",
  cart: "M3 4h2l2.4 11h10.2L20 8H6.2M9 20h.01M17 20h.01",
  shield: "M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Zm-3 9 2 2 4-4",
};
function LineIcon({ name, className = "h-5 w-5" }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={ICONS[name]} />
    </svg>
  );
}

/**
 * Log in or sign up (mockups Login-Web-Phone, -Code, -CodeWrong): one clear way in, the phone number
 * then the SMS code, the same as the app. The event code is gone (decided 28 Nov 2026). The "are you
 * human?" check is the website's (and the Console's) only: with the site key the code request goes
 * with its token through the login-code function (requestLoginCode).
 */
function LoginForm() {
  const router = useRouter();
  // Only a path on this website (never another site: an open redirect).
  const next = safeNextPath(useSearchParams().get("next"));
  const status = useAuth((s) => s.status);
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  // The person typed a code they were given ("I already have a code"): nothing was sent by SMS.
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
  const needCheck = checkOn && !captchaToken;

  useEffect(() => {
    if (status === "signed_in") router.replace(next);
  }, [status, next, router]);

  useEffect(() => {
    if (seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);

  /** Asks for a code; true when it is on its way. */
  const ask = async (e164: string): Promise<boolean> => {
    const { error: e } = await requestLoginCode(supabase, e164, { captchaToken });
    // A token works once: the check runs again for the next request.
    if (checkOn) setCheckRun((n) => n + 1);
    if (e) {
      setError(loginCodeError(e));
      return false;
    }
    return true;
  };

  const sendOtp = async () => {
    const e164 = normaliseIndianMobile(phone);
    if (!e164) return setError(word("common.enterAValid10"));
    if (needCheck) return setError(word("login.pleaseFinishTheCheck"));
    setError(null);
    setLoading(true);
    const ok = await ask(e164);
    setLoading(false);
    if (!ok) return;
    setSent(e164);
    setGiven(false);
    setSeconds(RESEND_SECONDS);
  };

  // The website's resend notice (login build): a new code is asked for in place, and the page says so.
  const resend = async () => {
    if (!sent || seconds > 0 || sending) return;
    if (needCheck) return setError(word("login.pleaseFinishTheCheck"));
    setError(null);
    setNotice(null);
    setSending(true);
    const ok = await ask(sent);
    setSending(false);
    if (!ok) return;
    setGiven(false);
    setSeconds(RESEND_SECONDS);
    setNotice(word("common.aNewCodeIs"));
  };

  // For a code the person was given (for example by RATION): asking for a new one would replace it.
  const haveCode = () => {
    const e164 = normaliseIndianMobile(phone);
    if (!e164) return setError(word("common.enterAValid10"));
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
      // A reviewer login (Console > Settings, production only) is tried when the code is not an SMS code.
      const { error: e } = await verifyLoginCode(supabase, sent, code, "customer");
      if (e) {
        setError(word("login.thatCodeDidNot"));
        setCode("");
      }
    } catch {
      // Not a wrong code: the login service could not be reached (verifyLoginCode throws it).
      setError(word("common.couldNotCheckThe"));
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
    <div className="mx-auto grid max-w-5xl gap-6 py-8 md:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] md:items-start md:py-12">
      <div className="rounded-sheet border border-line bg-card p-6 shadow-[0_12px_40px_-24px_var(--shadow)] md:p-8">
        {!sent ? (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void sendOtp(); }}>
            <div>
              <h1 className="text-display font-black leading-tight">{word("common.logInOrSign")}</h1>
              <p className="mt-1 text-body text-muted">{word("login.weLlSendA6")}</p>
            </div>
            <TextField label={word("common.mobileNumber")} name="phone" prefix="+91" inputMode="numeric" autoComplete="tel" maxLength={10} placeholder="98765 43210" value={phone} onChange={(e) => { setPhone(e.target.value.replace(/\D/g, "")); if (error) setError(null); }} error={error} autoFocus />
            {checkOn ? <HumanCheck siteKey={env.turnstileSiteKey} onToken={setCaptchaToken} resetKey={checkRun} className="min-h-[65px]" /> : null}
            <Button type="submit" variant="accent" size="lg" full loading={loading} disabled={needCheck}>{word("common.continue")}</Button>
            <button type="button" className="w-full cursor-pointer py-2 text-center text-body font-extrabold text-primary-ink hover:underline" onClick={haveCode}>{word("login.iAlreadyHaveA")}</button>
            <LoginFine />
          </form>
        ) : (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void verify(); }}>
            <div className="flex items-center gap-3">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-card bg-mint text-mint-ink" aria-hidden><LineIcon name="sms" className="h-6 w-6" /></span>
              <div>
                <h1 className="text-display font-black leading-tight">{word("common.enterTheCode")}</h1>
                <p className="text-body text-muted">{word("common.for2")}<b className="font-extrabold text-ink">{formatIndianMobile(sent)}</b>{given ? null : word("login.sentBySms")}</p>
              </div>
            </div>
            <TextField label={word("common.n6DigitCode")} name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); if (error) setError(null); }} error={error} autoFocus className="tracking-[0.5em] text-title" />
            <Button type="submit" variant="accent" size="lg" full loading={loading} disabled={code.length !== 6}>{word("common.verify")}</Button>
            <div className="flex items-center justify-between text-body">
              <button type="button" className="cursor-pointer py-2 font-semibold text-muted hover:text-primary-ink" onClick={changeNumber}>{word("common.changeNumber")}</button>
              <button type="button" className="cursor-pointer py-2 font-extrabold text-primary-ink disabled:cursor-not-allowed disabled:text-muted" disabled={seconds > 0 || needCheck || sending} onClick={() => void resend()}>
                {sending ? word("common.sending") : seconds > 0 ? word("login.resendInS", { seconds }) : given ? word("common.sendMeACode") : word("common.resendCode")}
              </button>
            </div>
            {notice ? <p className="text-center text-label font-extrabold text-mint-ink" role="status">{notice}</p> : null}
            {checkOn && seconds <= 0 ? <HumanCheck siteKey={env.turnstileSiteKey} onToken={setCaptchaToken} resetKey={checkRun} className="min-h-[65px]" /> : null}
          </form>
        )}
      </div>
      <WhyPanel />
    </div>
  );
}

/** Terms and Privacy as real links, the four policy links, and the brand line with the trademark coin. */
function LoginFine() {
  const company = useCompany();
  const link = "font-bold text-primary-ink underline underline-offset-2";
  return (
    <div className="space-y-2 pt-1 text-center text-caption text-muted">
      <p>
        {word("login.byContinuingYouAgree")}<Link href="/terms" className={link}>{word("common.terms")}</Link>{word("common.and")}<Link href="/privacy" className={link}>{word("common.privacyPolicy")}</Link>.
      </p>
      <nav aria-label={word("common.policies")} className="flex flex-wrap items-center justify-center gap-x-1">
        {[["Terms", "/terms"], ["Privacy", "/privacy"], ["Refunds", "/refunds"], ["Contact", "/contact"]].map(([label, href], i) => (
          <span key={href} className="flex items-center gap-x-1">
            {i > 0 ? <span aria-hidden>·</span> : null}
            <Link href={href} className={`${link} inline-block px-1 py-1.5`}>{label}</Link>
          </span>
        ))}
      </nav>
      <p className="flex items-center justify-center gap-0 text-small">
        {/* The coin as it is, 32 px, with a quarter of its width clear around it. */}
        <span className="p-2"><Image src="/logo.png" alt="" width={32} height={32} className="h-8 w-8" /></span>
        <span>{brandMark(company)}{word("common.aBrandOf")}{company.legalName}</span>
      </p>
    </div>
  );
}

/** The deep green panel beside the form: the two promises and why we ask for the number. */
function WhyPanel() {
  // While Opening soon (waitlist build) the eyebrow says so, so the two lines read as the promise to come.
  const soon = useLocation((s) => s.openingSoon);
  const points: { icon: keyof typeof ICONS; text: string }[] = [
    { icon: "sms", text: word("login.yourNumberIsYour") },
    { icon: "cart", text: word("login.yourCartListsAnd") },
    { icon: "shield", text: word("login.weUseItTo") },
  ];
  return (
    <aside className="rounded-sheet bg-primary-dark p-5 text-on-primary md:p-7">
      <div className="relative -rotate-1 rounded-card border-t-[3px] border-dashed border-gold bg-page p-5 pr-24 text-ink">
        <p className="text-small font-extrabold tracking-[0.2em] text-gold-ink">{soon?.on ? word("common.openingSoonIn", { toUpperCase: soon.city.toUpperCase() }) : word("common.yourNeighbourhoodRation")}</p>
        <p className="mt-2 text-title font-black leading-tight text-primary-ink md:text-display">{word("login.dailyNeedsInMinutes")}</p>
        <p className="text-title font-black leading-tight text-gold-ink md:text-display">{word("login.monthlyRationInTwo")}</p>
        <span className="absolute bottom-2 right-2 p-4"><Image src="/logo.png" alt={word("common.rationmart")} width={56} height={56} className="h-14 w-14" /></span>
      </div>
      <p className="mt-6 text-small font-extrabold tracking-[0.12em] text-gold-on-green">{word("login.whyWeAskFor")}</p>
      <ul className="mt-3 space-y-3">
        {points.map(({ icon, text }) => (
          <li key={text} className="flex gap-3 text-body text-on-primary-muted">
            <span className="mt-0.5 shrink-0 text-gold-on-green"><LineIcon name={icon} /></span>
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
