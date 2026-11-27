"use client";

import { FOR_WHOM_CHOICES, deliveryPromise, describeForOthersError, firstName, locationRequestMessage, locationRequestUrl, type Address, type ForWhom, type MyLocationRequest, type Section, type ServingStore } from "@ration/api";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";

import { Sheet, Toggle } from "@/components/account/parts";
import { addressText } from "@/components/location/SavedAddresses";
import { PointPicker } from "@/components/forOthers/PointPicker";
import { Button, TextField } from "@/components/ui";
import { forOthersApi, storesApi } from "@/lib/api";
import { env } from "@/lib/env";
import type { GeoPoint, ResolvedAddress } from "@/lib/maps";
import { normaliseIndianMobile } from "@/lib/phone";
import { shareMessage, shareNote, whatsappLink, type ShareResult } from "@/lib/share";

/**
 * "Who is this order for?" (mockup screen 6; 0120, docs/for-others.md): Me, My family or Someone
 * else. Everything here is a fixed rule the team sets in Settings, nothing is AI. Someone else's
 * details stay in the checkout (not an address id): a one-time address is made fresh for each try at
 * placing the order.
 */
export interface Receiver {
  name: string;
  /** As typed: 10 digits. */
  phone: string;
  /** Where to deliver: from "Ask them" or from search / pin. */
  point: ResolvedAddress | null;
  /** House, flat, building. */
  house: string;
  landmark: string;
  /** For the delivery partner (the order's note). */
  note: string;
  /** "Save <name> for next time". */
  save: boolean;
  /** The answered location request (the rider then sees "location shared by <name>"). */
  requestId: string | null;
  requestToken: string | null;
  /** The point came from the receiver. */
  shared: boolean;
}

export const EMPTY_RECEIVER: Receiver = { name: "", phone: "", point: null, house: "", landmark: "", note: "", save: true, requestId: null, requestToken: null, shared: false };

/** What is missing before "Deliver to <name>"; null when ready. */
export const receiverProblem = (r: Receiver): string | null => {
  if (!r.name.trim()) return "Add who receives it.";
  if (!normaliseIndianMobile(r.phone)) return "Add their 10-digit mobile number.";
  if (!r.point) return "Choose where to deliver.";
  if (!r.house.trim()) return "Add the house, flat or building.";
  if (!/^[1-9][0-9]{5}$/.test(r.point.pincode)) return "Add the 6-digit pincode.";
  return null;
};

/** The address fields for addressesApi.create (kind someone_else). */
export const receiverAddress = (r: Receiver) => {
  const p = r.point!;
  return {
    label: "other" as const,
    kind: "someone_else" as const,
    saved: r.save,
    recipient_name: r.name.trim(),
    recipient_phone: `+${normaliseIndianMobile(r.phone)}`,
    line1: r.house.trim(),
    line2: p.line1 || p.label || null,
    landmark: r.landmark.trim() || null,
    city: p.city || "Hyderabad",
    state: p.state || "Telangana",
    pincode: p.pincode,
    lat: p.lat,
    lng: p.lng,
    is_default: false,
    location_request_id: r.requestId,
  };
};

/** The top row: "Order for you · Lakshmi | For Amma & Nanna?" (or who it is for, with Change). */
export function WhoForRow({ forWhom, who, me, onOpen }: { forWhom: ForWhom; who: string | null; me: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="flex w-full cursor-pointer items-center gap-3 rounded-box border border-line bg-card px-4 py-3 text-left hover:bg-sunken">
      <span className="min-w-0 flex-1 truncate text-label">
        {forWhom === "me" ? <><b className="font-extrabold">Order for you</b>{me ? <span className="text-muted"> · {me}</span> : null}</> : <><b className="font-extrabold">Order for {who ?? "someone else"}</b><span className="text-muted"> · {forWhom === "family" ? "your family" : "someone else"}</span></>}
      </span>
      <span className="shrink-0 text-label font-extrabold text-primary-ink">{forWhom === "me" ? "Family or someone else?" : "Change"}</span>
    </button>
  );
}

