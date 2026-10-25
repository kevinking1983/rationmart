"use client";

import type { SlotWindowRow, StoreRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Badge, Button, Card, Checkbox, Field, Select, Spinner, Table, rupees, toPaise } from "@/components/ui";
import { KIND_LABEL, admin, describeError, qk } from "@/lib/api";

function StoreForm({ initial, onDone }: { initial: Partial<StoreRow>; onDone: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState(initial);
  const [fees, setFees] = useState({ min: rupees(initial.min_order_amount ?? 9900), delivery: rupees(initial.delivery_fee ?? 2500), free: rupees(initial.free_delivery_above ?? 19900) });
  const [error, setError] = useState<string | null>(null);
  const kind = f.kind ?? "dark_store";
  const save = useMutation({
    mutationFn: async () => {
      const lead = f.slot_lead_days ?? 1, days = f.slot_days ?? 3;
      const inRange = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi;
      if (kind === "godown" && !(inRange(lead, 0, 7) && inRange(days, 1, 14))) throw new Error("Slots can start 0 to 7 days after today and be offered for 1 to 14 days");
      return admin.stores.upsert({ ...f, kind, name: f.name ?? "", code: f.code ?? "", address: f.address ?? "", lat: Number(f.lat), lng: Number(f.lng), min_order_amount: toPaise(fees.min), delivery_fee: toPaise(fees.delivery), free_delivery_above: toPaise(fees.free) });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: qk.stores }); onDone(); },
    onError: (e) => setError(describeError(e)),
  });
  const num = (k: keyof StoreRow) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });
  return (
    <form className="grid gap-3 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Name" value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} required />
      <Field label="Code" value={f.code ?? ""} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} required />
      <Select label="Type" value={kind} onChange={(e) => setF({ ...f, kind: e.target.value as StoreRow["kind"] })}>
        {(Object.keys(KIND_LABEL) as StoreRow["kind"][]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
      </Select>
      <Field label="Address" value={f.address ?? ""} onChange={(e) => setF({ ...f, address: e.target.value })} required />
      <Field label="Latitude" value={String(f.lat ?? "")} onChange={num("lat")} inputMode="decimal" required />
      <Field label="Longitude" value={String(f.lng ?? "")} onChange={num("lng")} inputMode="decimal" required />
      <Field label="Service radius (m)" value={String(f.service_radius_m ?? 3000)} onChange={num("service_radius_m")} inputMode="numeric" />
      <Field label="Opens at" type="time" value={(f.opens_at ?? "06:00").slice(0, 5)} onChange={(e) => setF({ ...f, opens_at: e.target.value })} />
      <Field label="Closes at" type="time" value={(f.closes_at ?? "23:59").slice(0, 5)} onChange={(e) => setF({ ...f, closes_at: e.target.value })} />
      {kind === "dark_store" ? <Field label="Promised minutes" value={String(f.promised_minutes ?? 15)} onChange={num("promised_minutes")} inputMode="numeric" /> : null}
      {kind === "godown" ? (
        <>
          <Field label="First slot (days after today)" value={String(f.slot_lead_days ?? 1)} onChange={num("slot_lead_days")} inputMode="numeric" />
          <Field label="Days of slots offered" value={String(f.slot_days ?? 3)} onChange={num("slot_days")} inputMode="numeric" />
        </>
      ) : null}
      <Field label="Minimum order (₹)" value={fees.min} onChange={(e) => setFees({ ...fees, min: e.target.value })} inputMode="decimal" />
      <Field label="Delivery fee (₹)" value={fees.delivery} onChange={(e) => setFees({ ...fees, delivery: e.target.value })} inputMode="decimal" />
      <Field label="Free delivery above (₹)" value={fees.free} onChange={(e) => setFees({ ...fees, free: e.target.value })} inputMode="decimal" />
      {kind === "dark_store" ? <Field label="Rider assignment radius (m)" value={String(f.assign_radius_m ?? 5000)} onChange={num("assign_radius_m")} inputMode="numeric" /> : null}
      <div className="flex flex-col gap-2 md:col-span-3">
        <Checkbox label="Open for orders" checked={f.is_open ?? true} onChange={(e) => setF({ ...f, is_open: e.target.checked })} />
        {kind === "dark_store" ? <Checkbox label="Assign riders automatically when packing starts (nearest free online rider)" checked={f.auto_assign_riders ?? true} onChange={(e) => setF({ ...f, auto_assign_riders: e.target.checked })} /> : null}
        {kind === "godown" && initial.kind !== "godown" ? <p className="text-sm text-muted">Save the godown, then edit it again to add its delivery slot windows.</p> : null}
      </div>
      {error ? <p className="text-sm text-danger md:col-span-3">{error}</p> : null}
      <div className="flex gap-2 md:col-span-3"><Button type="submit" loading={save.isPending}>Save store</Button><Button type="button" variant="ghost" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}

const timeInput = "h-8 w-28 rounded border border-border px-2 text-sm";

/** One slot window, edited in place like an inventory row. */
function SlotRow({ w, onSaved }: { w: SlotWindowRow; onSaved: () => void }) {
  const [start, setStart] = useState(w.start_time.slice(0, 5));
  const [end, setEnd] = useState(w.end_time.slice(0, 5));
  const [capacity, setCapacity] = useState(String(w.capacity));
  const [active, setActive] = useState(w.is_active);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      if (end <= start) throw new Error("The slot must end after it starts");
      if (!(Number(capacity) > 0)) throw new Error("Capacity must be at least 1");
      return admin.slots.upsert({ id: w.id, store_id: w.store_id, start_time: start, end_time: end, capacity: Number(capacity), is_active: active });
    },
    onSuccess: () => { setError(null); onSaved(); },
    onError: (e) => setError(describeError(e)),
  });
  const remove = useMutation({ mutationFn: () => admin.slots.remove(w.id), onSuccess: onSaved, onError: (e) => setError(describeError(e)) });
  const dirty = start !== w.start_time.slice(0, 5) || end !== w.end_time.slice(0, 5) || capacity !== String(w.capacity) || active !== w.is_active;
  return (
    <tr>
      <td className="px-3 py-2"><input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={timeInput} /></td>
      <td className="px-3 py-2"><input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={timeInput} /></td>
      <td className="px-3 py-2"><input value={capacity} onChange={(e) => setCapacity(e.target.value.replace(/\D/g, ""))} className="h-8 w-20 rounded border border-border px-2 text-sm" inputMode="numeric" /></td>
      <td className="px-3 py-2"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-primary" aria-label="Active" /></td>
      <td className="px-3 py-2 text-right">
        <span className="inline-flex gap-1"><Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save</Button><Button size="sm" variant="ghost" loading={remove.isPending} onClick={() => confirm(`Delete the ${start}–${end} slot?`) && remove.mutate()}>Delete</Button></span>
        {error ? <span className="block text-xs text-danger">{error}</span> : null}
      </td>
    </tr>
  );
}

