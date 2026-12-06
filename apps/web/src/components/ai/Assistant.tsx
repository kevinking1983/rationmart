"use client";

import {
  Assistant,
  LANGUAGE_CHOICE_SHOWN,
  OFFERED_LANGUAGES,
  type AssistCard,
  type AssistData,
  type AssistEffects,
  type AssistantLang,
  type AssistantStep,
  assistantLanguage,
  type Conversation,
  describeAiError,
  describeOrderError,
  Intents,
  type Offer,
  type PhotoSearchResult,
  phrasesFor,
} from "@ration/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatInr, SMALL_ORDER_FEE } from "@ration/shared";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AiLabel } from "@/components/ai";
import { AiResults, MicNotice, readPhoto } from "@/components/ai/AiResults";
import { AssistantCard } from "@/components/ai/AssistantCard";
import { ReportAi } from "@/components/ai/ReportAi";
import { AiBadge, Button, Card } from "@/components/ui";
import { addressesApi, aiApi, catalogApi, couponsApi, ordersApi, preferencesApi, pricingApi, profileApi, queryKeys, supportApi, uspApi } from "@/lib/api";
import { canListen, hasVoiceFor, listen, speak, stopSpeaking } from "@/lib/speech";
import { walletApi } from "@/lib/wallet";
import { useAuth } from "@/stores/auth";
import { MAX_PER_LINE, selectSubtotal, useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { switchWakeOn, useAssistantLang, useMicBusy, useVoice } from "@/stores/voice";
import { word } from "@ration/shared/src/words";

const { WAKE_WORD } = Assistant;

const ASKING_STAGES = new Set(["asking", "confirming", "offering", "pairing", "card"]);

/** The assistant's language: listening, speaking and its questions use it. */
export function AssistantLanguageSelect({ id = "assistant-lang" }: { id?: string }) {
  const lang = useAssistantLang();
  const chosen = useVoice((s) => s.lang);
  const setLang = useVoice((s) => s.setLang);
  return (
    <select id={id} aria-label={word("common.assistantLanguage")} value={chosen ?? ""} onChange={(e) => setLang((e.target.value || null) as AssistantLang | null)}
      className="h-9 rounded-lg border border-primary-ink bg-card px-2 text-sm font-semibold text-primary-ink">
      <option value="">{word("ai.sameAsMyBrowser")}{assistantLanguage(lang).native})</option>
      {OFFERED_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.native} · {l.name}</option>)}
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
  const wakeOn = useVoice((s) => s.wake);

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
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const located = useLocation((s) => !!s.location);
  const setVoiceLang = useVoice((s) => s.setLang);
  // Items the customer asked to be told about that are back here (their own "tell me when it is back").
  const alerts = useQuery({ queryKey: ["stock-alerts", userId], queryFn: preferencesApi.stockAlerts, enabled: !!userId && voiceOn });
  const backHere = (alerts.data ?? []).filter((a) => a.back && a.store_id === storeId);

  /** The customer's own data for the assistant's answers, read with their session (never sent to the AI). */
  const assistData = (): AssistData => ({
    section,
    store,
    located,
    cart: Object.values(useCart.getState().lines).map((l) => ({ product_id: l.productId, name: l.name, unit_label: l.unit_label, quantity: l.quantity, price: l.price })),
    couponCode: useCart.getState().couponCode,
    smallOrderFee: SMALL_ORDER_FEE,
    // pricing build (0141): the store's fees and minimum, from Pricing and margins.
    feeRules: async () => (store ? pricingApi.forStore(store.id) : null),
    orders: ordersApi.list,
    products: (ids) => catalogApi.byIds(storeId, ids),
    walletBalance: async () => (userId ? (await profileApi.get(userId))?.wallet_balance ?? 0 : 0),
    walletTransactions: profileApi.walletTransactions,
    // The Wallet switch (0114): while Off the assistant never mentions the wallet.
    walletOn: walletApi.isOn,
    tickets: supportApi.mine,
    coupons: () => couponsApi.list(storeId || null, useLocation.getState().location?.pincode || null),
    addresses: addressesApi.list,
    preferences: preferencesApi.get,
    plan: () => uspApi.plan.get(section),
    planSuggest: (budget, people) => uspApi.plan.suggest(storeId, budget, people),
    freshness: (productId) => uspApi.freshness(storeId, productId),
    related: (ids) => preferencesApi.related(storeId, ids, 4),
    complaintWindowHours: async () => (await supportApi.settings()).complaint_window_hours,
  });

  /** What the customer's own buttons do: accepting a card goes through these, never anything else. */
  const effects: AssistEffects = {
    setCartQuantity: (productId, quantity) => {
      const cart = useCart.getState();
      const line = cart.lines[productId];
      if (!line) return;
      if (quantity <= 0) return cart.remove(productId);
      for (let i = line.quantity; i < quantity; i++) useCart.getState().increment(productId);
      for (let i = line.quantity; i > quantity; i--) useCart.getState().decrement(productId);
    },
    applyCoupon: (code) => useCart.getState().setCoupon(code),
    chooseAddress: (address) => useLocation.getState().selectSavedAddress(address),
    savePreferences: async (prefs) => {
      await preferencesApi.save(prefs);
      void qc.invalidateQueries({ queryKey: queryKeys.preferences(userId) });
    },
    stockAlert: async (sid, productId) => {
      await preferencesApi.stockAlert(sid, productId, true);
      void alerts.refetch();
    },
    setPairing: (productId, suggestId) => preferencesApi.setPairing(productId, suggestId, true),
    setLanguage: (code) => setVoiceLang(code),
    rateOrder: (orderId, rating) => ordersApi.rate(orderId, rating),
    sendTicket: async (input) => {
      // No answer from the assistant: the refund goes back to how the customer paid, and support asks (0114).
      const id = await supportApi.create(userId, input);
      void qc.invalidateQueries({ queryKey: queryKeys.myTickets(userId) });
      return id;
    },
    openCheckout: (pay) => {
      useCart.getState().setPrefillPay(pay);
      router.push("/checkout");
    },
  };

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
  // The microphone is this page's while it is open (listening for "Mira" waits).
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
        setNotice(word("ai.thisBrowserHasNo", { name: language.name }));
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
      setError(word("ai.thisBrowserCannotListenType"));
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
          e === "no-speech" ? word("ai.iDidNotHear")
          : e === "not-allowed" ? word("ai.allowTheMicrophoneFor")
          : e === "language-not-supported" ? word("ai.thisBrowserCannotListen", { name: language.name })
          : e === "network" ? word("ai.listeningNeedsTheInternet")
          : word("ai.listeningStoppedPressThe"),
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
      if (speakOn && handsFree.current && ASKING_STAGES.has(step.conv.stage) && step.action.kind === "none" && document.visibilityState === "visible") startListening();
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
      case "resolve":
        return resolveIntent(action.order, action.recommendationId);
      case "accept_card":
        return acceptCard();
      case "reject_card":
        return rejectCard();
    }
  }

  /** Anything beyond adding items: answered from RATION's data with the customer's own session. */
  async function resolveIntent(order: Parameters<typeof Intents.resolve>[1], recommendationId: string | null) {
    setThinking(true);
    try {
      await respond(Assistant.resolved(convRef.current, await Intents.resolve(lang, order, recommendationId, assistData())));
    } catch (e) {
      setError(describeAiError(e));
    } finally {
      setThinking(false);
    }
  }

  async function acceptCard() {
    const c = convRef.current.card;
    if (!c) return;
    setThinking(true);
    setError(null);
    try {
      const said = await Intents.applyCard(c, lang, effects);
      if (c.recommendationId) void aiApi.decide(c.recommendationId, "edited" in c && c.edited ? "edited" : "accepted").catch(() => {});
      await respond(Assistant.cardDone(convRef.current, said));
    } catch (e) {
      setError(describeOrderError(e));
    } finally {
      setThinking(false);
    }
  }

  async function rejectCard() {
    const c = convRef.current.card;
    if (c?.recommendationId) void aiApi.decide(c.recommendationId, "rejected").catch(() => {});
    await respond(Assistant.cardRejected(convRef.current));
  }

  /** A product on a card: the customer's own Add, through the normal add-to-cart path. */
  async function addFromCard(productId: string) {
    const c = convRef.current.card;
    const [p] = await catalogApi.byIds(storeId, [productId]).catch(() => []);
    if (!p || p.available <= 0) return;
    add(p, storeId, { from: "mira" });
    setNotice(word("common.addedToYourCart", { name: p.name }));
    if (c?.recommendationId && !usedCards.current.has(c.recommendationId)) {
      usedCards.current.add(c.recommendationId);
      void aiApi.decide(c.recommendationId, "accepted").catch(() => {});
    }
  }
  const usedCards = useRef(new Set<string>());

  async function readText(text: string) {
    setThinking(true);
    setError(null);
    setFailedText(null);
    try {
      const r = await aiApi.voiceOrder(storeId, text, { lang, section });
      if (r.output.ai_unavailable) setNotice(word("common.theAiCouldNot"));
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
        for (let i = 0; i < Math.min(d.packs, MAX_PER_LINE); i++) add(p, storeId, { from: "mira" });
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
    if (p && p.available > 0) add(p, storeId, { from: "mira" });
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

  // Opened by "Mira" (with what was said after it), or to listen straight away.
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
        <h1 className="text-xl font-bold">{word("common.theAssistantIsNot")}</h1>
        <p className="text-sm text-muted">{word("ai.searchForItemsOr")}</p>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-display font-black">{word("ai.talkToUs")}<AiBadge /></h1>
        {LANGUAGE_CHOICE_SHOWN ? <AssistantLanguageSelect /> : null}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-box bg-sunken p-3">
          <p className="text-body font-extrabold">{word("common.tapAndTalk")}</p>
          <p className="text-small text-muted">{mic ? word("common.tapTheMicTo") : word("ai.thisBrowserCannotListenTypeBelow")}</p>
        </div>
        <div className="rounded-box bg-mint p-3">
          <p className="text-body font-extrabold">{word("common.justSayIt")}</p>
          <p className="text-small text-muted">{word("ai.say")}{WAKE_WORD}{word("ai.whileRationmartIsOpen")}</p>
          {mic ? (
            <label className="mt-1.5 flex cursor-pointer items-center gap-2 text-small font-bold text-primary-ink">
              <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={wakeOn} onChange={(e) => void (async () => {
                if (!e.target.checked) return useVoice.getState().setWake(false);
                const problem = await switchWakeOn(canListen());
                if (problem) setError(problem);
              })()} />
              {wakeOn ? word("ai.onItListensWhile") : word("ai.switchItOn")}
            </label>
          ) : null}
        </div>
      </div>
      <AiLabel>
        {word("common.aiUnderstandsWhatYou")}{section === "b2b" && store ? word("common.andFindsItAt2", { name: store.name }) : word("common.andFindsItAt")}{word("ai.pricesStockOrdersAnd")}
      </AiLabel>

      {backHere.length ? (
        <Card className="space-y-2">
          <h2 className="font-semibold">{word("common.backInStock")}</h2>
          <ul className="space-y-1 text-sm">
            {backHere.map((a) => (
              <li key={a.product_id} className="flex min-h-11 items-center gap-2">
                <span className="flex-1">{a.name} <span className="text-muted">· {a.unit_label}</span></span>
                <Button size="sm" variant="secondary" onClick={() => void (async () => { await addFromCard(a.product_id); await preferencesApi.stockAlert(storeId, a.product_id, false).catch(() => {}); void alerts.refetch(); })()}>{word("common.add2")}</Button>
                <Button size="sm" variant="ghost" onClick={() => void preferencesApi.stockAlert(storeId, a.product_id, false).then(() => alerts.refetch())}>{word("common.remove")}</Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <section aria-label={word("common.conversation")} className="space-y-2">
        {conv.turns.length === 0 ? <p className="text-muted" dir={dir} lang={lang}>{p.greet}</p> : null}
        {conv.turns.slice(-8).map((t, i, shownTurns) => {
          // Every answer can be reported (0112); the latest one carries the AI suggestion behind it.
          const at = conv.turns.length - shownTurns.length + i;
          const latest = at === conv.turns.length - 1 || conv.turns.slice(at + 1).every((x) => x.from === "customer");
          return (
            <div key={at} className={`max-w-[88%] rounded-box px-3 py-2 ${t.from === "customer" ? "ml-auto bg-primary text-on-primary" : "border border-line bg-card"}`}>
              <p className={`text-small ${t.from === "customer" ? "text-on-primary-muted" : "text-muted"}`}>{t.from === "customer" ? word("common.you") : word("common.rationmart")}</p>
              <p dir={dir} lang={lang} aria-live={t.from === "ration" ? "polite" : undefined}>{t.text}</p>
              {t.from === "ration" ? (
                <ReportAi className="mt-1" feature="voice_order" answer={t.text} asked={Assistant.askedBefore(conv, at)}
                  recommendationId={latest ? Assistant.latestRecommendationId(conv) : null} />
              ) : null}
            </div>
          );
        })}
      </section>
      {thinking ? <p className="text-sm text-muted" role="status">{word("ai.findingYourItems")}</p> : null}
      {notice ? <p className="text-sm text-gold-ink" role="status">{notice}</p> : null}
      {error ? (
        <div className="space-y-1">
          <p className="text-sm text-danger-ink" role="alert">{error}</p>
          {failedText ? <a className="text-sm text-primary-ink underline" href={`/search?q=${encodeURIComponent(failedText)}`}>{word("ai.searchFor")}{failedText.slice(0, 40)}”</a> : null}
        </div>
      ) : null}

      {showLines ? (
        <Card className="space-y-3">
          <h2 className="font-semibold">{word("common.whatIUnderstood")}</h2>
          <ul className="divide-y divide-line-soft">
            {drafts.map((d, i) => {
              if (d.line.status === "missing") return null;
              const chosen = d.line.candidates.find((c) => c.product_id === d.choice);
              const open = editing === i || (conv.stage === "asking" && conv.asking === i);
              return (
                <li key={i} className={`space-y-2 py-3 ${d.skipped ? "opacity-50" : ""}`}>
                  <p className="flex items-center gap-2 text-sm">
                    {d.line.ai ? <AiBadge /> : null}
                    <span className="flex-1 text-muted">“{d.line.as_said}”</span>
                    {!d.skipped ? <button type="button" className="text-sm font-semibold text-primary-ink" onClick={() => setEditing(open ? null : i)} aria-label={word("common.edit2", { as_said: d.line.as_said })}>{open ? word("common.done") : word("common.edit")}</button> : null}
                  </p>
                  {d.skipped ? (
                    <p className="text-sm">{word("common.leftOut")}<button type="button" className="text-primary-ink underline" onClick={() => tap(i, d.line.candidates.find((c) => c.available)?.product_id ?? null)}>{word("common.putBack")}</button></p>
                  ) : chosen && !open ? (
                    <p className="font-semibold">{d.packs} × {Assistant.productLabel(chosen)} · {chosen.unit} · {formatInr(chosen.price * d.packs)}{d.line.why === "usual" ? <span className="text-sm font-normal text-muted">{word("ai.yourUsual")}</span> : null}</p>
                  ) : (
                    <fieldset className="space-y-1">
                      <legend className="sr-only">{word("ai.whichItemFor")}{d.line.as_said}</legend>
                      {d.line.candidates.map((c, k) => (
                        <label key={c.product_id} className={`flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm ${d.choice === c.product_id ? "bg-mint" : ""} ${c.available ? "" : "opacity-60"}`}>
                          <input type="radio" name={`line-${i}`} disabled={!c.available} checked={d.choice === c.product_id} onChange={() => tap(i, c.product_id)} />
                          <span className="flex-1">{k + 1}. {Assistant.productLabel(c)} <span className="text-muted">· {c.unit}{c.usual ? word("common.yourUsual") : ""}</span></span>
                          <span className="font-semibold">{c.available ? formatInr(c.price) : word("common.outOfStock2")}</span>
                        </label>
                      ))}
                      <button type="button" className="min-h-11 px-2 text-sm text-muted" onClick={() => tap(i, null)}>{word("ai.leaveThisOut")}</button>
                    </fieldset>
                  )}
                  {chosen && !d.skipped ? (
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-muted">{word("common.packs2")}</span>
                      <Button size="sm" variant="secondary" aria-label={word("common.fewerPacksOf", { name: chosen.name })} onClick={() => update(Assistant.setPacks(convRef.current, i, d.packs - 1))}>−</Button>
                      <span aria-live="polite" className="w-6 text-center">{d.packs}</span>
                      <Button size="sm" variant="secondary" aria-label={word("common.morePacksOf", { name: chosen.name })} onClick={() => update(Assistant.setPacks(convRef.current, i, d.packs + 1))}>+</Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {chosenCount ? <p className="font-semibold">{word("common.total2")}{formatInr(total)}</p> : null}
          {section === "b2b" && store && store.min_order_amount > subtotal + total ? <p className="text-sm text-muted">{word("common.thisShopSMinimum")}{formatInr(store.min_order_amount)}.</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!chosenCount || conv.stage === "asking"} loading={thinking} onClick={() => void addToCart()} title={word("common.acceptPutsTheseItems")}>{word("common.addToCart")}{chosenCount ? ` (${chosenCount})` : ""}</Button>
            <Button variant="ghost" onClick={() => void cancelAll()} title={word("common.nothingIsAdded")}>{word("common.reject")}</Button>
          </div>
        </Card>
      ) : null}

      {conv.offer && (conv.stage === "offering" || conv.stage === "pairing") ? (
        <Card className="space-y-2">
          <p className="text-sm text-muted">{conv.offer.reason}</p>
          <p className="font-semibold">{conv.offer.name} · {conv.offer.unit} · {formatInr(conv.offer.price)}</p>
          {conv.stage === "offering" ? (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void respond({ conv: convRef.current, say: null, action: { kind: "add_offer" } })}>{word("common.add2")}</Button>
              <Button size="sm" variant="ghost" onClick={() => void respond(Assistant.heard(convRef.current, "no"))}>{word("common.noThanks")}</Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => void savePairing()}>{word("ai.alwaysSuggestWith")}{conv.offer.for_name ?? word("common.it")}</Button>
              <Button size="sm" variant="ghost" onClick={() => void respond(Assistant.heard(convRef.current, "no"))}>{word("common.no")}</Button>
            </div>
          )}
        </Card>
      ) : null}

      {conv.card ? (
        <AssistantCard
          card={conv.card}
          lang={lang}
          rtl={language.rtl}
          busy={thinking}
          onAccept={() => { handsFree.current = false; void respond({ conv: convRef.current, say: null, action: { kind: "accept_card" } }); }}
          onReject={() => { handsFree.current = false; void respond({ conv: convRef.current, say: null, action: { kind: "reject_card" } }); }}
          onEdit={(c: AssistCard) => update(Assistant.editCard(convRef.current, c))}
          onAdd={(id) => void addFromCard(id)}
          onNotify={() => {
            const c = convRef.current.card;
            const next = c && c.kind === "products" ? Intents.notifyCard(lang, c, store?.name ?? "RationMart") : null;
            if (next) void respond(Assistant.resolved(convRef.current, { kind: "card", card: next, say: next.rows.join(" ") }));
          }}
        />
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
          report={{ feature: "photo_search", asked: word("common.aPhotoNotKept"), recommendationId: photoResult.id }}
          source={() => ({ from: "mira" })}
        />
      ) : null}

      <Card className="sticky bottom-4 space-y-3">
        {micNotice ? <MicNotice onOk={() => { useVoice.getState().setMicNoticeSeen(); setMicNotice(false); startListening(); }} onCancel={() => setMicNotice(false)} /> : null}
        {listening && heardText ? <p className="rounded-lg bg-sunken p-2 text-heading" aria-live="polite" dir={dir} lang={lang}>{heardText}</p> : null}
        {mic ? (
          <button
            type="button"
            onClick={() => (listening ? stopListening() : startListening())}
            className={`flex h-14 w-full cursor-pointer items-center justify-center gap-3 rounded-full bg-gold px-5 text-card-title font-extrabold text-on-gold shadow-md hover:brightness-95 sm:w-auto ${listening ? "animate-pulse" : ""}`}
            aria-label={listening ? word("common.listeningTapToStop") : word("ai.tapToTalkTo", { name: language.name })}
            aria-pressed={listening}
          >
            <span className="grid h-9 w-9 place-items-center rounded-full bg-on-gold/10" aria-hidden>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                {listening ? <rect x="7" y="7" width="10" height="10" rx="2" /> : <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z" />}
              </svg>
            </span>
            {listening ? word("common.listeningTapToStop2") : word("common.tapToTalk")}
          </button>
        ) : null}
        <div className="flex items-center gap-3">
          <form onSubmit={sendTyped} className="flex flex-1 flex-col gap-1">
            <label htmlFor="assistant-text" className="text-label font-bold">{mic ? word("ai.orTypeIt") : word("common.typeWhatYouWant")}</label>
            <div className="flex gap-2">
              <input id="assistant-text" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={600} dir={dir}
                placeholder={word("ai.n1KgTomatoesWhere")} className="h-11 flex-1 rounded-xl border border-line bg-card px-3 text-[15px] outline-none focus:border-primary-ink" />
              <Button type="submit" disabled={!typed.trim()}>{word("common.send")}</Button>
            </div>
          </form>
        </div>
        {listPhotoOn || productPhotoOn ? (
          <div className="flex flex-wrap gap-3 text-sm">
            {listPhotoOn ? (
              <label className="cursor-pointer rounded-xl border border-primary-ink px-3 py-2 font-semibold text-primary-ink">
                {word("ai.photoOfAList")}
                <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => { void photo("list", e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            ) : null}
            {productPhotoOn ? (
              <label className="cursor-pointer rounded-xl border border-primary-ink px-3 py-2 font-semibold text-primary-ink">
                {word("ai.photoOfAProduct")}
                <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => { void photo("product", e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            ) : null}
          </div>
        ) : null}
        <label className="flex cursor-pointer items-center gap-2.5 text-label">
          <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={speakOn} onChange={(e) => useVoice.getState().setSpeak(e.target.checked)} />
          {word("common.answerOutLoudAnd")}
        </label>
        <p className="text-xs text-muted">{word("ai.photosAreReadBy")}<a href="/assistant/help" className="text-primary-ink underline">{word("ai.howTheAssistantWorks")}</a></p>
      </Card>
    </div>
  );
}
