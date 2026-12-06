"use client";

import { SHARE_TOKEN, describeForOthersError, floorFields, floorFormError, type LocationRequestForReceiver } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";

import { useRequireLogin } from "@/components/account/useRequireLogin";
import { AppButtons } from "@/components/forOthers/OpenInApp";
import { PointPicker } from "@/components/forOthers/PointPicker";
import { FloorLift } from "@/components/location/FloorLift";
import { Button, Spinner, TextField } from "@/components/ui";
import { forOthersApi } from "@/lib/api";
import { getBrowserPosition, maps, type ResolvedAddress } from "@/lib/maps";
import { word } from "@ration/shared/src/words";

/**
 * customer build (r1): "<first name> wants to send you something. Where should it go?" answered on the
 * website too (it only said "open this in the app", so a receiver without the app, or on an iPhone,
 * could not answer). The same as the app's screen (apps/mobile/src/app/where/[token].tsx): after the
 * login, the receiver puts the pin on their door (search, the map or their location), adds the house
 * and a landmark, and may share their phone number with the sender for this delivery. Only the sender
 * sees the answer; it can be changed while the link works. Nothing here changes the receiver's own
 * delivery address.
 */
export function WhereAnswer({ token }: { token: string }) {
  const userId = useRequireLogin(`/where/${encodeURIComponent(token)}`);
  const qc = useQueryClient();
  const valid = SHARE_TOKEN.test(token);
  const key = ["location-request-view", token];
  const view = useQuery({ queryKey: key, queryFn: () => forOthersApi.locationRequest.view(token), enabled: !!userId && valid, retry: false });
  const r = view.data;

  const stop = !valid
    ? "This link doesn't look right. Ask for it to be sent again."
    : view.isError ? describeForOthersError(view.error)
    : r?.is_mine ? describeForOthersError(new Error("OWN_REQUEST"))
    : r?.answered_by_other ? describeForOthersError(new Error("ALREADY_ANSWERED"))
    : r?.status === "expired" ? describeForOthersError(new Error("REQUEST_EXPIRED"))
    : r?.status === "cancelled" ? describeForOthersError(new Error("REQUEST_CANCELLED"))
    : null;

  return (
    <div className="mx-auto max-w-md space-y-4 py-8">
      {!userId ? (
        <div className="py-20 text-center"><Spinner /></div>
      ) : stop ? (
        <div className="space-y-4 rounded-box border border-line bg-card p-5 text-center">
          <p className="text-body text-muted">{stop}</p>
          <Link href="/" className="inline-block rounded-xl bg-primary px-4 py-3 font-extrabold text-on-primary hover:bg-primary-dark">{word("common.shopOnRationmart")}</Link>
        </div>
      ) : !r ? (
        <div className="py-20 text-center"><Spinner /></div>
      ) : (
        <AnswerForm token={token} request={r} onSent={(next) => qc.setQueryData(key, next)} />
      )}
      <details className="text-center text-caption text-muted">
        <summary className="cursor-pointer">{word("forOthers.haveTheRationmartApp")}</summary>
        <div className="mt-3"><AppButtons path={`/where/${encodeURIComponent(token)}`} /></div>
      </details>
    </div>
  );
}

