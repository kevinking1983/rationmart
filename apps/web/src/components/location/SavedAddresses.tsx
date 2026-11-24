"use client";

import type { Address, AddressInput, AddressLabel } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Card, Spinner, TextField } from "@/components/ui";
import { addressesApi, queryKeys } from "@/lib/api";
import { useLocation } from "@/stores/location";

import { useLocationModal } from "./LocationModal";

const LABELS: AddressLabel[] = ["home", "work", "other"];
const title = (a: Address) => (a.label === "other" ? a.line1 : a.label.charAt(0).toUpperCase() + a.label.slice(1));
const text = (a: Address) => [a.line1, a.line2, a.landmark, a.city, a.pincode].filter(Boolean).join(", ");

const formOf = (a: Address): AddressInput => ({
  label: a.label, recipient_name: a.recipient_name, recipient_phone: a.recipient_phone, line1: a.line1, line2: a.line2, landmark: a.landmark,
  city: a.city, state: a.state, pincode: a.pincode, lat: a.lat, lng: a.lng, is_default: a.is_default,
});

/** Edit one saved address: the details only (the map point stays; pick a new place to move it). */
function EditAddress({ address, userId, onDone }: { address: Address; userId: string; onDone: () => void }) {
  const qc = useQueryClient();
  const addressChanged = useLocation((s) => s.addressChanged);
  const [form, setForm] = useState<AddressInput>(() => formOf(address));
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof AddressInput>(key: K, value: AddressInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const save = useMutation({
    mutationFn: () => addressesApi.update(userId, address.id, {
      ...form,
      line1: form.line1.trim(), line2: form.line2?.trim() || null, landmark: form.landmark?.trim() || null, city: form.city.trim(),
      recipient_name: form.recipient_name?.trim() || null, recipient_phone: form.recipient_phone?.trim() || null,
    }),
    onSuccess: async (saved) => {
      await qc.invalidateQueries({ queryKey: queryKeys.addresses(userId) });
      await addressChanged(saved.id, saved);
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save the address. Try again."),
  });
  const submit = () => {
    if (!form.line1.trim()) return setError("Enter your house, flat or building");
    if (!/^[1-9][0-9]{5}$/.test(form.pincode)) return setError("Enter a valid 6-digit pincode");
    setError(null);
    save.mutate();
  };
  return (
    <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }} aria-label={`Edit ${title(address)} address`}>
      <TextField label="House / Flat / Building" name="line1" value={form.line1} onChange={(e) => set("line1", e.target.value)} autoFocus />
      <TextField label="Area / Street" name="line2" value={form.line2 ?? ""} onChange={(e) => set("line2", e.target.value)} />
      <TextField label="Landmark (optional)" name="landmark" value={form.landmark ?? ""} onChange={(e) => set("landmark", e.target.value)} />
      <div className="grid grid-cols-[1fr_8rem] gap-3">
        <TextField label="City" name="city" value={form.city} onChange={(e) => set("city", e.target.value)} />
        <TextField label="Pincode" name="pincode" inputMode="numeric" maxLength={6} value={form.pincode} onChange={(e) => set("pincode", e.target.value.replace(/\D/g, ""))} />
      </div>
      <TextField label="Receiver name" name="recipient_name" value={form.recipient_name ?? ""} onChange={(e) => set("recipient_name", e.target.value)} />
      <TextField label="Receiver phone" name="recipient_phone" inputMode="tel" value={form.recipient_phone ?? ""} onChange={(e) => set("recipient_phone", e.target.value)} />
      <fieldset className="flex gap-2">
        <legend className="sr-only">Save as</legend>
        {LABELS.map((l) => (
          <label key={l} className={`cursor-pointer rounded-full border px-4 py-1.5 text-sm capitalize ${form.label === l ? "border-primary bg-primary text-white" : "border-border bg-surface"}`}>
            <input type="radio" name="label" value={l} checked={form.label === l} onChange={() => set("label", l)} className="sr-only" />
            {l}
          </label>
        ))}
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.is_default} onChange={(e) => set("is_default", e.target.checked)} className="h-4 w-4 accent-primary" />
        Make this my default address
      </label>
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" loading={save.isPending}>Save changes</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

/** The account's saved addresses: edit or delete each, or add one (the location picker). */
export function SavedAddresses({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const openLocation = useLocationModal((s) => s.open);
  const addressChanged = useLocation((s) => s.addressChanged);
  const addresses = useQuery({ queryKey: queryKeys.addresses(userId), queryFn: addressesApi.list, enabled: !!userId });
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => addressesApi.remove(id),
    onSuccess: async (_, id) => {
      setDeleting(null);
      await qc.invalidateQueries({ queryKey: queryKeys.addresses(userId) });
      // Delivering to it right now: keep the point, but checkout asks for a saved address again.
      await addressChanged(id, null);
    },
  });

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Saved addresses</h2>
        <Button variant="secondary" size="sm" onClick={() => openLocation()}>Add address</Button>
      </div>
      {addresses.isLoading ? (
        <div className="py-4 text-center"><Spinner /></div>
      ) : addresses.isError ? (
        <p className="mt-2 text-sm text-danger">Could not load your addresses. <button type="button" className="font-semibold underline" onClick={() => void addresses.refetch()}>Try again</button></p>
      ) : !addresses.data?.length ? (
        <p className="mt-2 text-sm text-muted">No saved addresses yet. Add one to check out faster.</p>
      ) : (
        <ul className="mt-2 divide-y divide-divider">
          {addresses.data.map((a) => (
            <li key={a.id} className="py-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{title(a)}{a.is_default ? <span className="ml-2 rounded-full bg-primary-tint px-2 py-0.5 text-xs font-semibold text-primary">Default</span> : null}</p>
                  <p className="text-sm text-muted">{text(a)}</p>
                  {a.recipient_name || a.recipient_phone ? <p className="text-xs text-muted">For {[a.recipient_name, a.recipient_phone].filter(Boolean).join(", ")}</p> : null}
                </div>
                {editing !== a.id && deleting !== a.id ? (
                  <div className="flex shrink-0 gap-1">
                    <button type="button" onClick={() => { setEditing(a.id); setDeleting(null); }} className="rounded-lg px-2 py-1 text-sm font-semibold text-primary hover:bg-primary-tint" aria-label={`Edit ${title(a)} address`}>Edit</button>
                    <button type="button" onClick={() => { setDeleting(a.id); setEditing(null); remove.reset(); }} className="rounded-lg px-2 py-1 text-sm font-semibold text-danger hover:bg-danger-tint" aria-label={`Delete ${title(a)} address`}>Delete</button>
                  </div>
                ) : null}
              </div>
              {deleting === a.id ? (
                <div className="mt-2 rounded-xl bg-danger-tint p-3 text-sm" role="alertdialog" aria-label="Delete this address?">
                  <p>Delete this address? Past orders keep it; you can add it again later.</p>
                  {remove.isError ? <p className="mt-1 text-danger">Could not delete it. Try again.</p> : null}
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setDeleting(null)}>Keep</Button>
                    <Button size="sm" variant="danger" loading={remove.isPending} onClick={() => remove.mutate(a.id)}>Delete</Button>
                  </div>
                </div>
              ) : null}
              {editing === a.id ? <EditAddress address={a} userId={userId} onDone={() => setEditing(null)} /> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
