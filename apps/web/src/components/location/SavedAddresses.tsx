"use client";

import { floorFields, floorFormError, floorLiftLine, type Address, type AddressInput, type AddressKind, type AddressLabel } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { Button, Chip, Spinner, Tag, TextField } from "@/components/ui";
import { addressesApi, queryKeys } from "@/lib/api";
import { normaliseIndianMobile } from "@/lib/phone";
import { useLocation } from "@/stores/location";

import { FloorLift } from "./FloorLift";
import { useLocationModal } from "./LocationModal";
import { word } from "@ration/shared/src/words";

const LABELS: AddressLabel[] = ["home", "work", "other"];
/** "Home", "Amma & Nanna", "Ravi Kumar": who or what the address is. */
export const addressTitle = (a: Pick<Address, "kind" | "for_name" | "recipient_name" | "label" | "line1">): string =>
  a.kind === "family" ? a.for_name ?? a.recipient_name ?? word("common.family")
    : a.kind === "someone_else" ? a.recipient_name ?? word("common.someoneElse")
      : a.label === "other" ? a.line1 : a.label.charAt(0).toUpperCase() + a.label.slice(1);
export const addressText = (a: Pick<Address, "line1" | "line2" | "landmark" | "city" | "pincode">) => [a.line1, a.line2, a.landmark, a.city, a.pincode].filter(Boolean).join(", ");
/** The number as typed: 10 digits without +91. */
const localPhone = (p: string | null) => (p ?? "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");

const formOf = (a: Address): AddressInput => ({
  label: a.label, recipient_name: a.recipient_name, recipient_phone: localPhone(a.recipient_phone), line1: a.line1, line2: a.line2, landmark: a.landmark,
  city: a.city, state: a.state, pincode: a.pincode, lat: a.lat, lng: a.lng, is_default: a.is_default, kind: a.kind, for_name: a.for_name,
  floor: a.floor ?? null, lift: a.lift ?? null,
});

