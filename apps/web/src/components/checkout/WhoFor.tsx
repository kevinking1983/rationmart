"use client";

import { FOR_WHOM_CHOICES, deliveryPromise, honestPromise, describeForOthersError, firstName, locationRequestMessage, locationRequestUrl, type Address, type ForWhom, type MyLocationRequest, type Section, type ServingStore } from "@ration/api";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";

import { Sheet, Toggle } from "@/components/account/parts";
import { addressText } from "@/components/location/SavedAddresses";
import { FloorLift } from "@/components/location/FloorLift";
import { PointPicker } from "@/components/forOthers/PointPicker";
import { Button, TextField } from "@/components/ui";
import { forOthersApi, storesApi } from "@/lib/api";
import { env } from "@/lib/env";
import type { GeoPoint } from "@/lib/maps";
import { shareMessage, shareNote, whatsappLink, type ShareResult } from "@/lib/share";
import { useLocation } from "@/stores/location";

import { receiverProblem, type Receiver } from "./checkoutRules";
import { word } from "@ration/shared/src/words";

/*
 * "Who is this order for?" (mockup screen 6; 0120, docs/for-others.md): Me, My family or Someone
 * else. Everything here is a fixed rule the team sets in Settings, nothing is AI. The receiver's
 * details and their rules are in checkoutRules.ts.
 */
export { EMPTY_RECEIVER, receiverAddress, receiverProblem, type Receiver } from "./checkoutRules";

/** The top row: "Order for you · Lakshmi | For Amma & Nanna?" (or who it is for, with Change). */
export function WhoForRow({ forWhom, who, me, onOpen }: { forWhom: ForWhom; who: string | null; me: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="flex w-full cursor-pointer items-center gap-3 rounded-box border border-line bg-card px-4 py-3 text-left hover:bg-sunken">
      <span className="min-w-0 flex-1 truncate text-label">
        {forWhom === "me" ? <><b className="font-extrabold">{word("checkout.orderForYou")}</b>{me ? <span className="text-muted"> · {me}</span> : null}</> : <><b className="font-extrabold">{word("checkout.orderFor")}{who ?? word("checkout.someoneElse")}</b><span className="text-muted"> · {forWhom === "family" ? word("checkout.yourFamily") : word("checkout.someoneElse")}</span></>}
      </span>
      <span className="shrink-0 text-label font-extrabold text-primary-ink">{forWhom === "me" ? word("common.familyOrSomeoneElse") : word("common.change")}</span>
    </button>
  );
}

