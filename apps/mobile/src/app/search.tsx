import Ionicons from "@expo/vector-icons/Ionicons";
import { FlashList } from "@shopify/flash-list";
import { useMutation, useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  applySearchFilters,
  assistantLanguage,
  describeAiError,
  filterChips,
  filterGroups,
  filtersOn,
  isVisionUnavailable,
  readyIds,
  SEARCH_SORT_LABEL,
  storeIdOf,
  toggleFilter,
  type AiReportFeature,
  type FilterGroupKey,
  type SearchFilters,
  type SearchSort,
} from "@ration/api";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { AiResults } from "@/components/assistant/AiResults";
import { MIC_NOTICE, MicNotice } from "@/components/assistant/MicNotice";
import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { ProductCard } from "@/components/catalog/ProductCard";
import { discoverApi } from "@/components/product/api";
import { FilterBar } from "@/components/product/FilterBar";
import { FilterSheet } from "@/components/product/FilterSheet";
import { AiBadge, Button, Rail, Screen, Typography } from "@/components/ui";
import { AddSourceProvider } from "@/lib/addSource";
import { analytics } from "@/lib/analytics";
import { aiApi, useAiFeature } from "@/lib/api/ai";
import { catalogApi } from "@/lib/api/catalog";
import { uspApi, useLocalNames } from "@/lib/api/usp";
import { askLogin } from "@/lib/login";
import { goBack } from "@/lib/nav";
import { PHOTO_WHY, pickPhoto } from "@/lib/photo";
import { queryKeys } from "@/lib/query";
import { appTimer } from "@/lib/speed";
import { askMicrophone, canListen, listen, microphoneAllowed } from "@/lib/speech";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useCatalogSource, useLocation } from "@/stores/location";
import { useRecentSearches } from "@/stores/recentSearches";
import { useAssistantLang, useMicBusy, useVoice } from "@/stores/voice";
import { word } from "@ration/shared/src/words";

/** An AI search or product-photo answer shown above the normal results. */
type AiAnswer = { id: string | null; note: string; ids: string[]; searches?: string[]; used: boolean; feature: AiReportFeature; asked: string | null };
/** A request in words ("breakfast things under 100") rather than an item name. */
const looksLikeRequest = (q: string) => q.split(/\s+/).length >= 3 || /\d/.test(q);

/** Everyday things to try when the box is empty (not a claim about what is popular). */
const SUGGESTIONS = ["Milk", "Atta", "Toor dal", "Rice", "Eggs", "Onion", "Bread", "Cooking oil"];
const SORTS: SearchSort[] = ["relevance", "unit_price", "price_asc", "price_desc", "rating", "discount"];

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 4, paddingRight: 12, paddingVertical: 8 },
    back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    field: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: t.fs(46), paddingHorizontal: 12, backgroundColor: c.sunken, borderRadius: t.radius.card },
    input: { flex: 1, fontSize: t.fs(15), color: c.ink, paddingVertical: 8 },
    mic: { width: t.fs(34), height: t.fs(34), borderRadius: 999, backgroundColor: c.gold, alignItems: "center", justifyContent: "center" },
    micOn: { backgroundColor: c.danger },
    block: { paddingHorizontal: 16, gap: 10 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: t.fs(36), paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: c.line, backgroundColor: c.card },
    chipText: { fontSize: t.fs(13), fontWeight: "600", color: c.ink },
    rowHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 16 },
    eyebrow: { fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.6, color: c.muted },
    link: { fontSize: t.fs(13), fontWeight: "700", color: c.primaryInk },
    askAi: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: t.touch, marginHorizontal: 16, marginBottom: 4, paddingHorizontal: 12, borderRadius: t.radius.card, borderWidth: 1, borderColor: c.line, backgroundColor: c.card },
    askAiStrong: { borderColor: c.gold, backgroundColor: c.cream },
    askText: { flex: 1, fontSize: t.fs(13), fontWeight: "600", color: c.ink },
    meta: { flexDirection: "row", alignItems: "baseline", gap: 8, paddingHorizontal: 16, paddingBottom: 6, flexWrap: "wrap" },
    cell: { padding: 4, flex: 1 },
    empty: { margin: 16, gap: 10, alignItems: "center", paddingVertical: 24 },
    request: { margin: 16, borderRadius: t.radius.tile, backgroundColor: c.cream, padding: 16, gap: 8 },
    requestEyebrow: { color: c.goldInk, fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.6 },
  }),
);

