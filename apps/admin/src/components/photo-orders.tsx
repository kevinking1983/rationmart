"use client";

import type { ListingRow, PhotoQueueItem } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { useState } from "react";

import { useAiFeature } from "@/components/ai";
import { CHANNEL_LABEL, PAYMENT_LABEL, ai, describeWorkError, partner, qk } from "@/lib/api";

import { ListingSearch, availableQty, listedPrice, stockText } from "./listing";
import { PhotoOrderReading } from "./photo-reading";
import { Button, Card, Field, Spinner, fmtDate, rupees, toPaise } from "./ui";

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/** A private photo through a short-lived signed link (refreshed well before its hour runs out). */
function Photo({ path }: { path: string }) {
  const url = useQuery({ queryKey: qk.photoUrl(path), queryFn: () => partner.photoUrl(path), staleTime: 45 * 60_000 });
  if (url.isLoading) return <div className="grid h-56 place-items-center rounded-lg bg-surface-muted"><Spinner /></div>;
  if (!url.data) return <div className="grid h-56 place-items-center rounded-lg bg-surface-muted text-xs text-muted">Could not load this photo</div>;
  return (
    <a href={url.data} target="_blank" rel="noreferrer" title="Open full size">
      <Image src={url.data} alt="Customer's list" width={400} height={560} className="h-56 w-full rounded-lg bg-surface-muted object-contain" unoptimized />
    </a>
  );
}

const textarea = "w-full rounded-lg border border-border bg-surface p-2 text-sm";

/**
 * Build the bill line by line from the location's listing, at its listed prices. With reading list
 * photos on, each photo can be read on RATION's computer first (an AI suggestion): its matched lines
 * can be added here and changed like any other; sending the bill records what was used of it.
 */
function BillBuilder({ request, storeId, onBilled }: { request: PhotoQueueItem; storeId: string; onBilled: () => void }) {
  const [lines, setLines] = useState<{ row: ListingRow; qty: string }[]>([]);
  const readingOn = useAiFeature("photo_reading");
  // Readings per photo (recommendation and how many lines it matched), and the bill lines that came from them.
  const [readings, setReadings] = useState<Record<string, { id: string | null; suggested: number }>>({});
  const [fromReading, setFromReading] = useState<{ path: string; productId: string; qty: number }[]>([]);
  // After the bill is sent (the person's own action): accepted when every matched line went in as read.
  const recordReadings = () => {
    for (const [path, r] of Object.entries(readings)) {
      if (!r.id) continue;
      const used = fromReading.filter((f) => f.path === path);
      const kept = used.filter((f) => lines.some((l) => l.row.product_id === f.productId && Number(l.qty) === f.qty));
      const status = !kept.length ? "rejected" : kept.length === used.length && used.length >= r.suggested ? "accepted" : "edited";
      void ai.decide(r.id, status, status === "rejected" ? "Built the bill without the reading" : undefined, { photo_request_id: request.id, lines_used: kept.length }).catch(() => {});
    }
  };
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const total = lines.reduce((sum, l) => sum + listedPrice(l.row) * (Number(l.qty) || 0), 0);
  const send = useMutation({
    mutationFn: () => {
      if (!lines.length) throw new Error("Add at least one item to the bill");
      for (const l of lines) {
        const q = Number(l.qty);
        if (!Number.isInteger(q) || q < 1) throw new Error(`Enter a quantity of 1 or more for ${l.row.products?.name}`);
        if (q > availableQty(l.row)) throw new Error(`Only ${availableQty(l.row)} of ${l.row.products?.name} in stock`);
      }
      return partner.billPhoto(request.id, lines.map((l) => ({ product_id: l.row.product_id, quantity: Number(l.qty) })), note.trim());
    },
    onSuccess: () => {
      recordReadings();
      onBilled();
    },
    onError: (e) => setError(describeWorkError(e)),
  });
  return (
    <div className="space-y-3">
      {readingOn ? request.image_paths.map((path) => (
        <PhotoOrderReading key={path} requestId={request.id} path={path} storeId={storeId}
          onReading={(r) => setReadings((all) => { const next = { ...all }; if (r) next[path] = r; else delete next[path]; return next; })}
          onAdd={(row, qty) => {
            if (lines.some((l) => l.row.product_id === row.product_id)) return;
            const q = Math.max(1, Math.min(qty, availableQty(row)));
            setLines((ls) => [...ls, { row, qty: String(q) }]);
            setFromReading((f) => [...f, { path, productId: row.product_id, qty: q }]);
          }} />
      )) : null}
      <ListingSearch storeId={storeId} exclude={new Set(lines.map((l) => l.row.product_id))} onPick={(row) => setLines([...lines, { row, qty: "1" }])} />
      {lines.length ? (
        <ul className="divide-y divide-divider rounded-lg border border-border text-sm">
          {lines.map((l, i) => (
            <li key={l.row.product_id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1">{l.row.products?.name} <span className="text-muted">· {l.row.products?.unit_label} · ₹{rupees(listedPrice(l.row))} · {stockText(l.row)}</span></span>
              <input value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/\D/g, "") } : x)))} className="h-8 w-16 rounded border border-border px-2 text-sm" inputMode="numeric" aria-label={`Quantity of ${l.row.products?.name}`} />
              <span className="w-20 text-right">₹{rupees(listedPrice(l.row) * (Number(l.qty) || 0))}</span>
              <Button size="sm" variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</Button>
            </li>
          ))}
          <li className="flex justify-between px-3 py-2 font-semibold"><span>Items total</span><span>₹{rupees(total)}</span></li>
        </ul>
      ) : <p className="text-sm text-muted">Search the listing and add each item on the customer&apos;s list.</p>}
      <label className="block space-y-1 text-sm"><span className="font-medium">Note to the customer (optional)</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={textarea} placeholder="e.g. Brown bread was not available, so it is left out" /></label>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <p className="text-xs text-muted">Delivery fees are added to the bill. The customer then has 2 hours to accept it.</p>
      <Button loading={send.isPending} onClick={() => { setError(null); send.mutate(); }}>Send bill</Button>
    </div>
  );
}

