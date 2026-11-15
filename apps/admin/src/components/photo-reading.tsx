"use client";

import { confidenceLabel, type AiImage, type ListingRow, type PhotoReading, type PhotoReadingLine } from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { AiSuggestion } from "@/components/ai";
import { ai, describeError, partner } from "@/lib/api";

import { availableQty, useListing } from "./listing";
import { Button } from "./ui";

const BOX: Record<PhotoReadingLine["status"], string> = {
  matched: "border-success bg-success/10",
  no_match: "border-gold-text bg-gold-text/10",
  unread: "border-danger border-dashed bg-danger/10",
};

/** The photo with each line the reader found boxed and numbered (the boxes are fractions of the photo). */
export function MarkedPhoto({ src, lines }: { src: string; lines: Pick<PhotoReadingLine, "n" | "box" | "status">[] }) {
  return (
    <div className="relative w-full overflow-hidden rounded-lg border border-border bg-surface-muted">
      {/* eslint-disable-next-line @next/next/no-img-element -- a private photo through a short-lived signed link */}
      <img src={src} alt="Customer's list, read line by line" className="block h-auto w-full" />
      {lines.map((l) => (
        <span key={l.n} className={`absolute rounded border-2 ${BOX[l.status]}`}
          style={{ left: `${l.box[0] * 100}%`, top: `${l.box[1] * 100}%`, width: `${l.box[2] * 100}%`, height: `${l.box[3] * 100}%` }}>
          <span className="absolute -left-2 -top-2 grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[10px] font-bold text-white">{l.n}</span>
        </span>
      ))}
    </div>
  );
}

/** A private photo (signed link) as the AI service's image input; read here, never stored again. */
const photoAsImage = async (url: string): Promise<AiImage> => {
  const blob = await (await fetch(url)).blob();
  const type = (["image/jpeg", "image/png", "image/webp"].includes(blob.type) ? blob.type : "image/jpeg") as AiImage["media_type"];
  if (blob.size > 4_500_000) throw new Error("This photo is too large to read here. Build the bill by hand.");
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(new Error("Could not read the photo"));
    reader.readAsDataURL(blob);
  });
  return { media_type: type, data };
};

/**
 * The executive's photo order read on RATION's computer (photo_reading): the customer's photo with
 * each line marked, the product RATION matched and how sure it is. A suggestion only: the executive
 * still checks the photo and builds the bill; "Add to bill" puts a line in the bill as if picked from
 * the listing (the executive can change or remove it). Lines it could not read are read by eye.
 */
export function PhotoOrderReading({ requestId, path, storeId, onAdd, onReading }: {
  requestId: string;
  path: string;
  storeId: string;
  onAdd: (row: ListingRow, qty: number, n: number) => void;
  onReading: (use: { id: string | null; suggested: number } | null) => void;
}) {
  const listing = useListing(storeId);
  const rows = useMemo(() => new Map((listing.data ?? []).map((r) => [r.product_id, r])), [listing.data]);
  const [result, setResult] = useState<{ id: string | null; src: string; reading: PhotoReading } | null>(null);
  const [added, setAdded] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const read = useMutation({
    mutationFn: async () => {
      const src = await partner.photoUrl(path);
      if (!src) throw new Error("Could not load this photo");
      const r = await ai.photoReading(storeId, await photoAsImage(src), requestId);
      return { id: r.recommendation_id, src, reading: r.output };
    },
    onSuccess: (r) => {
      setResult(r);
      onReading({ id: r.id, suggested: r.reading.lines.filter((l) => l.status === "matched").length });
    },
    onError: (e) => setError(describeError(e)),
  });
  const dismiss = () => {
    if (result?.id) void ai.decide(result.id, "rejected", "Built the bill without the reading").catch(() => {});
    setResult(null);
    onReading(null);
  };

  if (!result) {
    return (
      <div className="space-y-1">
        <Button size="sm" variant="secondary" loading={read.isPending} onClick={() => { setError(null); read.mutate(); }}>
          <span className="mr-1 rounded bg-accent px-1 text-[10px] font-bold text-ink">AI</span> Read the photo
        </Button>
        {error ? <p className="text-xs text-danger">{error}</p> : null}
      </div>
    );
  }
  const { reading } = result;
  return (
    <AiSuggestion title="Photo read on RATION's computer" actions={<Button size="sm" variant="ghost" onClick={dismiss}>Reject the reading</Button>}>
      <div className="grid gap-3 lg:grid-cols-2">
        <MarkedPhoto src={result.src} lines={reading.lines} />
        <ol className="divide-y divide-divider">
          {!reading.lines.length ? <li className="py-2 text-muted">No writing found. Read the photo yourself.</li> : null}
          {reading.lines.map((l) => {
            const top = l.candidates.find((c) => c.available) ?? l.candidates[0];
            const row = top ? rows.get(top.product_id) : undefined;
            const qty = l.unit === null && l.quantity !== null ? Math.max(1, Math.min(20, Math.round(l.quantity))) : l.packs;
            return (
              <li key={l.n} className="flex flex-wrap items-center gap-2 py-2">
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[10px] font-bold text-white">{l.n}</span>
                {l.status === "unread" ? <span className="text-danger">Couldn&apos;t read: check the photo</span> : (
                  <>
                    <span className="min-w-0 flex-1">“{l.text}” → {top ? <b>{top.name}{top.brand ? ` · ${top.brand}` : ""} · {top.unit}</b> : <span className="text-muted">no match here</span>}</span>
                    {top ? <span className="text-xs text-muted">{confidenceLabel(l.confidence)} · {Math.round(l.confidence * 100)}%{l.matched_by === "ai" ? " · AI" : ""}</span> : null}
                    {row ? (
                      <Button size="sm" variant="secondary" disabled={added.has(l.n) || availableQty(row) <= 0}
                        onClick={() => { onAdd(row, qty, l.n); setAdded(new Set([...added, l.n])); }}>
                        {added.has(l.n) ? "Added" : availableQty(row) <= 0 ? "Out of stock" : `Add ${qty} to bill`}
                      </Button>
                    ) : null}
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </div>
      <p className="text-xs text-gold-text">The reading can be wrong: check every line against the photo before you send the bill.</p>
    </AiSuggestion>
  );
}
