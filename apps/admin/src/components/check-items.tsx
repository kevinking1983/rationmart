"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useDialog } from "@/components/dialog";
import { ExpiryField } from "@/components/freshness";
import { Badge, Button, Card } from "@/components/ui";
import { describeError, describeWorkError, ops } from "@/lib/api";
import { daysLeftText } from "@/lib/freshness";
import { COLD_LABEL, beep, checks, shops, shortPick, type CheckAnswer, type CheckLine, type CodeSource, type OrderCheck } from "@/lib/store-ops";

// Check items (0088, point 82): after picking, every line is scanned or counted before the order can
// leave. A USB or Bluetooth scanner types the code into the box and presses Enter; the phone's camera
// is the backup where the browser can read barcodes; a damaged barcode can be typed (logged for the
// admins). Loose and unbranded items answer to their item code or are picked from the list.

export const checkKey = (orderId: string) => ["order-check", orderId] as const;

/** The order's check (only while it is with the store and someone here may check). */
export const useOrderCheck = (orderId: string, enabled: boolean) =>
  useQuery({ queryKey: checkKey(orderId), queryFn: () => checks.get(orderId), enabled, retry: false });

/** Statuses an unchecked order cannot move to. */
export const LOCKED_BY_CHECK = ["picked_up", "out_for_delivery", "delivered"];

// A scanner types a whole code within a few milliseconds per key; a person takes far longer.
const SCANNER_MS_PER_KEY = 35;

type BarcodeDetectorLike = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;
const detectorCtor = (): BarcodeDetectorCtor | null =>
  typeof window !== "undefined" && "BarcodeDetector" in window ? (window as unknown as { BarcodeDetector: BarcodeDetectorCtor }).BarcodeDetector : null;