/** Retailers only: the total of the shop's own bill, with a photo of it. */
function BillByTotal({ request, storeId, onBilled }: { request: PhotoQueueItem; storeId: string; onBilled: () => void }) {
  const [total, setTotal] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => {
      if (!(toPaise(total) > 0)) throw new Error("Enter the bill total in rupees");
      if (!file) throw new Error("Add a photo of your bill");
      if (!PHOTO_TYPES.includes(file.type)) throw new Error("The bill photo must be a JPG, PNG or WebP image");
      if (file.size > MAX_PHOTO_BYTES) throw new Error("The bill photo must be under 8 MB");
      return partner.billPhotoByTotal(request.id, storeId, toPaise(total), { body: file, contentType: file.type }, note.trim());
    },
    onSuccess: onBilled,
    onError: (e) => setError(describeWorkError(e)),
  });
  return (
    <div className="space-y-3">
      <Field label="Bill total (₹)" value={total} onChange={(e) => setTotal(e.target.value)} inputMode="decimal" placeholder="0.00" />
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Photo of your bill</span>
        <input type="file" accept={PHOTO_TYPES.join(",")} onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-primary file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-primary" />
      </label>
      <label className="block space-y-1 text-sm"><span className="font-medium">Note to the customer (optional)</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={textarea} /></label>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <p className="text-xs text-muted">The customer sees the total and your bill photo, and has 2 hours to accept it.</p>
      <Button loading={send.isPending} onClick={() => { setError(null); send.mutate(); }}>Send bill</Button>
    </div>
  );
}

function RequestPanel({ request, storeId, byTotal, onBilled }: { request: PhotoQueueItem; storeId: string; byTotal: boolean; onBilled: () => void }) {
  const [mode, setMode] = useState<"items" | "total">("items");
  return (
    <Card title={`Photo order · ${fmtDate(request.created_at)}`}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{request.image_paths.map((p) => <Photo key={p} path={p} />)}</div>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="inline text-muted">Section </dt><dd className="inline">{CHANNEL_LABEL[request.channel] ?? request.channel}</dd></div>
          <div><dt className="inline text-muted">Payment </dt><dd className="inline">{PAYMENT_LABEL[request.payment_method]}</dd></div>
          {request.slot_start ? <div><dt className="inline text-muted">Slot asked for </dt><dd className="inline">{fmtDate(request.slot_start)}</dd></div> : null}
        </dl>
        {request.note ? <p className="rounded bg-accent-tint p-2 text-sm">Customer note: {request.note}</p> : null}
        {byTotal ? (
          <div className="flex gap-1">
            <Button size="sm" variant={mode === "items" ? "primary" : "ghost"} onClick={() => setMode("items")}>Build the bill</Button>
            <Button size="sm" variant={mode === "total" ? "primary" : "ghost"} onClick={() => setMode("total")}>Bill by total</Button>
          </div>
        ) : null}
        {byTotal && mode === "total" ? <BillByTotal request={request} storeId={storeId} onBilled={onBilled} /> : <BillBuilder request={request} storeId={storeId} onBilled={onBilled} />}
      </div>
    </Card>
  );
}

/**
 * Pending photo orders at one location, oldest first. An executive reads the customer's list and
 * builds the bill; it reaches the customer as an order to accept. Retailers may bill by total.
 */
export function PhotoQueue({ storeId, byTotal }: { storeId: string; byTotal: boolean }) {
  const qc = useQueryClient();
  const queue = useQuery({ queryKey: qk.photoQueue(storeId), queryFn: () => partner.photoQueue(storeId), enabled: !!storeId, refetchInterval: 30_000 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const requests = queue.data ?? [];
  const selected = requests.find((r) => r.id === selectedId) ?? requests[0] ?? null;
  const billed = () => {
    setDone("Bill sent. It now waits for the customer to accept it.");
    setSelectedId(null);
    void qc.invalidateQueries({ queryKey: qk.photoQueue(storeId) });
    void qc.invalidateQueries({ queryKey: qk.locationOrders(storeId) });
  };

  if (queue.isLoading) return <Spinner />;
  if (queue.error) return <p className="text-sm text-danger">{describeWorkError(queue.error)}</p>;
  return (
    <div className="space-y-3">
      {done ? <p className="rounded-lg bg-success-tint px-3 py-2 text-sm text-success">{done}</p> : null}
      {!requests.length ? <p className="text-sm text-muted">No photo orders waiting. New ones appear here automatically.</p> : (
        <div className="grid items-start gap-4 lg:grid-cols-[280px_1fr]">
          <Card title={`Waiting (${requests.length})`}>
            <ul className="-my-2 divide-y divide-divider">
              {requests.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => { setSelectedId(r.id); setDone(null); }} className={`block w-full rounded-lg px-2 py-2 text-left text-sm ${selected?.id === r.id ? "bg-primary-tint" : "hover:bg-surface-muted"}`}>
                    <span className="font-semibold">{fmtDate(r.created_at)}</span>
                    <span className="block text-xs text-muted">{CHANNEL_LABEL[r.channel] ?? r.channel} · {r.image_paths.length} photo{r.image_paths.length === 1 ? "" : "s"}{r.note ? ` · ${r.note}` : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {selected ? <RequestPanel key={selected.id} request={selected} storeId={storeId} byTotal={byTotal} onBilled={billed} /> : null}
        </div>
      )}
    </div>
  );
}
