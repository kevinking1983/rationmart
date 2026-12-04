"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { EmptyState, PageHead, Tag } from "@/components/page-head";
import { Button, Card, Field, Select, Spinner, fmtDate } from "@/components/ui";
import { REASON_LABEL, describeFreshnessError, throwOuts, toDmy, type ThrowOutBatch, type ThrowOutItem, type WasteReason } from "@/lib/freshness";
import { useWorkLocations } from "@/lib/shop";
import { isAdmin, useAuth } from "@/stores/auth";

const REASONS: WasteReason[] = ["spoiled", "expired", "damaged", "other"];
const arrived = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** A photo kept with a throw-out (our own storage), opened on request. */
function PhotoLink({ path }: { path: string }) {
  const open = useMutation({ mutationFn: () => throwOuts.photoUrl(path), onSuccess: (url) => window.open(url, "_blank", "noopener") });
  return <button type="button" className="font-semibold text-primary-ink hover:underline" onClick={() => open.mutate()}>{open.isPending ? "Opening…" : "Photo"}</button>;
}

/**
 * Inventory > Throw out (0130): spoiled or expired stock leaves through the write-off, against its
 * batch, so stock stays right and the wastage report knows how long it was held. Store staff at
 * their locations; admins anywhere. Fixed rules, no AI.
 */