/**
 * Search (mockup screen 3): "Search or ask" with voice and Lens; recent and suggested searches and
 * recently viewed while empty; then the results as cards with "Filters · N", Sort and a removable
 * chip per choice, "Showing results for" when the spelling was corrected, AI search marked AI with
 * Report, and when nothing is found, "Request it".
 */
export default function SearchScreen() {
  const s = useStyles();
  const { colors: c, easyMode } = useTheme();
  // Search reads the store, or before a location is set the default list (0098); AI needs a store.
  const source = useCatalogSource() ?? "";
  const storeId = storeIdOf(source) ?? "";
  const section = useLocation((st) => st.section);
  const signedIn = useAuth((st) => !!st.session);
  // Opened with ?q= (e.g. from a shopping-list line with no match), it starts with that search.
  // notify build (0143): opened from a reminder, ?ready= carries the customer's usual items for it.
  const { q, lens, ready } = useLocalSearchParams<{ q?: string; lens?: string; ready?: string }>();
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
            const note = r.output.not_indexed ? word("search.lensIsStillLearning") : word("search.theClosestLookingProducts", { read });
            return { id: r.recommendation_id, note, ids: r.output.product_ids, used: false, feature: "lens_search", asked: word("common.aPhotoNotKept") };
          } catch (e) {
            if (!(photoOn && isVisionUnavailable(e))) throw e;
          }
        }
        const r = await aiApi.photoSearch(storeId, image, lang);
        return { id: r.recommendation_id, note: r.output.what, ids: r.output.product_ids, used: false, feature: "photo_search", asked: word("common.aPhotoNotKept") };
      });
    } catch (e) {
      setAiError(describeAiError(e));
    }
  };
  // Lens in the home search bar opens this screen with ?lens=1: the camera opens once.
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
  const stopRef = useRef<(() => void) | null>(null);
  const dictate = async () => {
    if (listening) return stopRef.current?.();
    // The speech notice once; when the microphone is still to be allowed, its why screen says it.
    const noticeSeen = useVoice.getState().micNoticeSeen;
    if (!noticeSeen && (await microphoneAllowed())) return setMicNotice(true);
    if ((await askMicrophone(MIC_NOTICE)) !== "granted") return;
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
    stopRef.current = done;
    function done() {
      if (finished) return;
      finished = true;
      stop?.();
      release();
      setListening(false);
      stopRef.current = null;
    }
  };
  useEffect(() => () => stopRef.current?.(), []);

  const results = useQuery({
    queryKey: queryKeys.search(source, debounced),
    queryFn: () => catalogApi.search(source, debounced, 100),
    enabled: !!source && debounced.length >= 2,
  });
  // speed build (0152): search results, from typing stopped to the results on screen.
  useEffect(() => {
    if (debounced.length >= 2) appTimer.start("search");
    else appTimer.cancel("search");
  }, [debounced]);
  useEffect(() => {
    if (results.data) appTimer.done("search");
  }, [results.data]);
  // Filters and sort over the matches (they stay the best matches; "Relevance" keeps their order).
  // The filters belong to the search they were set on: a new search starts with them off.
  const [filterState, setFilterState] = useState<{ q: string; f: SearchFilters }>({ q: "", f: {} });
  const filters = useMemo<SearchFilters>(() => (filterState.q === debounced ? filterState.f : {}), [filterState, debounced]);
  const setFilters = (next: SearchFilters | ((f: SearchFilters) => SearchFilters)) =>
    setFilterState((st) => ({ q: debounced, f: typeof next === "function" ? next(st.q === debounced ? st.f : {}) : next }));
  const [sort, setSort] = useState<SearchSort>("relevance");
  const [sheet, setSheet] = useState<{ start?: "sort" } | null>(null);
  const shown = useMemo(() => applySearchFilters(results.data ?? [], filters, sort), [results.data, filters, sort]);
  const groups = useMemo(() => filterGroups(results.data ?? [], filters), [results.data, filters]);
  const names = useLocalNames(shown.map((p) => p.id));
  // "Showing results for": when no result carries the words typed, the list matcher's spelling fix names what was searched.
  const plain = debounced.toLowerCase();
  const noneSays = !!results.data?.length && !results.data.some((p) => p.name.toLowerCase().includes(plain) || (p.brand_name ?? "").toLowerCase().includes(plain));
  const corrected = useQuery({
    queryKey: ["search-corrected", storeId, plain],
    queryFn: async () => (await uspApi.matchList(storeId, debounced)).lines[0]?.corrected ?? null,
    enabled: noneSays && !!storeId && !looksLikeRequest(debounced),
    staleTime: 10 * 60_000,
    retry: false,
  });
  const recent = useRecentSearches();
  const viewed = useQuery({ queryKey: ["recently-viewed", storeId], queryFn: () => discoverApi.recentlyViewed(storeId, 10), enabled: signedIn && !!storeId, staleTime: 60_000, retry: false });
  const settled = useRef<string | null>(null);
  // The search the shopper settles on (with how many results were in stock) goes to the demand report.
  useEffect(() => {
    if (!results.data) return;
    analytics.search(debounced, results.data, { section, store_id: storeId });
    if (results.data.length) settled.current = debounced;
  }, [results.data, debounced, section, storeId]);
  // Recent searches: what was searched when the shopper pressed search or left with results showing.
  useEffect(() => () => {
    if (settled.current) useRecentSearches.getState().add(settled.current);
  }, []);

  // "Request it": the customer's words reach the team (Console > Product requests); they hear when it is in.
  const request = useMutation({ mutationFn: () => discoverApi.requestProduct(debounced, storeId || null) });
  useEffect(() => request.reset(), [debounced]); // eslint-disable-line react-hooks/exhaustive-deps

  // notify build (0143): "Ready for you": the customer's usual items for the message's word, first,
  // while the search is still the one the message opened (the results follow as before).
  const readyList = useMemo(() => readyIds(ready), [ready]);
  const readyItems = useQuery({
    queryKey: ["ready-for-you", storeId, readyList.join(",")],
    queryFn: () => catalogApi.byIds(storeId, readyList),
    enabled: !!storeId && readyList.length > 0,
    staleTime: 60_000,
  });
  const readyRow = readyList.length > 0 && debounced === (q ?? "").trim() ? (
    <Rail items={readyItems.data} min={1} head={{ title: word("search.readyForYou"), subtitle: word("search.yourRegularItemsFirst") }} keyOf={(p) => p.id}
      renderItem={(p) => <ProductCard product={p} tag={{ label: word("common.yourRegular"), tone: "mint" }} />} />
  ) : null;

  const cols = easyMode ? 2 : 3;
  const aiCard = ai ? (
    <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
      <AiResults storeId={storeId} note={ai.note} ids={ai.ids} searches={ai.searches} title={ai.feature === "smart_search" ? word("common.aiSearch") : word("common.findByPhoto")}
        onSearch={(t) => { dropAi(null); setText(t); }} onAdded={usedAi} onReject={() => dropAi("rejected")}
        report={{ feature: ai.feature, asked: ai.asked, recommendationId: ai.id }}
        source={ai.feature === "smart_search" && ai.asked ? (position) => ({ from: "search", query: ai.asked!, position }) : undefined} />
    </View>
  ) : null;
  const aiBar = smartOn && storeId && debounced.length >= 2 && !ai ? (
    <Pressable onPress={() => void askAi()} disabled={aiBusy} style={[s.askAi, looksLikeRequest(debounced) && s.askAiStrong]} accessibilityRole="button"
      accessibilityLabel={word("search.askRationmartAi", { debounced })} accessibilityHint={word("search.aiTurnsYourWords")}>
      <AiBadge />
      <Text style={s.askText} numberOfLines={1}>{word("search.ask")}{debounced}”</Text>
      {aiBusy ? <ActivityIndicator color={c.primaryInk} /> : <Ionicons name="arrow-forward" size={18} color={c.primaryInk} />}
    </Pressable>
  ) : null;

  const onRequest = () => {
    // The login sheet, which comes back here (as everywhere else a login is needed).
    if (!signedIn) return askLogin({ reason: word("search.logInToRequest") });
    request.mutate();
  };
  const requestCard = (
    <View style={s.request}>
      <Text style={s.requestEyebrow}>{word("search.couldnTFindIt")}</Text>
      <Typography variant="cardTitle" weight="heavy">{word("search.tellUsAndWe")}</Typography>
      <Typography variant="caption" tone="muted">{word("search.weReadEveryRequest")}{debounced}{word("search.isInWeLl")}</Typography>
      {request.isSuccess ? (
        <Typography variant="label" tone="mint" accessibilityLiveRegion="polite">{word("search.thanksWeVeNoted")}</Typography>
      ) : (
        <Button title={signedIn ? word("common.requestIt") : word("search.signInToRequest")} variant="accent" loading={request.isPending} onPress={onRequest} style={{ alignSelf: "flex-start" }} />
      )}
      {request.isError ? <Typography variant="caption" tone="danger">{word("search.couldNotSendIt")}</Typography> : null}
    </View>
  );

  return (
    <Screen padded={false} edges={["top"]} keyboard>
      <View style={s.header}>
        <Pressable onPress={() => goBack()} hitSlop={8} style={s.back} accessibilityRole="button" accessibilityLabel={word("common.back")}>
          <Ionicons name="arrow-back" size={24} color={c.ink} />
        </Pressable>
        <View style={s.field}>
          <Ionicons name="search" size={18} color={c.muted} />
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={smartOn ? word("common.searchOrAsk") : word("common.searchForProducts")}
            placeholderTextColor={c.muted}
            style={s.input}
            autoFocus={lens !== "1"}
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => recent.add(text)}
            accessibilityLabel={smartOn ? word("common.searchOrAsk") : word("common.searchProducts")}
          />
          {text ? (
            <Pressable onPress={() => { setText(""); dropAi(null); }} hitSlop={10} accessibilityRole="button" accessibilityLabel={word("common.clearSearch")}>
              <Ionicons name="close-circle" size={18} color={c.muted} />
            </Pressable>
          ) : null}
          {(photoOn || lensOn) && storeId ? (
            <Pressable onPress={() => void photoSearch()} hitSlop={8} accessibilityRole="button" accessibilityLabel={lensOn ? word("search.lensSearchWithA") : word("search.findAProductFrom")}>
              <Ionicons name="scan-outline" size={21} color={c.primaryInk} />
            </Pressable>
          ) : null}
          {voiceOn ? (
            <Pressable onPress={() => void dictate()} hitSlop={6} style={[s.mic, listening && s.micOn]} accessibilityRole="button"
              accessibilityLabel={listening ? word("common.listeningTapToStop") : word("search.searchByVoice")} accessibilityState={{ busy: listening }}>
              <Ionicons name={listening ? "stop" : "mic"} size={17} color={listening ? c.onPrimary : c.onGold} />
            </Pressable>
          ) : null}
        </View>
      </View>
      {micNotice ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
          <MicNotice onOk={() => { useVoice.getState().setMicNoticeSeen(); setMicNotice(false); void dictate(); }} onCancel={() => setMicNotice(false)} />
        </View>
      ) : null}
      {listening ? <Typography variant="caption" tone="primary" style={{ paddingHorizontal: 16, paddingBottom: 6 }} accessibilityLiveRegion="polite">{word("search.listeningTapTheMic")}</Typography> : null}
      {aiBar}
      {aiError ? <Typography variant="caption" tone="danger" style={{ paddingHorizontal: 16 }} accessibilityLiveRegion="polite">{aiError}</Typography> : null}
      {aiBusy && !aiBar ? <ActivityIndicator color={c.primaryInk} accessibilityLabel={word("search.lookingAtYourPhoto")} /> : null}

      {debounced.length < 2 ? (
        <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace }} keyboardShouldPersistTaps="handled">
          {aiCard}
          {recent.list.length ? (
            <View style={s.block}>
              <View style={s.rowHead}>
                <Text style={s.eyebrow}>{word("search.recentSearches")}</Text>
                <Pressable onPress={recent.clear} hitSlop={8} accessibilityRole="button" accessibilityLabel={word("search.clearRecentSearches")}><Text style={s.link}>{word("common.clear")}</Text></Pressable>
              </View>
              <View style={s.chips}>
                {recent.list.map((r) => (
                  <Pressable key={r} onPress={() => setText(r)} style={s.chip} accessibilityRole="button" accessibilityLabel={word("search.searchAgainFor", { r })}>
                    <Ionicons name="time-outline" size={14} color={c.muted} />
                    <Text style={s.chipText}>{r}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          <View style={s.block}>
            <View style={s.rowHead}><Text style={s.eyebrow}>{word("search.suggestedSearches")}</Text></View>
            <View style={s.chips}>
              {SUGGESTIONS.map((x) => (
                <Pressable key={x} onPress={() => setText(x)} style={s.chip} accessibilityRole="button" accessibilityLabel={word("search.searchFor", { x })}>
                  <Ionicons name="trending-up-outline" size={14} color={c.muted} />
                  <Text style={s.chipText}>{x}</Text>
                </Pressable>
              ))}
            </View>
            {smartOn && storeId ? <Typography variant="caption" tone="muted">{word("search.orAskInYour")}</Typography> : null}
          </View>
          {easyMode ? null : (
            <Rail items={viewed.data} head={{ title: word("common.recentlyViewed"), subtitle: word("search.pickUpWhereYou") }} keyOf={(p) => p.id} renderItem={(p) => <ProductCard product={p} />} />
          )}
        </ScrollView>
      ) : !source ? (
        <View style={s.empty}>
          <Typography variant="heading" center>{word("common.setYourDeliveryLocation")}</Typography>
          <Typography tone="muted" center>{word("search.weSearchTheStore")}</Typography>
          <Button title={word("common.setDeliveryLocation")} onPress={() => router.push("/location")} />
        </View>
      ) : results.isLoading ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel={word("search.searching")} />
      ) : results.isError ? (
        <View style={s.empty}>
          <Typography variant="heading" center>{word("search.searchDidNotWork")}</Typography>
          <Typography tone="muted" center>{word("common.checkYourInternetConnection")}</Typography>
          <Button title={word("common.tryAgain")} onPress={() => void results.refetch()} />
        </View>
      ) : (
        <FlashList
          key={cols}
          data={shown}
          numColumns={cols}
          keyExtractor={(p) => p.id}
          // search build (0191): an add here carries the words and the result's position (1 = first).
          renderItem={({ item, index }) => (
            <AddSourceProvider source={{ from: "search", query: debounced, position: index + 1 }}>
              <View style={s.cell}><ProductCard product={item} fill localName={names[item.id]} /></View>
            </AddSourceProvider>
          )}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: bottomSpace }}
          ListHeaderComponent={
            <View>
              {readyRow}
              {aiCard}
              {results.data?.length ? (
                <>
                  <FilterBar
                    on={filtersOn(filters)}
                    sortLabel={sort === "relevance" ? null : SEARCH_SORT_LABEL[sort]}
                    chips={filterChips(filters)}
                    onOpen={(start) => setSheet({ start })}
                    onRemove={(g, k) => setFilters((f) => toggleFilter(f, g as FilterGroupKey, k))}
                  />
                  <View style={s.meta}>
                    {corrected.data ? <Typography variant="caption" tone="muted">{word("search.showingResultsFor")}<Typography variant="caption" weight="bold">“{corrected.data}”</Typography></Typography> : null}
                    <Typography variant="caption" tone="muted">{shown.length}{word("common.item")}{shown.length === 1 ? "" : word("common.s")}</Typography>
                  </View>
                </>
              ) : null}
            </View>
          }
          ListEmptyComponent={results.data?.length ? (
            <View style={s.empty}>
              <Typography variant="heading" center>{word("common.nothingMatchesTheseFilters")}</Typography>
              <Button title={word("common.clearFilters")} variant="secondary" onPress={() => setFilters({})} />
            </View>
          ) : (
            <View>
              <View style={s.empty}>
                <Typography variant="heading" center>{word("search.noResultsFor")}{debounced}”</Typography>
                <Typography tone="muted" center>{word("search.tryAnotherSpellingOr")}</Typography>
              </View>
              {requestCard}
            </View>
          )}
          // Every list ends with something useful: what is not here can be asked for.
          ListFooterComponent={shown.length ? requestCard : null}
        />
      )}
      {sheet ? <FilterSheet
        visible
        onClose={() => setSheet(null)}
        start={sheet?.start}
        groups={groups.map((g) => ({ key: g.key, label: g.label, multi: true, options: g.options }))}
        sortOptions={SORTS.map((k) => ({ key: k, label: SEARCH_SORT_LABEL[k] }))}
        sort={sort}
        onSort={(k) => setSort(k as SearchSort)}
        value={filters}
        onToggle={(g, k) => setFilters((f) => toggleFilter(f, g as FilterGroupKey, k))}
        onClear={() => { setFilters({}); setSort("relevance"); }}
        total={shown.length}
      /> : null}
      <CartBar />
    </Screen>
  );
}