/** The cream question when the customer picks a point that isn't one of their saved addresses. */
export function NewAddressQuestion({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  return (
    <div className="rounded-box bg-cream p-4" role="region" aria-label={word("checkout.isThisOrderFor")}>
      <p className="text-small font-extrabold uppercase tracking-wide text-gold-ink">{word("checkout.whenYouPickA")}</p>
      <p className="mt-0.5 text-card-title font-extrabold text-ink">{word("common.thisIsnTOne")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={onYes}>{word("common.yesAddWhoReceives")}</Button>
        <button type="button" onClick={onNo} className="h-9 cursor-pointer rounded-xl border-[1.5px] border-gold-ink px-3 text-label font-extrabold text-gold-ink hover:bg-page">{word("common.noItSFor")}</button>
      </div>
    </div>
  );
}

function Choice({ value, title, hint, selected, onSelect, extra }: { value: ForWhom; title: string; hint: ReactNode; selected: boolean; onSelect: (v: ForWhom) => void; extra?: ReactNode }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-box border-[1.5px] p-4 ${selected ? "border-primary-ink bg-mint" : "border-line bg-card hover:bg-sunken"}`}>
      <input type="radio" name="for-whom" value={value} checked={selected} onChange={() => onSelect(value)} className="mt-1 h-4 w-4 accent-primary" />
      <span className="min-w-0 flex-1">
        <span className="block text-card-title font-extrabold">{title}</span>
        <span className="block text-caption text-muted">{hint}{extra}</span>
      </span>
    </label>
  );
}

const ownTitle = (a: Address) => (a.label === "other" ? a.line1 : a.label.charAt(0).toUpperCase() + a.label.slice(1));

/** A saved address to pick under Me or My family. */
function AddressPick({ a, title, selected, onPick }: { a: Address; title: string; selected: boolean; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} aria-pressed={selected}
      className={`flex w-full cursor-pointer items-start gap-3 rounded-card border px-3 py-2.5 text-left ${selected ? "border-primary-ink bg-mint" : "border-line bg-card hover:bg-sunken"}`}>
      <span className="min-w-0 flex-1">
        <span className="block text-label font-extrabold">{title}</span>
        <span className="block truncate text-caption text-muted">{addressText(a)}</span>
      </span>
      {selected ? <span className="text-label font-extrabold text-primary-ink">✓</span> : null}
    </button>
  );
}

/** Is the point served in this section, and how fast ("✓ Delivery in 10 min"). */
function ServedLine({ point, section }: { point: GeoPoint; section: Section }) {
  const served = useQuery({ queryKey: ["served-at", point.lat.toFixed(5), point.lng.toFixed(5)], queryFn: () => storesApi.findServingAll(point.lat, point.lng), staleTime: 60_000 });
  const store = (served.data as Partial<Record<Section, ServingStore>> | undefined)?.[section];
  // Honest while Opening soon (waitlist build).
  const soon = useLocation((s) => s.openingSoon);
  if (served.isLoading) return <span className="text-caption text-muted">{word("checkout.checkingWeDeliverThere")}</span>;
  if (!served.data) return null;
  return store ? <span className="text-caption font-extrabold text-mint-ink">✓ {honestPromise(soon, deliveryPromise(section, store))}</span> : <span className="text-caption font-extrabold text-danger-ink">{word("checkout.weDonTDeliverThere")}</span>;
}

/** "Ask Ravi for their location": the link to share, then waiting for the answer (polled every 5 seconds). */
function AskForLocation({ receiver, setReceiver, onAnswered }: { receiver: Receiver; setReceiver: (r: Receiver) => void; onAnswered: (a: MyLocationRequest) => void }) {
  const first = firstName(receiver.name) ?? "them";
  const [shared, setShared] = useState<ShareResult | null>(null);
  const token = receiver.requestToken;
  const message = token ? locationRequestMessage(locationRequestUrl(env.siteUrl, token), receiver.name) : "";
  const create = useMutation({
    mutationFn: () => forOthersApi.locationRequest.create(receiver.name.trim()),
    onSuccess: async (r) => {
      setReceiver({ ...receiver, requestToken: r.token, requestId: null, point: receiver.shared ? null : receiver.point, shared: false });
      setShared(await shareMessage(locationRequestMessage(locationRequestUrl(env.siteUrl, r.token), receiver.name)));
    },
  });
  const poll = useQuery({
    queryKey: ["location-request", token],
    queryFn: () => forOthersApi.locationRequest.mine(token!),
    enabled: !!token,
    refetchInterval: (q) => (q.state.data && q.state.data.status !== "waiting" ? false : 5_000),
  });
  const r = poll.data;
  useEffect(() => {
    if (r?.status === "answered" && !receiver.shared) onAnswered(r);
  }, [r, receiver.shared, onAnswered]);
  const cancel = useMutation({
    mutationFn: () => forOthersApi.locationRequest.cancel(token!),
    onSettled: () => setReceiver({ ...receiver, requestToken: null, requestId: null }),
  });

  if (!token || r?.status === "expired" || r?.status === "cancelled") {
    return (
      <div className="space-y-2 rounded-card border border-line bg-card p-3">
        <p className="text-caption text-muted">
          {r?.status === "expired" ? word("checkout.thatLinkHasExpired") : r?.status === "cancelled" ? word("checkout.thatRequestWasCancelled") : ""}
          {word("checkout.weMakeAPrivate")}{first}{word("checkout.onWhatsappOrAny")}
        </p>
        <Button size="sm" loading={create.isPending} disabled={!receiver.name.trim()} onClick={() => create.mutate()}>{r ? word("common.askAgain") : word("checkout.sendTheLink", { first })}</Button>
        {!receiver.name.trim() ? <p className="text-caption text-muted">{word("checkout.addTheirNameFirst")}</p> : null}
        {create.isError ? <p className="text-caption text-danger-ink" role="alert">{describeForOthersError(create.error)}</p> : null}
      </div>
    );
  }
  if (r?.status === "answered") return null;
  return (
    <div className="space-y-2 rounded-card bg-cream p-3" aria-live="polite">
      <p className="text-label font-extrabold text-ink">{word("common.waitingFor")}{first}{word("common.toShareTheirLocation")}</p>
      <p className="text-caption text-muted">{word("checkout.weFillItIn")}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={async () => setShared(await shareMessage(message))}>{word("common.shareTheLinkAgain")}</Button>
        <a href={whatsappLink(message)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-xl px-3 text-label font-extrabold text-primary-ink hover:bg-mint">{word("common.whatsapp")}</a>
        <button type="button" className="h-9 cursor-pointer rounded-xl px-3 text-label font-bold text-muted hover:bg-page" onClick={() => cancel.mutate()}>{word("common.cancel")}</button>
      </div>
      {shareNote(shared) ? <p className="text-caption text-muted" role="status">{shareNote(shared)}</p> : null}
    </div>
  );
}

function SomeoneElse({ receiver, setReceiver, section, start }: { receiver: Receiver; setReceiver: (r: Receiver) => void; section: Section; start: GeoPoint | null }) {
  const first = firstName(receiver.name);
  const [how, setHow] = useState<"ask" | "pin">(receiver.requestToken ? "ask" : "pin");
  const set = (patch: Partial<Receiver>) => setReceiver({ ...receiver, ...patch });
  const answered = (a: MyLocationRequest) => {
    if (a.lat === undefined || a.lng === undefined) return;
    setReceiver({
      ...receiver,
      point: { lat: a.lat, lng: a.lng, label: a.area ?? a.city ?? word("checkout.sharedLocation"), line1: [a.area, a.city].filter(Boolean).join(", "), city: a.city ?? "", state: a.state ?? "", pincode: a.pincode ?? "" },
      house: a.line1 ?? receiver.house,
      landmark: a.landmark ?? receiver.landmark,
      // Their own number when they chose to share it; what was typed otherwise.
      phone: receiver.phone || (a.phone ?? "").replace(/\D/g, "").slice(-10),
      requestId: a.id,
      shared: true,
      // leftovers build (0185): their floor and lift, when they gave them.
      ...(a.floor != null ? { floor: a.floor, lift: a.lift ?? null } : {}),
    });
  };
  const p = receiver.point;
  return (
    <div className="mt-4 space-y-3">
      <TextField label={word("common.whoReceivesIt")} name="receiver-name" autoComplete="off" maxLength={60} placeholder={word("checkout.raviKumar")} value={receiver.name} onChange={(e) => set({ name: e.target.value })} />
      <TextField label={word("common.receiverSPhone")} name="receiver-phone" prefix="+91" inputMode="numeric" maxLength={10} placeholder="98480 12345" value={receiver.phone} onChange={(e) => set({ phone: e.target.value.replace(/\D/g, "") })} />
      <fieldset>
        <legend className="mb-1 text-label font-semibold text-ink">{word("common.whereToDeliver")}</legend>
        <div className="grid grid-cols-2 gap-2">
          {([["ask", `Ask ${first ?? "them"} for their location`, "We make a link you share"], ["pin", "Search or pin on map", "If you know the place"]] as const).map(([v, t, s]) => (
            <button key={v} type="button" aria-pressed={how === v} onClick={() => setHow(v)}
              className={`cursor-pointer rounded-card border-[1.5px] p-3 text-left ${how === v ? "border-primary-ink bg-card" : "border-line bg-card hover:bg-sunken"}`}>
              <span className="block text-label font-extrabold text-ink">{t}</span>
              <span className="block text-caption text-muted">{s}</span>
            </button>
          ))}
        </div>
      </fieldset>
      {how === "ask" ? <AskForLocation receiver={receiver} setReceiver={setReceiver} onAnswered={answered} /> : (
        <PointPicker value={receiver.shared ? null : p} start={p ?? start} onChange={(pt) => set({ point: pt, shared: false, requestId: null })} />
      )}
      {p ? (
        <div className="flex items-start gap-2 rounded-card bg-mint p-3">
          <span aria-hidden className="text-primary-ink">⌖</span>
          <div className="min-w-0 flex-1">
            <p className="text-label font-extrabold text-ink">{[receiver.house, p.label].filter(Boolean).join(", ") || word("checkout.theChosenPoint")}</p>
            <p className="text-caption text-muted">{[receiver.landmark, receiver.shared && first ? `shared by ${first}` : null].filter(Boolean).join(" · ") || p.line1}</p>
          </div>
          <ServedLine point={p} section={section} />
        </div>
      ) : null}
      {p ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={word("common.houseFlatBuilding")} name="receiver-house" maxLength={200} value={receiver.house} onChange={(e) => set({ house: e.target.value })} />
          <TextField label={word("common.landmarkOptional")} name="receiver-landmark" maxLength={200} value={receiver.landmark} onChange={(e) => set({ landmark: e.target.value })} />
          {/^[1-9][0-9]{5}$/.test(p.pincode) ? null : (
            <TextField label={word("common.pincode")} name="receiver-pincode" inputMode="numeric" maxLength={6} value={p.pincode} onChange={(e) => set({ point: { ...p, pincode: e.target.value.replace(/\D/g, "") } })} />
          )}
        </div>
      ) : null}
      {p ? <FloorLift floor={receiver.floor} lift={receiver.lift} onFloor={(floor) => set({ floor })} onLift={(lift) => set({ lift })} /> : null}
      <TextField label={word("common.noteForTheDelivery")} name="receiver-note" maxLength={200} placeholder={word("checkout.ringTheBellAsk", { value: first ?? word("common.them") })} value={receiver.note} onChange={(e) => set({ note: e.target.value })} />
      <Toggle checked={receiver.save} onChange={(save) => set({ save })} label={word("checkout.saveForNextTime", { value: first ?? word("common.them") })} />
      <p className="flex gap-2 rounded-card bg-sunken p-3 text-caption text-muted">
        <span aria-hidden>🛡</span>
        <span>{word("common.yourDeliveryPartnerSees")}<b className="text-ink">{first ? word("checkout.s", { first }) : word("common.their2")}{word("common.nameAndNumber")}</b>{word("common.andCalls")}{first ?? word("common.them")}{word("common.notYouTheyCall")}{first ?? word("checkout.they")} {first ? word("checkout.doesnT") : word("checkout.donT")}{word("checkout.pickUp")}{first ? word("checkout.s", { first }) : word("common.their")}{word("common.numberIsHiddenFrom")}</span>
      </p>
    </div>
  );
}

/** The sheet itself. The page owns the choice and the receiver's details, so they stay while it is closed. */
export function WhoForSheet({ open, onClose, choice, setChoice, addresses, currentId, onPick, onAddMine, onAddFamily, receiver, setReceiver, onDeliver, delivering, error, section, start }: {
  open: boolean;
  onClose: () => void;
  choice: ForWhom;
  setChoice: (c: ForWhom) => void;
  addresses: Address[];
  currentId: string | null;
  onPick: (a: Address) => void;
  onAddMine: () => void;
  onAddFamily: () => void;
  receiver: Receiver;
  setReceiver: (r: Receiver) => void;
  onDeliver: () => void;
  delivering: boolean;
  error: string | null;
  section: Section;
  start: GeoPoint | null;
}) {
  const mine = addresses.filter((a) => a.kind === "mine");
  const family = addresses.filter((a) => a.kind === "family");
  // People saved with "Save <name> for next time": one tap, as in the app.
  const others = addresses.filter((a) => a.kind === "someone_else");
  const first = firstName(receiver.name);
  const problem = receiverProblem(receiver);
  const hint = (v: ForWhom) => {
    if (v === "me") {
      const a = mine.find((x) => x.id === currentId) ?? mine[0];
      return a ? `${ownTitle(a)} · ${addressText(a)}` : word("checkout.yourSavedAddress");
    }
    if (v === "family") return family.length ? family.map((a) => a.for_name ?? a.recipient_name).filter(Boolean).join(", ") : word("checkout.ammaNannaOrAnyone");
    return FOR_WHOM_CHOICES.find((c) => c.value === v)!.hint;
  };
  return (
    <Sheet open={open} onClose={onClose} title={word("common.whoIsThisOrder")} subtitle={word("checkout.pickOnceWeRemember")}
      footer={choice === "someone_else" ? (
        <div className="space-y-1">
          {error ? <p className="text-caption text-danger-ink" role="alert">{error}</p> : null}
          <Button full size="lg" loading={delivering} disabled={!!problem} onClick={onDeliver}>{word("checkout.deliverTo")}{first ?? word("common.them")}</Button>
          {problem ? <p className="text-center text-caption text-muted">{problem}</p> : null}
        </div>
      ) : undefined}>
      <div className="space-y-2.5">
        {FOR_WHOM_CHOICES.map((c) => (
          <div key={c.value}>
            <Choice value={c.value} title={c.title} hint={hint(c.value)} selected={choice === c.value} onSelect={setChoice}
              extra={c.value === "family" ? <> · <button type="button" className="cursor-pointer font-extrabold text-primary-ink hover:underline" onClick={(e) => { e.preventDefault(); onAddFamily(); }}>{word("checkout.addFamily")}</button></> : undefined} />
            {choice === c.value && c.value === "me" ? (
              <div className="mt-2 space-y-2 pl-2">
                {mine.map((a) => <AddressPick key={a.id} a={a} title={ownTitle(a)} selected={a.id === currentId} onPick={() => onPick(a)} />)}
                <button type="button" onClick={onAddMine} className="cursor-pointer px-1 text-label font-extrabold text-primary-ink hover:underline">{word("checkout.addAnAddress")}</button>
              </div>
            ) : null}
            {choice === c.value && c.value === "family" ? (
              <div className="mt-2 space-y-2 pl-2">
                {family.map((a) => <AddressPick key={a.id} a={a} title={a.for_name ?? a.recipient_name ?? word("common.family")} selected={a.id === currentId} onPick={() => onPick(a)} />)}
                {family.length ? null : <p className="px-1 text-caption text-muted">{word("checkout.addTheirHomeOnce")}</p>}
                <Button size="sm" variant="secondary" onClick={onAddFamily}>{word("common.addFamily")}</Button>
              </div>
            ) : null}
            {choice === c.value && c.value === "someone_else" && others.length ? (
              <div className="mt-2 space-y-2 pl-2">
                {others.map((a) => <AddressPick key={a.id} a={a} title={a.recipient_name ?? word("common.someoneElse")} selected={a.id === currentId} onPick={() => onPick(a)} />)}
                <p className="px-1 text-caption text-muted">{word("checkout.orSomeoneNewFill")}</p>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {choice === "someone_else" ? <SomeoneElse receiver={receiver} setReceiver={setReceiver} section={section} start={start} /> : null}
    </Sheet>
  );
}
