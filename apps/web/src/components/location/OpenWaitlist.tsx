"use client";

import {
  OPEN_WAITLIST_CONSENT_WEB,
  OPEN_WAITLIST_OTHER_AREA,
  OPEN_WAITLIST_PRIVACY_WEB,
  describeOpenWaitlistError,
  humanCheckOn,
  joinOpenWaitlist,
  matchPlannedArea,
  openWaitlistDoneWeb,
  waitlistPhone,
  type OpenWaitlistResult,
} from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { HumanCheck } from "@/components/auth/HumanCheck";
import { Button, TextField } from "@/components/ui";
import { env } from "@/lib/env";
import { supabase } from "@/lib/supabase";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const DEVICE_KEY = "ration.waitlist-device";

/**
 * This browser's own id for the daily limit ("at most 4 numbers a day from one computer"): a random
 * id kept in the browser. The waitlist-join function hashes it before the database sees it. Clearing
 * the browser makes a new one, which is why the website also has the human check and the limit per
 * internet address.
 */
// b2border build (0151): exported for the business waitlist (No business delivery here yet).
export const browserId = (): string => {
  const fresh = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
  try {
    const saved = localStorage.getItem(DEVICE_KEY);
    if (saved && saved.length >= 8) return saved;
    const id = `web-${fresh()}`;
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return `web-${fresh()}`;
  }
};

/**
 * "Join the list" without a login (waitlist build, decided 30 Nov 2026): name, an Indian mobile and the
 * area; the "are you human?" check while it is on; no login and no SMS. Each number once per area.
 * at: the place the visitor chose, when they did (it picks the planned area its name mentions).
 * Starts as one "Join the list" button, so the notice it sits in stays small on every page.
 * waitlist build (0175, review point 132): the website stays minimal (the owner): the spot stays optional and
 * its list sends nothing (no SMS cost); it helps choose where to open next, and its words say so. The app's
 * list (with a spot) is told when a store opens.
 */
export function OpenWaitlistForm({ at }: { at?: { lat: number; lng: number; label?: string; pincode?: string } | null }) {
  const [open, setOpen] = useState(false);
  if (!open) return <Button className="mt-2" size="sm" variant="secondary" onClick={() => setOpen(true)} aria-expanded={false}>{word("location.joinTheList")}</Button>;
  return <JoinForm at={at} />;
}

function JoinForm({ at }: { at?: { lat: number; lng: number; label?: string; pincode?: string } | null }) {
  const planned = useLocation((s) => s.openingSoon?.areas ?? []);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [choice, setChoice] = useState(() => matchPlannedArea(planned, at?.label) ?? (planned.length ? "" : OPEN_WAITLIST_OTHER_AREA));
  const [typed, setTyped] = useState("");
  const [consent, setConsent] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [checkRun, setCheckRun] = useState(0);
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<{ result: OpenWaitlistResult; area: string } | null>(null);
  const checkOn = humanCheckOn(env.turnstileSiteKey);

  const area = choice === OPEN_WAITLIST_OTHER_AREA ? typed.trim() : choice;
  const ten = waitlistPhone(phone);
  const errors = { name: name.trim() ? null : "Enter your name.", phone: ten ? null : "Enter a 10-digit Indian mobile number.", area: area ? null : "Choose or type your area." };
  const join = useMutation({
    mutationFn: () => joinOpenWaitlist(supabase, { name, phone: ten ?? phone, area, lat: at?.lat ?? null, lng: at?.lng ?? null, pincode: at?.pincode ?? null, consent },
      { from: "web", device: browserId(), token }),
    onSuccess: (result) => setDone({ result, area }),
    // A token works once: the check runs again for the next try.
    onSettled: () => setCheckRun((n) => n + 1),
  });

  if (done) {
    return (
      <div className="mt-2 space-y-1 text-ink" aria-live="polite">
        <p className="font-semibold">{openWaitlistDoneWeb(done.result, done.area)}</p>
        <button type="button" className="cursor-pointer text-caption font-bold text-primary-ink underline" onClick={() => { setDone(null); setPhone(""); setName(""); setConsent(false); join.reset(); }}>
          {word("location.addAnotherNumber")}
        </button>
      </div>
    );
  }
  const submit = () => {
    setTried(true);
    if (errors.name || errors.phone || errors.area || !consent || (checkOn && !token)) return;
    join.mutate();
  };
  return (
    <form className="mt-2 space-y-3 text-ink" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
      <TextField label={word("common.yourName")} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" error={tried ? errors.name : null} />
      <TextField label={word("common.mobileNumber")} prefix="+91" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel-national" maxLength={16}
        error={tried ? errors.phone : null} />
      {planned.length ? (
        <label className="block space-y-1">
          <span className="text-label font-semibold text-ink">{word("common.yourArea")}</span>
          <select value={choice} onChange={(e) => setChoice(e.target.value)}
            className={`h-12 w-full rounded-xl border bg-card px-3 text-body text-ink outline-none focus:border-primary-ink ${tried && errors.area && choice !== OPEN_WAITLIST_OTHER_AREA ? "border-danger-ink" : "border-line"}`}>
            <option value="">{word("location.chooseYourArea")}</option>
            {planned.map((a) => <option key={a} value={a}>{a}</option>)}
            <option value={OPEN_WAITLIST_OTHER_AREA}>{OPEN_WAITLIST_OTHER_AREA}</option>
          </select>
          {tried && errors.area && choice !== OPEN_WAITLIST_OTHER_AREA ? <span className="text-caption text-danger-ink">{errors.area}</span> : null}
        </label>
      ) : null}
      {choice === OPEN_WAITLIST_OTHER_AREA ? (
        <TextField label={planned.length ? word("location.typeYourArea") : word("common.yourArea")} value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={60} placeholder={word("common.forExampleKondapur")}
          error={tried ? errors.area : null} />
      ) : null}
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>{OPEN_WAITLIST_CONSENT_WEB}</span>
      </label>
      {tried && !consent ? <p className="text-caption text-danger-ink">{word("location.tickTheBoxTo")}</p> : null}
      <p className="text-caption text-muted">
        {OPEN_WAITLIST_PRIVACY_WEB} <Link href="/privacy#waitlist" className="font-semibold text-primary-ink underline">{word("common.privacyNotice")}</Link>
      </p>
      {checkOn ? <HumanCheck siteKey={env.turnstileSiteKey} onToken={setToken} resetKey={checkRun} action="waitlist" className="min-h-[65px]" /> : null}
      <Button type="submit" size="sm" loading={join.isPending} disabled={checkOn && !token}>{word("location.joinTheList")}</Button>
      {join.isError ? <p className="text-danger-ink" role="alert">{describeOpenWaitlistError(join.error)}</p> : null}
    </form>
  );
}
