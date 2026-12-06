"use client";

import { describeAiError, isVisionUnavailable, type ListToCart, type PhotoReading } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useAiFeature } from "@/components/ai";
import { PhotoReadingReview } from "@/components/ai/PhotoReading";
import { StoreGate } from "@/components/catalog/StoreGate";
import { AiBadge, Button } from "@/components/ui";
import { aiApi, catalogApi, uspApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { MAX_PER_LINE, useCart } from "@/stores/cart";
import { usePendingPhoto } from "@/stores/pendingPhoto";
import { word } from "@ration/shared/src/words";

type Choice = { productId: string | null; packs: number };

const firstAvailable = (line: ListToCart["lines"][number]) => line.candidates.find((c) => c.available)?.product_id ?? null;

const readImage = (file: File) =>
  new Promise<{ media_type: "image/jpeg" | "image/png" | "image/webp"; data: string }>((resolve, reject) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return reject(new Error("Choose a JPG, PNG or WebP photo."));
    if (file.size > 4_500_000) return reject(new Error("The photo is too large. Take it again at a lower size."));
    const reader = new FileReader();
    reader.onload = () => resolve({ media_type: file.type as "image/jpeg", data: String(reader.result).replace(/^data:[^,]*,/, "") });
    reader.onerror = () => reject(new Error("Could not read the photo."));
    reader.readAsDataURL(file);
  });

/**
 * Typed lists are matched by fixed rules first; with the AI feature on, AI reads only the lines they
 * could not match, and photos. A photo the AI cannot read well can go to the store as a photo order;
 * otherwise it is not kept. With reading list photos on (photo_reading), a photo is read on RATION's
 * computer line by line and shown marked; when that reader is off or down, photos go as before.
 */
