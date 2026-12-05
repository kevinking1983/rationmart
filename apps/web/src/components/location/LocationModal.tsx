"use client";

import { floorFields, floorFormError, floorLiftLine, openingSoonLine, type Address } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";

import { AreaWaitlist } from "@/components/location/AreaWaitlist";
import { FloorLift } from "@/components/location/FloorLift";
import { OpeningSoonNotice, useOpeningSoonOn } from "@/components/location/OpeningSoon";
import { addressesApi, queryKeys } from "@/lib/api";
import { useDialog } from "@/lib/dialog";
import { DEFAULT_MAP_START, maps, type GeoPoint, type PlaceSuggestion, type ResolvedAddress } from "@/lib/maps";
import { normaliseIndianMobile } from "@/lib/phone";
import { useAuth } from "@/stores/auth";
import { useLocation, type DeliveryLocation } from "@/stores/location";

import { Button, Chip, Spinner, TextField } from "@/components/ui";
import { word } from "@ration/shared/src/words";

/**
 * Who the address being added is for (w-account build, 0120): the customer's own (the usual picker),
 * or a family address ("Amma & Nanna": for_name, and who takes the order). deliver: false keeps the
 * customer's own delivery point once the family address is saved (adding it from Account).
 */
export interface LocationModalMode {
  kind: "mine" | "family";
  deliver: boolean;
}

interface ModalState {
  isOpen: boolean;
  mode: LocationModalMode;
  /** The usual picker: the customer's own delivery point (and saved address). */
  open: () => void;
  /** Adding a family address (Account > For your family, checkout's "+ add family"). */
  openFor: (mode: LocationModalMode) => void;
  close: () => void;
}

const PinMap = dynamic(() => import("./PinMap").then((m) => m.PinMap), { ssr: false });

const MINE: LocationModalMode = { kind: "mine", deliver: true };
export const useLocationModal = create<ModalState>((set) => ({
  isOpen: false,
  mode: MINE,
  open: () => set({ isOpen: true, mode: MINE }),
  openFor: (mode) => set({ isOpen: true, mode }),
  close: () => set({ isOpen: false }),
}));

type Step = "pick" | "confirm" | "save";

// heavy build: the floor and the lift (required for a new address; the lift only above the ground floor).
const EMPTY_FORM = { line1: "", landmark: "", label: "home" as Address["label"], recipient_name: "", recipient_phone: "", for_name: "", floor: null as number | null, lift: null as boolean | null };

