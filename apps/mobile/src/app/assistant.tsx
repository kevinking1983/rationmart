import Ionicons from "@expo/vector-icons/Ionicons";
import {
  Assistant,
  type AssistCard,
  type AssistData,
  type AssistEffects,
  type AssistantStep,
  assistantLanguage,
  LANGUAGE_CHOICE_SHOWN,
  type Conversation,
  createProfileApi,
  describeAiError,
  describeOrderError,
  Intents,
  type Offer,
  type PhotoSearchResult,
  phrasesFor,
} from "@ration/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatInr, SMALL_ORDER_FEE } from "@ration/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AiResults } from "@/components/assistant/AiResults";
import { ReportAi } from "@/components/assistant/ReportAi";
import { AssistantCard } from "@/components/assistant/AssistantCard";
import { LanguagePicker } from "@/components/assistant/LanguagePicker";
import { MIC_NOTICE, MicNotice } from "@/components/assistant/MicNotice";
import { Closing } from "@/components/product/Closing";
import { SmartHeader } from "@/components/smart/SmartHeader";
import { AiBadge, Button, Screen, Typography } from "@/components/ui";
import { aiApi, useAiFeature } from "@/lib/api/ai";
import { addressesApi } from "@/lib/api/addresses";
import { catalogApi } from "@/lib/api/catalog";
import { couponsApi } from "@/lib/api/coupons";
import { ordersApi } from "@/lib/api/orders";
import { preferencesApi } from "@/lib/api/preferences";
import { pricingApi } from "@/lib/api/pricing";
import { supportApi } from "@/lib/api/support";
import { uspApi } from "@/lib/api/usp";
import { walletApi } from "@/lib/api/wallet";
import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";
import { goBack } from "@/lib/nav";
import { PHOTO_WHY, pickPhoto } from "@/lib/photo";
import { askMicrophone, canListen, hasVoiceFor, listen, microphoneAllowed, speak, stopSpeaking } from "@/lib/speech";
import { MAX_PER_LINE, selectSubtotal, useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAssistantLang, useMicBusy, useVoice } from "@/stores/voice";
import { word } from "@ration/shared/src/words";

const ASKING_STAGES = new Set(["asking", "confirming", "offering", "pairing", "card"]);
const profileApi = createProfileApi(supabase);

/**
 * "Talk to us" (Smart ordering, mockup screen 2): tap to talk and tap to stop, or say "Mira" while
 * the app is open (a switch the customer turns on); type too, or show a photo. RATION finds the items
 * at your store and asks when something is unclear; it answers out loud and, when the customer ticks
 * it, keeps listening for the next item. You confirm, and only then do they go in your cart (the
 * normal add-to-cart path). Everything said is also shown on screen, marked AI with Report. The
 * conversation stays on this phone.
 */