function ListToCartForm({ storeId, useAi, useReading }: { storeId: string; useAi: boolean; useReading: boolean }) {
  const router = useRouter();
  const add = useCart((s) => s.add);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<{ id: string | null; output: ListToCart } | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [photoReading, setPhotoReading] = useState<{ id: string | null; reading: PhotoReading; src: string } | null>(null);
  // List photos only while "Reading list photos" is on (photo reading off for now, decided 25 Nov 2026):
  // the local model reads no photos, so a photo button would only fail. Switching that card on brings them back.
  const photoOn = useReading;
  const setPending = usePendingPhoto((s) => s.set);
  const sendToStore = (photo: File, recommendationId?: string | null) => {
    if (recommendationId) void aiApi.decide(recommendationId, "rejected", "Sent the photo to the store instead").catch(() => {});
    setPending(photo);
    router.push("/photo-order");
  };

  const read = useMutation({
    mutationFn: async (): Promise<{ id: string | null; output: ListToCart } | null> => {
      if (file && useReading) {
        try {
          const image = await readImage(file);
          const r = await aiApi.photoReading(storeId, image);
          setPhotoReading({ id: r.recommendation_id, reading: r.output, src: `data:${image.media_type};base64,${image.data}` });
          return null;
        } catch (e) {
          // The reader on RATION's computer is off or down: the photo goes as before.
          if (!(useAi && isVisionUnavailable(e))) throw e;
        }
      }
      if (!useAi) {
        if (!text.trim()) throw new Error(file ? "Type your list, or try the photo again." : "Type or paste your list.");
        return { id: null, output: await uspApi.matchList(storeId, text) };
      }
      if (!text.trim() && !file) throw new Error(photoOn ? "Type your list or add a photo of it." : "Type or paste your list.");
      const r = await aiApi.listToCart(storeId, file ? { image: await readImage(file) } : { text: text.trim() });
      return { id: r.recommendation_id, output: r.output };
    },
    onSuccess: (r) => {
      if (!r) return;
      setResult(r);
      setChoices(r.output.lines.map((l) => ({ productId: firstAvailable(l), packs: l.packs })));
    },
    onError: (e) => {
      setError(describeAiError(e));
      if (file) setPhotoFailed(true);
    },
  });

  const addToCart = useMutation({
    mutationFn: async () => {
      if (!result) return;
      const picked = choices.filter((c) => c.productId);
      const products = await catalogApi.byIds(storeId, picked.map((c) => c.productId!));
      for (const c of picked) {
        const p = products.find((x) => x.id === c.productId);
        if (!p) continue;
        for (let i = 0; i < Math.min(c.packs, MAX_PER_LINE); i++) add(p, storeId, { from: "list", list: "typed" });
      }
      // The customer chose: record whether they kept the suggestions as they were.
      const unchanged = result.output.lines.every((l, i) => choices[i].productId === firstAvailable(l) && choices[i].packs === l.packs);
      if (result.id) await aiApi.decide(result.id, unchanged ? "accepted" : "edited").catch(() => {});
    },
    onSuccess: () => router.push("/checkout"),
    onError: (e) => setError(describeAiError(e)),
  });

  const discard = () => {
    if (result?.id) void aiApi.decide(result.id, "rejected").catch(() => {});
    setResult(null);
  };
  const setChoice = (i: number, patch: Partial<Choice>) => setChoices((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const chosen = choices.filter((c) => c.productId).length;

  const total = result ? result.output.lines.reduce((n, l, i) => {
    const c = l.candidates.find((x) => x.product_id === choices[i]?.productId);
    return n + (c ? c.price * choices[i].packs : 0);
  }, 0) : 0;
  const anyAi = !!result?.output.lines.some((l) => l.ai);

  return (
    <div className="mx-auto max-w-2xl space-y-3.5 py-6">
      <div>
        <h1 className="text-display font-black leading-tight">{word("list.pasteOrTypeAnything")}</h1>
        <p className="mt-0.5 text-caption text-muted">
          {useAi ? word("common.ourAssistantSuggestsYou") : word("list.weMatchEachLine")}
        </p>
      </div>
      {photoReading && file ? (
        <PhotoReadingReview storeId={storeId} src={photoReading.src} recommendationId={photoReading.id} reading={photoReading.reading}
          onAdded={() => router.push("/checkout")}
          onDiscard={() => { if (photoReading.id) void aiApi.decide(photoReading.id, "rejected").catch(() => {}); setPhotoReading(null); }}
          onSendToStore={() => sendToStore(file, photoReading.id)} />
      ) : !result ? (
        <section className="space-y-3 rounded-[20px] border border-line bg-card p-4">
          <p className="flex items-center gap-2"><label htmlFor="list" className="text-small font-extrabold tracking-[0.06em] text-mint-ink">{word("list.yourList")}</label>{useAi ? <AiBadge /> : null}</p>
          <textarea id="list" value={text} onChange={(e) => setText(e.target.value)} rows={6} maxLength={3000}
            placeholder={word("list.hiPlsSend2kg")}
            className="w-full rounded-box border border-line bg-mint/40 p-3 text-body text-ink outline-none placeholder:text-muted focus:border-primary-ink" />
          <p className="text-caption text-muted">{word("list.anyFormatAWhatsappMessage")}</p>
          {photoOn ? (
            <div>
              <label className="block text-label font-bold" htmlFor="list-photo">{word("list.orAPhotoOf")}</label>
              <input id="list-photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="mt-1 block w-full text-label"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPhotoFailed(false); }} />
              {file ? <p className="mt-1 text-small text-muted">{word("list.thePhotoIsRead")}{useReading ? word("list.onRationmartSComputer") : ""}{word("list.andNotKeptUnless")}</p> : null}
            </div>
          ) : (
            <p className="text-caption text-muted">{word("list.gotAHandwrittenList")}<Link className="font-bold text-primary-ink underline" href="/photo-order">{word("list.snapIt")}</Link>{word("list.andYourStoreTeam")}</p>
          )}
          {error ? <p className="text-caption text-danger-ink" role="alert">{error}</p> : null}
          {photoFailed && file ? (
            <p className="text-caption">{word("list.theAiCouldNot")}<button type="button" className="font-bold text-primary-ink underline" onClick={() => sendToStore(file)}>{word("list.sendItToYour")}</button>{word("list.theyReadItAnd")}</p>
          ) : null}
          <Button loading={read.isPending} onClick={() => { setError(null); read.mutate(); }}>{word("list.makeMyCart")}</Button>
        </section>
      ) : (
        <section className="space-y-3 rounded-[20px] border border-line bg-card p-4">
          <div>
            <p className="flex items-center gap-2"><span className="text-small font-extrabold tracking-[0.06em] text-mint-ink">{anyAi ? word("list.suggestedByAi") : word("list.matchedForYou")}</span>{anyAi ? <AiBadge /> : null}</p>
            <h2 className="mt-0.5 text-section font-extrabold">{word("list.hereSYourSuggested")}</h2>
            <p className="text-caption text-muted">{anyAi ? word("list.linesMarkedAiWere") : word("list.matchedByOurSearch")}{word("list.nothingGoesInYour")}</p>
          </div>
          {result.output.ai_unavailable ? <p className="text-caption text-gold-ink">{word("common.someLinesCouldNot")}</p> : null}
          <ul className="divide-y divide-line-soft">
            {result.output.lines.map((l, i) => {
              const c = l.candidates.find((x) => x.product_id === choices[i]?.productId);
              const unsure = l.candidates.filter((x) => x.available).length > 1;
              return (
                <li key={i} className="space-y-2 py-2.5">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-body">
                        {l.ai ? <AiBadge className="mr-1" /> : null}
                        {c ? <><b>{choices[i].packs > 1 ? `${choices[i].packs} × ` : ""}</b>{c.name} <span className="text-muted">{c.unit}</span></> : <span className="text-muted">{choices[i]?.productId === null && l.candidates.length ? word("common.skipped") : word("list.noMatchHere")}</span>}
                      </p>
                      <p className="text-small text-muted">{word("common.from2")}{l.as_written}”{l.corrected && l.candidates.length ? word("list.showingResultsFor", { corrected: l.corrected }) : ""}</p>
                    </div>
                    {c ? (
                      <span className="inline-flex shrink-0 items-center rounded-btn bg-primary text-on-primary">
                        <button type="button" className="h-8 w-8 cursor-pointer font-bold" aria-label={word("common.fewerPacksOf", { name: c.name })} onClick={() => setChoice(i, { packs: Math.max(1, choices[i].packs - 1) })}>−</button>
                        <span className="w-5 text-center text-caption font-extrabold" aria-live="polite">{choices[i].packs}</span>
                        <button type="button" className="h-8 w-8 cursor-pointer font-bold" aria-label={word("common.morePacksOf", { name: c.name })} onClick={() => setChoice(i, { packs: Math.min(MAX_PER_LINE, choices[i].packs + 1) })}>+</button>
                      </span>
                    ) : null}
                    {c ? <span className="w-16 shrink-0 text-right text-body font-extrabold">{formatInr(c.price * choices[i].packs)}</span> : null}
                  </div>
                  {l.candidates.length === 0 ? (
                    <p className="text-caption text-muted"><Link className="font-bold text-primary-ink underline" href={`/search?q=${encodeURIComponent(l.search_terms[0] ?? l.as_written)}`}>{word("common.searchForIt")}</Link></p>
                  ) : unsure || !c ? (
                    <fieldset className="rounded-box bg-cream p-3">
                      <legend className="sr-only">{word("list.whichOneFor")}{l.as_written}?</legend>
                      <p className="text-label font-extrabold" aria-hidden>{l.as_written}{word("list.whichOne")}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {l.candidates.map((x) => (
                          <button key={x.product_id} type="button" disabled={!x.available} aria-pressed={choices[i]?.productId === x.product_id} onClick={() => setChoice(i, { productId: x.product_id })}
                            className={`min-h-8 cursor-pointer rounded-lg border-[1.5px] bg-card px-2 text-small font-bold disabled:cursor-not-allowed disabled:opacity-50 ${choices[i]?.productId === x.product_id ? "border-primary-ink text-primary-ink" : "border-line text-ink"}`}>
                            {x.name}{x.brand ? ` · ${x.brand}` : ""} · {x.unit} · {x.available ? formatInr(x.price) : word("common.outOfStock3")}
                          </button>
                        ))}
                        <button type="button" aria-pressed={choices[i]?.productId === null} onClick={() => setChoice(i, { productId: null })}
                          className={`min-h-8 cursor-pointer rounded-lg border-[1.5px] bg-card px-2 text-small font-bold ${choices[i]?.productId === null ? "border-primary-ink text-primary-ink" : "border-line text-muted"}`}>{word("common.skip")}</button>
                      </div>
                    </fieldset>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {result.output.unreadable.length ? <p className="text-caption text-muted">{word("list.couldNotRead")}{result.output.unreadable.join(", ")}</p> : null}
          {error ? <p className="text-caption text-danger-ink" role="alert">{error}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={!chosen} loading={addToCart.isPending} onClick={() => { setError(null); addToCart.mutate(); }}>{word("common.add3")}{chosen}{word("common.item")}{chosen === 1 ? "" : word("common.s")}{chosen ? ` · ${formatInr(total)}` : ""}</Button>
            <Button variant="ghost" onClick={discard}>{word("common.discard")}</Button>
            {anyAi ? (
              <span className="ml-auto">
                <AiBadge report={{ feature: "list_to_cart", asked: file ? word("common.aPhotoOfA") : text.trim(), recommendationId: result.id,
                  answer: () => result.output.lines.filter((l) => l.ai).map((l) => `${l.as_written} → ${l.candidates[0]?.name ?? "no match"}`).join("\n") }} />
              </span>
            ) : null}
          </div>
          {file ? (
            <p className="text-caption text-muted">{word("common.notRight")}<button type="button" className="font-bold text-primary-ink underline" onClick={() => sendToStore(file, result.id)}>{word("list.sendThePhotoTo")}</button>{word("list.theyReadItAnd")}</p>
          ) : null}
        </section>
      )}
    </div>
  );
}

function Gate() {
  const ai = useAiFeature("list_to_cart");
  const reading = useAiFeature("photo_reading");
  return <StoreGate>{(storeId) => <ListToCartForm key={`${ai}-${reading}`} storeId={storeId} useAi={ai} useReading={reading} />}</StoreGate>;
}

export default function ListPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  useEffect(() => {
    if (status === "signed_out") router.replace("/login?next=/list");
  }, [status, router]);
  return <Gate />;
}
