"use client";

import { GSTIN_PATTERN, type SlotWindowRow, type StoreRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Badge, Button, Card, Checkbox, Field, Select, Spinner, Table, rupees, toPaise } from "@/components/ui";
import { KIND_LABEL, admin, describeError, qk } from "@/lib/api";
import { useAuth } from "@/stores/auth";

// MapLibre needs the browser, so the map loads only when it is opened.
const LocationPicker = dynamic(() => import("@/components/location-picker").then((m) => m.LocationPicker), { ssr: false });

// Reads "12.9716, 77.5946" (Google Maps right-click) or a Google Maps / OpenStreetMap link.
function parseLocation(text: string): { lat: string; lng: string } | null {
  let t = text.trim();
  try {
    t = decodeURIComponent(t);
  } catch {
    // not URL-encoded; read it as typed
  }
  const m = t.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) ?? t.match(/(?:@|[?&](?:q|query|ll|mlat)=)(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/)
    ?? t.match(/mlat=(-?\d+(?:\.\d+)?).*mlon=(-?\d+(?:\.\d+)?)/) ?? t.match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  return m ? { lat: m[1], lng: m[2] } : null;
}

function StoreForm({ initial, onDone }: { initial: Partial<StoreRow>; onDone: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState(initial);
  const [fees, setFees] = useState({ min: rupees(initial.min_order_amount ?? 9900), delivery: rupees(initial.delivery_fee ?? 2500), free: rupees(initial.free_delivery_above ?? 19900) });
  // Retailer contact numbers are stored as 91XXXXXXXXXX, like profiles; the form shows 10 digits.
  const [contactPhone, setContactPhone] = useState((initial.contact_phone ?? "").replace(/^91(?=\d{10}$)/, ""));
  // Kept as text while typing, so "12." is not cut back to "12".
  const [coords, setCoords] = useState({ lat: initial.lat == null ? "" : String(initial.lat), lng: initial.lng == null ? "" : String(initial.lng) });
  const [pasted, setPasted] = useState("");
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kind = f.kind ?? "dark_store";
  const lat = Number(coords.lat), lng = Number(coords.lng);
  const coordsOk = coords.lat !== "" && coords.lng !== "" && lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98;
  const save = useMutation({
    mutationFn: async () => {
      if (!coordsOk) throw new Error("Set the location: paste it from Google Maps, or enter a latitude (6 to 38) and longitude (68 to 98) in India");
      const lead = f.slot_lead_days ?? 1, days = f.slot_days ?? 3;
      const inRange = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi;
      if (kind === "godown" && !(inRange(lead, 0, 7) && inRange(days, 1, 14))) throw new Error("Slots can start 0 to 7 days after today and be offered for 1 to 14 days");
      const retailer: Partial<StoreRow> = {};
      if (kind === "retailer") {
        const gstin = (f.gstin ?? "").trim().toUpperCase();
        if (!inRange(f.confirm_minutes ?? 180, 5, 1440)) throw new Error("Time to confirm must be 5 to 1440 minutes");
        if (contactPhone && !/^[6-9]\d{9}$/.test(contactPhone)) throw new Error("Enter a 10-digit contact number, or leave it empty");
        if (!GSTIN_PATTERN.test(gstin)) throw new Error("Enter the shop's 15-character GSTIN (for example 29ABCDE1234F1Z5). B2B shops need one");
        Object.assign(retailer, { delivery_mode: f.delivery_mode ?? "ration", order_mode: f.order_mode ?? "review", confirm_minutes: f.confirm_minutes ?? 180, contact_phone: contactPhone ? `91${contactPhone}` : null, gstin });
      }
      return admin.stores.upsert({ ...f, ...retailer, kind, name: f.name ?? "", code: f.code ?? "", address: f.address ?? "", lat, lng, min_order_amount: toPaise(fees.min), delivery_fee: toPaise(fees.delivery), free_delivery_above: toPaise(fees.free) });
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
      <div className="md:col-span-3 grid gap-3 md:grid-cols-3">
        <Field
          label="Location from Google Maps"
          placeholder="Paste coordinates or a maps link"
          value={pasted}
          error={pasted && !parseLocation(pasted) ? "No coordinates in that (short maps.app.goo.gl links have none): right-click the place in Google Maps and copy the numbers" : null}
          onChange={(e) => { setPasted(e.target.value); const p = parseLocation(e.target.value); if (p) setCoords(p); }}
        />
        <Field label="Latitude" value={coords.lat} onChange={(e) => setCoords({ ...coords, lat: e.target.value.trim() })} inputMode="decimal" placeholder="12.9716" required />
        <Field label="Longitude" value={coords.lng} onChange={(e) => setCoords({ ...coords, lng: e.target.value.trim() })} inputMode="decimal" placeholder="77.5946" required />
        <div className="md:col-span-3 flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={() => setPicking(true)}>{coordsOk ? "Change on map" : "Pick on map"}</Button>
          <p className="text-xs text-muted">
            {coordsOk ? "Location set. " : ""}Or in Google Maps, right-click the entrance, click the numbers at the top of the menu to copy them, and paste above.
          </p>
        </div>
        {picking ? (
          <LocationPicker
            initial={coordsOk ? { lat, lng } : null}
            onClose={() => setPicking(false)}
            onConfirm={(p) => {
              setCoords({ lat: String(p.lat), lng: String(p.lng) });
              setPasted("");
              setPicking(false);
            }}
          />
        ) : null}
      </div>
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
      {kind === "retailer" ? (
        <>
          <Select label="Delivery" value={f.delivery_mode ?? "ration"} onChange={(e) => setF({ ...f, delivery_mode: e.target.value as StoreRow["delivery_mode"] })}>
            <option value="self">Shop delivers</option>
            <option value="ration">RATION delivers (rider collects when ready)</option>
          </Select>
          <Select label="Orders" value={f.order_mode ?? "review"} onChange={(e) => setF({ ...f, order_mode: e.target.value as StoreRow["order_mode"] })}>
            <option value="review">The shop checks every order (stock not kept in RATION)</option>
            <option value="auto">Accepted at once when in stock (shop keeps stock in RATION)</option>
          </Select>
          {(f.order_mode ?? "review") === "review" ? <Field label="Minutes to confirm an order" value={String(f.confirm_minutes ?? 180)} onChange={num("confirm_minutes")} inputMode="numeric" /> : null}
          <Field label="Contact phone" value={contactPhone} onChange={(e) => setContactPhone(e.target.value.replace(/\D/g, "").slice(-10))} inputMode="numeric" maxLength={10} placeholder="10-digit mobile" />
          <Field label="GSTIN (required)" value={f.gstin ?? ""} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} placeholder="29ABCDE1234F1Z5" />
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
        {kind === "retailer" && initial.kind !== "retailer" ? <p className="text-sm text-muted">Save the retailer, then edit it again to add its staff.</p> : null}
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

/** Profiles store 91XXXXXXXXXX. */
const showPhone = (phone: string | null | undefined) => (phone ? `+${phone.slice(0, 2)} ${phone.slice(2)}` : "—");

/** A retailer's owner and staff: they log in to the Business Console and see only this shop. */
function LocationStaff({ store }: { store: StoreRow }) {
  const retailer = store.kind === "retailer";
  const qc = useQueryClient();
  const members = useQuery({ queryKey: qk.retailerMembers(store.id), queryFn: () => admin.retailers.members(store.id) });
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<"owner" | "staff">("staff");
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: qk.retailerMembers(store.id) });
  const add = useMutation({
    mutationFn: async () => {
      const digits = phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
      if (!/^[6-9]\d{9}$/.test(digits)) throw new Error("Enter a 10-digit mobile number");
      return admin.retailers.addMember(store.id, digits, role);
    },
    onSuccess: () => { setError(null); setPhone(""); refresh(); },
    onError: (e) => setError(describeError(e)),
  });
  const remove = useMutation({ mutationFn: (userId: string) => admin.retailers.removeMember(store.id, userId), onSuccess: refresh, onError: (e) => setError(describeError(e)) });
  return (
    <Card title={`Staff · ${store.name}`}>
      <p className="mb-3 text-sm text-muted">
        {retailer
          ? "The shop's owner and staff log in to this console with their mobile number and see only this shop: its orders, listing and photo orders."
          : "RATION store staff work only at the locations they are added to: those locations' orders, photo orders and cash. They cannot change stock."}{" "}
        Add new people on People first, or add an existing account here by their number.
      </p>
      {members.isLoading ? <Spinner /> : (
        <Table head={["Name", "Phone", "Role", ""]}>
          {(members.data ?? []).map((m) => (
            <tr key={m.user_id}>
              <td className="px-3 py-2 font-medium">{m.profiles?.full_name ?? "—"}</td>
              <td className="px-3 py-2">{showPhone(m.profiles?.phone)}</td>
              <td className="px-3 py-2 capitalize">{m.role}</td>
              <td className="px-3 py-2 text-right"><Button size="sm" variant="ghost" loading={remove.isPending && remove.variables === m.user_id} onClick={() => confirm(`Remove ${m.profiles?.full_name ?? showPhone(m.profiles?.phone)} from ${store.name}?`) && remove.mutate(m.user_id)}>Remove</Button></td>
            </tr>
          ))}
          <tr className="bg-surface-muted/50">
            <td className="px-3 py-2 text-muted" />
            <td className="px-3 py-2"><input value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} maxLength={12} placeholder="10-digit mobile" className="h-8 w-36 rounded border border-border px-2 text-sm" inputMode="numeric" aria-label="New member's mobile number" /></td>
            <td className="px-3 py-2">{retailer ? <select value={role} onChange={(e) => setRole(e.target.value as "owner" | "staff")} className="h-8 rounded border border-border bg-surface px-2 text-sm" aria-label="New member's role"><option value="staff">Staff</option><option value="owner">Owner</option></select> : <span className="text-sm text-muted">Store staff</span>}</td>
            <td className="px-3 py-2 text-right"><Button size="sm" loading={add.isPending} onClick={() => add.mutate()}>+ Add</Button></td>
          </tr>
        </Table>
      )}
      {members.data && !members.data.length ? <p className="mt-2 text-sm text-muted">No staff linked yet.</p> : null}
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
    </Card>
  );
}

/** Admins review a shop's own items and can hide any (the shop cannot show it again). */
function ShopItems({ store }: { store: StoreRow }) {
  const qc = useQueryClient();
  const items = useQuery({ queryKey: ["shop-items", store.id], queryFn: () => admin.retailers.shopItems(store.id) });
  const [error, setError] = useState<string | null>(null);
  const hide = useMutation({
    mutationFn: ({ id, hidden }: { id: string; hidden: boolean }) => admin.retailers.hideShopItem(id, hidden),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["shop-items", store.id] }); },
    onError: (e) => setError(describeError(e)),
  });
  return (
    <Card title={`Shop's own items · ${store.name}`}>
      <p className="mb-3 text-sm text-muted">Items the shop added itself. They are sold only in this shop and went on sale when added. Hide anything that should not be sold.</p>
      {items.isLoading ? <Spinner /> : !items.data?.length ? <p className="text-sm text-muted">The shop has not added its own items.</p> : (
        <Table head={["Item", "MRP", "Price", "GST", "Status", ""]}>
          {items.data.map((p) => (
            <tr key={p.id}>
              <td className="px-3 py-2"><span className="font-medium">{p.name}</span><span className="block text-xs text-muted">{p.unit_label}</span></td>
              <td className="px-3 py-2">₹{rupees(p.mrp)}</td>
              <td className="px-3 py-2">₹{rupees(p.price)}</td>
              <td className="px-3 py-2">{Number(p.tax_rate)}%</td>
              <td className="px-3 py-2">{p.admin_hidden ? <span className="text-danger">Hidden by RATION</span> : p.is_active ? "On sale" : <span className="text-muted">Taken off by the shop</span>}</td>
              <td className="px-3 py-2 text-right"><Button size="sm" variant="secondary" loading={hide.isPending && hide.variables?.id === p.id} onClick={() => hide.mutate({ id: p.id, hidden: !p.admin_hidden })}>{p.admin_hidden ? "Show again" : "Hide"}</Button></td>
            </tr>
          ))}
        </Table>
      )}
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
    </Card>
  );
}

