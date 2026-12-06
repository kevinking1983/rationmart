"use client";

import { confidenceLabel, describeAiError, type ListCandidate, type PhotoReading, type PhotoReadingLine } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { AiLabel } from "@/components/ai";
import { ReportAi } from "@/components/ai/ReportAi";
import { AiBadge, Button, Card } from "@/components/ui";
import { aiApi, catalogApi, uspApi } from "@/lib/api";
import { MAX_PER_LINE, useCart } from "@/stores/cart";
import { word } from "@ration/shared/src/words";

type Line = PhotoReadingLine & { typed?: boolean };
type Choice = { productId: string | null; packs: number };

const firstAvailable = (l: { candidates: ListCandidate[] }) => l.candidates.find((c) => c.available)?.product_id ?? null;
const BOX: Record<PhotoReadingLine["status"], string> = {
  matched: "border-mint-ink bg-mint-ink/10",
  no_match: "border-gold-ink bg-gold-ink/10",
  unread: "border-danger-ink border-dashed bg-danger-ink/10",
};

/** The photo with each line the reader found boxed and numbered (the boxes are fractions of the photo). */
export function MarkedPhoto({ src, lines, alt = word("common.yourList"), onPick }: { src: string; lines: Pick<PhotoReadingLine, "n" | "box" | "status">[]; alt?: string; onPick?: (n: number) => void }) {
  return (
    <div className="relative w-full overflow-hidden rounded-card border border-line bg-sunken">
      {/* eslint-disable-next-line @next/next/no-img-element -- the customer's own photo (data URL), never sent to an image optimiser */}
      <img src={src} alt={alt} className="block h-auto w-full" />
      {/* A line without its place on the photo (a reading made elsewhere) is listed below, not boxed. */}
      {lines.filter((l) => Array.isArray(l.box) && l.box.length === 4).map((l) => (
        <button key={l.n} type="button" onClick={() => onPick?.(l.n)} aria-label={word("ai.line", { n: l.n })}
          className={`absolute rounded border-2 ${BOX[l.status]}`}
          style={{ left: `${l.box[0] * 100}%`, top: `${l.box[1] * 100}%`, width: `${l.box[2] * 100}%`, height: `${l.box[3] * 100}%` }}>
          <span className="absolute -left-2 -top-2 grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-micro font-bold text-page">{l.n}</span>
        </button>
      ))}
    </div>
  );
}

