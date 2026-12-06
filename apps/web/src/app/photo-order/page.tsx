"use client";

import { codBlockedText, describeAiError, describeOrderError, describePhotoCallError, formatSlot, gstinValid, slotLabel, type PhotoReading } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { useAiFeature } from "@/components/ai";
import { readPhoto } from "@/components/ai/AiResults";
import { PhotoReadingReview } from "@/components/ai/PhotoReading";
import { StoreGate } from "@/components/catalog/StoreGate";
import { BusinessProfileCard } from "@/components/checkout/BusinessProfileCard";
import { Eyebrow } from "@/components/home/parts";
import { FixWithChat } from "@/components/smart/FixWithChat";
import { PhotoProgress } from "@/components/smart/PhotoProgress";
import { cartLines, guessText, linesFromReading, type WorkLine } from "@/components/smart/photoLines";
import { AiBadge, Button, Spinner, TextField } from "@/components/ui";
import { aiApi, b2bApi, queryKeys, sectionsApi } from "@/lib/api";
import { addLines, photoCallApi } from "@/lib/discover";
import { useMyDues } from "@/lib/door";
import { usePaymentOptions } from "@/lib/payments";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { usePendingPhoto } from "@/stores/pendingPhoto";
import { word } from "@ration/shared/src/words";

const MAX_PHOTOS = 5;

/** The AI's read of the first photo, kept with the page while the customer decides (labelled AI; never final). */
type Read = { id: string | null; reading: PhotoReading; src: string | null };

/**
 * Step 1: the photos, and the delivery and payment the list will be billed with. With "Reading list
 * photos" on, the list is kept as a draft and read for soft guesses; with it off, it goes straight to
 * the store (Send to my store).
 */