export default function AssistantScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ say?: string; listen?: string }>();
  const voiceOn = useAiFeature("voice_order");
  // List photos only while "Reading list photos" is on (photo reading off for now, decided 25 Nov 2026):
  // the local model reads no photos, so a photo button would only fail. Switching that card on brings them back.
  const listToCartOn = useAiFeature("list_to_cart");
  const photoReadingOn = useAiFeature("photo_reading");
  const listPhotoOn = listToCartOn && photoReadingOn;
  const productPhotoOn = useAiFeature("photo_search");
  const store = useLocation((s) => s.store);
  const section = useLocation((s) => s.section);
  const add = useCart((s) => s.add);
  const subtotal = useCart(selectSubtotal);
  const lang = useAssistantLang();
  const language = assistantLanguage(lang);
  const followsPhone = useVoice((s) => s.lang === null);
  const setLang = useVoice((s) => s.setLang);
  const speakOn = useVoice((s) => s.speak);
  const wakeOn = useVoice((s) => s.wake);
  const keepListening = useVoice((s) => s.keepListening);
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
  const [picker, setPicker] = useState(false);
  const [micNotice, setMicNotice] = useState(false);
  const setMicNoticeSeen = useVoice((s) => s.setMicNoticeSeen);
  const stopRef = useRef<(() => void) | null>(null);
  const handsFree = useRef(false);
  const screenReader = useRef(false);
  const usedCards = useRef(new Set<string>());
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const located = useLocation((s) => !!s.location);
  // Items the customer asked to be told about that are back here (their own "tell me when it is back").
  const alerts = useQuery({ queryKey: ["stock-alerts", userId], queryFn: preferencesApi.stockAlerts, enabled: !!userId && voiceOn });
  const backHere = (alerts.data ?? []).filter((a) => a.back && a.store_id === store?.id);

  /** The customer's own data for the assistant's answers, read with their session (never sent to the AI). */
  const assistData = (storeId: string): AssistData => ({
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
      const line = useCart.getState().lines[productId];
      if (!line) return;
      if (quantity <= 0) return useCart.getState().remove(productId);
      for (let i = line.quantity; i < quantity; i++) useCart.getState().increment(productId);
      for (let i = line.quantity; i > quantity; i--) useCart.getState().decrement(productId);
    },
    applyCoupon: (code) => useCart.getState().setCoupon(code),
    chooseAddress: (address) => useLocation.getState().selectSavedAddress(address),
    savePreferences: async (prefs) => {
      await preferencesApi.save(prefs);
      void qc.invalidateQueries({ queryKey: ["preferences"] });
    },
    stockAlert: async (sid, productId) => {
      await preferencesApi.stockAlert(sid, productId, true);
      void alerts.refetch();
    },
    setPairing: (productId, suggestId) => preferencesApi.setPairing(productId, suggestId, true),
    setLanguage: (code) => setLang(code),
    rateOrder: (orderId, rating) => ordersApi.rate(orderId, rating),
    sendTicket: async (input) => {
      // No answer from the assistant: the refund goes back to how the customer paid, and support asks (0114).
      const id = await supportApi.create(userId, input);
      void qc.invalidateQueries({ queryKey: queryKeys.supportTickets(userId) });
      return id;
    },
    openCheckout: (pay) => {
      useCart.getState().setPrefillPay(pay);
      router.push("/cart");
    },
  };

  // The microphone is this screen's while it is open (listening for "Mira" waits).
  useEffect(() => takeMic(), [takeMic]);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then((on) => (screenReader.current = on));
  }, []);
  // A new language starts a new conversation in that language.
  useEffect(() => {
    const fresh = { ...Assistant.startConversation(lang), turns: convRef.current.turns };
    convRef.current = fresh;
    setConv(fresh);
  }, [lang]);

  function stopListening() {
    stopRef.current?.();
    stopRef.current = null;
    setListening(false);
  }

  // Leaving the app stops the microphone and the voice at once.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") {
        stopListening();
        void stopSpeaking();
      }
    });
    return () => {
      sub.remove();
      stopListening();
      void stopSpeaking();
    };
  }, []);

  // ----- speaking --------------------------------------------------------------------------
  async function sayAloud(text: string) {
      if (screenReader.current) {
        AccessibilityInfo.announceForAccessibility(text);
        return;
      }
      if (!speakOn) return;
      if (!(await hasVoiceFor(language.locale))) {
        if (!toldNoVoice.includes(lang)) {
          setNotice(word("assistant.thisPhoneHasNo", { name: language.name }));
          markToldNoVoice(lang);
        }
        return;
      }
      await speak(text, language.locale);
  }

  // ----- listening -------------------------------------------------------------------------
  async function startListening() {
    setError(null);
    // First time: say how speech becomes text, and listen only after the customer says OK. When
    // the microphone is still to be allowed, its why screen says it (one screen, not two).
    const noticeSeen = useVoice.getState().micNoticeSeen;
    if (!noticeSeen && (await microphoneAllowed())) {
      setMicNotice(true);
      return;
    }
    if (!canListen()) {
      setError(word("assistant.talkingNeedsTheNewest"));
      return;
    }
    const mic = await askMicrophone(MIC_NOTICE);
    if (mic !== "granted") {
      // "Not now" is no refusal: nothing to say. Blocked: the screen already offered "Open settings".
      if (mic === "denied" || mic === "blocked") setError(word("assistant.withoutTheMicrophoneType"));
      return;
    }
    if (!noticeSeen) setMicNoticeSeen();
    await stopSpeaking();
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
          e === "no-speech" ? word("assistant.iDidNotHear")
          : e === "language-not-supported" ? word("assistant.thisPhoneCannotListen", { name: language.name })
          : e === "not-allowed" ? word("assistant.theMicrophoneIsOff")
          : e === "network" ? word("assistant.listeningNeedsTheInternet")
          : word("assistant.listeningStoppedTapThe"),
        );
      },
    });
  }

  // ----- the conversation ------------------------------------------------------------------
  async function respond(step: AssistantStep, extraSaid: string | null = null): Promise<void> {
    const before = convRef.current;
      convRef.current = step.conv;
      setConv(step.conv);
      const said = [extraSaid, step.say].filter(Boolean).join(" ");
      const action = step.action;
      const s = convRef.current.stage;
      if (said) {
        await sayAloud(said);
        // Hands free: after a question, listen for the answer; with "keep listening" ticked, after every answer.
        const again = ASKING_STAGES.has(s) || useVoice.getState().keepListening;
        if (handsFree.current && again && action.kind === "none" && AppState.currentState === "active") void startListening();
      }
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
          router.push({ pathname: "/search", params: { q: action.query } });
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
    if (!store) return;
    setThinking(true);
    try {
      await respond(Assistant.resolved(convRef.current, await Intents.resolve(lang, order, recommendationId, assistData(store.id))));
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
    if (!store) return;
    const c = convRef.current.card;
    const [p] = await catalogApi.byIds(store.id, [productId]).catch(() => []);
    if (!p || p.available <= 0) return;
    add(p, store.id, { from: "mira" });
    setNotice(word("common.addedToYourCart", { name: p.name }));
    if (c?.recommendationId && !usedCards.current.has(c.recommendationId)) {
      usedCards.current.add(c.recommendationId);
      void aiApi.decide(c.recommendationId, "accepted").catch(() => {});
    }
  }

  async function readText(text: string) {
    if (!store) {
      setError(word("assistant.chooseYourDeliveryLocation"));
      return;
    }
    setThinking(true);
    setError(null);
    setFailedText(null);
    try {
      const r = await aiApi.voiceOrder(store.id, text, { lang, section });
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
    // Every suggestion was turned down: recorded as rejected, nothing added.
    const ids = Assistant.recommendationIds(c);
    await Promise.all(ids.map((id) => aiApi.decide(id, "rejected").catch(() => {})));
  }

  async function cancelAll() {
    const before = convRef.current;
    await rejectAll(before);
    await respond(Assistant.cancel(before));
  }

  async function addToCart() {
    const c = convRef.current;
    if (!store) return;
    const chosen = Assistant.chosenDrafts(c);
    if (!chosen.length) return;
    setThinking(true);
    try {
      // Fresh price and stock, then the normal add-to-cart, one pack at a time.
      const products = await catalogApi.byIds(store.id, chosen.map((d) => d.choice!));
      for (const d of chosen) {
        const p = products.find((x) => x.id === d.choice);
        if (!p) continue;
        for (let i = 0; i < Math.min(d.packs, MAX_PER_LINE); i++) add(p, store.id, { from: "mira" });
      }
      await Promise.all(Object.entries(Assistant.decisions(c)).map(([id, status]) => aiApi.decide(id, status).catch(() => {})));
      const done = Assistant.added(c);
      // Something that goes with it (the customer's own pairing first; fixed rules, not AI).
      const related = await preferencesApi.related(store.id, chosen.map((d) => d.choice!), 1).catch(() => []);
      const rel = related[0];
      const item = rel ? (await catalogApi.byIds(store.id, [rel.product_id]).catch(() => []))[0] : undefined;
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
    if (!o || !store) return;
    const [p] = await catalogApi.byIds(store.id, [o.product_id]).catch(() => []);
    if (p && p.available > 0) add(p, store.id, { from: "mira" });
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

  function sendTyped() {
    const text = typed.trim();
    if (!text) return;
    setTyped("");
    handsFree.current = false;
    void respond(Assistant.heard(convRef.current, text));
  }

  // ----- photos ----------------------------------------------------------------------------
  async function photo(kind: "list" | "product", from: "camera" | "library") {
    if (!store) return;
    setError(null);
    try {
      const picked = await pickPhoto(from, kind === "list" ? PHOTO_WHY.list : PHOTO_WHY.product);
      if (!picked) return;
      setThinking(true);
      const image = { media_type: picked.media_type, data: picked.data };
      if (kind === "list") {
        const r = await aiApi.listPhotoToOrder(store.id, image);
        handsFree.current = false;
        await respond(Assistant.received(convRef.current, r.output, r.recommendation_id));
      } else {
        const r = await aiApi.photoSearch(store.id, image, lang);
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
    if (started.current || !voiceOn || !store) return;
    // After the screen has opened (the microphone and the voice need it on screen).
    const t = setTimeout(() => {
      started.current = true;
      if (params.say) {
        handsFree.current = true;
        void respond(Assistant.heard(convRef.current, params.say));
      } else if (params.listen === "1") {
        void startListening();
      }
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.say, params.listen, voiceOn, store]);

  // ----- screen ----------------------------------------------------------------------------
  const p = phrasesFor(lang);
  const drafts = conv.drafts;
  const showLines = drafts.some((d) => d.line.status !== "missing") && conv.stage !== "offering" && conv.stage !== "pairing";
  const total = Assistant.draftTotal(conv);
  const chosenCount = Assistant.chosenDrafts(conv).length;
  const tap = (i: number, productId: string | null) => {
    const next = Assistant.choose(convRef.current, i, productId);
    if (convRef.current.stage === "asking" && convRef.current.asking === i) {
      handsFree.current = false;
      void respond(Assistant.afterTap(next));
    } else {
      convRef.current = next;
      setConv(next);
    }
  };
  const packs = (i: number, n: number) => {
    const next = Assistant.setPacks(convRef.current, i, n);
    convRef.current = next;
    setConv(next);
  };
  const [editing, setEditing] = useState<number | null>(null);

  if (!voiceOn) {
    return (
      <Screen edges={["top", "bottom"]} keyboard>
        <Typography variant="heading">{word("common.theAssistantIsNot")}</Typography>
        <Typography tone="muted">{word("assistant.searchForItemsOr")}</Typography>
        <Button title={word("common.search")} onPress={() => router.replace("/search")} />
        <Button title={word("common.back")} variant="ghost" onPress={() => goBack()} />
      </Screen>
    );
  }

  const stopTapped = () => {
    // Tapping stop ends hands-free listening until the customer taps the mic again.
    handsFree.current = false;
    stopListening();
  };

  return (
    <Screen padded={false} edges={["top", "bottom"]} keyboard>
      <SmartHeader
        title={word("common.talkToUs2")}
        right={LANGUAGE_CHOICE_SHOWN ? (
          <Pressable onPress={() => setPicker(true)} style={styles.lang} accessibilityRole="button" accessibilityLabel={word("common.languageChange", { name: language.name })}>
            <Ionicons name="language-outline" size={18} color={c.primaryInk} />
            <Typography variant="label" weight="semibold" tone="primary">{language.native}</Typography>
          </Pressable>
        ) : null}
      />

      <ScrollView contentContainerStyle={{ paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
        <View style={styles.scroll}>
          <View style={styles.introHead}>
            <Text style={styles.eyebrow}>{word("common.talkToUs")}</Text>
            <AiBadge />
          </View>
          <View style={styles.tiles}>
            <View style={styles.tile}>
              <Typography variant="label" weight="heavy">{word("common.tapAndTalk")}</Typography>
              <Typography variant="caption" tone="muted">{word("common.tapTheMicTo")}</Typography>
            </View>
            <Pressable style={[styles.tile, styles.tileMint]} onPress={() => router.push("/account/assistant")} accessibilityRole="button"
              accessibilityLabel={wakeOn ? word("assistant.justSayMiraWhile") : word("assistant.turnOnMiraIn")}>
              <Typography variant="label" weight="heavy">{word("common.justSayIt")}</Typography>
              <Typography variant="caption" tone="muted">{wakeOn ? word("assistant.miraWhileTheApp") : word("assistant.turnOnMiraTo")}</Typography>
            </Pressable>
          </View>
          <Typography variant="caption" tone="muted">
            {word("common.aiUnderstandsWhatYou")}{section === "b2b" && store ? word("common.andFindsItAt2", { name: store.name }) : word("common.andFindsItAt")}{word("assistant.pricesStockOrdersAnd")}
          </Typography>

          {backHere.length && store ? (
            <View style={styles.card}>
              <Typography variant="label" weight="heavy">{word("common.backInStock")}</Typography>
              {backHere.map((a) => (
                <View key={a.product_id} style={styles.row}>
                  <Typography variant="caption" style={{ flex: 1 }}>{a.name} · {a.unit_label}</Typography>
                  <Button title={word("common.add2")} size="sm" variant="secondary" onPress={() => void (async () => { await addFromCard(a.product_id); await preferencesApi.stockAlert(store.id, a.product_id, false).catch(() => {}); void alerts.refetch(); })()} />
                  <Button title={word("common.remove")} size="sm" variant="ghost" onPress={() => void preferencesApi.stockAlert(store.id, a.product_id, false).then(() => alerts.refetch())} />
                </View>
              ))}
            </View>
          ) : null}

          {conv.turns.length === 0 ? <View style={styles.theirs}><Text style={[styles.theirsText, language.rtl ? styles.rtl : undefined]}>{p.greet}</Text></View> : null}
          {conv.turns.slice(-8).map((t, i, shownTurns) => {
            // Every answer can be reported (0112); the latest one carries the AI suggestion behind it.
            const at = conv.turns.length - shownTurns.length + i;
            const latest = conv.turns.slice(at + 1).every((x) => x.from === "customer");
            const mine = t.from === "customer";
            return (
              <View key={at} style={mine ? styles.mine : styles.theirs}>
                <Text style={[mine ? styles.mineText : styles.theirsText, language.rtl ? styles.rtl : undefined]} accessibilityLiveRegion={mine ? "none" : "polite"}
                  accessibilityLabel={`${mine ? word("common.you") : word("common.rationmart")}: ${t.text}`}>{t.text}</Text>
                {mine ? null : (
                  <ReportAi feature="voice_order" answer={t.text} asked={Assistant.askedBefore(conv, at)}
                    recommendationId={latest ? Assistant.latestRecommendationId(conv) : null} />
                )}
              </View>
            );
          })}
          {thinking ? <ActivityIndicator color={c.primaryInk} accessibilityLabel={word("assistant.findingYourItems")} /> : null}
          {notice ? <Typography variant="caption" tone="gold" accessibilityLiveRegion="polite">{notice}</Typography> : null}
          {error ? (
            <View style={{ gap: 6 }}>
              <Typography tone="danger" accessibilityLiveRegion="assertive">{error}</Typography>
              {failedText ? <Button title={word("assistant.searchFor2", { value: failedText.slice(0, 40) })} variant="secondary" size="sm" onPress={() => router.push({ pathname: "/search", params: { q: failedText } })} /> : null}
            </View>
          ) : null}

          {showLines ? (
            <View style={styles.card}>
              <View style={styles.introHead}>
                <Typography variant="label" weight="heavy" style={{ flex: 1 }}>{word("common.whatIUnderstood")}</Typography>
                {drafts.some((d) => d.line.ai) ? <AiBadge /> : null}
              </View>
              {drafts.map((d, i) => {
                if (d.line.status === "missing") return null;
                const chosen = d.line.candidates.find((x) => x.product_id === d.choice);
                const open = editing === i || (conv.stage === "asking" && conv.asking === i);
                return (
                  <View key={i} style={[styles.line, d.skipped && { opacity: 0.5 }]}>
                    <View style={styles.row}>
                      <Typography variant="caption" tone="muted" style={{ flex: 1 }}>{word("common.from2")}{d.line.as_said}”</Typography>
                      {!d.skipped ? (
                        <Pressable onPress={() => setEditing(open ? null : i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={word("common.edit2", { as_said: d.line.as_said })}>
                          <Typography variant="caption" weight="semibold" tone="primary">{open ? word("common.done") : word("common.edit")}</Typography>
                        </Pressable>
                      ) : null}
                    </View>
                    {d.skipped ? (
                      <Pressable onPress={() => tap(i, d.line.candidates.find((x) => x.available)?.product_id ?? null)} accessibilityRole="button">
                        <Typography variant="caption">{word("common.leftOut")}<Typography variant="caption" tone="primary">{word("common.putBack")}</Typography></Typography>
                      </Pressable>
                    ) : chosen && !open ? (
                      <Typography weight="semibold">{d.packs} × {Assistant.productLabel(chosen)} · {chosen.unit} · {formatInr(chosen.price * d.packs)}{d.line.why === "usual" ? <Typography variant="caption" tone="muted">{word("assistant.yourUsual")}</Typography> : null}</Typography>
                    ) : (
                      <View accessibilityRole="radiogroup" style={styles.chips}>
                        {d.line.candidates.map((x, k) => {
                          const on = d.choice === x.product_id;
                          return (
                            <Pressable key={x.product_id} disabled={!x.available} onPress={() => tap(i, x.product_id)} style={[styles.choice, on && styles.choiceOn, !x.available && { opacity: 0.45 }]}
                              accessibilityRole="radio" accessibilityState={{ checked: on, disabled: !x.available }}
                              accessibilityLabel={`${k + 1}. ${Assistant.productLabel(x)}, ${x.unit}, ${x.available ? formatInr(x.price) : word("common.outOfStock3")}`}>
                              <Text style={styles.choiceText}>{k + 1}. {Assistant.productLabel(x)} {x.unit}{x.usual ? word("common.yourUsual") : ""} · {x.available ? formatInr(x.price) : word("common.soldOut")}</Text>
                            </Pressable>
                          );
                        })}
                        <Pressable onPress={() => tap(i, null)} style={styles.choice} accessibilityRole="button" accessibilityLabel={word("assistant.leaveOut", { as_said: d.line.as_said })}>
                          <Text style={styles.choiceText}>{word("common.skip")}</Text>
                        </Pressable>
                      </View>
                    )}
                    {chosen && !d.skipped ? (
                      <View style={styles.row}>
                        <Typography variant="caption" tone="muted">{word("common.packs2")}</Typography>
                        <Button title="−" size="sm" variant="secondary" accessibilityLabel={word("common.fewerPacksOf", { name: chosen.name })} onPress={() => packs(i, d.packs - 1)} />
                        <Typography accessibilityLiveRegion="polite">{d.packs}</Typography>
                        <Button title="+" size="sm" variant="secondary" accessibilityLabel={word("common.morePacksOf", { name: chosen.name })} onPress={() => packs(i, d.packs + 1)} />
                      </View>
                    ) : null}
                  </View>
                );
              })}
              {chosenCount ? <Typography weight="heavy">{word("common.total2")}{formatInr(total)}</Typography> : null}
              {section === "b2b" && store && store.min_order_amount > subtotal + total ? (
                <Typography variant="caption" tone="muted">{word("common.thisShopSMinimum")}{formatInr(store.min_order_amount)}.</Typography>
              ) : null}
              <Button title={word("assistant.addToCart", { value: chosenCount ? ` (${chosenCount})` : "" })} disabled={!chosenCount || conv.stage === "asking"} loading={thinking} onPress={() => void addToCart()} accessibilityHint={word("common.acceptPutsTheseItems")} />
              <Button title={word("common.reject")} variant="ghost" onPress={() => void cancelAll()} accessibilityHint={word("common.nothingIsAdded")} />
            </View>
          ) : null}

          {conv.offer && (conv.stage === "offering" || conv.stage === "pairing") ? (
            <View style={styles.card}>
              <Typography variant="caption" tone="muted">{conv.offer.reason}</Typography>
              <Typography weight="semibold">{conv.offer.name} · {conv.offer.unit} · {formatInr(conv.offer.price)}</Typography>
              {conv.stage === "offering" ? (
                <View style={styles.row}>
                  <Button title={word("common.add2")} size="sm" onPress={() => void respond({ conv: convRef.current, say: null, action: { kind: "add_offer" } })} />
                  <Button title={word("common.noThanks")} size="sm" variant="ghost" onPress={() => void respond(Assistant.heard(convRef.current, "no"))} />
                </View>
              ) : (
                <View style={styles.row}>
                  <Button title={word("assistant.alwaysSuggestWith", { value: conv.offer.for_name ?? word("common.it") })} size="sm" variant="secondary" onPress={() => void savePairing()} />
                  <Button title={word("common.no")} size="sm" variant="ghost" onPress={() => void respond(Assistant.heard(convRef.current, "no"))} />
                </View>
              )}
            </View>
          ) : null}

          {conv.card ? (
            <AssistantCard
              card={conv.card}
              lang={lang}
              rtl={language.rtl}
              busy={thinking}
              onAccept={() => { handsFree.current = false; void respond({ conv: convRef.current, say: null, action: { kind: "accept_card" } }); }}
              onReject={() => { handsFree.current = false; void respond({ conv: convRef.current, say: null, action: { kind: "reject_card" } }); }}
              onEdit={(card: AssistCard) => { const next = Assistant.editCard(convRef.current, card); convRef.current = next; setConv(next); }}
              onAdd={(id) => void addFromCard(id)}
              onNotify={() => {
                const card = convRef.current.card;
                const next = card && card.kind === "products" ? Intents.notifyCard(lang, card, store?.name ?? "RationMart") : null;
                if (next) void respond(Assistant.resolved(convRef.current, { kind: "card", card: next, say: next.rows.join(" ") }));
              }}
            />
          ) : null}

          {photoResult && store ? (
            <AiResults
              storeId={store.id}
              title={word("common.findByPhoto")}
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
        </View>
        {conv.turns.length === 0 ? <Closing title={word("common.howeverYouLikeTo")} /> : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
        {micNotice ? (
          <MicNotice
            onOk={() => {
              setMicNoticeSeen();
              setMicNotice(false);
              void startListening();
            }}
            onCancel={() => setMicNotice(false)}
          />
        ) : null}
        {listening || heardText ? (
          <Text style={[styles.heard, language.rtl ? styles.rtl : undefined]} accessibilityLiveRegion="polite" accessibilityLabel={word("assistant.heard", { heardText })}>
            {heardText || word("assistant.listening")}
          </Text>
        ) : null}
        <Pressable
          onPress={() => (listening ? stopTapped() : void startListening())}
          style={({ pressed }) => [styles.mic, listening && styles.micOn, pressed && { opacity: 0.88 }]}
          accessibilityRole="button"
          accessibilityLabel={listening ? word("common.listeningTapToStop") : word("common.tapToTalk")}
          accessibilityHint={listening ? word("assistant.stopsTheMicrophone") : word("assistant.listensIn", { name: language.name })}
          accessibilityState={{ busy: listening }}
        >
          <View style={styles.micIcon}><Ionicons name={listening ? "stop" : "mic"} size={20} color={c.onGold} /></View>
          <Text style={styles.micText}>{listening ? word("common.listeningTapToStop2") : word("common.tapToTalk")}</Text>
        </Pressable>
        <View style={styles.inputRow}>
          <TextInput
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={sendTyped}
            placeholder={word("assistant.orType1Kg")}
            placeholderTextColor={c.muted}
            style={[styles.input, language.rtl ? styles.rtl : undefined]}
            returnKeyType="send"
            accessibilityLabel={word("common.typeWhatYouWant")}
            maxLength={600}
          />
          {listPhotoOn ? (
            <Pressable onPress={() => void photo("list", "camera")} hitSlop={6} accessibilityRole="button" accessibilityLabel={word("assistant.photoOfAWritten")}>
              <Ionicons name="document-text-outline" size={21} color={c.primaryInk} />
            </Pressable>
          ) : null}
          {productPhotoOn ? (
            <Pressable onPress={() => void photo("product", "camera")} hitSlop={6} accessibilityRole="button" accessibilityLabel={word("assistant.photoOfAProduct")}>
              <Ionicons name="scan-outline" size={21} color={c.primaryInk} />
            </Pressable>
          ) : null}
          <Pressable onPress={sendTyped} hitSlop={8} accessibilityRole="button" accessibilityLabel={word("common.send")}>
            <Ionicons name="send" size={20} color={c.primaryInk} />
          </Pressable>
        </View>
        <Pressable
          onPress={() => {
            const on = !(speakOn && keepListening);
            useVoice.getState().setSpeak(on);
            useVoice.getState().setKeepListening(on);
          }}
          style={styles.tick}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: speakOn && keepListening }}
        >
          <Ionicons name={speakOn && keepListening ? "checkbox" : "square-outline"} size={22} color={c.primaryInk} />
          <Typography variant="caption" style={{ flex: 1 }}>{word("common.answerOutLoudAnd")}</Typography>
        </Pressable>
        {listPhotoOn || productPhotoOn ? <Typography variant="micro" tone="muted">{word("assistant.photosAreReadBy")}</Typography> : null}
      </View>

      <LanguagePicker visible={picker} value={lang} followsPhone={followsPhone} onChoose={(l) => setLang(l)} onClose={() => setPicker(false)} />
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    lang: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 40, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: c.primaryInk },
    scroll: { paddingHorizontal: 16, gap: 12 },
    introHead: { flexDirection: "row", alignItems: "center", gap: 8 },
    eyebrow: { color: c.mintInk, fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.6 },
    tiles: { flexDirection: "row", gap: 10 },
    tile: { flex: 1, borderRadius: t.radius.box, backgroundColor: c.sunken, padding: 12, gap: 2 },
    tileMint: { backgroundColor: c.mint },
    mine: { alignSelf: "flex-end", maxWidth: "88%", borderRadius: 16, borderBottomRightRadius: 4, backgroundColor: c.primary, paddingHorizontal: 14, paddingVertical: 10 },
    mineText: { color: c.onPrimary, fontSize: t.fs(14), lineHeight: t.fs(20) },
    theirs: { alignSelf: "flex-start", maxWidth: "92%", borderRadius: 16, borderBottomLeftRadius: 4, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
    theirsText: { color: c.ink, fontSize: t.fs(14), lineHeight: t.fs(20) },
    card: { gap: 8, padding: 14, borderRadius: t.radius.box, backgroundColor: c.card, borderWidth: 1, borderColor: c.line },
    line: { gap: 6, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    choice: { minHeight: t.fs(36), paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, justifyContent: "center" },
    choiceOn: { borderColor: c.primaryInk, borderWidth: 1.5, backgroundColor: c.mint },
    choiceText: { fontSize: t.fs(12), fontWeight: "700", color: c.ink },
    footer: { gap: 10, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.card },
    heard: { fontSize: t.fs(16), color: c.ink, padding: 10, borderRadius: t.radius.button, backgroundColor: c.sunken },
    mic: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 10, minHeight: t.fs(54), paddingLeft: 8, paddingRight: 20, borderRadius: 999, backgroundColor: c.gold },
    micOn: { alignSelf: "stretch" },
    micIcon: { width: t.fs(38), height: t.fs(38), borderRadius: 999, backgroundColor: c.cream, alignItems: "center", justifyContent: "center" },
    micText: { color: c.onGold, fontSize: t.fs(16), fontWeight: "800" },
    inputRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: t.touch, paddingHorizontal: 12, borderRadius: t.radius.card, borderWidth: 1, borderColor: c.line, backgroundColor: c.page },
    input: { flex: 1, fontSize: t.fs(14), color: c.ink, minHeight: t.touch },
    tick: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: t.touch },
    rtl: { writingDirection: "rtl", textAlign: "right" },
  }),
);