/** The phone's camera as a backup scanner (the browser's own barcode reader; Chrome on Android). */
function CameraScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The latest handler, read at each read: the card passes a new one on every render (each scan
  // re-renders it), and restarting the camera for it reset the 1.5 s guard below, so one item held
  // in front of the camera was counted twice (hunt-rider).
  const handler = useRef(onCode);
  useEffect(() => {
    handler.current = onCode;
  }, [onCode]);
  useEffect(() => {
    const Ctor = detectorCtor();
    if (!Ctor) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let last = "";
    let lastAt = 0;
    let alive = true;
    const detector = new Ctor({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((s) => {
        stream = s;
        // Closed before the camera answered: let it go at once (else it stays on).
        if (!alive) return s.getTracks().forEach((t) => t.stop());
        if (!video.current) return;
        video.current.srcObject = s;
        void video.current.play();
        timer = setInterval(() => {
          if (!video.current || video.current.readyState < 2) return;
          detector.detect(video.current).then((found) => {
            const code = found[0]?.rawValue?.trim();
            // The same code is read many times a second: one count per 1.5 s.
            if (code && (code !== last || Date.now() - lastAt > 1500)) {
              last = code;
              lastAt = Date.now();
              handler.current(code);
            }
          }).catch(() => undefined);
        }, 300);
      })
      .catch(() => setError("The camera could not be opened. Allow the camera for this site, or use the scanner."));
    return () => {
      alive = false;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <div className="space-y-2 rounded-lg border border-line p-2">
      {error ? <p className="text-xs text-danger-ink">{error}</p> : <video ref={video} className="max-h-60 w-full rounded-card bg-ink object-cover" muted playsInline />}
      <Button size="sm" variant="ghost" onClick={onClose}>Close camera</Button>
    </div>
  );
}

function lineText(l: CheckLine) {
  return `${l.name} · ${l.unit_label}`;
}

/**
 * The Check items step. shop: a B2B shop's own people (a missing item is marked unavailable, with a
 * partial refund); otherwise a RATION location (a missing item goes to the short pick).
 */
export function CheckItemsCard({ check, shop = false, onChanged }: { check: OrderCheck; shop?: boolean; onChanged?: () => void }) {
  const qc = useQueryClient();
  const orderId = check.order_id;
  const [code, setCode] = useState("");
  const [countMode, setCountMode] = useState(false);
  const [count, setCount] = useState("");
  const [camera, setCamera] = useState(false);
  const [picked, setPicked] = useState("");
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const keys = useRef<number[]>([]);
  const input = useRef<HTMLInputElement | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: checkKey(orderId) });
    onChanged?.();
  };
  // freshness build (0130): short-life lines ask for the expiry printed on the pack; the batches
  // come from the packing list (the order the stock rules take them in).
  const needsExpiry = !shop && check.lines.some((l) => l.expiry_needed);
  const pickList = useQuery({ queryKey: ["packer-pick-list", orderId], queryFn: () => ops.packer.pickList(orderId), enabled: needsExpiry && check.can_check });
  const batchesOf = (orderItemId: string) => pickList.data?.lines.find((p) => p.order_item_id === orderItemId)?.batches;
  const show = (a: CheckAnswer) => {
    const ok = a.result === "matched";
    const line = check.lines.find((l) => l.order_item_id === a.order_item_id);
    const askExpiry = ok && line?.expiry_needed && line.expiry_units < line.quantity;
    beep(ok ? "ok" : "wrong");
    setAnswer({
      ok,
      text: a.result === "matched" ? `${a.name}: ${a.checked} of ${a.quantity}${askExpiry ? ". Now type its expiry." : a.complete ? ". Every line matches." : ""}`
        : a.result === "wrong_item" ? `Wrong item${a.name ? `: ${a.name}` : ""}. It is not in this order; put it back.`
          : a.result === "too_many" ? `${a.name}: only ${a.quantity} ordered. Take the extra one out.`
            : `${a.name ?? "This item"} has a barcode: scan it (or type the barcode if it is damaged).`,
    });
    refresh();
  };
  const fail = (e: unknown) => { beep("wrong"); setError(describeError(e)); };
  const countValue = () => {
    if (!countMode) return null;
    const n = Number(count);
    if (!Number.isInteger(n) || n < 0) throw new Error("Type how many units you counted.");
    return n;
  };
  const send = useMutation({
    mutationFn: ({ value, how }: { value: string; how: CodeSource }) => checks.code(orderId, value, how, countValue()),
    onSuccess: (a) => { setError(null); show(a); setCode(""); setCount(""); input.current?.focus(); },
    onError: fail,
  });
  const pick = useMutation({
    mutationFn: (itemId: string) => checks.pick(itemId, countValue()),
    onSuccess: (a) => { setError(null); show(a); setPicked(""); setCount(""); },
    onError: fail,
  });
  const bag = useMutation({ mutationFn: ({ id, on }: { id: string; on: boolean }) => checks.coldBag(id, on), onSuccess: refresh, onError: fail });
  const reset = useMutation({ mutationFn: (itemId?: string) => checks.reset(orderId, itemId), onSuccess: () => { setAnswer(null); refresh(); }, onError: fail });
  const ask = useDialog();
  const missing = useMutation({
    mutationFn: (l: CheckLine) => (shop ? shops.itemUnavailable(l.order_item_id, l.checked) : shortPick(l.order_item_id, l.checked)),
    onSuccess: () => { setError(null); refresh(); },
    onError: (e) => setError(describeWorkError(e)),
  });

  const submit = () => {
    const value = code.trim();
    if (!value) return;
    const times = keys.current;
    const perKey = times.length > 1 ? (times[times.length - 1] - times[0]) / (times.length - 1) : Infinity;
    keys.current = [];
    send.mutate({ value, how: value.length >= 4 && perKey <= SCANNER_MS_PER_KEY ? "scan" : "typed" });
  };
  const noBarcode = check.lines.filter((l) => !l.barcode && !l.matched);
  const left = check.lines.filter((l) => !l.matched).length;
  const canCamera = !!detectorCtor();

  return (
    <Card title="Check items" actions={check.complete ? <Badge value="delivered" label="All match" /> : <Badge value="packing" label={`${left} to check`} />}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">
          Scan every item with the scanner (click in the box first), or type the barcode if it is damaged; typed codes are shown to the admins.
          Loose and unbranded items: their item code, or pick them from the list.{needsExpiry ? " Short-life items: type the expiry printed on the pack." : ""} {check.required ? "The order cannot be picked up until every line matches." : "This shop does not require the check, but it helps."}
        </p>
        {check.can_check ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={countMode ? "ghost" : "primary"} onClick={() => setCountMode(false)}>One scan per unit</Button>
              <Button size="sm" variant={countMode ? "primary" : "ghost"} onClick={() => setCountMode(true)}>Scan once, type the count</Button>
              {canCamera ? <Button size="sm" variant="secondary" onClick={() => setCamera(!camera)}>{camera ? "Hide camera" : "Use the camera"}</Button> : null}
            </div>
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
              <label className="min-w-0 flex-1 space-y-1">
                <span className="text-xs font-medium">Barcode or item code</span>
                <input ref={input} autoFocus value={code} aria-label="Barcode or item code"
                       onKeyDown={(e) => { if (e.key.length === 1) keys.current.push(performance.now()); }}
                       onChange={(e) => { setCode(e.target.value); if (!e.target.value) keys.current = []; }}
                       className="h-10 w-full rounded-lg border border-line bg-card px-2 font-mono" placeholder="Scan or type, then Enter" />
              </label>
              {countMode ? (
                <label className="w-24 space-y-1">
                  <span className="text-xs font-medium">Count</span>
                  <input value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" aria-label="Units counted"
                         className="h-10 w-full rounded-lg border border-line bg-card px-2" />
                </label>
              ) : null}
              <Button type="submit" loading={send.isPending}>Check</Button>
            </form>
            {camera ? <CameraScanner onCode={(c) => send.mutate({ value: c, how: "camera" })} onClose={() => setCamera(false)} /> : null}
            {!canCamera ? <p className="text-xs text-muted">This browser cannot read barcodes with the camera; use the scanner or type the code.</p> : null}
            {noBarcode.length ? (
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-0 flex-1 space-y-1">
                  <span className="text-xs font-medium">Items without a barcode</span>
                  <select value={picked} onChange={(e) => setPicked(e.target.value)} className="h-10 w-full rounded-lg border border-line bg-card px-2">
                    <option value="">Choose the item…</option>
                    {noBarcode.map((l) => <option key={l.order_item_id} value={l.order_item_id}>{lineText(l)} ({l.item_code})</option>)}
                  </select>
                </label>
                <Button variant="secondary" disabled={!picked} loading={pick.isPending} onClick={() => pick.mutate(picked)}>{countMode ? "Set the count" : "One unit"}</Button>
              </div>
            ) : null}
          </>
        ) : null}
        {answer ? <p className={`rounded-btn px-3 py-2 font-semibold ${answer.ok ? "bg-mint text-mint-ink" : "bg-danger-tint text-danger-ink"}`} role="status">{answer.text}</p> : null}
        {error ? <p className="text-danger-ink">{error}</p> : null}
        <ul className="divide-y divide-line-soft">
          {check.lines.map((l) => (
            <li key={l.order_item_id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className={l.matched ? "text-mint-ink" : ""}>{l.matched ? "✓ " : ""}{lineText(l)}</span>
                <span className="ml-2 font-mono text-xs text-muted">{l.barcode ?? l.item_code}</span>
                {l.cold ? <span className="ml-2 rounded-tag bg-mint px-1.5 text-xs font-semibold text-primary-ink">{COLD_LABEL[l.cold]}</span> : null}
                {l.expiry_needed && !shop ? <span className="ml-2 rounded-tag bg-cream px-1.5 text-xs font-semibold text-gold-ink">Short-life: expiry {l.expiry_units >= l.quantity ? "typed" : "needed"}</span> : null}
              </span>
              <span className={l.checked === l.quantity ? "font-semibold" : "font-semibold text-danger-ink"}>{l.checked} / {l.quantity}</span>
              {l.cold ? (
                <label className="flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={!!l.cold_bag} disabled={!check.can_check || bag.isPending} onChange={(e) => bag.mutate({ id: l.order_item_id, on: e.target.checked })} />
                  Packed in the insulated bag?
                </label>
              ) : null}
              {check.can_check && l.checked < l.quantity && ["placed", "accepted", "packing"].includes(check.status) ? (
                <Button size="sm" variant="ghost" loading={missing.isPending && missing.variables?.order_item_id === l.order_item_id}
                        onClick={async () => {
                          const ok = await ask.confirm(l.checked === 0
                            ? { title: `${l.name} is missing: take it off the order?`, body: "A prepaid order gets the money back.", confirmLabel: "Take it off", danger: true }
                            : { title: `Only ${l.checked} of ${l.quantity} ${l.name}: reduce the line to ${l.checked}?`, body: "A prepaid order gets the difference back.", confirmLabel: `Reduce to ${l.checked}`, danger: true });
                          if (ok) missing.mutate(l);
                        }}>
                  {shop ? "Not available" : "Missing: short pick"}
                </Button>
              ) : null}
              {check.can_check && l.checked > 0 ? <Button size="sm" variant="ghost" onClick={() => reset.mutate(l.order_item_id)}>Recount</Button> : null}
              {l.expiry_needed && !shop ? (
                <ExpiryField line={l} batches={batchesOf(l.order_item_id)} canCheck={check.can_check}
                             onSaved={(a) => {
                               if (a.expiry_date) {
                                 beep("ok");
                                 setAnswer({ ok: true, text: `${a.name}: expiry saved, ${daysLeftText(a.days_left).toLowerCase()}${a.outcome === "mismatch" ? " (not the batch's date: kept for the report)" : ""}${a.complete ? ". Every line matches." : ""}` });
                               }
                               refresh();
                             }} />
              ) : null}
            </li>
          ))}
        </ul>
        {check.can_check && !["placed", "accepted", "packing"].includes(check.status) && left ? (
          <p className="text-xs text-muted">A missing item now: the short pick works until the order is marked ready. Ask an admin to change the order.</p>
        ) : null}
      </div>
    </Card>
  );
}