export function Sureness({ value }: { value: number }) {
  const label = confidenceLabel(value);
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${label === "Sure" ? "bg-mint text-mint-ink" : label === "Fairly sure" ? "bg-cream text-ink" : "bg-sunken text-muted"}`}>{label} · {Math.round(value * 100)}%</span>;
}

/**
 * A list photo read on RATION's computer: the photo with its lines marked, each line's matched
 * product and how sure it is. Lines it could not read have a box to type them (matched by RATION's
 * fixed-rule search, no AI). Nothing goes in the cart until the customer presses Add to cart.
 */
export function PhotoReadingReview({ storeId, src, recommendationId, reading, onAdded, onDiscard, onSendToStore, sendLabel }: {
  storeId: string;
  /** The customer's photo as a data: URL (it stays in the browser), or a signed link to a saved draft's photo; null: no photo shown. */
  src: string | null;
  recommendationId: string | null;
  reading: PhotoReading;
  onAdded: () => void;
  onDiscard: () => void;
  onSendToStore: () => void;
  /** Replaces the "send it to the store instead" line (the handwritten list page has its own Send to my store). */
  sendLabel?: React.ReactNode;
}) {
  const add = useCart((s) => s.add);
  const [lines, setLines] = useState<Line[]>(reading.lines);
  const [choices, setChoices] = useState<Choice[]>(() => reading.lines.map((l) => ({ productId: firstAvailable(l), packs: l.packs })));
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const setChoice = (i: number, patch: Partial<Choice>) => setChoices((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  // A line typed by the customer: RATION's own list matcher (fixed rules), not AI.
  const find = useMutation({
    mutationFn: async (i: number) => {
      const text = (typed[lines[i].n] ?? "").trim();
      if (text.length < 2) throw new Error("Type the item first.");
      const m = (await uspApi.matchList(storeId, text)).lines[0];
      return { i, text, m };
    },
    onSuccess: ({ i, text, m }) => {
      setLines((ls) => ls.map((l, j) => (j === i ? { ...l, text, typed: true, status: m?.candidates.length ? "matched" : "no_match", candidates: m?.candidates ?? [], quantity: m?.quantity ?? null,
        unit: m?.unit ?? null, search_terms: m?.search_terms ?? [text], packs: m?.packs ?? 1, matched_by: "rules", confidence: m?.candidates.length ? 1 : 0 } : l)));
      setChoice(i, { productId: m ? firstAvailable(m) : null, packs: m?.packs ?? 1 });
    },
    onError: (e) => setError(describeAiError(e)),
  });

  const addToCart = useMutation({
    mutationFn: async () => {
      const picked = choices.filter((c) => c.productId);
      const products = await catalogApi.byIds(storeId, picked.map((c) => c.productId!));
      for (const c of picked) {
        const p = products.find((x) => x.id === c.productId);
        if (!p) continue;
        for (let k = 0; k < Math.min(c.packs, MAX_PER_LINE); k++) add(p, storeId, { from: "list", list: "photo" });
      }
      // The customer's decision on the reading: kept as it was, or changed (typed or chosen).
      const unchanged = lines.every((l, i) => !l.typed && choices[i].productId === firstAvailable(reading.lines[i]) && choices[i].packs === reading.lines[i].packs);
      if (recommendationId) await aiApi.decide(recommendationId, unchanged ? "accepted" : "edited").catch(() => {});
    },
    onSuccess: onAdded,
    onError: (e) => setError(describeAiError(e)),
  });
  const chosen = choices.filter((c) => c.productId).length;
  const jump = (n: number) => document.getElementById(`photo-line-${n}`)?.scrollIntoView({ behavior: "smooth", block: "center" });

  return (
    <Card className="space-y-4">
      <AiLabel>{word("ai.readByAiOn")}</AiLabel>
      {reading.ai_unavailable ? <p className="text-xs text-gold-ink">{word("common.someLinesCouldNot")}</p> : null}
      <ReportAi feature="photo_reading" asked={word("common.aPhotoOfA")} recommendationId={recommendationId}
        answer={() => reading.lines.map((l) => `${l.n}. ${l.text || "(not read)"} → ${l.candidates[0]?.name ?? "no match"}`).join("\n")} />
      <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-2">
          {src ? <MarkedPhoto src={src} lines={lines} onPick={jump} /> : null}
          <p className="text-xs text-muted"><span className="text-mint-ink">{word("ai.green")}</span>{word("ai.matched")}<span className="text-gold-ink">{word("ai.yellow")}</span>{word("ai.readNoMatchHere")}<span className="text-danger-ink">{word("ai.red")}</span>{word("ai.couldnTReadPlease")}{sendLabel ? "" : word("ai.thePhotoIsNot")}</p>
        </div>
        <ol className="divide-y divide-line-soft">
          {!lines.length ? <li className="py-3 text-sm text-muted">{word("ai.noWritingWasFound")}</li> : null}
          {lines.map((l, i) => (
            <li key={l.n} id={`photo-line-${l.n}`} className="space-y-2 py-3">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-micro font-bold text-page">{l.n}</span>
                {l.status === "unread" ? <span className="font-semibold text-danger-ink">{word("ai.couldnTReadThis")}</span> : <span className="font-semibold">“{l.text}”</span>}
                {l.status !== "unread" && !l.typed ? <Sureness value={l.confidence} /> : null}
                {l.typed ? <span className="text-xs text-muted">{word("ai.typedByYou")}</span> : l.matched_by === "ai" ? <AiBadge /> : null}
              </p>
              {l.status === "unread" ? (
                <div className="flex gap-2">
                  <input value={typed[l.n] ?? ""} onChange={(e) => setTyped({ ...typed, [l.n]: e.target.value })} maxLength={80} placeholder={word("ai.typeWhatThisLine")}
                    aria-label={word("ai.whatLineSays", { n: l.n })} className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-card px-2 text-sm text-ink" />
                  <Button size="sm" variant="secondary" loading={find.isPending && find.variables === i} onClick={() => { setError(null); find.mutate(i); }}>{word("common.find")}</Button>
                </div>
              ) : l.candidates.length === 0 ? (
                <p className="text-sm text-muted">{word("ai.noMatchAtThis")}<Link className="text-primary-ink underline" href={`/search?q=${encodeURIComponent(l.search_terms[0] ?? l.text)}`}>{word("common.searchForIt")}</Link></p>
              ) : (
                <fieldset className="space-y-1">
                  <legend className="sr-only">{word("ai.itemForLine")}{l.n}</legend>
                  {l.candidates.map((c) => (
                    <label key={c.product_id} className={`flex items-center gap-2 text-sm ${c.available ? "" : "opacity-60"}`}>
                      <input type="radio" name={`photo-line-${i}`} disabled={!c.available} checked={choices[i]?.productId === c.product_id} onChange={() => setChoice(i, { productId: c.product_id })} />
                      <span className="flex-1">{c.name}{c.brand ? ` · ${c.brand}` : ""} <span className="text-muted">· {c.unit}</span></span>
                      <span>{c.available ? formatInr(c.price) : word("common.outOfStock2")}</span>
                    </label>
                  ))}
                  <label className="flex items-center gap-2 text-sm text-muted">
                    <input type="radio" name={`photo-line-${i}`} checked={choices[i]?.productId === null} onChange={() => setChoice(i, { productId: null })} />
                    {word("ai.skipThisLine")}
                  </label>
                </fieldset>
              )}
              {choices[i]?.productId ? (
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted">{word("common.packs2")}</span>
                  <Button size="sm" variant="secondary" aria-label={word("ai.fewerPacksForLine", { n: l.n })} onClick={() => setChoice(i, { packs: Math.max(1, choices[i].packs - 1) })}>−</Button>
                  <span aria-live="polite" className="w-6 text-center">{choices[i].packs}</span>
                  <Button size="sm" variant="secondary" aria-label={word("ai.morePacksForLine", { n: l.n })} onClick={() => setChoice(i, { packs: Math.min(MAX_PER_LINE, choices[i].packs + 1) })}>+</Button>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      </div>
      {error ? <p className="text-sm text-danger-ink" role="alert">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!chosen} loading={addToCart.isPending} onClick={() => { setError(null); addToCart.mutate(); }}>{word("common.add3")}{chosen}{word("common.item")}{chosen === 1 ? "" : word("common.s")}{word("ai.toCart")}</Button>
        <Button variant="ghost" onClick={onDiscard}>{word("common.discard")}</Button>
      </div>
      <p className="text-sm text-muted">{sendLabel ?? <>{word("common.notRight")}<button type="button" className="font-semibold text-primary-ink underline" onClick={onSendToStore}>{word("ai.sendThePhotoTo")}</button>{word("ai.theyReadItAnd")}</>}</p>
    </Card>
  );
}
