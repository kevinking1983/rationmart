"use client";

import {
  PHOTO_SURE_LABEL, isPhotoCallConfirmed, photoLineSuggestion, photoQueueGroup,
  type ListingRow, type PhotoCallOutcome, type PhotoQueueGroup, type PhotoQueueItem, type PhotoReadingRecord, type PhotoRequestDetail, type PhotoSure,
} from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import { useAiFeature } from "@/components/ai";
import { CHANNEL_LABEL, PAYMENT_LABEL, ai, describePhotoError, partner, photoCalls, qk } from "@/lib/api";

import { ListingSearch, availableQty, listedPrice, stockText, useListing } from "./listing";
import { photoAsImage } from "./photo-reading";
import { EmptyState, Tabs, Tag } from "./page-head";
import { AiBadge, Button, Card, Field, Spinner, fmtDate, fmtTime, rupees, toPaise } from "./ui";

// Handwritten list orders (decided 28 Nov 2026; photocall build, 0121). The executive's screen as in
// the approved mockup "Console photo order": the customer's photo (zoom, rotate), the suggested cart
// (the AI's first read, every line the executive's), and the call. The store always calls before the
// bill; the bill goes once the list is confirmed. Built once here: Console 2 has it too.

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const textarea = "block w-full rounded-lg border border-line bg-card p-2 text-[13px] font-medium outline-none focus:border-primary-ink focus:ring-1 focus:ring-primary-ink";
// The mockup's small inputs in the table (8px corners, 13px text).
const cellInput = "h-8 rounded-lg border border-line bg-card px-2 text-[13px] font-medium outline-none focus:border-primary-ink focus:ring-1 focus:ring-primary-ink";

const SURE_CLASS: Record<PhotoSure, string> = {
  clear: "bg-mint text-primary-ink",
  check: "bg-cream text-gold-ink",
  unclear: "bg-danger-tint text-danger-ink",
};

const minutesAgo = (iso: string, now: number) => Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
const ago = (iso: string, now: number) => {
  const m = minutesAgo(iso, now);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
};
const phoneText = (digits: string) => `+${digits.replace(/^91(?=\d{10}$)/, "91 ")}`;