export default function ThrowOutPage() {
  const qc = useQueryClient();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const globalStore = useAuth((s) => s.storeId);
  const { locations, isLoading } = useWorkLocations();
  const [picked, setPicked] = useState("");
  const store = locations.find((s) => s.id === picked) ?? locations.find((s) => s.id === globalStore) ?? locations[0];
  const [search, setSearch] = useState("");
  const [item, setItem] = useState<ThrowOutItem | null>(null);
  const [batch, setBatch] = useState<ThrowOutBatch | null>(null);
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState<WasteReason>("spoiled");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // riders build (0163, R13): units placed orders hold that are no longer on the shelf after a throw-out.
  const [short, setShort] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [q, setQ] = useState("");
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 250); return () => clearTimeout(t); }, [search]);
  const items = useQuery({ queryKey: ["throw-out-items", store?.id, q], queryFn: () => throwOuts.items(store!.id, q), enabled: !!store && !item });
  const batches = useQuery({ queryKey: ["throw-out-batches", store?.id, item?.product_id], queryFn: () => throwOuts.batches(store!.id, item!.product_id), enabled: !!store && !!item });
  const recent = useQuery({ queryKey: ["throw-outs", store?.id], queryFn: () => throwOuts.recent(store!.id, 20), enabled: !!store });

  const reset = () => { setItem(null); setBatch(null); setQty(""); setReason("spoiled"); setNote(""); setPhoto(null); setSearch(""); };
  const save = useMutation({
    mutationFn: async () => {
      if (!store || !batch) throw new Error("Choose the item and its batch.");
      const n = Number(qty);
      if (!Number.isInteger(n) || n <= 0) throw new Error("Enter how many units, 1 or more.");
      if (n > batch.quantity_left) throw new Error(`Only ${batch.quantity_left} left in this batch.`);
      if (reason === "other" && !note.trim()) throw new Error("Say what happened (a few words) for Other.");
      const path = photo ? await throwOuts.uploadPhoto(store.id, photo) : null;
      return throwOuts.record(batch.batch_id, n, batch.expired ? "expired" : reason, note.trim() || null, path);
    },
    onSuccess: (r) => {
      setError(null);
      setDone(`${qty} × ${item?.name ?? "item"} thrown out (${REASON_LABEL[r.reason]}, held ${r.days_held} day${r.days_held === 1 ? "" : "s"}). Stock is updated.`);
      const s = r.short_for_orders ?? 0;
      setShort(s > 0 ? `Orders already placed need ${s} more ${item?.name ?? "of this item"} than is left. Tell the packers: those orders cannot be packed in full until new stock comes in.` : null);
      reset();
      void qc.invalidateQueries({ queryKey: ["throw-outs"] });
      void qc.invalidateQueries({ queryKey: ["throw-out-items"] });
      void qc.invalidateQueries({ queryKey: ["throw-out-batches"] });
    },
    onError: (e) => setError(describeFreshnessError(e)),
  });

  if (isLoading) return <Spinner />;
  if (!store) return <p className="text-muted">{adminUser ? "Create a dark store or godown first." : "You are not assigned to a dark store or godown yet. Ask an admin."}</p>;
  const pickBatch = (b: ThrowOutBatch) => { setBatch(b); setReason(b.expired ? "expired" : reason === "expired" && b.expiry_date ? "spoiled" : reason); setError(null); };

  return (
    <div className="max-w-3xl space-y-4">
      <PageHead crumbs={adminUser ? ["Main", { label: "Inventory", href: "/inventory" }] : []} title="Throw out"
        sub="Spoiled or expired stock: pick the item, then the batch it came from (oldest first). Stock goes down through a write-off, and the freshness report sees how long it was with us."
        actions={locations.length > 1 ? <div className="w-60"><Select label="Location" value={store.id} onChange={(e) => { setPicked(e.target.value); reset(); }}>
          {locations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select></div> : <Tag tone="mint">{store.name}</Tag>} />
      {done ? <p className="rounded-btn bg-mint px-3 py-2 text-sm font-semibold text-mint-ink" role="status">{done}</p> : null}
      {done && short ? <p className="rounded-btn border border-danger-ink bg-danger-tint px-3 py-2 text-sm font-semibold text-danger-ink" role="alert">{short}</p> : null}

      <Card title="1. The item">
        {item ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <b>{item.name}</b><span className="text-muted">· {item.unit_label}{item.item_code ? ` · ${item.item_code}` : ""}</span>
            {item.loose ? <Tag tone="cream">Loose</Tag> : null}
            <Button size="sm" variant="ghost" onClick={reset}>Change</Button>
          </div>
        ) : (
          <div className="space-y-2">
            <Field label="Search by name, item ID or barcode" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="For example: curd, GK04-0012" autoFocus />
            {items.isLoading ? <Spinner /> : items.data?.length ? (
              <ul className="divide-y divide-line-soft text-sm">
                {items.data.map((x) => (
                  <li key={x.product_id}>
                    <button type="button" className="flex w-full flex-wrap items-center gap-2 py-2 text-left hover:bg-mint" onClick={() => { setItem(x); setDone(null); }}>
                      <span className="font-mono text-xs text-muted">{x.item_code}</span>
                      <span className="min-w-0 flex-1 font-semibold">{x.name} <span className="font-normal text-muted">· {x.unit_label}</span></span>
                      <span className="text-xs text-muted">{x.units_left} in stock · {x.batches} batch{x.batches === 1 ? "" : "es"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <EmptyState compact title={q ? "No item in stock matches" : "Nothing in stock here yet"} hint={q ? "Check the spelling, or scan the barcode into the box." : "Items show here once goods are received."} />}
          </div>
        )}
      </Card>

      {item ? (
        <Card title="2. The batch (oldest first)">
          {batches.isLoading ? <Spinner /> : batches.data?.length ? (
            <ul className="divide-y divide-line-soft text-sm">
              {batches.data.map((b) => (
                <li key={b.batch_id}>
                  <label className="flex cursor-pointer flex-wrap items-center gap-2 py-2">
                    <input type="radio" name="batch" checked={batch?.batch_id === b.batch_id} onChange={() => pickBatch(b)} className="accent-primary" />
                    <span className="min-w-0 flex-1">
                      <b>{b.batch_code ?? "No batch code"}</b>
                      <span className="text-muted"> · arrived {arrived(b.received_at)} ({b.days_held} day{b.days_held === 1 ? "" : "s"} ago){b.supplier ? ` · ${b.supplier}` : ""}</span>
                    </span>
                    {b.expiry_date ? <span className={b.expired ? "font-semibold text-danger-ink" : "text-muted"}>{b.expired ? "Expired" : "Expires"} {toDmy(b.expiry_date)}</span> : <span className="text-muted">No expiry on record</span>}
                    <span className="font-semibold">{b.quantity_left} left</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : <EmptyState compact title="No batch with stock left" hint="Choose another item." />}
        </Card>
      ) : null}

      {batch ? (
        <Card title="3. How many, and why">
          <form className="space-y-3 text-sm" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <div className="flex flex-wrap items-end gap-3">
              <Field label={`Units (${batch.quantity_left} left)`} value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="w-28" autoFocus />
              <fieldset className="space-y-1">
                <legend className="font-semibold">Reason</legend>
                <div className="flex flex-wrap gap-1">
                  {REASONS.map((r) => {
                    // Expired is set by itself once the batch's expiry has passed; a batch still in date is not expired.
                    const off = batch.expired ? r !== "expired" : r === "expired" && !!batch.expiry_date;
                    return (
                      <Button key={r} type="button" size="sm" variant={(batch.expired ? "expired" : reason) === r ? "primary" : "ghost"} disabled={off} onClick={() => setReason(r)}>{REASON_LABEL[r]}</Button>
                    );
                  })}
                </div>
              </fieldset>
            </div>
            {batch.expired ? <p className="text-xs text-muted">This batch&apos;s expiry has passed, so the reason is Expired.</p> : null}
            {reason === "other" && !batch.expired ? <Field label="What happened" value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} placeholder="For example: pack torn by a rat" /> : null}
            {reason !== "other" || batch.expired ? <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} /> : null}
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic" capture="environment" className="hidden"
                     onChange={(e) => { setPhoto(e.target.files?.[0] ?? null); e.target.value = ""; }} />
              <Button type="button" size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>{photo ? "Change photo" : "Add a photo (optional)"}</Button>
              {photo ? <span className="text-xs text-muted">{photo.name} <button type="button" className="font-semibold text-danger-ink" onClick={() => setPhoto(null)}>Remove</button></span>
                : <span className="text-xs text-muted">Helps with a claim on the supplier.</span>}
            </div>
            {error ? <p className="text-danger-ink">{error}</p> : null}
            <div className="flex gap-2">
              <Button type="submit" variant="danger" loading={save.isPending}>Throw out</Button>
              <Button type="button" variant="ghost" onClick={reset}>Cancel</Button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card title="Thrown out lately">
        {recent.isLoading ? <Spinner /> : recent.data?.length ? (
          <ul className="divide-y divide-line-soft text-sm">
            {recent.data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 flex-1">
                  <b>{r.quantity} × {r.product}</b> <span className="text-muted">· {r.unit_label}{r.batch_code ? ` · batch ${r.batch_code}` : ""}</span>
                  <span className="block text-xs text-muted">Held {r.days_held} day{r.days_held === 1 ? "" : "s"}{r.note ? ` · ${r.note}` : ""} · {fmtDate(r.recorded_at)}{r.recorded_by_name ? ` · ${r.recorded_by_name}` : ""}</span>
                </span>
                <Tag tone={r.reason === "expired" ? "danger" : r.reason === "spoiled" ? "cream" : "grey"}>{REASON_LABEL[r.reason]}</Tag>
                {r.photo_path ? <PhotoLink path={r.photo_path} /> : null}
              </li>
            ))}
          </ul>
        ) : <EmptyState compact title="Nothing thrown out here yet" hint="Each throw-out shows here, with the days it was held." />}
        {adminUser ? <p className="mt-3 text-xs text-muted">All locations, by item and supplier: <Link href="/reports/freshness" className="font-semibold text-primary-ink">Freshness and wastage</Link>.</p> : null}
      </Card>
    </div>
  );
}