/** The cream question when the customer picks a point that isn't one of their saved addresses. */
export function NewAddressQuestion({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  return (
    <div className="rounded-box bg-cream p-4" role="region" aria-label="Is this order for someone else?">
      <p className="text-small font-extrabold uppercase tracking-wide text-gold-ink">When you pick a new address</p>
      <p className="mt-0.5 text-card-title font-extrabold text-ink">This isn&apos;t one of your saved addresses. Is this order for someone else?</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={onYes}>Yes, add who receives it</Button>
        <button type="button" onClick={onNo} className="h-9 cursor-pointer rounded-xl border-[1.5px] border-gold-ink px-3 text-label font-extrabold text-gold-ink hover:bg-page">No, it&apos;s for me</button>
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
  if (served.isLoading) return <span className="text-caption text-muted">Checking we deliver there…</span>;
  if (!served.data) return null;
  return store ? <span className="text-caption font-extrabold text-mint-ink">✓ {deliveryPromise(section, store)}</span> : <span className="text-caption font-extrabold text-danger-ink">We don&apos;t deliver there yet</span>;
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
          {r?.status === "expired" ? "That link has expired. " : r?.status === "cancelled" ? "That request was cancelled. " : ""}
          We make a private link you send {first} on WhatsApp or any app. They open it in the RationMart app and show where it should go.
        </p>
        <Button size="sm" loading={create.isPending} disabled={!receiver.name.trim()} onClick={() => create.mutate()}>{r ? "Ask again" : `Send ${first} the link`}</Button>
        {!receiver.name.trim() ? <p className="text-caption text-muted">Add their name first.</p> : null}
        {create.isError ? <p className="text-caption text-danger-ink" role="alert">{describeForOthersError(create.error)}</p> : null}
      </div>
    );
  }
  if (r?.status === "answered") return null;
  return (
    <div className="space-y-2 rounded-card bg-cream p-3" aria-live="polite">
      <p className="text-label font-extrabold text-ink">Waiting for {first} to share their location…</p>
      <p className="text-caption text-muted">We fill it in here as soon as they do. Keep this open, or come back to it.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={async () => setShared(await shareMessage(message))}>Share the link again</Button>
        <a href={whatsappLink(message)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-xl px-3 text-label font-extrabold text-primary-ink hover:bg-mint">WhatsApp</a>
        <button type="button" className="h-9 cursor-pointer rounded-xl px-3 text-label font-bold text-muted hover:bg-page" onClick={() => cancel.mutate()}>Cancel</button>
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
      point: { lat: a.lat, lng: a.lng, label: a.area ?? a.city ?? "Shared location", line1: [a.area, a.city].filter(Boolean).join(", "), city: a.city ?? "", state: a.state ?? "", pincode: a.pincode ?? "" },
      house: a.line1 ?? receiver.house,
      landmark: a.landmark ?? receiver.landmark,
      // Their own number when they chose to share it; what was typed otherwise.
      phone: receiver.phone || (a.phone ?? "").replace(/\D/g, "").slice(-10),
      requestId: a.id,
      shared: true,
    });
  };
  const p = receiver.point;
  return (
    <div className="mt-4 space-y-3">
      <TextField label="Who receives it" name="receiver-name" autoComplete="off" maxLength={60} placeholder="Ravi Kumar" value={receiver.name} onChange={(e) => set({ name: e.target.value })} />
      <TextField label="Receiver's phone" name="receiver-phone" prefix="+91" inputMode="numeric" maxLength={10} placeholder="98480 12345" value={receiver.phone} onChange={(e) => set({ phone: e.target.value.replace(/\D/g, "") })} />
      <fieldset>
        <legend className="mb-1 text-label font-semibold text-ink">Where to deliver</legend>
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
            <p className="text-label font-extrabold text-ink">{[receiver.house, p.label].filter(Boolean).join(", ") || "The chosen point"}</p>
            <p className="text-caption text-muted">{[receiver.landmark, receiver.shared && first ? `shared by ${first}` : null].filter(Boolean).join(" · ") || p.line1}</p>
          </div>
          <ServedLine point={p} section={section} />
        </div>
      ) : null}
      {p ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="House / Flat / Building" name="receiver-house" maxLength={200} value={receiver.house} onChange={(e) => set({ house: e.target.value })} />
          <TextField label="Landmark (optional)" name="receiver-landmark" maxLength={200} value={receiver.landmark} onChange={(e) => set({ landmark: e.target.value })} />
          {/^[1-9][0-9]{5}$/.test(p.pincode) ? null : (
            <TextField label="Pincode" name="receiver-pincode" inputMode="numeric" maxLength={6} value={p.pincode} onChange={(e) => set({ point: { ...p, pincode: e.target.value.replace(/\D/g, "") } })} />
          )}
        </div>
      ) : null}
      <TextField label="Note for the delivery partner" name="receiver-note" maxLength={200} placeholder={`Ring the bell, ask for ${first ?? "them"}`} value={receiver.note} onChange={(e) => set({ note: e.target.value })} />
      <Toggle checked={receiver.save} onChange={(save) => set({ save })} label={`Save ${first ?? "them"} for next time`} />
      <p className="flex gap-2 rounded-card bg-sunken p-3 text-caption text-muted">
        <span aria-hidden>🛡</span>
        <span>Your delivery partner sees <b className="text-ink">{first ? `${first}'s` : "their"} name and number</b> and calls {first ?? "them"}, not you. They call you only if {first ?? "they"} {first ? "doesn't" : "don't"} pick up. {first ? `${first}'s` : "Their"} number is hidden from them once the order is delivered.</span>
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
  const first = firstName(receiver.name);
  const problem = receiverProblem(receiver);
  const hint = (v: ForWhom) => {
    if (v === "me") {
      const a = mine.find((x) => x.id === currentId) ?? mine[0];
      return a ? `${ownTitle(a)} · ${addressText(a)}` : "Your saved address";
    }
    if (v === "family") return family.length ? family.map((a) => a.for_name ?? a.recipient_name).filter(Boolean).join(", ") : "Amma & Nanna, or anyone at another home";
    return FOR_WHOM_CHOICES.find((c) => c.value === v)!.hint;
  };
  return (
    <Sheet open={open} onClose={onClose} title="Who is this order for?" subtitle="Pick once; we remember it for next time."
      footer={choice === "someone_else" ? (
        <div className="space-y-1">
          {error ? <p className="text-caption text-danger-ink" role="alert">{error}</p> : null}
          <Button full size="lg" loading={delivering} disabled={!!problem} onClick={onDeliver}>Deliver to {first ?? "them"}</Button>
          {problem ? <p className="text-center text-caption text-muted">{problem}</p> : null}
        </div>
      ) : undefined}>
      <div className="space-y-2.5">
        {FOR_WHOM_CHOICES.map((c) => (
          <div key={c.value}>
            <Choice value={c.value} title={c.title} hint={hint(c.value)} selected={choice === c.value} onSelect={setChoice}
              extra={c.value === "family" ? <> · <button type="button" className="cursor-pointer font-extrabold text-primary-ink hover:underline" onClick={(e) => { e.preventDefault(); onAddFamily(); }}>+ add family</button></> : undefined} />
            {choice === c.value && c.value === "me" ? (
              <div className="mt-2 space-y-2 pl-2">
                {mine.map((a) => <AddressPick key={a.id} a={a} title={ownTitle(a)} selected={a.id === currentId} onPick={() => onPick(a)} />)}
                <button type="button" onClick={onAddMine} className="cursor-pointer px-1 text-label font-extrabold text-primary-ink hover:underline">+ Add an address</button>
              </div>
            ) : null}
            {choice === c.value && c.value === "family" ? (
              <div className="mt-2 space-y-2 pl-2">
                {family.map((a) => <AddressPick key={a.id} a={a} title={a.for_name ?? a.recipient_name ?? "Family"} selected={a.id === currentId} onPick={() => onPick(a)} />)}
                {family.length ? null : <p className="px-1 text-caption text-muted">Add their home once; next time it&apos;s one tap. The delivery partner calls them, not you.</p>}
                <Button size="sm" variant="secondary" onClick={onAddFamily}>+ Add family</Button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {choice === "someone_else" ? <SomeoneElse receiver={receiver} setReceiver={setReceiver} section={section} start={start} /> : null}
    </Sheet>
  );
}