/** A clock for the queue's groups: a list waiting for a call back comes back at its time. */
function useNow(everyMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

// ---------------------------------------------------------------------------------------------
// The customer's photo: zoom and rotate, the AI's boxes turning with it
// ---------------------------------------------------------------------------------------------

const BOX: Record<string, string> = {
  matched: "border-mint-ink bg-mint",
  no_match: "border-gold-ink bg-cream",
  unread: "border-danger-ink border-dashed bg-danger-tint",
};

function PhotoViewer({ paths, readings, note }: { paths: string[]; readings: PhotoReadingRecord[]; note: string | null }) {
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [turn, setTurn] = useState(0);
  const path = paths[Math.min(index, paths.length - 1)];
  const url = useQuery({ queryKey: qk.photoUrl(path), queryFn: () => partner.photoUrl(path), staleTime: 45 * 60_000 });
  const reading = readings.find((r) => r.photo_path === path);
  return (
    <Card title="The customer's photo">
      <div className="space-y-2">
        <div className="h-[380px] overflow-auto rounded-xl bg-cream">
          {url.isLoading ? <div className="grid h-full place-items-center"><Spinner /></div> : !url.data ? (
            <div className="grid h-full place-items-center px-4 text-center text-xs font-bold text-gold-ink">Could not load this photo.<br />Try Full size, or refresh the page.</div>
          ) : (
            <div className="relative origin-top-left transition-transform" style={{ transform: `scale(${zoom}) rotate(${turn}deg)`, transformOrigin: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a private photo through a short-lived signed link */}
              <img src={url.data} alt="The customer's handwritten list" className="block h-auto w-full" />
              {reading?.output.lines.filter((l) => Array.isArray(l.box) && l.box.length === 4).map((l) => (
                <span key={l.n} className={`absolute rounded border-2 ${BOX[l.status] ?? BOX.unread}`}
                  style={{ left: `${l.box[0] * 100}%`, top: `${l.box[1] * 100}%`, width: `${l.box[2] * 100}%`, height: `${l.box[3] * 100}%` }}>
                  <span className="absolute -left-2 -top-2 grid h-5 min-w-5 place-items-center rounded-full bg-primary-dark px-1 text-[10px] font-bold text-on-primary">{l.n}</span>
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" variant="ghost" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(3, z + 0.5))}>Zoom in</Button>
          <Button size="sm" variant="ghost" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z - 0.5))}>Zoom out</Button>
          <Button size="sm" variant="ghost" aria-label="Rotate the photo" onClick={() => setTurn((t) => (t + 90) % 360)}>Rotate</Button>
          {url.data ? <a href={url.data} target="_blank" rel="noreferrer" className="ml-auto text-xs font-semibold text-primary-ink hover:underline">Full size</a> : null}
        </div>
        {paths.length > 1 ? (
          <div className="flex flex-wrap gap-1">
            {paths.map((p, i) => (
              <Button key={p} size="sm" variant={i === index ? "primary" : "secondary"} onClick={() => { setIndex(i); setZoom(1); setTurn(0); }}>Photo {i + 1}</Button>
            ))}
          </div>
        ) : null}
        {note ? <p className="text-xs text-muted">Note from the customer: &ldquo;{note}&rdquo;</p> : null}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// The suggested cart: the AI's first read, every line the executive's
// ---------------------------------------------------------------------------------------------

type Line = {
  key: string;
  /** From the AI's read: the reading and its line number, and what it suggested. */
  readingId: string | null;
  n: number | null;
  ai: { productId: string | null; quantity: number; sure: PhotoSure; name: string | null } | null;
  written: string;
  productId: string | null;
  qty: string;
  removed: boolean;
};

let lineSeq = 0;
const newKey = () => `l${++lineSeq}`;

/** Product names the readings found (for a product the listing does not have). */
const candidateNames = (readings: PhotoReadingRecord[]) => {
  const names = new Map<string, string>();
  for (const r of readings) for (const l of r.output.lines) for (const c of l.candidates) names.set(c.product_id, `${c.name}${c.unit ? ` ${c.unit}` : ""}`);
  return names;
};

/** The lines a reading suggests, as table lines (not saved: nothing is the executive's until they change or bill it). */
const linesFromReading = (r: PhotoReadingRecord, names: Map<string, string>): Line[] =>
  r.output.lines.map((l) => {
    const s = photoLineSuggestion(l);
    return {
      key: newKey(), readingId: r.id, n: l.n, written: l.status === "unread" && !l.text.trim() ? "(could not read)" : l.text,
      ai: { productId: s.product_id, quantity: s.quantity, sure: s.sure, name: s.product_id ? names.get(s.product_id) ?? null : null },
      productId: s.product_id, qty: String(s.quantity), removed: false,
    };
  });

/** The table as last saved, or the readings' suggestions. */
const startingLines = (d: PhotoRequestDetail): Line[] => {
  const names = candidateNames(d.readings);
  if (d.lines.length) {
    return d.lines.map((l) => ({
      key: newKey(), readingId: l.recommendation_id, n: l.ai_n, written: l.written ?? "",
      ai: l.ai_n !== null ? { productId: l.ai_product_id, quantity: l.ai_quantity ?? 1, sure: l.ai_sure ?? "unclear", name: l.ai_product_id ? names.get(l.ai_product_id) ?? null : null } : null,
      productId: l.product_id, qty: l.quantity ? String(l.quantity) : "1", removed: l.removed,
    }));
  }
  return [...d.readings].reverse().flatMap((r) => linesFromReading(r, names));
};

function SuggestedCart({ detail, storeId, lines, setLines, saving, saveError, reading }: {
  detail: PhotoRequestDetail;
  storeId: string;
  lines: Line[];
  setLines: (f: (ls: Line[]) => Line[]) => void;
  saving: "idle" | "saving" | "saved";
  saveError: string | null;
  reading: { on: boolean; busy: boolean; error: string | null; read: () => void };
}) {
  const listing = useListing(storeId);
  const rows = useMemo(() => new Map((listing.data ?? []).map((r) => [r.product_id, r])), [listing.data]);
  const names = useMemo(() => candidateNames(detail.readings), [detail.readings]);
  const [picking, setPicking] = useState<string | null>(null);
  const shown = lines.filter((l) => !l.removed);
  const removed = lines.filter((l) => l.removed);
  const fromAi = lines.some((l) => l.ai);
  const set = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const nameOf = (id: string | null) => (id ? rows.get(id)?.products?.name ?? names.get(id) ?? "A product" : null);

  return (
    <Card>
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-extrabold">Suggested cart</h2>
        {fromAi ? <AiBadge note="a first read to help you; you decide every line" /> : <span className="text-xs font-medium text-muted">build it from the photo and the call</span>}
        <div className="ml-auto flex gap-2">
          {reading.on && !detail.readings.length ? (
            <Button size="sm" variant="secondary" loading={reading.busy} onClick={reading.read}>
              <AiBadge /> Read the photo
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => { const key = newKey(); setLines((ls) => [...ls, { key, readingId: null, n: null, ai: null, written: "", productId: null, qty: "1", removed: false }]); setPicking(key); }}>+ Add a line</Button>
        </div>
      </div>
      {reading.error ? <p className="mb-2 text-xs text-danger-ink">{reading.error}</p> : null}
      {reading.busy ? <p className="mb-2 text-xs text-muted">Reading the photo on RationMart&apos;s computer…</p> : null}
      {!shown.length ? (
        <EmptyState compact title="No lines yet" hint={reading.on ? "Add each item on the customer's list with + Add a line, or read the photo." : "Add each item on the customer's list with + Add a line."} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] text-muted">
                <th className="px-2 py-1.5 font-bold">Written</th>
                <th className="px-2 py-1.5 font-bold">Product</th>
                <th className="w-20 px-2 py-1.5 font-bold">Qty</th>
                <th className="px-2 py-1.5 font-bold">How sure</th>
                <th className="w-[70px] px-2 py-1.5"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => {
                const row = l.productId ? rows.get(l.productId) : undefined;
                const changed = l.ai && (l.productId !== l.ai.productId || Number(l.qty) !== l.ai.quantity);
                return (
                  <tr key={l.key} className="border-b border-line-soft align-middle">
                    <td className="px-2 py-2">
                      {l.ai ? <span className="italic text-muted">{l.n}. {l.written}</span> : (
                        <input value={l.written} onChange={(e) => set(l.key, { written: e.target.value.slice(0, 200) })} placeholder="As written" aria-label="As written on the list"
                          className={`${cellInput} w-28`} />
                      )}
                    </td>
                    <td className="min-w-56 px-2 py-2">
                      {l.productId && picking !== l.key ? (
                        <div>
                          <span className="font-medium">{nameOf(l.productId)}</span>
                          {row ? <span className="text-xs text-muted"> · {row.products?.unit_label} · ₹{rupees(listedPrice(row))} · {stockText(row)}</span> : <span className="block text-xs text-danger-ink">Not listed here: pick another</span>}
                          <button type="button" className="ml-2 text-xs font-semibold text-primary-ink hover:underline" onClick={() => setPicking(l.key)}>Change</button>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <ListingSearch storeId={storeId} label="" onPick={(r: ListingRow) => { set(l.key, { productId: r.product_id }); setPicking(null); }} />
                          {l.productId ? <button type="button" className="text-xs text-muted hover:underline" onClick={() => setPicking(null)}>Keep {nameOf(l.productId)}</button> : null}
                        </div>
                      )}
                      {changed ? <span className="mt-0.5 block text-xs text-muted">AI suggested: {l.ai?.productId ? `${nameOf(l.ai.productId)} × ${l.ai.quantity}` : "nothing"}</span> : null}
                    </td>
                    <td className="px-2 py-2">
                      <input value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value.replace(/\D/g, "").slice(0, 2) })} inputMode="numeric"
                        aria-label={`Quantity of ${nameOf(l.productId) ?? l.written}`} className={`${cellInput} w-16`} />
                    </td>
                    <td className="px-2 py-2">
                      {l.ai ? <span className={`rounded-tag px-1.5 py-0.5 text-[10px] font-extrabold ${SURE_CLASS[l.ai.sure]}`}>{PHOTO_SURE_LABEL[l.ai.sure]}</span> : <span className="text-xs text-muted">Added by you</span>}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <button type="button" className="text-xs font-bold text-danger-ink hover:underline"
                        onClick={() => (l.ai ? set(l.key, { removed: true }) : setLines((ls) => ls.filter((x) => x.key !== l.key)))}>Remove</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {removed.length ? (
        <p className="mt-2 text-xs text-muted">
          Removed: {removed.map((l, i) => (
            <span key={l.key}>{i ? ", " : ""}{l.written} <button type="button" className="font-semibold text-primary-ink hover:underline" onClick={() => set(l.key, { removed: false })}>Undo</button></span>
          ))}
        </p>
      ) : null}
      <p className="mt-2.5 text-xs text-muted">
        Each line you change is saved under your name. The suggestion is kept beside it so the reading gets better.
        {saving === "saving" ? " Saving…" : saving === "saved" ? " Saved." : ""}
      </p>
      {saveError ? <p className="mt-1 text-xs text-danger-ink">{saveError}</p> : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// The call, and the bill
// ---------------------------------------------------------------------------------------------

const OUTCOME_TEXT: Record<PhotoCallOutcome, string> = {
  confirmed: "Confirmed the list with the customer",
  no_answer: "No answer: try again in {m} minutes",
  call_later: "Asked to call later",
  confirmed_by_message: "Confirmed by message",
};

const DEFAULT_MESSAGE = "Hello from RationMart. We tried to call you about your handwritten list. Please reply here to confirm it, or tell us what to change.";

/** A time for "call later", as the browser's local date-time picker reads it. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

function CallPanel({ detail, onChanged, columns = false }: { detail: PhotoRequestDetail; onChanged: () => void; columns?: boolean }) {
  const r = detail.request;
  const now = useNow();
  const [dialled, setDialled] = useState<string | null>(null);
  // Nothing is ticked until the executive says how the call went (a ticked "Confirmed" was saved by
  // mistake too easily).
  const [picked, setOutcome] = useState<PhotoCallOutcome | null>(null);
  const [later, setLater] = useState(() => localInput(new Date(Date.now() + 60 * 60_000)));
  const [agreed, setAgreed] = useState(r.agreed_note ?? "");
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [error, setError] = useState<string | null>(null);
  const messages = detail.events.filter((e) => e.kind === "message" || e.kind === "reply");
  // "Confirmed by message" only once the customer replied after the store's latest message (as
  // record_photo_call checks, 0127).
  const lastMessage = messages.map((e) => e.kind).lastIndexOf("message");
  const replied = lastMessage >= 0 && messages.slice(lastMessage + 1).some((e) => e.kind === "reply");
  const outcome = picked === "confirmed_by_message" && !replied ? null : picked;

  const call = useMutation({
    mutationFn: () => photoCalls.logCall(r.id),
    onSuccess: (digits) => {
      setDialled(digits);
      onChanged();
      // Logged first, then the phone (the desk phone, or the computer's dialler) takes over.
      window.location.href = `tel:+${digits}`;
    },
    onError: (e) => setError(describePhotoError(e)),
  });
  const send = useMutation({
    mutationFn: () => photoCalls.sendMessage(r.id, message.trim()),
    onSuccess: () => { setWriting(false); onChanged(); },
    onError: (e) => setError(describePhotoError(e)),
  });
  const record = useMutation({
    mutationFn: () => {
      if (!outcome) throw new Error("Choose how the call went");
      return photoCalls.recordCall(r.id, outcome, agreed.trim() || null, outcome === "call_later" ? new Date(later).toISOString() : null);
    },
    onSuccess: () => { setOutcome(null); onChanged(); },
    onError: (e) => setError(describePhotoError(e)),
  });

  const status = isPhotoCallConfirmed(r.call_status)
    ? `${r.call_status === "confirmed" ? "Confirmed on the call" : "Confirmed by message"}${r.called_at ? ` at ${fmtTime(r.called_at)}` : ""}${r.called_by_name ? ` by ${r.called_by_name}` : ""}.`
    : r.call_status === "no_answer" && r.next_call_at ? `No answer. Call again at ${fmtTime(r.next_call_at)}.`
    : r.call_status === "call_later" && r.next_call_at ? `The customer asked to be called at ${fmtDate(r.next_call_at)}.`
    : "Not called yet.";

  // console1 build: the mockups put the call under the photo and the cart; on Ops (columns) the call
  // and how it went sit side by side, in the Partner area one under the other.
  return (
    <div className={columns ? "grid gap-x-6 gap-y-3 md:grid-cols-2" : "space-y-3"}>
      <div className="min-w-0 space-y-3">
      <div>
        <h2 className="text-card-title font-extrabold">Call the customer</h2>
        <p className="mt-1.5 text-[13px]"><span className="font-bold">{detail.customer.name}</span>{detail.customer.address ? ` · ${detail.customer.address}` : ""}</p>
        <p className="text-xs text-muted">{status} Calls so far: {r.call_attempts}.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button loading={call.isPending} onClick={() => { setError(null); call.mutate(); }}>Call now</Button>
        <Button variant="secondary" onClick={() => setWriting((w) => !w)}>Send a message</Button>
      </div>
      {dialled ? <p className="text-xs text-muted">Calling {phoneText(dialled)} (logged). On a computer without a phone, dial it on the store phone.</p> : null}
      {writing ? (
        <div className="space-y-2">
          <textarea value={message} onChange={(e) => setMessage(e.target.value.slice(0, 500))} rows={3} className={textarea} aria-label="Message to the customer" />
          <p className="text-xs text-muted">It shows on the customer&apos;s list in the app, with a notification. They can reply there.</p>
          <Button size="sm" loading={send.isPending} disabled={!message.trim()} onClick={() => { setError(null); send.mutate(); }}>Send</Button>
        </div>
      ) : null}
      {messages.length ? (
        <ul className="space-y-1 rounded-btn bg-sunken p-2 text-xs">
          {messages.map((m, i) => (
            <li key={i}><span className="font-semibold">{m.kind === "reply" ? "Customer" : m.by_name ?? "Store"}</span> <span className="text-muted">{fmtTime(m.at)}</span>: {m.body}</li>
          ))}
        </ul>
      ) : null}
      </div>
      <div className={`min-w-0 space-y-3 ${columns ? "md:border-l md:border-line-soft md:pl-6" : ""}`}>
      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-xs font-extrabold">How did the call go?</legend>
        {(["confirmed", "no_answer", "call_later", ...(replied ? ["confirmed_by_message" as const] : [])] as PhotoCallOutcome[]).map((o) => (
          <label key={o} className="flex items-center gap-2 text-[13px]">
            <input type="radio" name={`call-${r.id}`} checked={outcome === o} onChange={() => setOutcome(o)} className="accent-primary" />
            {OUTCOME_TEXT[o].replace("{m}", String(detail.retry_minutes))}
          </label>
        ))}
        {outcome === "call_later" ? (
          <Field label="Call at" type="datetime-local" value={later} min={localInput(new Date(now))} max={localInput(new Date(now + 24 * 3600_000))} onChange={(e) => setLater(e.target.value)} />
        ) : null}
      </fieldset>
      <label className="block space-y-1 text-xs">
        <span className="font-bold">What you agreed</span>
        <textarea value={agreed} onChange={(e) => setAgreed(e.target.value.slice(0, 1000))} rows={3} className={textarea} placeholder="e.g. Toor dal 1 kg, the usual brand. No agarbatti, she meant ajwain." />
      </label>
      <Button variant="secondary" loading={record.isPending} disabled={!outcome} onClick={() => { setError(null); record.mutate(); }}>Save how the call went</Button>
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      </div>
    </div>
  );
}

/** Retailers only: the total of the shop's own bill, with a photo of it. */
function BillByTotal({ request, storeId, confirmed, onBilled }: { request: PhotoQueueItem | PhotoRequestDetail["request"]; storeId: string; confirmed: boolean; onBilled: () => void }) {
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
    onError: (e) => setError(describePhotoError(e)),
  });
  return (
    <div className="space-y-3">
      <Field label="Bill total (₹)" value={total} onChange={(e) => setTotal(e.target.value)} inputMode="decimal" placeholder="0.00" />
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Photo of your bill</span>
        <input type="file" accept={PHOTO_TYPES.join(",")} onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-primary-ink file:bg-card file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-primary-ink" />
      </label>
      <label className="block space-y-1 text-xs"><span className="font-bold">Note to the customer (optional)</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={textarea} /></label>
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      {!confirmed ? <p className="text-xs text-gold-ink">Confirm the list with the customer first: a call, or their answer to your message.</p> : null}
      <Button loading={send.isPending} disabled={!confirmed} onClick={() => { setError(null); send.mutate(); }}>Send bill to customer</Button>
      <p className="text-[11px] text-muted">The customer sees the total and your bill photo, and has 2 hours to accept it.</p>
    </div>
  );
}

/** The lines as the database takes them (removed AI lines too, so their suggestion is decided). */
const toInput = (lines: Line[]) =>
  lines.map((l) => ({ reading_id: l.readingId, n: l.n, written: l.written.trim() || null, product_id: l.removed ? null : l.productId, quantity: l.removed || !l.productId ? null : Number(l.qty) || null, removed: l.removed }));

function RequestPanel({ requestId, storeId, byTotal, onBilled, onChanged }: { requestId: string; storeId: string; byTotal: boolean; onBilled: () => void; onChanged: () => void }) {
  const qc = useQueryClient();
  const now = useNow();
  const readingOn = useAiFeature("photo_reading");
  const detail = useQuery({ queryKey: qk.photoRequest(requestId), queryFn: () => photoCalls.detail(requestId), refetchInterval: 30_000 });
  const listing = useListing(storeId);
  const rows = useMemo(() => new Map((listing.data ?? []).map((r) => [r.product_id, r])), [listing.data]);
  // The table: as the executive changed it, else as last saved or as the AI read it (nothing is the
  // executive's until they change it or send the bill).
  const [edited, setEdited] = useState<Line[] | null>(null);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [mode, setMode] = useState<"items" | "total">("items");
  const [note, setNote] = useState("");
  const [billError, setBillError] = useState<string | null>(null);
  const autoRead = useRef(false);

  const baseKey = detail.data ? JSON.stringify([detail.data.lines.map((l) => `${l.id}:${l.decided_at}`), detail.data.readings.map((r) => r.id)]) : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt only when the saved lines or the readings change, so line keys stay put
  const base = useMemo(() => (detail.data ? startingLines(detail.data) : null), [baseKey]);
  const lines = edited ?? base;
  const setLines = (f: (ls: Line[]) => Line[]) => {
    setEdited((prev) => f(prev ?? base ?? []));
    setSaving("idle");
  };
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.photoRequest(requestId) });
    onChanged();
  };

  // Each change is saved under the executive's name, a moment after they stop typing.
  const save = useMutation({
    mutationFn: (ls: Line[]) => photoCalls.saveLines(requestId, toInput(ls)),
    onMutate: () => { setSaving("saving"); setSaveError(null); },
    onSuccess: () => setSaving("saved"),
    onError: (e) => { setSaving("idle"); setSaveError(describePhotoError(e)); },
  });
  // The change waiting for its save, and its timer: leaving the list (another one picked, or the
  // page) saves it at once instead of dropping it; sending the bill cancels it (the bill saves the lines).
  const unsaved = useRef<Line[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelAutosave = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    unsaved.current = null;
  };
  useEffect(() => {
    if (!edited) return;
    const ready = edited.every((l) => l.removed || !l.productId || (Number(l.qty) >= 1 && Number(l.qty) <= 99));
    if (!ready) return;
    unsaved.current = edited;
    timer.current = setTimeout(() => {
      timer.current = null;
      unsaved.current = null;
      save.mutate(edited);
    }, 1200);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save on the lines changing, not on the mutation object
  }, [edited]);
  useEffect(() => () => {
    const ls = unsaved.current;
    if (ls) void photoCalls.saveLines(requestId, toInput(ls)).catch(() => undefined);
  }, [requestId]);

  // The AI's read of the photo (photo_reading on): once, when nothing has read it yet.
  const read = useMutation({
    mutationFn: async () => {
      const path = detail.data?.request.image_paths[0];
      if (!path) throw new Error("No photo to read");
      const src = await partner.photoUrl(path);
      await ai.photoReading(storeId, await photoAsImage(src), requestId, path);
    },
    onMutate: () => setReadError(null),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.photoRequest(requestId) }),
    onError: (e) => setReadError(`${describePhotoError(e)} Build the cart by hand.`),
  });
  useEffect(() => {
    if (readingOn && detail.data && !detail.data.readings.length && !detail.data.lines.length && !autoRead.current) {
      autoRead.current = true;
      read.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request
  }, [readingOn, detail.data]);

  const d = detail.data;
  const kept = (lines ?? []).filter((l) => !l.removed);
  const total = kept.reduce((sum, l) => sum + (l.productId && rows.get(l.productId) ? listedPrice(rows.get(l.productId)!) * (Number(l.qty) || 0) : 0), 0);
  const confirmed = !!d && isPhotoCallConfirmed(d.request.call_status);

  const bill = useMutation({
    mutationFn: async () => {
      cancelAutosave();
      if (!lines || !kept.length) throw new Error("Add at least one item to the bill");
      const items: { product_id: string; quantity: number }[] = [];
      for (const l of kept) {
        const row = l.productId ? rows.get(l.productId) : undefined;
        const label = l.written || "a line";
        if (!l.productId) throw new Error(`Pick a product for “${label}”, or remove it`);
        if (!row) throw new Error(`${label}: the product is not listed here. Pick another, or remove it`);
        const q = Number(l.qty);
        if (!Number.isInteger(q) || q < 1) throw new Error(`Enter a quantity of 1 or more for ${row.products?.name}`);
        if (q > availableQty(row)) throw new Error(`Only ${availableQty(row)} of ${row.products?.name} in stock`);
        const same = items.find((i) => i.product_id === l.productId);
        if (same) same.quantity += q;
        else items.push({ product_id: l.productId, quantity: q });
      }
      // The lines as kept are the executive's (saved under their name), then the bill.
      await photoCalls.saveLines(requestId, toInput(lines));
      return partner.billPhoto(requestId, items, note.trim());
    },
    onSuccess: onBilled,
    onError: (e) => setBillError(describePhotoError(e)),
  });

  if (detail.isLoading || !lines) return <Spinner />;
  if (detail.error || !d) return <p className="text-sm text-danger-ink">{describePhotoError(detail.error)}</p>;
  const r = d.request;
  return (
    <div className="space-y-3">
      {/* The mockup's header: who sent which list to which store, the two tags on the right. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[22px] font-black leading-tight">Handwritten list from {d.customer.name}{r.store_name ? ` · ${r.store_name}` : ""}</h2>
          <p className="text-xs font-semibold text-muted">
            {CHANNEL_LABEL[r.channel] ?? r.channel} · {PAYMENT_LABEL[r.payment_method]}{r.slot_start ? ` · slot asked for ${fmtDate(r.slot_start)}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Tag tone="cream">Call to confirm: always</Tag>
          <Tag tone="mint">Received {ago(r.sent_at ?? r.created_at, now)}</Tag>
        </div>
      </div>
      {/* The mockups: the photo and the cart side by side (the cart takes the room), then the call and the bill under them. */}
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[1_1_260px]"><PhotoViewer paths={r.image_paths} readings={d.readings} note={r.note} /></div>
        <div className="min-w-0 flex-[999_1_520px]">
          <SuggestedCart detail={d} storeId={storeId} lines={lines} setLines={setLines} saving={saving} saveError={saveError}
            reading={{ on: readingOn, busy: read.isPending, error: readError, read: () => read.mutate() }} />
        </div>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card className="min-w-0">
          <CallPanel key={r.id} detail={d} onChanged={refresh} columns={!byTotal} />
        </Card>
        <Card className="min-w-0" title={byTotal ? "Send the bill" : "The bill"}>
          <div className="space-y-3">
            {byTotal ? (
              <Tabs label="How to bill" value={mode} onChange={setMode} tabs={[{ value: "items", label: "Bill from the lines" }, { value: "total", label: "Bill by total" }]} />
            ) : null}
            {byTotal && mode === "total" ? <BillByTotal request={r} storeId={storeId} confirmed={confirmed} onBilled={onBilled} /> : (
              <>
                <label className="block space-y-1 text-xs"><span className="font-bold">Note to the customer (optional)</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={textarea} placeholder="e.g. Brown bread was not available, so it is left out" /></label>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="mr-auto">
                    <p className="text-xs text-muted">Bill</p>
                    <p className="text-lg font-black">₹{rupees(total)}</p>
                  </div>
                  <Button loading={bill.isPending} disabled={!confirmed} onClick={() => { setBillError(null); bill.mutate(); }}>Send bill to customer</Button>
                </div>
                {!confirmed ? <p className="text-xs text-gold-ink">Confirm the list with the customer first: a call, or their answer to your message.</p> : null}
                {billError ? <p className="text-sm text-danger-ink">{billError}</p> : null}
                <p className="text-[11px] text-muted">Delivery fees are added to the bill. The customer accepts the bill in the app (within 2 hours), then it is packed.</p>
              </>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The queue: what needs a call now, what waits for a call back, what was confirmed
// ---------------------------------------------------------------------------------------------

const GROUPS: { key: PhotoQueueGroup; title: string; empty: string }[] = [
  { key: "call_now", title: "Call now", empty: "Nobody to call right now." },
  { key: "call_back", title: "Waiting for a call back", empty: "No call backs waiting." },
  { key: "confirmed", title: "Confirmed: send the bill", empty: "Nothing confirmed yet." },
];

function QueueItem({ r, group, selected, now, onPick }: { r: PhotoQueueItem; group: PhotoQueueGroup; selected: boolean; now: number; onPick: () => void }) {
  const when = r.sent_at ?? r.created_at;
  const extra = group === "call_back" && r.next_call_at ? `call again at ${fmtTime(r.next_call_at)}`
    : group === "confirmed" ? (r.call_status === "confirmed_by_message" ? "confirmed by message" : "confirmed on the call")
    : r.call_attempts ? `${r.call_attempts} call${r.call_attempts === 1 ? "" : "s"}, no answer yet` : "not called yet";
  return (
    <li>
      <button type="button" onClick={onPick} aria-current={selected ? "true" : undefined} className={`block w-full rounded-btn px-2 py-2 text-left text-[13px] ${selected ? "bg-mint shadow-[inset_3px_0_0_var(--primary)]" : "hover:bg-sunken"}`}>
        <span className="font-semibold">{fmtTime(when)}</span> <span className="text-xs text-muted">({ago(when, now)})</span>
        <span className="block text-xs text-muted">{CHANNEL_LABEL[r.channel] ?? r.channel} · {r.image_paths.length} photo{r.image_paths.length === 1 ? "" : "s"} · {extra}{r.note ? ` · ${r.note}` : ""}</span>
      </button>
    </li>
  );
}

/**
 * Handwritten lists sent to one location, grouped by the call. An executive reads the list, calls the
 * customer, keeps or changes each line, then sends the bill; it reaches the customer as an order to
 * accept. Retailers may bill by total.
 */
export function PhotoQueue({ storeId, byTotal }: { storeId: string; byTotal: boolean }) {
  const qc = useQueryClient();
  const now = useNow();
  const queue = useQuery({ queryKey: qk.photoQueue(storeId), queryFn: () => partner.photoQueue(storeId), enabled: !!storeId, refetchInterval: 30_000 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const requests = useMemo(() => queue.data ?? [], [queue.data]);
  const grouped = useMemo(() => {
    const g: Record<PhotoQueueGroup, PhotoQueueItem[]> = { call_now: [], call_back: [], confirmed: [] };
    for (const r of requests) g[photoQueueGroup(r, now)].push(r);
    return g;
  }, [requests, now]);
  // With none picked, the first to work on is opened and then kept: the groups move as time passes
  // and the queue refreshes, and the open list (with its unsaved lines) must not change under the executive.
  const pinned = requests.find((r) => r.id === selectedId) ?? null;
  const first = grouped.confirmed[0] ?? grouped.call_now[0] ?? grouped.call_back[0] ?? null;
  const selected = pinned ?? first;
  // Pinned while rendering (React's "adjust state when data changes"), not in an effect.
  if (!pinned && first && selectedId !== first.id) setSelectedId(first.id);
  const changed = () => void qc.invalidateQueries({ queryKey: qk.photoQueue(storeId) });
  const billed = () => {
    setDone("Bill sent. It now waits for the customer to accept it.");
    setSelectedId(null);
    changed();
    void qc.invalidateQueries({ queryKey: qk.locationOrders(storeId) });
  };

  if (queue.isLoading) return <Spinner />;
  if (queue.error) return <p className="text-sm text-danger-ink">{describePhotoError(queue.error)}</p>;
  return (
    <div className="space-y-4">
      {done ? <p className="rounded-btn bg-mint px-3 py-2 text-sm font-semibold text-mint-ink">{done}</p> : null}
      {!requests.length ? <EmptyState title="No handwritten lists waiting" hint="When a customer sends a photo of their list, it appears here by itself." /> : (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            {GROUPS.map((g) => (
              <Card key={g.key} title={`${g.title} (${grouped[g.key].length})`}>
                {grouped[g.key].length ? (
                  <ul className="-my-2 max-h-60 divide-y divide-line-soft overflow-y-auto">
                    {grouped[g.key].map((r) => <QueueItem key={r.id} r={r} group={g.key} now={now} selected={selected?.id === r.id} onPick={() => { setSelectedId(r.id); setDone(null); }} />)}
                  </ul>
                ) : <EmptyState compact title={g.empty} />}
              </Card>
            ))}
          </div>
          {selected ? <RequestPanel key={selected.id} requestId={selected.id} storeId={storeId} byTotal={byTotal} onBilled={billed} onChanged={changed} /> : null}
        </>
      )}
    </div>
  );
}
