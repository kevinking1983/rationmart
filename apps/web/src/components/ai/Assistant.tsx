"use client";

import {
  ASSISTANT_LANGUAGES,
  Assistant,
  type AssistantLang,
  type AssistantStep,
  assistantLanguage,
  type Conversation,
  describeAiError,
  type Offer,
  type PhotoSearchResult,
  phrasesFor,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AiLabel } from "@/components/ai";
import { AiResults, MicNotice, readPhoto } from "@/components/ai/AiResults";
import { Button, Card } from "@/components/ui";
import { aiApi, catalogApi, preferencesApi } from "@/lib/api";
import { canListen, hasVoiceFor, listen, speak, stopSpeaking } from "@/lib/speech";
import { MAX_PER_LINE, selectSubtotal, useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { useAssistantLang, useMicBusy, useVoice } from "@/stores/voice";

const ASKING_STAGES = new Set(["asking", "confirming", "offering", "pairing"]);

/** The assistant's language: listening, speaking and its questions use it. */
export function AssistantLanguageSelect({ id = "assistant-lang" }: { id?: string }) {
  const lang = useAssistantLang();
  const chosen = useVoice((s) => s.lang);
  const setLang = useVoice((s) => s.setLang);
  return (
    <select id={id} aria-label="Assistant language" value={chosen ?? ""} onChange={(e) => setLang((e.target.value || null) as AssistantLang | null)}
      className="h-9 rounded-lg border border-primary bg-surface px-2 text-sm font-semibold text-primary">
      <option value="">Same as my browser ({assistantLanguage(lang).native})</option>
      {ASSISTANT_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.native} · {l.name}</option>)}
    </select>
  );
}

/**
 * The shopping assistant on the website: talk (where the browser can listen), type or show a
 * photo; RATION finds the items at your store and asks when something is unclear; you confirm,
 * and only then do they go in your cart through the normal add-to-cart path. Everything said is
 * shown on screen. The conversation stays in this browser tab.
 */