export function LocationModal() {
  const { isOpen, close, mode } = useLocationModal();
  const { location, stores, status, error, detectLocation, setLocation, selectSavedAddress } = useLocation();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const profile = useAuth((s) => s.profile);
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>("pick");
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [mapZoom, setMapZoom] = useState<number | undefined>(undefined);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const family = mode.kind === "family";
  // A family address added from Account: the customer's own point comes back afterwards.
  const before = useRef<DeliveryLocation | null>(null);
  useEffect(() => {
    if (isOpen) before.current = useLocation.getState().location;
  }, [isOpen]);

  const addresses = useQuery({ queryKey: queryKeys.addresses(userId), queryFn: addressesApi.list, enabled: !!userId && isOpen });

  useEffect(() => {
    if (query.trim().length < 3) return;
    let cancelled = false;
    const t = setTimeout(() => {
      maps.autocomplete(query, location ?? undefined).then((r) => !cancelled && setSuggestions(r)).catch(() => undefined);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, location]);

  const save = useMutation({
    mutationFn: async () => {
      if (!location) throw new Error("Pick a location first");
      // A family address: who it is for, and the number the delivery partner calls.
      const phone = form.recipient_phone.trim() ? normaliseIndianMobile(form.recipient_phone) : null;
      if (form.recipient_phone.trim() && !phone) throw new Error("Enter a valid 10-digit mobile number for the receiver");
      if (family && !form.for_name.trim() && !form.recipient_name.trim()) throw new Error("Say who lives here, for example Amma & Nanna");
      const own = (addresses.data ?? []).filter((a) => a.kind === "mine").length;
      return addressesApi.create(userId, {
        label: form.label,
        kind: family ? "family" : "mine",
        for_name: family ? form.for_name.trim() || null : null,
        recipient_name: form.recipient_name.trim() || (family ? null : profile?.full_name ?? null),
        recipient_phone: phone ? `+${phone}` : family ? null : profile?.phone ?? null,
        line1: form.line1.trim(),
        line2: location.line1,
        landmark: form.landmark.trim() || null,
        city: location.city,
        state: location.state,
        pincode: location.pincode,
        lat: location.lat,
        lng: location.lng,
        is_default: !family && own === 0,
        ...floorFields(form.floor, form.lift),
      });
    },
    onSuccess: async (saved) => {
      await qc.invalidateQueries({ queryKey: queryKeys.addresses(userId) });
      await qc.invalidateQueries({ queryKey: ["family-addresses", userId] });
      if (mode.deliver) {
        await selectSavedAddress(saved);
        before.current = null;
      }
      finish();
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "Couldn't save the address. Try again."),
  });

  const finish = () => {
    setStep("pick");
    setQuery("");
    setSuggestions([]);
    setForm(EMPTY_FORM);
    setFormError(null);
    // Adding a family address never moves the customer's own delivery point, unless it was saved
    // to deliver there (checkout's "+ add family": onSuccess clears `before`). Closed half way: back.
    const back = before.current;
    if (family && back && useLocation.getState().location !== back) void setLocation(back);
    close();
  };

  const resolved = async (r: ResolvedAddress) => {
    setBusy(true);
    await setLocation(r);
    setBusy(false);
    setMapZoom(undefined);
    setStep("confirm");
  };

  // Pick on the map (no location permission needed): start from the current delivery point, else
  // the city, and drag the pin to the door. A visitor's pick stays in this browser until login.
  const pickOnMap = async () => {
    setBusy(true);
    try {
      const current = useLocation.getState().location;
      if (!current) {
        const point = DEFAULT_MAP_START.point;
        const r = await maps.reverseGeocode(point).catch(() => null);
        await setLocation(r ?? { ...point, label: word("location.selectedLocation"), line1: "", city: "", state: "", pincode: "" });
      }
      setMapZoom(current ? undefined : DEFAULT_MAP_START.zoom);
      setStep("confirm");
    } finally {
      setBusy(false);
    }
  };

  // Pin dragged on the confirm map: look the point up again (debounced; the geocoder is
  // rate limited) and re-check serviceability. If the lookup fails keep the old text but
  // the new coordinates, which is what the rider needs.
  const pinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinMoved = (point: GeoPoint) => {
    if (pinTimer.current) clearTimeout(pinTimer.current);
    pinTimer.current = setTimeout(async () => {
      const current = useLocation.getState().location;
      if (!current) return;
      const r = await maps.reverseGeocode(point).catch(() => null);
      await setLocation(r ?? { ...current, ...point, addressId: undefined, addressLabel: undefined });
    }, 400);
  };

  // Escape closes it once a location is chosen (the first visit must choose one).
  const box = useDialog(isOpen, location || family ? finish : null);
  // Opening soon (0116): an area no store serves yet says so, with the waitlist.
  const soon = useOpeningSoonOn();
  const soonCity = useLocation((s) => s.openingSoon?.city ?? "Hyderabad");
  if (!isOpen) return null;
  // Serviceable when any section delivers here: a dark store (10 min) or a godown (2 day).
  const quick = stores.ten_min;
  const serviceable = status !== "resolving" && !!location && !!(quick || stores.two_day);
  const title = family
    ? step === "pick" ? word("common.addYourFamilyS") : step === "confirm" ? word("location.confirmTheirLocation") : word("location.whoLivesHere2")
    : step === "pick" ? word("common.setDeliveryLocation") : step === "confirm" ? word("location.confirmLocation") : word("location.saveAddress");
  const ownSaved = (addresses.data ?? []).filter((a) => (family ? a.kind === "family" : true));

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-overlay p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={family ? word("location.addAFamilyAddress") : word("common.setDeliveryLocation")}>
      <div ref={box} tabIndex={-1} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-sheet bg-page p-5 outline-none sm:rounded-sheet">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-title font-extrabold">{title}</h2>
          <button type="button" onClick={finish} disabled={!location && !family} className="cursor-pointer rounded-lg px-2 py-1 text-muted hover:bg-sunken disabled:opacity-30" aria-label={word("common.close")}>✕</button>
        </div>

        {step === "pick" ? (
          <div className="space-y-3">
            {family ? <p className="text-caption text-muted">{word("location.findTheirHomeThey")}</p> : null}
            <TextField placeholder={word("location.searchForAreaStreetName")} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
            {suggestions.length > 0 && query.trim().length >= 3 ? (
              <ul className="divide-y divide-line-soft rounded-box border border-line bg-card">
                {suggestions.map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => maps.placeDetails(s.id).then(resolved)} className="w-full cursor-pointer px-3 py-2 text-left hover:bg-sunken">
                      <span className="block font-semibold">{s.title}</span>
                      <span className="block truncate text-caption text-muted">{s.subtitle}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                {family ? null : (
                  <button type="button" onClick={() => detectLocation().then((ok) => ok && setStep("confirm"))} disabled={busy || status === "resolving"} className="flex w-full cursor-pointer items-center gap-3 rounded-box border border-line bg-card p-3 text-left hover:bg-mint">
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-mint text-primary-ink">{status === "resolving" ? <Spinner className="h-4 w-4" /> : "➤"}</span>
                    <span>
                      <span className="block font-bold text-primary-ink">{word("common.useMyCurrentLocation")}</span>
                      <span className="block text-caption text-muted">{word("location.usingTheBrowserLocation")}</span>
                    </span>
                  </button>
                )}
                <button type="button" onClick={() => void pickOnMap()} disabled={busy || status === "resolving"} className="flex w-full cursor-pointer items-center gap-3 rounded-box border border-line bg-card p-3 text-left hover:bg-mint">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-mint text-primary-ink" aria-hidden>{busy ? <Spinner className="h-4 w-4" /> : "⌖"}</span>
                  <span>
                    <span className="block font-bold text-primary-ink">{word("location.pickOnTheMap")}</span>
                    <span className="block text-caption text-muted">{word("location.dragThePinTo")}{family ? word("common.their2") : word("location.your")}{word("location.door")}</span>
                  </span>
                </button>
                {error ? <p className="text-caption text-danger-ink">{error}</p> : null}
                {ownSaved.length ? (
                  <div>
                    <p className="mb-1 text-small font-extrabold tracking-wide text-muted">{family ? word("location.yourFamilySAddresses") : word("location.savedAddresses")}</p>
                    <ul className="divide-y divide-line-soft rounded-box border border-line bg-card">
                      {ownSaved.map((a) => (
                        <li key={a.id}>
                          <button type="button" onClick={() => selectSavedAddress(a).then(() => { before.current = null; finish(); })} className="w-full cursor-pointer px-3 py-2 text-left hover:bg-sunken">
                            <span className="block font-semibold capitalize">{a.kind === "family" ? a.for_name ?? a.recipient_name : a.kind === "someone_else" ? a.recipient_name : a.label === "other" ? a.line1 : a.label}</span>
                            <span className="block text-caption text-muted">{[a.line1, a.line2, a.city, a.pincode].filter(Boolean).join(", ")}</span>
                            {floorLiftLine(a) ? <span className="block text-caption text-muted">{floorLiftLine(a)}</span> : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {!userId ? <p className="text-caption text-muted">{word("location.nothingIsSavedUntil")}</p> : null}
              </>
            )}
          </div>
        ) : null}

        {step === "confirm" && location ? (
          <div className="space-y-4">
            <PinMap center={{ lat: location.lat, lng: location.lng }} onMove={pinMoved} zoom={mapZoom} />
            <div>
              <p className="text-heading font-extrabold">{location.label}</p>
              <p className="text-body text-muted">{location.line1}</p>
            </div>
            {status !== "resolving" && !serviceable && soon ? (
              <OpeningSoonNotice className="rounded-box bg-mint p-3 text-body" at={{ lat: location.lat, lng: location.lng, label: location.label, pincode: location.pincode }} />
            ) : (
            <div className={`rounded-box p-3 text-body ${serviceable ? "bg-mint" : "bg-danger-tint"}`}>
              {status === "resolving" ? word("location.checkingIfWeDeliver") : serviceable && soon ? <><b className="text-mint-ink">{openingSoonLine({ city: soonCity })}.</b>{word("location.youCanTryOrdering")}</> : serviceable ? <><b className="text-mint-ink">{word("location.weDeliverHere2")}</b> {quick ? word("location.n10MinuteDeliveryFrom", { name: quick.name }) : word("location.n10MinuteDeliveryIs")}{stores.two_day ? word("location.n2DayDelivery") : ""}</> : <><b className="text-danger-ink">{word("location.notServiceableYet2")}</b>{word("location.tryAnotherLocation")}</>}
              {status !== "resolving" && !serviceable ? <AreaWaitlist at={{ lat: location.lat, lng: location.lng, label: location.label, pincode: location.pincode }} /> : null}
            </div>
            )}
            {family ? (
              <Button variant="accent" full disabled={!serviceable || !userId} onClick={() => setStep("save")}>{word("location.nextWhoLivesHere")}</Button>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button variant="secondary" full disabled={!serviceable || !userId} onClick={() => setStep("save")}>{word("location.saveAsAddress")}</Button>
                <Button variant="accent" full disabled={!serviceable} onClick={finish}>{word("location.deliverHere")}</Button>
              </div>
            )}
            <Button variant="ghost" full onClick={() => setStep("pick")}>{word("common.changeLocation")}</Button>
          </div>
        ) : null}

        {step === "save" && location ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setFormError(null);
              if (!form.line1.trim()) return;
              const floorError = floorFormError(form.floor, form.lift);
              if (floorError) return setFormError(floorError);
              save.mutate();
            }}
          >
            <p className="text-body text-muted">{location.line1}</p>
            {family ? <TextField label={word("location.whoLivesHere")} name="for_name" placeholder={word("location.ammaNanna")} maxLength={60} value={form.for_name} onChange={(e) => setForm({ ...form, for_name: e.target.value })} autoFocus /> : null}
            <TextField label={word("common.houseFlatBuilding")} name="line1" value={form.line1} onChange={(e) => setForm({ ...form, line1: e.target.value })} required autoFocus={!family} />
            <FloorLift floor={form.floor} lift={form.lift} onFloor={(n) => setForm({ ...form, floor: n, lift: n === 0 ? null : form.lift })} onLift={(v) => setForm({ ...form, lift: v })} />
            <TextField label={word("common.landmarkOptional")} name="landmark" value={form.landmark} onChange={(e) => setForm({ ...form, landmark: e.target.value })} />
            <TextField label={family ? word("location.whoTakesTheOrder") : word("location.receiverName")} name="recipient_name" value={form.recipient_name} onChange={(e) => setForm({ ...form, recipient_name: e.target.value })} placeholder={family ? word("location.nanna") : profile?.full_name ?? ""} maxLength={60} />
            <TextField label={family ? word("location.theirPhoneTheDelivery") : word("location.receiverPhone")} name="recipient_phone" prefix="+91" inputMode="numeric" maxLength={10} value={form.recipient_phone} onChange={(e) => setForm({ ...form, recipient_phone: e.target.value.replace(/\D/g, "") })} placeholder={family ? "98765 43210" : (profile?.phone ?? "").replace(/^\+?91/, "")} />
            {family ? null : (
              <div className="flex gap-2" role="group" aria-label={word("location.saveAs")}>
                {(["home", "work", "other"] as const).map((l) => (
                  <Chip key={l} selected={form.label === l} onClick={() => setForm({ ...form, label: l })} className="capitalize">{l}</Chip>
                ))}
              </div>
            )}
            {formError ? <p className="text-caption text-danger-ink" role="alert">{formError}</p> : null}
            <Button type="submit" variant="accent" full loading={save.isPending}>{family ? (mode.deliver ? word("location.saveAndDeliverTo") : word("location.saveTheirAddress")) : word("location.saveAndDeliverHere")}</Button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