/** Edit one saved address: the details only (the map point stays; pick a new place to move it). */
function EditAddress({ address, userId, onDone }: { address: Address; userId: string; onDone: () => void }) {
  const qc = useQueryClient();
  const addressChanged = useLocation((s) => s.addressChanged);
  const [form, setForm] = useState<AddressInput>(() => formOf(address));
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof AddressInput>(key: K, value: AddressInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const kind: AddressKind = address.kind;
  const save = useMutation({
    mutationFn: (phone: string | null) => addressesApi.update(userId, address.id, {
      ...form,
      line1: form.line1.trim(), line2: form.line2?.trim() || null, landmark: form.landmark?.trim() || null, city: form.city.trim(),
      recipient_name: form.recipient_name?.trim() || null, recipient_phone: phone, for_name: kind === "family" ? form.for_name?.trim() || null : null,
      // Only the customer's own address can be the default (a one-time or someone else's never is).
      is_default: kind === "mine" ? form.is_default : false,
      ...floorFields(form.floor, form.lift),
    }),
    onSuccess: async (saved) => {
      await qc.invalidateQueries({ queryKey: queryKeys.addresses(userId) });
      await qc.invalidateQueries({ queryKey: ["family-addresses", userId] });
      await addressChanged(saved.id, saved);
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : word("location.couldnTSaveThe")),
  });
  const submit = () => {
    if (!form.line1.trim()) return setError(word("location.enterTheHouseFlat"));
    if (!/^[1-9][0-9]{5}$/.test(form.pincode)) return setError(word("location.enterAValid6"));
    // heavy build: an address saved before the floor was asked asks it now.
    const floorError = floorFormError(form.floor, form.lift);
    if (floorError) return setError(floorError);
    const typed = (form.recipient_phone ?? "").trim();
    const phone = typed ? normaliseIndianMobile(typed) : null;
    if (typed && !phone) return setError(word("location.enterAValid10"));
    if (kind === "someone_else" && (!form.recipient_name?.trim() || !phone)) return setError(word("location.addWhoReceivesIt"));
    if (kind === "family" && !form.for_name?.trim() && !form.recipient_name?.trim()) return setError(word("location.sayWhoLivesHere"));
    setError(null);
    save.mutate(phone ? `+${phone}` : null);
  };
  return (
    <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }} aria-label={word("location.editAddress2", { address: addressTitle(address) })}>
      {kind === "family" ? <TextField label={word("location.whoLivesHere")} name="for_name" maxLength={60} placeholder={word("location.ammaNanna")} value={form.for_name ?? ""} onChange={(e) => set("for_name", e.target.value)} /> : null}
      <TextField label={word("common.houseFlatBuilding")} name="line1" value={form.line1} onChange={(e) => set("line1", e.target.value)} autoFocus />
      <FloorLift floor={form.floor ?? null} lift={form.lift ?? null} onFloor={(n) => setForm((f) => ({ ...f, floor: n, lift: n === 0 ? null : f.lift ?? null }))} onLift={(v) => set("lift", v)} />
      <TextField label={word("location.areaStreet")} name="line2" value={form.line2 ?? ""} onChange={(e) => set("line2", e.target.value)} />
      <TextField label={word("common.landmarkOptional")} name="landmark" value={form.landmark ?? ""} onChange={(e) => set("landmark", e.target.value)} />
      <div className="grid grid-cols-[1fr_8rem] gap-3">
        <TextField label={word("common.city")} name="city" value={form.city} onChange={(e) => set("city", e.target.value)} />
        <TextField label={word("common.pincode")} name="pincode" inputMode="numeric" maxLength={6} value={form.pincode} onChange={(e) => set("pincode", e.target.value.replace(/\D/g, ""))} />
      </div>
      <TextField label={kind === "mine" ? word("location.receiverName") : word("location.whoTakesTheOrder")} name="recipient_name" maxLength={60} value={form.recipient_name ?? ""} onChange={(e) => set("recipient_name", e.target.value)} />
      <TextField label={word("location.receiverPhone")} name="recipient_phone" prefix="+91" inputMode="numeric" maxLength={10} value={form.recipient_phone ?? ""} onChange={(e) => set("recipient_phone", e.target.value.replace(/\D/g, ""))} />
      {kind === "mine" ? (
        <>
          <div className="flex gap-2" role="group" aria-label={word("location.saveAs")}>
            {LABELS.map((l) => <Chip key={l} selected={form.label === l} onClick={() => set("label", l)} className="capitalize">{l}</Chip>)}
          </div>
          <label className="flex items-center gap-2 text-body">
            <input type="checkbox" checked={form.is_default} onChange={(e) => set("is_default", e.target.checked)} className="h-4 w-4 accent-primary" />
            {word("location.makeThisMyDefault")}
          </label>
        </>
      ) : null}
      {error ? <p className="text-body text-danger-ink" role="alert">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" loading={save.isPending}>{word("location.saveChanges")}</Button>
        <Button type="button" variant="ghost" onClick={onDone}>{word("common.cancel")}</Button>
      </div>
    </form>
  );
}

