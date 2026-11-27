import Ionicons from "@expo/vector-icons/Ionicons";
import { FlashList } from "@shopify/flash-list";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { assistantLanguage, brandsOf, describeAiError, isVisionUnavailable, sortAndFilter, storeIdOf, type AiReportFeature, type BrowseOptions } from "@ration/api";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { AiResults } from "@/components/assistant/AiResults";
import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { BrowseControls } from "@/components/catalog/BrowseControls";
import { ProductRow } from "@/components/catalog/ProductRow";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, fontSize, radius, spacing } from "@/constants/theme";
import { analytics } from "@/lib/analytics";
import { aiApi, useAiFeature } from "@/lib/api/ai";
import { catalogApi } from "@/lib/api/catalog";
import { useLocalNames } from "@/lib/api/usp";
import { queryKeys } from "@/lib/query";
import { useCatalogSource, useLocation } from "@/stores/location";
import { goBack } from "@/lib/nav";
import { PHOTO_WHY, pickPhoto } from "@/lib/photo";
import { askMicrophone, canListen, listen, microphoneAllowed } from "@/lib/speech";
import { MIC_NOTICE, MicNotice } from "@/components/assistant/MicNotice";
import { useAssistantLang, useMicBusy, useVoice } from "@/stores/voice";
import { useRecentSearches } from "@/stores/recentSearches";

/** An AI search or product-photo answer shown above the normal results. */
type AiAnswer = { id: string | null; note: string; ids: string[]; searches?: string[]; used: boolean; feature: AiReportFeature; asked: string | null };
/** A request in words ("breakfast things under 100") rather than an item name. */
const looksLikeRequest = (q: string) => q.split(/\s+/).length >= 3 || /\d/.test(q);

const SUGGESTIONS = ["Milk", "Bread", "Atta", "Rice", "Eggs", "Chips", "Onion", "Juice"];