/** A new language starts a new conversation in that language (the page keys this on the language). */
export function ShoppingAssistant({ storeId, voiceOn, listPhotoOn, productPhotoOn }: { storeId: string; voiceOn: boolean; listPhotoOn: boolean; productPhotoOn: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const store = useLocation((s) => s.store);
  const section = useLocation((s) => s.section);
  const add = useCart((s) => s.add);
  const subtotal = useCart(selectSubtotal);
  const lang = useAssistantLang();
  const language = assistantLanguage(lang);
  const speakOn = useVoice((s) => s.speak);
  const toldNoVoice = useVoice((s) => s.toldNoVoice);
  const markToldNoVoice = useVoice((s) => s.markToldNoVoice);
  const takeMic = useMicBusy((s) => s.take);

  const [conv, setConv] = useState<Conversation>(() => Assistant.startConversation(lang));
  const convRef = useRef(conv);
  const [listening, setListening] = useState(false);
  const [heardText, setHeardText] = useState("");
  const [typed, setTyped] = useState("");
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failedText, setFailedText] = useState<string | null>(null);
  const [photoResult, setPhotoResult] = useState<{ id: string | null; output: PhotoSearchResult; used: boolean } | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [mic, setMic] = useState(false);
  const [micNotice, setMicNotice] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const handsFree = useRef(false);

  function stopListening() {
    stopRef.current?.();
    stopRef.current = null;
    setListening(false);
  }

  function update(next: Conversation) {
    convRef.current = next;
    setConv(next);
  }

  // Only after the page is in the browser (no microphone while rendering on the server).
  useEffect(() => {
    const t = setTimeout(() => setMic(canListen()), 0);
    return () => clearTimeout(t);
  }, []);
  // The microphone is this page's while it is open ("Hey RATION" waits).
  useEffect(() => takeMic(), [takeMic]);
  // Hidden tab: stop listening and speaking at once.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== "visible") {
        stopListening();
        stopSpeaking();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stopListening();
      stopSpeaking();
    };
  }, []);

  async function sayAloud(text: string) {
    if (!speakOn) return;
    if (!(await hasVoiceFor(language.locale))) {
      if (!toldNoVoice.includes(lang)) {
        setNotice(`This browser has no ${language.name} voice, so answers are shown on screen only.`);
        markToldNoVoice(lang);
      }
      return;
    }
    await speak(text, language.locale);
  }

  function startListening() {
    setError(null);
    // First time: say how speech becomes text, and listen only after the customer says OK.
    if (!useVoice.getState().micNoticeSeen) {
      setMicNotice(true);
      return;
    }
    if (!canListen()) {
      setError("This browser cannot listen. Type below instead (Chrome and Edge can listen).");
      return;
    }
    stopSpeaking();
    stopListening();
    let latest = "";
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      stopListening();
      setHeardText("");
      if (latest.trim()) {
        handsFree.current = true;
        void respond(Assistant.heard(convRef.current, latest.trim()));
      }
    };
    setListening(true);
    stopRef.current = listen({
      locale: language.locale,
      onText: (text, final) => {
        latest = text;
        setHeardText(text);
        if (final) finish();
      },
      onEnd: finish,
      onError: (e) => {
        done = true;
        stopListening();
        setHeardText("");
        setError(
          e === "no-speech" ? "I did not hear anything. Press the microphone and speak, or type below."
          : e === "not-allowed" ? "Allow the microphone for this site in your browser, or type below."
          : e === "language-not-supported" ? `This browser cannot listen in ${language.name}. Choose another language, or type below.`
          : e === "network" ? "Listening needs the internet. Type below instead."
          : "Listening stopped. Press the microphone to try again, or type below.",
        );
      },
    });
  }

  async function respond(step: AssistantStep, extraSaid: string | null = null): Promise<void> {
    const before = convRef.current;
    update(step.conv);
    const said = [extraSaid, step.say].filter(Boolean).join(" ");
    if (said) {
      await sayAloud(said);
      if (handsFree.current && ASKING_STAGES.has(step.conv.stage) && step.action.kind === "none" && document.visibilityState === "visible") startListening();
    }
    const action = step.action;
    switch (action.kind) {
      case "read":
        return readText(action.text);
      case "add":
        return addToCart();
      case "cancel":
        return rejectAll(before);
      case "add_offer":
        return addOffer();
      case "save_pairing":
        return savePairing();
      case "search":
        router.push(`/search?q=${encodeURIComponent(action.query)}`);
        return;
    }
  }

  async function readText(text: string) {
    setThinking(true);
    setError(null);
    setFailedText(null);
    try {
      const r = await aiApi.voiceOrder(storeId, text, { lang, section });
      if (r.output.ai_unavailable) setNotice("The AI could not answer, so RATION matched your words itself. Check each item.");
      await respond(Assistant.received(convRef.current, r.output, r.recommendation_id));
    } catch (e) {
      setError(describeAiError(e));
      setFailedText(text);
    } finally {
      setThinking(false);
    }
  }

  async function rejectAll(c: Conversation) {
    await Promise.all(Assistant.recommendationIds(c).map((id) => aiApi.decide(id, "rejected").catch(() => {})));
  }

  async function cancelAll() {
    const before = convRef.current;
    await rejectAll(before);
    await respond(Assistant.cancel(before));
  }

  async function addToCart() {
    const c = convRef.current;
    const chosen = Assistant.chosenDrafts(c);
    if (!chosen.length) return;
    setThinking(true);
    try {
      // Fresh price and stock, then the normal add-to-cart, one pack at a time.
      const products = await catalogApi.byIds(storeId, chosen.map((d) => d.choice!));
      for (const d of chosen) {
        const p = products.find((x) => x.id === d.choice);
        if (!p) continue;
        for (let i = 0; i < Math.min(d.packs, MAX_PER_LINE); i++) add(p, storeId);
      }
      await Promise.all(Object.entries(Assistant.decisions(c)).map(([id, status]) => aiApi.decide(id, status).catch(() => {})));
      const done = Assistant.added(c);
      // Something that goes with it (the customer's own pairing first; fixed rules, not AI).
      const related = await preferencesApi.related(storeId, chosen.map((d) => d.choice!), 1).catch(() => []);
      const rel = related[0];
      const item = rel ? (await catalogApi.byIds(storeId, [rel.product_id]).catch(() => []))[0] : undefined;
      if (rel && item && item.available > 0) {
        const forProduct = products.find((p) => p.id === rel.for_product_id);
        const offer: Offer = { product_id: item.id, name: item.name, unit: item.unit_label, price: item.price, for_product_id: rel.for_product_id, for_name: forProduct?.name ?? null, kind: rel.kind, reason: rel.reason };
        await respond(Assistant.offerItem(done.conv, offer), done.say);
      } else {
        await respond(done);
      }
    } catch (e) {
      setError(describeAiError(e));
    } finally {
      setThinking(false);
    }
  }

  async function addOffer() {
    const o = convRef.current.offer;
    if (!o) return;
    const [p] = await catalogApi.byIds(storeId, [o.product_id]).catch(() => []);
    if (p && p.available > 0) add(p, storeId);
    await respond(Assistant.offerAdded(convRef.current));
  }

  async function savePairing() {
    const o = convRef.current.offer;
    if (!o?.for_product_id) return;
    try {
      // The customer's own choice, saved under their name (not by the AI).
      await preferencesApi.setPairing(o.for_product_id, o.product_id, true);
      await respond(Assistant.pairingSaved(convRef.current));
    } catch (e) {
      setError(describeAiError(e));
    }
  }

  function sendTyped(e?: React.FormEvent) {
    e?.preventDefault();
    const text = typed.trim();
    if (!text) return;
    setTyped("");
    handsFree.current = false;
    void respond(Assistant.heard(convRef.current, text));
  }

  async function photo(kind: "list" | "product", file: File | undefined) {
    if (!file) return;
    setError(null);
    setThinking(true);
    try {
      const image = await readPhoto(file);
      if (kind === "list") {
        const r = await aiApi.listPhotoToOrder(storeId, image);
        handsFree.current = false;
        await respond(Assistant.received(convRef.current, r.output, r.recommendation_id));
      } else {
        const r = await aiApi.photoSearch(storeId, image, lang);
        setPhotoResult({ id: r.recommendation_id, output: r.output, used: false });
      }
    } catch (e) {
      setError(describeAiError(e));
    } finally {
      setThinking(false);
    }
  }

  // Opened by "Hey RATION" (with what was said after it), or to listen straight away.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !voiceOn) return;
    const say = params.get("say");
    const listenNow = params.get("listen") === "1";
    const t = setTimeout(() => {
      started.current = true;
      if (say) {
        handsFree.current = true;
        void respond(Assistant.heard(convRef.current, say));
      } else if (listenNow) startListening();
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOn]);

  const p = phrasesFor(lang);
  const drafts = conv.drafts;
  const showLines = drafts.some((d) => d.line.status !== "missing") && conv.stage !== "offering" && conv.stage !== "pairing";
  const total = Assistant.draftTotal(conv);
  const chosenCount = Assistant.chosenDrafts(conv).length;
  const dir = language.rtl ? "rtl" : undefined;
  const tap = (i: number, productId: string | null) => {
    const next = Assistant.choose(convRef.current, i, productId);
    if (convRef.current.stage === "asking" && convRef.current.asking === i) {
      handsFree.current = false;
      void respond(Assistant.afterTap(next));
    } else update(next);
  };

  if (!voiceOn) {
    return (
      <Card className="mt-6 space-y-2">
        <h1 className="text-xl font-bold">The assistant is not available</h1>
        <p className="text-sm text-muted">Search for items, or paste your list on the shopping list page.</p>
      </Card>
    );
  }

  return (
    <div className="max-w-2xl space-y-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Shopping assistant</h1>
        <AssistantLanguageSelect />
      </div>
      <AiLabel>
        AI understands what you say{section === "b2b" && store ? ` and finds it at ${store.name}` : " and finds it at your store"}. Prices and stock come from the store. Nothing goes in your cart until you say yes or press Add to cart.
      </AiLabel>

      <section aria-label="Conversation" className="space-y-2">
        {conv.turns.length === 0 ? <p className="text-muted" dir={dir} lang={lang}>{p.greet}</p> : null}
        {conv.turns.slice(-8).map((t, i) => (
          <div key={i} className={`max-w-[92%] rounded-2xl px-3 py-2 ${t.from === "customer" ? "ml-auto bg-primary-tint" : "border border-border bg-surface"}`}>
            <p className="text-xs text-muted">{t.from === "customer" ? "You" : "RATION"}</p>
            <p dir={dir} lang={lang} aria-live={t.from === "ration" ? "polite" : undefined}>{t.text}</p>
          </div>
        ))}
      </section>
      {thinking ? <p className="text-sm text-muted" role="status">Finding your items…</p> : null}
      {notice ? <p className="text-sm text-gold-text" role="status">{notice}</p> : null}
      {error ? (
        <div className="space-y-1">
          <p className="text-sm text-danger" role="alert">{error}</p>
          {failedText ? <a className="text-sm text-primary underline" href={`/search?q=${encodeURIComponent(failedText)}`}>Search for “{failedText.slice(0, 40)}”</a> : null}
        </div>
      ) : null}

      {showLines ? (
        <Card className="space-y-3">
          <h2 className="font-semibold">What I understood</h2>
          <ul className="divide-y divide-border">
            {drafts.map((d, i) => {
              if (d.line.status === "missing") return null;
              const chosen = d.line.candidates.find((c) => c.product_id === d.choice);
              const open = editing === i || (conv.stage === "asking" && conv.asking === i);
              return (
                <li key={i} className={`space-y-2 py-3 ${d.skipped ? "opacity-50" : ""}`}>
                  <p className="flex items-center gap-2 text-sm">
                    {d.line.ai ? <span className="rounded bg-accent px-1 text-[10px] font-bold text-ink">AI</span> : null}
                    <span className="flex-1 text-muted">“{d.line.as_said}”</span>
                    {!d.skipped ? <button type="button" className="text-sm font-semibold text-primary" onClick={() => setEditing(open ? null : i)} aria-label={`Edit ${d.line.as_said}`}>{open ? "Done" : "Edit"}</button> : null}
                  </p>
                  {d.skipped ? (
                    <p className="text-sm">Left out. <button type="button" className="text-primary underline" onClick={() => tap(i, d.line.candidates.find((c) => c.available)?.product_id ?? null)}>Put back</button></p>
                  ) : chosen && !open ? (
                    <p className="font-semibold">{d.packs} × {Assistant.productLabel(chosen)} · {chosen.unit} · {formatInr(chosen.price * d.packs)}{d.line.why === "usual" ? <span className="text-sm font-normal text-muted"> (your usual)</span> : null}</p>
                  ) : (
                    <fieldset className="space-y-1">
                      <legend className="sr-only">Which item for {d.line.as_said}</legend>
                      {d.line.candidates.map((c, k) => (
                        <label key={c.product_id} className={`flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm ${d.choice === c.product_id ? "bg-primary-tint" : ""} ${c.available ? "" : "opacity-60"}`}>
                          <input type="radio" name={`line-${i}`} disabled={!c.available} checked={d.choice === c.product_id} onChange={() => tap(i, c.product_id)} />
                          <span className="flex-1">{k + 1}. {Assistant.productLabel(c)} <span className="text-muted">· {c.unit}{c.usual ? " · your usual" : ""}</span></span>
                          <span className="font-semibold">{c.available ? formatInr(c.price) : "Out of stock"}</span>
                        </label>
                      ))}
                      <button type="button" className="min-h-11 px-2 text-sm text-muted" onClick={() => tap(i, null)}>Leave this out</button>
                    </fieldset>
                  )}
                  {chosen && !d.skipped ? (
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-muted">Packs</span>
                      <Button size="sm" variant="secondary" aria-label={`Fewer packs of ${chosen.name}`} onClick={() => update(Assistant.setPacks(convRef.current, i, d.packs - 1))}>−</Button>
                      <span aria-live="polite" className="w-6 text-center">{d.packs}</span>
                      <Button size="sm" variant="secondary" aria-label={`More packs of ${chosen.name}`} onClick={() => update(Assistant.setPacks(convRef.current, i, d.packs + 1))}>+</Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {chosenCount ? <p className="font-semibold">Total {formatInr(total)}</p> : null}
          {section === "b2b" && store && store.min_order_amount > subtotal + total ? <p className="text-sm text-muted">This shop&apos;s minimum order is {formatInr(store.min_order_amount)}.</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!chosenCount || conv.stage === "asking"} loading={thinking} onClick={() => void addToCart()} title="Accept: puts these items in your cart">Add to cart{chosenCount ? ` (${chosenCount})` : ""}</Button>
            <Button variant="ghost" onClick={() => void cancelAll()} title="Nothing is added">Reject</Button>
          </div>
        </Card>
      ) : null}

      {conv.offer && (conv.stage === "offering" || conv.stage === "pairing") ? (
        <Card className="space-y-2">
          <p className="text-sm text-muted">{conv.offer.reason}</p>
          <p className="font-semibold">{conv.offer.name} · {conv.offer.unit} · {formatInr(conv.offer.price)}</p>
          {conv.stage === "offering" ? (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void respond({ conv: convRef.current, say: null, action: { kind: "add_offer" } })}>Add</Button>
              <Button size="sm" variant="ghost" onClick={() => void respond(Assistant.heard(convRef.current, "no"))}>No, thanks</Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => void savePairing()}>Always suggest with {conv.offer.for_name ?? "it"}</Button>
              <Button size="sm" variant="ghost" onClick={() => void respond(Assistant.heard(convRef.current, "no"))}>No</Button>
            </div>
          )}
        </Card>
      ) : null}

      {photoResult ? (
        <AiResults
          storeId={storeId}
          note={photoResult.output.what}
          ids={photoResult.output.product_ids}
          onAdded={() => {
            if (photoResult.id && !photoResult.used) void aiApi.decide(photoResult.id, "accepted").catch(() => {});
            setPhotoResult({ ...photoResult, used: true });
          }}
          onReject={() => {
            if (photoResult.id && !photoResult.used) void aiApi.decide(photoResult.id, "rejected").catch(() => {});
            setPhotoResult(null);
          }}
        />
      ) : null}

      <Card className="sticky bottom-4 space-y-3">
        {micNotice ? <MicNotice onOk={() => { useVoice.getState().setMicNoticeSeen(); setMicNotice(false); startListening(); }} onCancel={() => setMicNotice(false)} /> : null}
        {listening || heardText ? <p className="rounded-lg bg-surface-muted p-2 text-lg" aria-live="polite" dir={dir} lang={lang}>{heardText || "Listening…"}</p> : null}
        <div className="flex items-center gap-3">
          {mic ? (
            <button
              type="button"
              onClick={() => (listening ? stopListening() : startListening())}
              className={`grid h-20 w-20 shrink-0 place-items-center rounded-full text-white shadow-md ${listening ? "bg-danger" : "bg-primary hover:bg-primary-dark"}`}
              aria-label={listening ? "Stop listening" : `Talk to RATION in ${language.name}`}
              aria-pressed={listening}
            >
              <svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                {listening ? <rect x="6" y="6" width="12" height="12" rx="2" /> : <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z" />}
              </svg>
            </button>
          ) : null}
          <form onSubmit={sendTyped} className="flex flex-1 flex-col gap-1">
            <label htmlFor="assistant-text" className="text-sm font-semibold">{mic ? (listening ? "Listening… press to stop" : "Press the microphone, or type") : "Type what you want"}</label>
            <div className="flex gap-2">
              <input id="assistant-text" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={600} dir={dir}
                placeholder="1 kg tomatoes, 2 packets of milk" className="h-11 flex-1 rounded-xl border border-border bg-surface px-3 text-[15px] outline-none focus:border-primary" />
              <Button type="submit" disabled={!typed.trim()}>Send</Button>
            </div>
          </form>
        </div>
        {listPhotoOn || productPhotoOn ? (
          <div className="flex flex-wrap gap-3 text-sm">
            {listPhotoOn ? (
              <label className="cursor-pointer rounded-xl border border-primary px-3 py-2 font-semibold text-primary">
                Photo of a list
                <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => { void photo("list", e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            ) : null}
            {productPhotoOn ? (
              <label className="cursor-pointer rounded-xl border border-primary px-3 py-2 font-semibold text-primary">
                Photo of a product
                <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => { void photo("product", e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            ) : null}
          </div>
        ) : null}
        <p className="text-xs text-muted">Photos are read by AI and not kept. Leave out phone numbers and addresses. <a href="/assistant/help" className="text-primary underline">How the assistant works</a></p>
      </Card>
    </div>
  );
}