function AddressList({ list, userId }: { list: Address[]; userId: string }) {
  const qc = useQueryClient();
  const addressChanged = useLocation((s) => s.addressChanged);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => addressesApi.remove(id),
    onSuccess: async (_, id) => {
      setDeleting(null);
      await qc.invalidateQueries({ queryKey: queryKeys.addresses(userId) });
      await qc.invalidateQueries({ queryKey: ["family-addresses", userId] });
      // Delivering to it right now: keep the point, but checkout asks for a saved address again.
      await addressChanged(id, null);
    },
  });
  return (
    <ul className="divide-y divide-line-soft rounded-box border border-line bg-card">
      {list.map((a) => (
        <li key={a.id} className="px-4 py-3">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-card-title font-extrabold leading-tight">{addressTitle(a)}{a.is_default ? <Tag label={word("location.default")} tone="mint" /> : null}</p>
              <p className="mt-0.5 text-caption text-muted">{addressText(a)}</p>
              {floorLiftLine(a) ? <p className="text-caption text-muted">{floorLiftLine(a)}</p> : null}
              {a.kind !== "mine" && (a.recipient_name || a.recipient_phone) ? <p className="text-caption text-muted">{word("location.handTo")}{[a.recipient_name, a.recipient_phone].filter(Boolean).join(", ")}</p> : null}
              {a.kind === "mine" && a.recipient_name ? <p className="text-caption text-muted">{word("common.for2")}{[a.recipient_name, a.recipient_phone].filter(Boolean).join(", ")}</p> : null}
            </div>
            {editing !== a.id && deleting !== a.id ? (
              <div className="flex shrink-0 gap-1">
                <button type="button" onClick={() => { setEditing(a.id); setDeleting(null); }} className="cursor-pointer rounded-lg px-2 py-1 text-label font-bold text-primary-ink hover:bg-mint" aria-label={word("location.editAddress3", { a: addressTitle(a) })}>{word("common.edit")}</button>
                <button type="button" onClick={() => { setDeleting(a.id); setEditing(null); remove.reset(); }} className="cursor-pointer rounded-lg px-2 py-1 text-label font-bold text-danger-ink hover:bg-danger-tint" aria-label={word("location.deleteAddress2", { a: addressTitle(a) })}>{word("common.delete")}</button>
              </div>
            ) : null}
          </div>
          {deleting === a.id ? (
            <div className="mt-2 rounded-card bg-danger-tint p-3 text-body" role="alertdialog" aria-label={word("location.deleteThisAddress")}>
              <p>{word("location.deleteThisAddressPast")}</p>
              {remove.isError ? <p className="mt-1 text-danger-ink">{word("location.couldnTDeleteIt")}</p> : null}
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setDeleting(null)}>{word("location.keep")}</Button>
                <Button size="sm" variant="danger" loading={remove.isPending} onClick={() => remove.mutate(a.id)}>{word("common.delete")}</Button>
              </div>
            </div>
          ) : null}
          {editing === a.id ? <EditAddress address={a} userId={userId} onDone={() => setEditing(null)} /> : null}
        </li>
      ))}
    </ul>
  );
}

function Head({ id, title, sub, action }: { id?: string; title: string; sub: string; action: ReactNode }) {
  return (
    <div className="mb-2 mt-6 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 id={id} className="scroll-mt-28 text-section font-extrabold leading-tight">{title}</h2>
        <p className="text-caption text-muted">{sub}</p>
      </div>
      {action}
    </div>
  );
}

/**
 * The account's saved addresses by who they are for (0120): your own, your family's ("Amma & Nanna";
 * checkout's "My family") and people you send to. Edit or delete each, or add one (the location picker).
 */
export function SavedAddresses({ userId }: { userId: string }) {
  const { open, openFor } = useLocationModal();
  const addresses = useQuery({ queryKey: queryKeys.addresses(userId), queryFn: addressesApi.list, enabled: !!userId });
  if (addresses.isLoading) return <div className="py-8 text-center"><Spinner /></div>;
  if (addresses.isError) return <p className="mt-2 text-body text-danger-ink">{word("location.couldnTLoadYour")}<button type="button" className="cursor-pointer font-bold underline" onClick={() => void addresses.refetch()}>{word("common.tryAgain")}</button></p>;
  const all = addresses.data ?? [];
  const mine = all.filter((a) => a.kind === "mine");
  const family = all.filter((a) => a.kind === "family");
  const others = all.filter((a) => a.kind === "someone_else");
  return (
    <>
      <Head title={word("common.yourAddresses")} sub={word("location.whereYourOwnOrders")} action={<Button variant="secondary" size="sm" onClick={() => open()}>{word("common.addAddress")}</Button>} />
      {mine.length ? <AddressList list={mine} userId={userId} /> : <p className="rounded-box border border-line bg-card p-4 text-body text-muted">{word("location.noSavedAddressYet")}</p>}

      <Head id="family" title={word("common.forYourFamily")} sub={word("location.orderForYourParents")} action={<Button variant="secondary" size="sm" onClick={() => openFor({ kind: "family", deliver: false })}>{word("common.addFamily")}</Button>} />
      {family.length ? <AddressList list={family} userId={userId} /> : (
        <button type="button" onClick={() => openFor({ kind: "family", deliver: false })} className="block w-full cursor-pointer rounded-box bg-cream p-4 text-left">
          <span className="block text-card-title font-extrabold text-ink">{word("location.addAmmaAndNanna")}</span>
          <span className="block text-caption text-muted">{word("location.thenPickMyFamily")}</span>
        </button>
      )}

      {others.length ? (
        <>
          <Head title={word("location.peopleYouSendTo")} sub={word("location.savedFromCheckoutS")} action={null} />
          <AddressList list={others} userId={userId} />
        </>
      ) : null}
    </>
  );
}