export default function SearchScreen() {
  // Search reads the store, or before a location is set the default list (0098); AI needs a store.
  const source = useCatalogSource() ?? "";
  const storeId = storeIdOf(source) ?? "";
  const section = useLocation((s) => s.section);
  // Opened with ?q= (e.g. from a shopping-list line with no match), it starts with that search.
  const { q, lens } = useLocalSearchParams<{ q?: string; lens?: string }>();
  const [text, setText] = useState(q ?? "");
  const [debounced, setDebounced] = useState((q ?? "").trim());

  useEffect(() => {
    const t = setTimeout(() => setDebounced(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const bottomSpace = useCartBarSpace();
  // AI search, voice and product photos (each only when its AI feature is open to this customer).
  const smartOn = useAiFeature("smart_search");
  const photoOn = useAiFeature("photo_search");
  // Lens: the closest-looking products, worked out on RATION's computer (falls back to photo search when it is off).
  const lensOn = useAiFeature("lens_search");
  const voiceOn = useAiFeature("voice_order") && canListen();
  const lang = useAssistantLang();
  const takeMic = useMicBusy((st) => st.take);
  const [ai, setAi] = useState<AiAnswer | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const runAi = async (work: () => Promise<AiAnswer>) => {
    setAiBusy(true);
    setAiError(null);
    try {
      setAi(await work());
    } catch (e) {
      // The normal search below carries on as it is.
      setAiError(`${describeAiError(e)} Showing the normal search.`);
    } finally {
      setAiBusy(false);
    }
  };
  const askAi = () =>
    runAi(async () => {
      const r = await aiApi.smartSearch(storeId, debounced, lang);
      return { id: r.recommendation_id, note: r.output.note, ids: r.output.product_ids, searches: r.output.searches, used: false, feature: "smart_search", asked: debounced };
    });
  const photoSearch = async () => {
    try {
      const picked = await pickPhoto("camera", PHOTO_WHY.product);
      if (!picked) return;
      await runAi(async () => {
        const image = { media_type: picked.media_type, data: picked.data };
        if (lensOn) {
          try {
            const r = await aiApi.lensSearch(storeId, image);
            const read = r.output.read_text.length ? ` Read on the pack: ${r.output.read_text.join(" ")}.` : "";
            const note = r.output.not_indexed ? "Lens is still learning the catalogue's photos. Try again later, or type a search." : `The closest-looking products here, the best match first.${read}`;
            return { id: r.recommendation_id, note, ids: r.output.product_ids, used: false, feature: "lens_search", asked: "(a photo, not kept)" };
          } catch (e) {
            if (!(photoOn && isVisionUnavailable(e))) throw e;
          }
        }
        const r = await aiApi.photoSearch(storeId, image, lang);
        return { id: r.recommendation_id, note: r.output.what, ids: r.output.product_ids, used: false, feature: "photo_search", asked: "(a photo, not kept)" };
      });
    } catch (e) {
      setAiError(describeAiError(e));
    }
  };
  // Lens in the home search bar (theme build) opens this screen with ?lens=1: the camera opens once.
  const lensAsked = useRef(false);
  useEffect(() => {
    if (lens !== "1" || lensAsked.current || !(photoOn || lensOn) || !storeId) return;
    lensAsked.current = true;
    void photoSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the screen opens for Lens
  }, [lens, photoOn, lensOn, storeId]);
  const dropAi = (decision: "rejected" | null) => {
    if (ai?.id && !ai.used && decision) void aiApi.decide(ai.id, decision).catch(() => {});
    setAi(null);
  };
  const usedAi = () => {
    if (ai?.id && !ai.used) void aiApi.decide(ai.id, "accepted").catch(() => {});
    if (ai) setAi({ ...ai, used: true });
  };
  // Speak a search: the phone turns it into text in the assistant's language; nothing else.
  const [micNotice, setMicNotice] = useState(false);
  const dictate = async () => {
    // The speech notice once; when the microphone is still to be allowed, its why screen says it.
    const noticeSeen = useVoice.getState().micNoticeSeen;
    if (!noticeSeen && (await microphoneAllowed())) return setMicNotice(true);
    if (listening || (await askMicrophone(MIC_NOTICE)) !== "granted") return;
    if (!noticeSeen) useVoice.getState().setMicNoticeSeen();
    const release = takeMic();
    setListening(true);
    let finished = false;
    let stop: (() => void) | null = null;
    stop = listen({
      locale: assistantLanguage(lang).locale,
      onText: (t, final) => {
        setText(t);
        if (final) done();
      },
      onEnd: () => done(),
      onError: () => done(),
    });
    function done() {
      if (finished) return;
      finished = true;
      stop?.();
      release();
      setListening(false);
    }
  };
  const aiCard = ai ? (
    <View style={{ padding: spacing.lg }}>
      <AiResults storeId={storeId} note={ai.note} ids={ai.ids} searches={ai.searches} onSearch={(t) => { dropAi(null); setText(t); }} onAdded={usedAi} onReject={() => dropAi("rejected")}
        report={{ feature: ai.feature, asked: ai.asked, recommendationId: ai.id }} />
    </View>
  ) : null;
  const aiBar = smartOn && storeId && debounced.length >= 2 && !ai ? (
    <Pressable onPress={() => void askAi()} disabled={aiBusy} style={[styles.askAi, looksLikeRequest(debounced) && styles.askAiStrong]} accessibilityRole="button" accessibilityLabel={`Ask RationMart AI: ${debounced}`} accessibilityHint="AI turns your words into searches of this store">
      <Ionicons name="sparkles-outline" size={18} color={colors.goldText} />
      <Typography variant="label" style={{ flex: 1 }} numberOfLines={1}>Ask RationMart AI: “{debounced}”</Typography>
      {aiBusy ? <ActivityIndicator color={colors.primary} /> : null}
    </Pressable>
  ) : null;
  const results = useQuery({
    queryKey: queryKeys.search(source, debounced),
    queryFn: () => catalogApi.search(source, debounced, 100),
    enabled: !!source && debounced.length >= 2,
  });
  // Sort and filter the matches (they stay the best matches; "Relevance" keeps their order).
  const [options, setOptions] = useState<BrowseOptions>({});
  const shown = useMemo(() => sortAndFilter(results.data ?? [], options), [results.data, options]);
  const brands = useMemo(() => brandsOf(results.data ?? []), [results.data]);
  const names = useLocalNames(shown.map((p) => p.id));
  const recent = useRecentSearches();
  const settled = useRef<string | null>(null);
  // The search the shopper settles on (with how many results were in stock) goes to the demand report.
  useEffect(() => {
    if (!results.data) return;
    analytics.search(debounced, results.data, { section, store_id: storeId });
    if (results.data.length) settled.current = debounced;
  }, [results.data, debounced, section, storeId]);
  // Recent searches: what was searched when the shopper pressed search or left with results showing
  // (not every word on the way while typing).
  useEffect(() => () => {
    if (settled.current) useRecentSearches.getState().add(settled.current);
  }, []);

  return (
    <Screen padded={false} edges={["top"]} keyboard>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <View style={styles.field}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Search for products"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => recent.add(text)}
            accessibilityLabel="Search products"
          />
          {text ? (
            <Pressable onPress={() => { setText(""); dropAi(null); }} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          ) : null}
          {voiceOn ? (
            <Pressable onPress={() => void dictate()} hitSlop={10} accessibilityRole="button" accessibilityLabel={listening ? "Listening" : "Search by voice"} accessibilityState={{ busy: listening }}>
              <Ionicons name={listening ? "mic" : "mic-outline"} size={22} color={listening ? colors.danger : colors.primary} />
            </Pressable>
          ) : null}
          {(photoOn || lensOn) && storeId ? (
            <Pressable onPress={() => void photoSearch()} hitSlop={10} accessibilityRole="button" accessibilityLabel={lensOn ? "Lens: search with a photo" : "Find a product from a photo"}>
              <Ionicons name="camera-outline" size={22} color={colors.primary} />
            </Pressable>
          ) : null}
        </View>
      </View>
      {micNotice ? (
        <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
          <MicNotice onOk={() => { useVoice.getState().setMicNoticeSeen(); setMicNotice(false); void dictate(); }} onCancel={() => setMicNotice(false)} />
        </View>
      ) : null}
      {aiBar}
      {aiError ? <Typography variant="caption" tone="danger" style={{ paddingHorizontal: spacing.lg }} accessibilityLiveRegion="polite">{aiError}</Typography> : null}
      {aiBusy && !aiBar ? <ActivityIndicator color={colors.primary} accessibilityLabel="Looking at your photo" /> : null}

      {debounced.length < 2 && ai ? (
        <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace }}>{aiCard}</ScrollView>
      ) : debounced.length < 2 ? (
        <View style={styles.suggestions}>
          {recent.list.length ? (
            <>
              <View style={styles.recentHead}>
                <Typography variant="label" tone="muted" style={{ flex: 1 }}>RECENT SEARCHES</Typography>
                <Pressable onPress={recent.clear} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear recent searches">
                  <Typography variant="label" style={{ color: colors.primary }}>Clear</Typography>
                </Pressable>
              </View>
              <View style={styles.chips}>
                {recent.list.map((s) => (
                  <Pressable key={s} onPress={() => setText(s)} style={styles.chip} accessibilityRole="button" accessibilityLabel={`Search again for ${s}`}>
                    <View style={styles.recentChip}>
                      <Ionicons name="time-outline" size={14} color={colors.textMuted} />
                      <Typography variant="label">{s}</Typography>
                    </View>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
          <Typography variant="label" tone="muted">POPULAR SEARCHES</Typography>
          <View style={styles.chips}>
            {SUGGESTIONS.map((s) => (
              <Pressable key={s} onPress={() => setText(s)} style={styles.chip} accessibilityRole="button" accessibilityLabel={`Search for ${s}`}>
                <Typography variant="label">{s}</Typography>
              </Pressable>
            ))}
          </View>
        </View>
      ) : !source ? (
        <View style={styles.empty}>
          <Typography variant="heading" center>Set your delivery location</Typography>
          <Typography tone="muted" center>We search the store that delivers to you.</Typography>
          <Button title="Set delivery location" onPress={() => router.push("/location")} />
        </View>
      ) : results.isLoading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} accessibilityLabel="Searching" />
      ) : results.isError ? (
        <View style={styles.empty}>
          <Typography variant="heading" center>Search did not work</Typography>
          <Typography tone="muted" center>Check your internet connection and try again.</Typography>
          <Button title="Try again" onPress={() => void results.refetch()} />
        </View>
      ) : (
        <FlashList
          data={shown}
          keyExtractor={(p) => p.id}
          renderItem={({ item }) => <ProductRow product={item} localName={names[item.id]} />}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: bottomSpace }}
          ListHeaderComponent={
            <View>
              {aiCard}
              {results.data?.length ? <BrowseControls value={options} onChange={setOptions} brands={brands} hasVeg={results.data.some((p) => p.is_veg !== null)} /> : null}
            </View>
          }
          ListEmptyComponent={results.data?.length ? (
            <View style={styles.empty}>
              <Typography variant="heading" center>Nothing matches these filters</Typography>
              <Button title="Clear filters" variant="secondary" onPress={() => setOptions({})} />
            </View>
          ) : (
            <View style={styles.empty}>
              <Typography variant="heading" center>No results for “{debounced}”</Typography>
              <Typography tone="muted" center>Try a different spelling or browse categories.</Typography>
            </View>
          )}
        />
      )}
      <CartBar />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  field: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  input: { flex: 1, fontSize: fontSize.md, color: colors.text },
  suggestions: { padding: spacing.lg, gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  recentHead: { flexDirection: "row", alignItems: "center" },
  recentChip: { flexDirection: "row", alignItems: "center", gap: 4 },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, minHeight: 40, justifyContent: "center", borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  sep: { height: 1, backgroundColor: colors.divider },
  askAi: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, marginHorizontal: spacing.lg, marginBottom: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  askAiStrong: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  empty: { marginTop: spacing.xxxl, padding: spacing.lg, gap: spacing.sm, alignItems: "center" },
});