function Snap({ storeId, readingOn, onDraft }: { storeId: string; readingOn: boolean; onDraft: (id: string, read: Read | null) => void }) {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const { location, section, store } = useLocation();
  // A list photo handed over from Paste or type anything (the AI could not read it well).
  const [files, setFiles] = useState<File[]>(() => {
    const pending = usePendingPhoto.getState().file;
    return pending ? [pending] : [];
  });
  useEffect(() => () => usePendingPhoto.getState().set(null), []);
  const [note, setNote] = useState("");
  const [chosen, setPay] = useState<"cod" | "upi">("cod");
  const onlineOk = usePaymentOptions().online;
  // Open dues turn cash on delivery off (0073).
  const dues = useMyDues();
  const codOff = !!dues.data?.cod_blocked;
  const pay = chosen === "cod" && codOff && onlineOk ? "upi" : chosen;
  const [slot, setSlot] = useState<string | null>(null);
  const twoDay = section === "two_day";
  const slots = useQuery({ queryKey: queryKeys.slots(storeId), queryFn: () => sectionsApi.slots(storeId), enabled: twoDay });
  const business = useQuery({ queryKey: queryKeys.business(userId), queryFn: () => b2bApi.businessProfile(userId), enabled: section === "b2b" && !!userId });

  const submit = useMutation({
    mutationFn: async (): Promise<{ id: string; read: Read | null }> => {
      if (!location?.addressId) throw new Error("Choose a saved delivery address first (with your house or flat number).");
      if (!files.length) throw new Error("Add a photo of your list.");
      if (twoDay && !slot) throw new Error("Choose a delivery slot.");
      const draft = await photoCallApi.createDraft(
        userId,
        { store_id: storeId, address_id: location.addressId, note: note.trim() || null, payment_method: pay, slot_start: twoDay ? slot : null },
        files.map((f) => ({ body: f, contentType: f.type || "image/jpeg" })),
      );
      if (!readingOn) {
        // Reading off: no AI at all, the store reads it (always with a call before packing).
        await photoCallApi.send(draft.id);
        return { id: draft.id, read: null };
      }
      try {
        const image = await readPhoto(files[0]);
        const r = await aiApi.photoReading(storeId, image, draft.id, draft.paths[0]);
        return { id: draft.id, read: { id: r.recommendation_id, reading: r.output, src: `data:${image.media_type};base64,${image.data}` } };
      } catch {
        // The reader is busy or off: the list waits as a draft; the customer sends it to the store.
        return { id: draft.id, read: null };
      }
    },
    onSuccess: ({ id, read }) => onDraft(id, read),
  });

  if (section === "b2b" && business.isSuccess && !gstinValid(business.data?.gstin)) {
    return <div className="mt-6"><BusinessProfileCard footer={word("photoOrder.b2bOrdersNeedYour")} /></div>;
  }
  const pick = "flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-label";
  return (
    <div className="space-y-3.5">
      <section className="rounded-[20px] border-[1.5px] border-gold bg-card p-4">
        <p className="flex items-center gap-2"><Eyebrow tone="gold">{word("photoOrder.yourHandwrittenList")}</Eyebrow>{readingOn ? <span className="rounded-[5px] bg-primary px-1.5 py-px text-micro font-black text-on-primary">{word("common.aiHelps")}</span> : null}</p>
        <label htmlFor="photos" className="mt-3 grid min-h-40 cursor-pointer place-items-center rounded-box border-2 border-dashed border-gold bg-cream p-4 text-center">
          <span>
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="mx-auto text-gold-ink" aria-hidden><path d="M4 7h3l2-3h6l2 3h3v13H4z" /><circle cx="12" cy="13" r="4" /></svg>
            <span className="mt-1 block text-card-title font-extrabold">{files.length ? word("photoOrder.photoReady", { files: files.length, value: files.length === 1 ? "" : word("common.s") }) : word("photoOrder.snapOrChooseYour")}</span>
            <span className="block text-caption text-muted">{files.length ? files.map((f) => f.name).join(", ") : word("photoOrder.upToPhotosIn", { MAX_PHOTOS })}</span>
          </span>
          <input id="photos" type="file" accept="image/*" capture="environment" multiple className="sr-only"
            onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS))} />
        </label>
        <div className="mt-3">
          <TextField name="note" placeholder={word("photoOrder.anythingWeShouldKnow")} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </div>
      </section>
      {twoDay ? (
        <section className="rounded-[20px] border border-line bg-card p-4">
          <h2 className="text-card-title font-extrabold">{word("common.deliverySlot")}</h2>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {slots.data?.map((s) => (
              <button key={s.slot_start} type="button" disabled={s.remaining < 1} onClick={() => setSlot(s.slot_start)} aria-pressed={slot === s.slot_start}
                className={`cursor-pointer rounded-xl border p-3 text-left text-label ${slot === s.slot_start ? "border-primary-ink bg-mint" : "border-line"} disabled:opacity-50`}>
                {formatSlot(s)}
                <span className="block text-small text-muted">{slotLabel(s)}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
      <section className="rounded-[20px] border border-line bg-card p-4">
        <h2 className="text-card-title font-extrabold">{word("common.payment")}</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {codOff && dues.data ? <p className="w-full text-caption text-danger-ink">{codBlockedText(dues.data)} <Link href="/account/dues" className="font-bold text-primary-ink">{word("common.payDues")}</Link></p> : null}
          {(["cod", "upi"] as const).filter((m) => (onlineOk || m === "cod") && !(m === "cod" && codOff)).map((m) => (
            <label key={m} className={`${pick} ${pay === m ? "border-primary-ink bg-mint" : "border-line"}`}>
              <input type="radio" name="pay" checked={pay === m} onChange={() => setPay(m)} className="accent-[var(--primary)]" />
              {m === "cod" ? word("common.payOnDeliveryCash") : word("photoOrder.payOnlineWhenI")}
            </label>
          ))}
        </div>
      </section>
      {submit.error ? <p className="text-caption text-danger-ink" role="alert">{submit.error instanceof Error && !("code" in submit.error) ? submit.error.message : describeOrderError(submit.error)}</p> : null}
      <Button size="lg" full loading={submit.isPending} onClick={() => submit.mutate()}>{readingOn ? word("common.continue") : word("photoOrder.sendToMyStore")}</Button>
      <p className="text-center text-caption text-muted">
        {readingOn ? word("photoOrder.weTakeAGentle") : word("common.ourStoreTeamWill")}
        {" "}{word("common.deliveringTo2")}{location?.label ?? word("photoOrder.yourAddress")} ({store?.name ?? word("photoOrder.yourStore")}).
      </p>
    </div>
  );
}

/**
 * Step 2 (with Reading list photos on): "Is this what you wanted?" with soft guesses; Send to my store
 * is the main button; or fix it yourself (with AI chat, or by hand) and add it to the cart as an
 * ordinary order, which closes the request as fixed by the customer (no call needed).
 */
function Choose({ storeId, requestId, read }: { storeId: string; requestId: string; read: Read | null }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [lines, setLines] = useState<WorkLine[]>(() => (read ? linesFromReading(read.reading) : []));
  const [way, setWay] = useState<"chat" | "hand" | null>(null);
  const send = useMutation({
    mutationFn: async () => {
      // The customer chose the store over the AI's read: the read is kept for the store as a helper.
      if (read?.id) void aiApi.decide(read.id, "rejected", "Sent to the store to read").catch(() => {});
      await photoCallApi.send(requestId);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["my-photo-request", requestId] }),
  });
  const fixed = useMutation({
    mutationFn: async ({ list, fixId }: { list: WorkLine[]; fixId: string | null }) => {
      const n = await addLines(storeId, cartLines(list), [], { from: "list", list: "photo" });
      if (!n) throw new Error("None of these are in stock right now. Send the list to your store instead.");
      if (fixId) await aiApi.decide(fixId, "accepted", "Yes, add to cart").catch(() => {});
      if (read?.id) await aiApi.decide(read.id, "edited", "Fixed with AI chat and added to the cart").catch(() => {});
      await photoCallApi.closeFixed(requestId);
    },
    onSuccess: () => router.push("/checkout"),
  });
  const shown = lines.filter((l) => !l.removed);
  return (
    <div className="space-y-3.5">
      {read ? (
        <section className="rounded-[20px] border-[1.5px] border-gold bg-card p-4">
          <p className="flex items-center gap-2"><Eyebrow tone="gold">{word("photoOrder.yourHandwrittenList")}</Eyebrow><AiBadge report={{ feature: "photo_reading", asked: word("photoOrder.aPhotoOfA"), recommendationId: read.id, answer: () => read.reading.lines.map((l) => `${l.n}. ${l.text || "(not read)"} → ${l.candidates[0]?.name ?? "no match"}`).join("\n") }} /></p>
          <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            {read.src ? (
              // eslint-disable-next-line @next/next/no-img-element -- the customer's own photo (a data URL), never sent to an image optimiser
              <img src={read.src} alt={word("common.yourList")} className="w-full -rotate-1 rounded-card border border-line object-cover shadow-sm" />
            ) : null}
            <div>
              <h2 className="text-section font-extrabold">{word("common.isThisWhatYou")}</h2>
              <p className="text-caption text-muted">{word("common.handwritingCanBeTricky")}</p>
              <ul className="mt-2 divide-y divide-line-soft">
                {shown.map((l) => (
                  <li key={l.n} className="flex justify-between gap-3 py-2 text-body">
                    <span className="min-w-0 truncate">{l.written || word("photoOrder.couldnTRead")}</span>
                    <span className={`shrink-0 font-bold ${l.product ? "text-gold-ink" : "text-muted"}`}>{guessText(l)}</span>
                  </li>
                ))}
                {!shown.length ? <li className="py-2 text-caption text-muted">{word("photoOrder.weCouldnTMake")}</li> : null}
              </ul>
            </div>
          </div>
        </section>
      ) : null}
      <section className="rounded-[20px] border border-line bg-card p-4">
        <p className="rounded-box bg-mint p-3 text-body"><b>{word("photoOrder.notSureNoProblem")}</b>{word("photoOrder.ourStoreTeamWill")}</p>
        <Button className="mt-3" size="lg" full loading={send.isPending} onClick={() => send.mutate()}>{word("photoOrder.sendToMyStore")}</Button>
        {send.isError ? <p className="mt-2 text-caption text-danger-ink" role="alert">{describePhotoCallError(send.error)}</p> : null}
        {read && shown.length ? (
          <>
            <h3 className="mt-4 text-body font-extrabold">{word("photoOrder.orFixItYourself")}</h3>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setWay(way === "chat" ? null : "chat")} aria-pressed={way === "chat"}
                className={`cursor-pointer rounded-box border-[1.5px] p-3 text-left ${way === "chat" ? "border-primary-ink bg-mint" : "border-line bg-card hover:bg-sunken"}`}>
                <span className="block text-body font-extrabold">{word("photoOrder.fixWithAiChat")}</span>
                <span className="block text-small text-muted">{word("photoOrder.justTellItThe")}</span>
              </button>
              <button type="button" onClick={() => setWay(way === "hand" ? null : "hand")} aria-pressed={way === "hand"}
                className={`cursor-pointer rounded-box border-[1.5px] p-3 text-left ${way === "hand" ? "border-primary-ink bg-mint" : "border-line bg-card hover:bg-sunken"}`}>
                <span className="block text-body font-extrabold">{word("photoOrder.fixByYourself")}</span>
                <span className="block text-small text-muted">{word("photoOrder.changeAnyItemSize")}</span>
              </button>
            </div>
          </>
        ) : null}
      </section>
      {way === "chat" && read ? (
        <FixWithChat storeId={storeId} requestId={requestId} lines={lines} onLines={setLines} adding={fixed.isPending}
          onAddToCart={(list, fixId) => fixed.mutate({ list, fixId })} />
      ) : null}
      {fixed.isError ? <p className="text-caption text-danger-ink" role="alert">{fixed.error instanceof Error ? fixed.error.message : describeAiError(fixed.error)}</p> : null}
      {way === "hand" && read ? (
        <PhotoReadingReview storeId={storeId} src={read.src} recommendationId={read.id} reading={read.reading}
          onAdded={() => void photoCallApi.closeFixed(requestId).catch(() => {}).finally(() => router.push("/checkout"))}
          onDiscard={() => setWay(null)} onSendToStore={() => send.mutate()}
          sendLabel={<>{word("photoOrder.changedYourMind")}<button type="button" className="font-semibold text-primary-ink underline" onClick={() => send.mutate()}>{word("photoOrder.sendItToMy")}</button>{word("photoOrder.andTheyCallYou")}</>} />
      ) : null}
    </div>
  );
}

/** A list already made: its draft (choose) or where it is (sent, reading, call, bill), refreshed while open. */
function ListPage({ storeId, requestId, read }: { storeId: string; requestId: string; read: Read | null }) {
  const mine = useQuery({ queryKey: ["my-photo-request", requestId], queryFn: () => photoCallApi.mine(requestId), refetchInterval: (q) => (q.state.data?.step === "choose" ? false : 20_000) });
  const saved = mine.data?.readings[0];
  // A draft opened again later: its own reading, and its photo from the private bucket (a signed link).
  const photo = useQuery({ queryKey: ["photo-url", mine.data?.image_paths[0] ?? ""], queryFn: () => b2bApi.photoUrl(mine.data!.image_paths[0]), enabled: !read && mine.data?.step === "choose" && !!mine.data.image_paths[0], staleTime: 30 * 60_000 });
  if (mine.isPending) return <div className="py-16 text-center"><Spinner /></div>;
  if (!mine.data) return <p className="py-10 text-center text-body text-muted">{word("photoOrder.weCouldnTFind")}<Link href="/photo-order" className="font-bold text-primary-ink underline">{word("photoOrder.snapANewOne")}</Link></p>;
  if (mine.data.step === "choose") {
    const r = read ?? (saved ? { id: saved.id, reading: saved.output, src: photo.data ?? null } : null);
    return <Choose key={r ? "read" : "none"} storeId={storeId} requestId={requestId} read={r} />;
  }
  return <PhotoProgress request={mine.data} />;
}

function PhotoOrder({ storeId }: { storeId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const requestId = params.get("id");
  const readingOn = useAiFeature("photo_reading");
  const [read, setRead] = useState<{ id: string; read: Read | null } | null>(null);
  return (
    <div className="mx-auto max-w-2xl space-y-3.5 py-6">
      <div>
        <h1 className="text-display font-black leading-tight">{word("common.snapYourList")}</h1>
        <p className="mt-0.5 text-caption text-muted">{word("photoOrder.gotAHandwrittenList")}</p>
      </div>
      {requestId ? (
        <ListPage key={requestId} storeId={storeId} requestId={requestId} read={read?.id === requestId ? read.read : null} />
      ) : (
        <Snap storeId={storeId} readingOn={readingOn} onDraft={(id, r) => { setRead({ id, read: r }); router.replace(`/photo-order?id=${id}`, { scroll: false }); }} />
      )}
      <p className="text-center text-caption text-muted"><Link href="/account/orders" className="font-bold text-primary-ink underline">{word("photoOrder.yourOrdersAndLists")}</Link></p>
    </div>
  );
}

export default function PhotoOrderPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  useEffect(() => {
    if (status === "signed_out") router.replace("/login?next=/photo-order");
  }, [status, router]);
  return (
    <Suspense fallback={<div className="py-20 text-center"><Spinner /></div>}>
      <StoreGate>{(storeId) => <PhotoOrder storeId={storeId} />}</StoreGate>
    </Suspense>
  );
}