/** Daily delivery windows for a godown; customers book them from slot_lead_days ahead for slot_days days. */
function SlotWindows({ store }: { store: StoreRow }) {
  const qc = useQueryClient();
  const windows = useQuery({ queryKey: qk.slotWindows(store.id), queryFn: () => admin.slots.windows(store.id) });
  const [n, setN] = useState({ start: "", end: "", capacity: "20" });
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: qk.slotWindows(store.id) });
  const add = useMutation({
    mutationFn: async () => {
      if (!n.start || !n.end || n.end <= n.start) throw new Error("Enter a start and an end time after it");
      if (!(Number(n.capacity) > 0)) throw new Error("Capacity must be at least 1");
      return admin.slots.upsert({ store_id: store.id, start_time: n.start, end_time: n.end, capacity: Number(n.capacity), is_active: true });
    },
    onSuccess: () => { setError(null); setN({ start: "", end: "", capacity: n.capacity }); refresh(); },
    onError: (e) => setError(describeError(e)),
  });
  return (
    <Card title={`Delivery slots · ${store.name}`}>
      <p className="mb-3 text-sm text-muted">Each active window is offered every day, from {store.slot_lead_days} day(s) after today for {store.slot_days} day(s). Capacity is the number of orders per slot.</p>
      {windows.isLoading ? <Spinner /> : (
        <Table head={["Start", "End", "Capacity", "Active", ""]}>
          {(windows.data ?? []).map((w) => <SlotRow key={`${w.id}-${w.start_time}-${w.end_time}-${w.capacity}-${w.is_active}`} w={w} onSaved={refresh} />)}
          <tr className="bg-surface-muted/50">
            <td className="px-3 py-2"><input type="time" value={n.start} onChange={(e) => setN({ ...n, start: e.target.value })} className={timeInput} aria-label="New slot start" /></td>
            <td className="px-3 py-2"><input type="time" value={n.end} onChange={(e) => setN({ ...n, end: e.target.value })} className={timeInput} aria-label="New slot end" /></td>
            <td className="px-3 py-2"><input value={n.capacity} onChange={(e) => setN({ ...n, capacity: e.target.value.replace(/\D/g, "") })} className="h-8 w-20 rounded border border-border px-2 text-sm" inputMode="numeric" aria-label="New slot capacity" /></td>
            <td className="px-3 py-2" />
            <td className="px-3 py-2 text-right"><Button size="sm" loading={add.isPending} onClick={() => add.mutate()}>+ Add slot</Button></td>
          </tr>
        </Table>
      )}
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
    </Card>
  );
}

