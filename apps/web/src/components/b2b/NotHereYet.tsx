"use client";

import {
  BUSINESS_TYPES,
  BUSINESS_WAITLIST_CONSENT,
  businessJoinedText,
  describeBusinessWaitlistError,
  humanCheckOn,
  joinOpenWaitlist,
  notHereYetText,
  OPEN_WAITLIST_PRIVACY,
  waitlistPhone,
  type OpenWaitlistResult,
} from "@ration/api";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { HumanCheck } from "@/components/auth/HumanCheck";
import { useLocationModal } from "@/components/location/LocationModal";
import { browserId } from "@/components/location/OpenWaitlist";
import { Button, Card, TextField } from "@/components/ui";
import { b2bOrdersApi } from "@/lib/api";
import { env } from "@/lib/env";
import { supabase } from "@/lib/supabase";
import { useLocation, type DeliveryLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/** The area the not-here-yet line names: the place's own name, or a saved address's city. */
export const areaOf = (l: DeliveryLocation): string => (l.addressId ? l.city : l.label.split(",")[0] ?? "").trim() || l.city;

/**
 * b2border build (0151): whether a wholesale shop delivers to the chosen place, asked before the login
 * and GSTIN gate (there is nothing to log in for where none does). "loading" until it is known; true
 * with no location (the gate's own steps ask for it).
 */
export const useBusinessDeliversHere = (): boolean | "loading" => {
  const location = useLocation((s) => s.location);
  const q = useQuery({
    queryKey: ["b2b-delivers-here", location?.lat ?? 0, location?.lng ?? 0],
    queryFn: () => b2bOrdersApi.deliversHere(location!.lat, location!.lng),
    enabled: !!location,
    staleTime: 5 * 60_000,
  });
  if (!location) return true;
  if (q.isLoading) return "loading";
  return q.data ?? true;
};

/**
 * "No business delivery here yet." (the B2B-NotHereYet mockup): Tell me when, onto the area's business
 * list without a login (the waitlist-join function, Business tag; business name and type optional),
 * with the "are you human?" check while it is on. Nothing of it is kept in the browser.
 */
export function NotHereYet() {
  const location = useLocation((st) => st.location);
  const tenMin = useLocation((st) => st.stores.ten_min ?? null);
  const twoDay = useLocation((st) => st.stores.two_day ?? null);
  const setSection = useLocation((st) => st.setSection);
  const openLocation = useLocationModal((s) => s.open);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [type, setType] = useState<string | null>(null);
  const [area, setArea] = useState(() => (location ? areaOf(location) : ""));
  const [consent, setConsent] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [checkRun, setCheckRun] = useState(0);
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<OpenWaitlistResult | null>(null);
  const checkOn = humanCheckOn(env.turnstileSiteKey);
  const ten = waitlistPhone(phone);
  const errors = { name: name.trim() ? null : "Enter your name.", phone: ten ? null : "Enter a 10-digit Indian mobile number.", area: area.trim() ? null : "Type your area." };
  const join = useMutation({
    mutationFn: () =>
      joinOpenWaitlist(
        supabase,
        { name, phone: ten ?? phone, area, lat: location?.lat ?? null, lng: location?.lng ?? null, pincode: location?.pincode ?? null, consent, business: true, business_name: businessName, business_type: type },
        { from: "web", device: browserId(), token },
      ),
    onSuccess: setDone,
    // A token works once: the check runs again for the next try.
    onSettled: () => setCheckRun((n) => n + 1),
  });
  const submit = () => {
    setTried(true);
    if (errors.name || errors.phone || errors.area || !consent || (checkOn && !token)) return;
    join.mutate();
  };
  const where = location ? `${areaOf(location)}${location.pincode ? `, ${location.pincode}` : ""}` : null;

  return (
    <div className="mx-auto max-w-xl space-y-3 py-8">
      <h1 className="text-display font-black">{word("b2b.noBusinessDeliveryHere")}</h1>
      <p className="text-body text-muted">{notHereYetText(where)}</p>
      {done ? (
        <Card tone="mint">
          <p className="font-extrabold text-ink" aria-live="polite">✓ {done === "already" ? word("b2b.youReAlreadyOn", { trim: area.trim() }) : businessJoinedText(area)}</p>
        </Card>
      ) : (
        <Card>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label={word("common.yourName")} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" error={tried ? errors.name : null} />
              <TextField label={word("common.mobileNumber")} prefix="+91" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel-national" maxLength={16} error={tried ? errors.phone : null} />
            </div>
            <TextField label={word("b2b.businessNameOptional")} value={businessName} onChange={(e) => setBusinessName(e.target.value)} maxLength={120} />
            <fieldset>
              <legend className="text-label font-semibold text-ink">{word("b2b.typeOfBusinessOptional")}</legend>
              <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={word("b2b.typeOfBusiness")}>
                {BUSINESS_TYPES.map((t) => {
                  const on = type === t.value;
                  return (
                    <button key={t.value} type="button" role="radio" aria-checked={on} onClick={() => setType(on ? null : t.value)}
                      className={`min-h-9 cursor-pointer rounded-full border px-3 text-caption ${on ? "border-primary-ink bg-mint font-extrabold text-primary-ink" : "border-line bg-card text-ink hover:bg-sunken"}`}>
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <TextField label={word("common.yourArea")} value={area} onChange={(e) => setArea(e.target.value)} maxLength={60} placeholder={word("common.forExampleKondapur")} error={tried ? errors.area : null} />
            <label className="flex items-start gap-2 text-body">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>{BUSINESS_WAITLIST_CONSENT}</span>
            </label>
            {tried && !consent ? <p className="text-caption text-danger-ink">{word("common.tickTheBoxTo")}</p> : null}
            <p className="text-caption text-muted">
              {OPEN_WAITLIST_PRIVACY} <Link href="/privacy#waitlist" className="font-semibold text-primary-ink underline">{word("common.privacyNotice")}</Link>
            </p>
            {checkOn ? <HumanCheck siteKey={env.turnstileSiteKey} onToken={setToken} resetKey={checkRun} action="waitlist" className="min-h-[65px]" /> : null}
            <Button type="submit" loading={join.isPending} disabled={checkOn && !token}>{word("b2b.tellMeWhen")}</Button>
            {join.isError ? <p className="text-body text-danger-ink" role="alert">{describeBusinessWaitlistError(join.error)}</p> : null}
          </form>
        </Card>
      )}
      {tenMin || twoDay ? (
        <Card>
          <p className="text-label">{tenMin && twoDay ? word("b2b.n10MinuteAnd2") : tenMin ? word("b2b.n10MinuteDeliveryIs") : word("b2b.n2DayDeliveryIs")}</p>
          <Button className="mt-2" variant="secondary" size="sm" onClick={() => setSection(tenMin ? "ten_min" : "two_day")}>{tenMin ? word("b2b.shop10Min") : word("b2b.shop2Day")}</Button>
        </Card>
      ) : null}
      <Button variant="ghost" onClick={openLocation}>{word("common.changeLocation")}</Button>
    </div>
  );
}