const eta = (s: StoreRow) => (s.kind === "dark_store" ? `${s.promised_minutes} min` : s.kind === "godown" ? `From +${s.slot_lead_days} day(s), ${s.slot_days} day(s) of slots` : `${s.delivery_mode === "self" ? "Shop delivers" : "RATION delivers"} · ${s.order_mode === "auto" ? "accepted at once" : `confirm in ${s.confirm_minutes} min`}`);

export default function StoresPage() {
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const router = useRouter();
  const { setStoreId, setViewAs } = useAuth();
  // Work in a B2B shop's own console, as its owner (View as: Shop, with this shop picked).
  const openShop = (s: StoreRow) => { setViewAs("partner"); setStoreId(s.id); router.push("/partner/dashboard"); };
  const [editing, setEditingState] = useState<Partial<StoreRow> | null>(null);
  // A location's staff on their own, without the store form ("Staff" in the list).
  const [staffOf, setStaffOfState] = useState<StoreRow | null>(null);
  // The form and boxes open at the top of the page, so bring them into view.
  const setEditing = (s: Partial<StoreRow> | null) => { setStaffOfState(null); setEditingState(s); if (s) window.scrollTo({ top: 0, behavior: "smooth" }); };
  const setStaffOf = (s: StoreRow) => { setEditingState(null); setStaffOfState(s); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const editingGodown = editing?.id && editing.kind === "godown" ? (editing as StoreRow) : null;
  const staffStore = staffOf ?? (editing?.id ? (editing as StoreRow) : null);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">Stores</h1><Button onClick={() => setEditing({ kind: "dark_store", is_open: true, service_radius_m: 3000, auto_assign_riders: true, assign_radius_m: 5000, promised_minutes: 15, slot_lead_days: 1, slot_days: 3, opens_at: "06:00", closes_at: "23:59" })}>+ New store</Button></div>
      {editing ? <Card title={editing.id ? "Edit store" : "New store"}><StoreForm key={editing.id ?? "new"} initial={editing} onDone={() => setEditing(null)} /></Card> : null}
      {editingGodown ? <SlotWindows key={editingGodown.id} store={editingGodown} /> : null}
      {staffStore ? <LocationStaff key={staffStore.id} store={staffStore} /> : null}
      {staffStore?.kind === "retailer" ? <ShopItems key={`items-${staffStore.id}`} store={staffStore} /> : null}
      {staffOf ? <Button variant="secondary" onClick={() => setStaffOfState(null)}>Close staff</Button> : null}
      {stores.isLoading ? <Spinner /> : (
        <Table head={["Store", "Type", "Address", "Radius", "Hours", "Delivery", "Open", ""]}>
          {(stores.data ?? []).map((s) => (
            <tr key={s.id}><td className="px-3 py-2"><span className="font-medium">{s.name}</span><span className="block text-xs text-muted">{s.code}</span></td><td className="px-3 py-2"><Badge value={s.kind} label={KIND_LABEL[s.kind]} /></td><td className="px-3 py-2 text-muted">{s.address}</td><td className="px-3 py-2">{(s.service_radius_m / 1000).toFixed(1)} km</td><td className="px-3 py-2">{s.opens_at.slice(0, 5)}–{s.closes_at.slice(0, 5)}</td><td className="px-3 py-2">{eta(s)}</td><td className="px-3 py-2">{s.kind === "retailer" && !s.gstin ? <span className="text-danger">No: GSTIN missing</span> : s.is_open ? "Yes" : "No"}</td><td className="px-3 py-2 text-right"><div className="flex justify-end gap-2">{s.kind === "retailer" ? <Button size="sm" onClick={() => openShop(s)}>Open shop</Button> : null}<Button size="sm" variant="secondary" onClick={() => setStaffOf(s)}>Staff</Button><Button size="sm" variant="secondary" onClick={() => setEditing(s)}>Edit</Button></div></td></tr>
          ))}
        </Table>
      )}
    </div>
  );
}