function AnswerForm({ token, request: r, onSent }: { token: string; request: LocationRequestForReceiver; onSent: (r: LocationRequestForReceiver) => void }) {
  const from = r.from_first_name;
  const earlier = r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : null;
  const [place, setPlace] = useState<ResolvedAddress | null>(earlier ? { label: word("forOthers.yourEarlierAnswer"), line1: "", city: "", state: "", pincode: "", ...earlier } : null);
  const [house, setHouse] = useState(r.line1 ?? "");
  const [landmark, setLandmark] = useState(r.landmark ?? "");
  const [sharePhone, setSharePhone] = useState(!!r.share_phone);
  // leftovers build (0185): heavy items to the door; the floor and the lift, as the address forms ask.
  const [floor, setFloor] = useState<number | null>(r.floor ?? null);
  const [lift, setLift] = useState<boolean | null>(r.lift ?? null);
  const [locating, setLocating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(!r.answered_by_me);

  // rvcust (review finding 4): the earlier answer comes back as a point only (no area, city, state or
  // pincode), and sending it so would wipe those from the sender's checkout. Name the place under the
  // earlier pin when the form opens, as the app does (apps/mobile/src/app/where/[token].tsx); kept only
  // while the pin is still there (a pin moved meanwhile has its own name).
  useEffect(() => {
    if (!earlier) return;
    let cancelled = false;
    void maps.reverseGeocode(earlier).then(
      (named) => !cancelled && setPlace((cur) => (cur && unnamed(cur) && cur.lat === earlier.lat && cur.lng === earlier.lng ? { ...named, ...earlier } : cur)),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
    // Once, for the answer the form opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const locate = async () => {
    setLocating(true);
    setProblem(null);
    const p = await getBrowserPosition();
    if (!p) setProblem(word("forOthers.weCouldnTRead"));
    else setPlace((await maps.reverseGeocode(p).catch(() => null)) ?? { label: word("forOthers.yourLocation"), line1: "", city: "", state: "", pincode: "", ...p });
    setLocating(false);
  };

  const send = useMutation({
    mutationFn: async () => {
      if (!place) throw new Error("Put the pin on your door first, or use your current location.");
      if (!house.trim()) throw new Error("Add your house, flat or building, so the delivery partner finds the door.");
      const floorProblem = floorFormError(floor, lift);
      if (floorProblem) throw new Error(floorProblem);
      // rvcust (finding 4): still unnamed (the lookup above has not answered): named now, as the app does.
      const named = unnamed(place) ? await maps.reverseGeocode(place).catch(() => place) : place;
      return forOthersApi.locationRequest.answer(token, {
        lat: place.lat,
        lng: place.lng,
        line1: house.trim(),
        landmark: landmark.trim() || null,
        sharePhone,
        area: named.line1 || null,
        city: named.city || null,
        state: named.state || null,
        pincode: named.pincode || null,
        ...floorFields(floor, lift),
      });
    },
    onSuccess: (next) => {
      setProblem(null);
      setEditing(false);
      onSent(next);
    },
    onError: (e) => setProblem(describeForOthersError(e)),
  });

  if (!editing) {
    return (
      <div className="space-y-3 rounded-tile bg-mint p-5">
        <h1 className="text-heading font-extrabold">{word("common.sentTo")}{from}</h1>
        <p className="text-body text-muted">
          {from}{word("common.canNowSendIt")}{[r.line1, r.landmark ? `near ${r.landmark}` : null].filter(Boolean).join(", ") || word("common.yourPlace")}{word("common.youCanChangeIt")}
        </p>
        <Button variant="secondary" onClick={() => setEditing(true)}>{word("common.changeThePlace")}</Button>
      </div>
    );
  }

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <div className="rounded-tile bg-primary-dark px-5 py-5 text-on-primary">
        <p className="text-small font-extrabold uppercase tracking-wide text-gold-on-green">{word("common.aDeliveryForYou2")}</p>
        <h1 className="mt-1 text-title font-extrabold leading-tight">{from}{word("common.wantsToSendYou")}</h1>
        <p className="mt-1 text-caption text-on-primary-muted">{word("common.only")}{from}{word("common.seesItForThis")}</p>
      </div>
      <PointPicker value={place} start={earlier} onChange={setPlace} searchLabel={word("forOthers.searchYourAreaOr")} />
      <Button type="button" variant="secondary" full loading={locating} onClick={() => void locate()}>{word("common.useMyCurrentLocation")}</Button>
      {place?.line1 || place?.label ? <p className="rounded-xl bg-mint px-3 py-2 text-label font-semibold" aria-live="polite">{place.line1 || place.label}</p> : null}
      <TextField label={word("common.houseFlatOrBuilding")} placeholder={word("common.forExamplePlot14")} value={house} onChange={(e) => setHouse(e.target.value)} maxLength={120} />
      <TextField label={word("common.landmarkOptional")} placeholder={word("common.forExampleNearThe")} value={landmark} onChange={(e) => setLandmark(e.target.value)} maxLength={120} />
      <FloorLift floor={floor} lift={lift} onFloor={setFloor} onLift={setLift} />
      <label className="flex cursor-pointer items-center gap-3 text-label">
        <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={sharePhone} onChange={(e) => setSharePhone(e.target.checked)} />
        {word("common.shareMyPhoneNumber")}{from}{word("common.forThisDelivery")}
      </label>
      {problem ? <p className="text-caption text-danger-ink" role="alert">{problem}</p> : null}
      <Button type="submit" full loading={send.isPending}>{word("forOthers.sendTo")}{from}</Button>
    </form>
  );
}

/** rvcust (finding 4): a point without its area, city, state and pincode (the earlier answer as it comes back). */
const unnamed = (p: ResolvedAddress): boolean => !p.line1 && !p.city && !p.state && !p.pincode;