const eta = (s: StoreRow) => (s.kind === "dark_store" ? `${s.promised_minutes} min` : s.kind === "godown" ? `From +${s.slot_lead_days} day(s), ${s.slot_days} day(s) of slots` : "—");

export default function StoresPage() {
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const [editing, setEditing] = useState<Partial<StoreRow> | null>(null);
  const editingGodown = editing?.id && editing.kind === "godown" ? (editing as StoreRow) : null;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">Stores</h1><Button onClick={() => setEditing({ kind: "dark_store", is_open: true, service_radius_m: 3000, auto_assign_riders: true, assign_radius_m: 5000, promised_minutes: 15, slot_lead_days: 1, slot_days: 3, opens_at: "06:00", closes_at: "23:59" })}>+ New store</Button></div>
      {editing ? <Card title={editing.id ? "Edit store" : "New store"}><StoreForm key={editing.id ?? "new"} initial={editing} onDone={() => setEditing(null)} /></Card> : null}
      {editingGodown ? <SlotWindows key={editingGodown.id} store={editingGodown} /> : null}
      {stores.isLoading ? <Spinner /> : (
        <Table head={["Store", "Type", "Address", "Radius", "Hours", "Delivery", "Open", ""]}>
          {(stores.data ?? []).map((s) => (
            <tr key={s.id}><td className="px-3 py-2"><span className="font-medium">{s.name}</span><span className="block text-xs text-muted">{s.code}</span></td><td className="px-3 py-2"><Badge value={s.kind} label={KIND_LABEL[s.kind]} /></td><td className="px-3 py-2 text-muted">{s.address}</td><td className="px-3 py-2">{(s.service_radius_m / 1000).toFixed(1)} km</td><td className="px-3 py-2">{s.opens_at.slice(0, 5)}–{s.closes_at.slice(0, 5)}</td><td className="px-3 py-2">{eta(s)}</td><td className="px-3 py-2">{s.is_open ? "Yes" : "No"}</td><td className="px-3 py-2 text-right"><Button size="sm" variant="secondary" onClick={() => setEditing(s)}>Edit</Button></td></tr>
          ))}
        </Table>
      )}
    </div>
  );
}
