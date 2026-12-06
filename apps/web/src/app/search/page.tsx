"use client";

import { assistantLanguage, buildCategoryTree, describeAiError, isVisionUnavailable, readyIds, storeIdOf, type AiReportFeature } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";

import { useAiFeature } from "@/components/ai";
import { AiResults, MicNotice, readPhoto } from "@/components/ai/AiResults";
import { ProductCard, useLocalNames } from "@/components/catalog/ProductCard";
import { StoreGate } from "@/components/catalog/StoreGate";
import { RequestIt, RequestSheet } from "@/components/home/ending";
import { FilterBar, FilterPanel, type FilterValue } from "@/components/product/FilterSheet";
import { applySearchFilters, searchGroups, sortLabel } from "@/components/product/filters";
import { AiBadge, Pill, Rail, Spinner } from "@/components/ui";
import { AddSourceProvider } from "@/lib/addSource";
import { analytics } from "@/lib/analytics";
import { aiApi, catalogApi, queryKeys } from "@/lib/api";
import { useCategories } from "@/lib/categories";
import { useUserId } from "@/lib/discover";
import { canListen, listen } from "@/lib/speech";
import { webTimer } from "@/lib/speed";
import { useLocation } from "@/stores/location";
import { useAssistantLang, useMicBusy, useVoice } from "@/stores/voice";
import { useRecentSearches } from "@/stores/recentSearches";
import { word } from "@ration/shared/src/words";

/** An AI search or product-photo answer, shown above the normal results. */
type AiAnswer = { id: string | null; note: string; ids: string[]; searches?: string[]; used: boolean; query: string; feature: AiReportFeature };
/** A request in words ("breakfast things under 100") rather than an item name. */
const looksLikeRequest = (q: string) => q.split(/\s+/).length >= 3 || /\d/.test(q);

/**
 * AI search, voice search and product photos, each only when its AI feature is open to the customer.
 * The normal search below never depends on them: when the AI is off or fails, it is all there is.
 */
function AiTools({ storeId, q, lens }: { storeId: string; q: string; lens: boolean }) {
  const router = useRouter();
  const smartOn = useAiFeature("smart_search");
  const photoOn = useAiFeature("photo_search");
  // Lens: the closest-looking products, worked out on RATION's computer (falls back to photo search when it is off).
  const lensOn = useAiFeature("lens_search");
  const voiceOn = useAiFeature("voice_order");
  const lang = useAssistantLang();
  const takeMic = useMicBusy((s) => s.take);
  const [ai, setAi] = useState<AiAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [mic, setMic] = useState(false);
  const [micNotice, setMicNotice] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMic(canListen()), 0);
    return () => clearTimeout(t);
  }, []);

  const run = async (work: () => Promise<AiAnswer>) => {
    setBusy(true);
    setError(null);
    try {
      setAi(await work());
    } catch (e) {
      setError(word("search.showingTheNormalSearch", { e: describeAiError(e) }));
    } finally {
      setBusy(false);
    }
  };
  const ask = () =>
    run(async () => {
      const r = await aiApi.smartSearch(storeId, q, lang);
      return { id: r.recommendation_id, note: r.output.note, ids: r.output.product_ids, searches: r.output.searches, used: false, query: q, feature: "smart_search" };
    });
  const photo = async (file: File | undefined) => {
    if (!file) return;
    try {
      const image = await readPhoto(file);
      await run(async () => {
        if (lensOn) {
          try {
            const r = await aiApi.lensSearch(storeId, image);
            const read = r.output.read_text.length ? ` Read on the pack: ${r.output.read_text.join(" ")}.` : "";
            const note = r.output.not_indexed ? word("search.lensIsStillLearning") : word("search.theClosestLookingProducts", { read });
            return { id: r.recommendation_id, note, ids: r.output.product_ids, used: false, query: q, feature: "lens_search" };
          } catch (e) {
            if (!(photoOn && isVisionUnavailable(e))) throw e;
          }
        }
        const r = await aiApi.photoSearch(storeId, image, lang);
        return { id: r.recommendation_id, note: r.output.what, ids: r.output.product_ids, used: false, query: q, feature: "photo_search" };
      });
    } catch (e) {
      setError(describeAiError(e));
    }
  };
  const drop = (decision: "rejected" | null) => {
    if (ai?.id && !ai.used && decision) void aiApi.decide(ai.id, decision).catch(() => {});
    setAi(null);
  };
  const used = () => {
    if (ai?.id && !ai.used) void aiApi.decide(ai.id, "accepted").catch(() => {});
    if (ai) setAi({ ...ai, used: true });
  };
  // Speak a search: the browser turns it into text; then it is a normal search.
  const dictate = () => {
    if (!useVoice.getState().micNoticeSeen) return setMicNotice(true);
    if (listening) return;
    const release = takeMic();
    setListening(true);
    let finished = false;
    let heard = "";
    let stop: (() => void) | null = null;
    const done = () => {
      if (finished) return;
      finished = true;
      stop?.();
      release();
      setListening(false);
      if (heard) router.push(`/search?q=${encodeURIComponent(heard)}`);
    };
    stop = listen({
      locale: assistantLanguage(lang).locale,
      onText: (t, final) => {
        heard = t;
        if (final) done();
      },
      onEnd: done,
      onError: done,
    });
  };

  // A new search clears an AI answer for an older one.
  const shown = ai && (ai.query === q || !ai.searches) ? ai : null;
  if (!smartOn && !photoOn && !lensOn && !(voiceOn && mic)) return null;
  const photoInput = <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ""; }} />;
  return (
    <div className="space-y-3">
      {/* Find by photo (the home's Lens tile opens search?lens=1): the camera first, big. */}
      {lens && (photoOn || lensOn) && !shown ? (
        <section className="rounded-tile border border-line bg-card p-3.5">
          <p className="flex items-center gap-2"><span className="text-small font-extrabold tracking-[0.06em] text-mint-ink">{word("common.findByPhoto")}</span><AiBadge /></p>
          <label className="mt-2.5 grid h-44 cursor-pointer place-items-center rounded-box border-2 border-dashed border-gold bg-primary-dark text-center text-label font-bold text-on-primary">
            {busy ? <span className="inline-flex items-center gap-2"><Spinner className="!border-on-primary !border-t-transparent" />{word("search.looking")}</span> : <span>{word("common.pointTheCameraAt")}<span className="block text-caption font-normal text-on-primary-muted">{word("search.orChooseAPhoto")}</span></span>}
            {photoInput}
          </label>
          <p className="mt-2 text-small text-muted">{word("search.thePhotoIsRead")}</p>
        </section>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {smartOn && q.length >= 2 && !shown ? (
          <button type="button" onClick={() => void ask()} disabled={busy}
            className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-label font-semibold ${looksLikeRequest(q) ? "border-gold bg-cream text-ink" : "border-line bg-card text-ink hover:bg-sunken"}`}
            aria-label={word("search.askRationmartAi2", { q })}>
            <AiBadge />
            {word("search.ask")}{q}”
            {busy ? <Spinner className="h-4 w-4" /> : null}
          </button>
        ) : null}
        {voiceOn && mic ? (
          <button type="button" onClick={dictate} className="min-h-11 cursor-pointer rounded-xl border-[1.5px] border-primary-ink px-3 text-label font-bold text-primary-ink hover:bg-mint" aria-pressed={listening}>
            {listening ? word("common.listeningTapToStop2") : word("search.searchByVoice")}
          </button>
        ) : null}
        {(photoOn || lensOn) && !lens ? (
          <label className="flex min-h-11 cursor-pointer items-center rounded-xl border-[1.5px] border-primary-ink px-3 text-label font-bold text-primary-ink hover:bg-mint">
            {lensOn ? word("search.lensSearchWithA") : word("search.findAProductFrom")}
            {photoInput}
          </label>
        ) : null}
      </div>
      {micNotice ? <MicNotice onOk={() => { useVoice.getState().setMicNoticeSeen(); setMicNotice(false); dictate(); }} onCancel={() => setMicNotice(false)} /> : null}
      {error ? <p className="text-caption text-danger-ink" role="alert">{error}</p> : null}
      {shown ? (
        <AiResults storeId={storeId} note={shown.note} ids={shown.ids} searches={shown.searches}
          onSearch={(t) => { drop(null); router.push(`/search?q=${encodeURIComponent(t)}`); }}
          onAdded={used} onReject={() => drop("rejected")}
          report={{ feature: shown.feature, asked: shown.feature === "smart_search" ? shown.query : word("common.aPhotoNotKept"), recommendationId: shown.id }}
          source={shown.feature === "smart_search" && shown.query ? (position) => ({ from: "search", query: shown.query, position }) : undefined} />
      ) : null}
    </div>
  );
}

/** Words to try when the box is empty: the shop's own shelves (no guessing about the customer). */
function Suggested() {
  const categories = useCategories();
  const tree = useMemo(() => buildCategoryTree(categories.data ?? []), [categories.data]);
  const words = tree.flatMap((d) => d.children.slice(0, 2).map((c) => c.name)).slice(0, 10);
  if (words.length < 3) return null;
  return (
    <section aria-labelledby="suggested-searches" className="mt-5">
      <h2 id="suggested-searches" className="text-label font-bold text-muted">{word("search.popularInTheShop")}</h2>
      <ul className="mt-2 flex flex-wrap gap-2">
        {words.map((t) => <li key={t}><Pill href={`/search?q=${encodeURIComponent(t)}`}>{t}</Pill></li>)}
      </ul>
    </section>
  );
}

/**
 * notify build (0143): opened from a reminder (?ready=), the customer's usual items for its word come
 * first under "Ready for you"; the results follow as before. Opened any other way, nothing shows.
 */
function ReadyForYou({ storeId, ready }: { storeId: string; ready: string[] }) {
  const store = storeIdOf(storeId);
  const items = useQuery({ queryKey: ["ready-for-you", store, ready.join(",")], queryFn: () => catalogApi.byIds(store!, ready), enabled: !!store && ready.length > 0, staleTime: 60_000 });
  return (
    <Rail items={items.data} min={1} head={{ title: word("search.readyForYou"), subtitle: word("search.yourRegularItemsFirst") }} keyOf={(p) => p.id}
      render={(p) => <ProductCard product={p} tag={{ label: word("common.yourRegular"), tone: "mint" }} />} />
  );
}

function Results({ storeId }: { storeId: string }) {
  const params = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  const lens = params.get("lens") === "1";
  const ready = useMemo(() => readyIds(params.get("ready")), [params]);
  const results = useQuery({ queryKey: queryKeys.search(storeId, q), queryFn: () => catalogApi.search(storeId, q, 100), enabled: q.length >= 2 });
  const section = useLocation((s) => s.section);
  const [filters, setFilters] = useState<{ q: string; v: FilterValue }>({ q: "", v: {} });
  // A new search starts with no filters.
  const value = useMemo<FilterValue>(() => (filters.q === q ? filters.v : {}), [filters, q]);
  const list = useMemo(() => results.data ?? [], [results.data]);
  const groups = useMemo(() => searchGroups(list), [list]);
  const shown = useMemo(() => applySearchFilters(list, value), [list, value]);
  const names = useLocalNames(shown.map((p) => p.id));
  const recent = useRecentSearches();
  const [asking, setAsking] = useState(false);
  // The search (with how many results were in stock) goes to the demand report; one that found
  // something goes to the recent searches (this browser only).
  // speed build (0152): search results, from the search asked (typing stopped) to the results on screen.
  useEffect(() => {
    if (q.length >= 2) webTimer.start("search");
    else webTimer.cancel("search");
  }, [q]);
  useEffect(() => {
    if (results.data) webTimer.done("search");
  }, [results.data]);
  useEffect(() => {
    if (!results.data) return;
    analytics.search(q, results.data, { section, store_id: storeIdOf(storeId) });
    if (results.data.length) useRecentSearches.getState().add(q);
  }, [results.data, q, section, storeId]);
  return (
    <div className="space-y-4 py-5">
      {/* The AI tools search a store: not before a location is set (the default list, 0098). */}
      {storeIdOf(storeId) ? <AiTools storeId={storeId} q={q} lens={lens} /> : lens ? (
        <p className="rounded-tile bg-mint p-3.5 text-body">{word("search.findByPhotoLooks")}</p>
      ) : null}
      {ready.length > 0 && q.length >= 2 ? <ReadyForYou storeId={storeId} ready={ready} /> : null}
      {q.length < 2 ? (
        <>
          {recent.list.length ? (
            <section aria-labelledby="recent-searches">
              <div className="flex items-center gap-3">
                <h2 id="recent-searches" className="text-label font-bold text-muted">{word("search.recentSearches2")}</h2>
                <button type="button" className="cursor-pointer text-label font-bold text-primary-ink" onClick={recent.clear}>{word("common.clear")}</button>
              </div>
              <ul className="mt-2 flex flex-wrap gap-2">
                {recent.list.map((t) => <li key={t}><Pill href={`/search?q=${encodeURIComponent(t)}`}>{t}</Pill></li>)}
              </ul>
            </section>
          ) : null}
          <Suggested />
          {lens ? null : <p className="pt-4 text-center text-body text-muted">{word("search.searchForMilkAtta")}</p>}
        </>
      ) : results.isLoading ? (
        <div className="py-20 text-center"><Spinner /></div>
      ) : list.length ? (
        <div>
          <h1 className="mb-3 text-section font-extrabold sm:text-title lg:text-[1.5rem]">{word("search.showingResultsFor2")}{q}”<span className="ml-2 text-caption font-normal text-muted lg:text-body">{shown.length} {shown.length === 1 ? word("common.item3") : word("common.items2")}</span></h1>
          {/* A laptop: the filters as a panel on the left of the results (the mockup); a phone and a tablet: the Filters sheet. */}
          <div className="lg:grid lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start lg:gap-6">
          <FilterPanel groups={groups} value={value} onChange={(v) => setFilters({ q, v })} className="hidden lg:sticky lg:top-56 lg:block xl:top-40" />
          <div className="min-w-0">
          <FilterBar panel groups={groups} value={value} onChange={(v) => setFilters({ q, v })} count={(v) => applySearchFilters(list, v).length} sortLabel={sortLabel(groups, value)} />
          {shown.length ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 lg:gap-3.5">
              {/* search build (0191): an add here carries the words and the result's position (1 = first). */}
              {shown.map((p, i) => (
                <AddSourceProvider key={p.id} source={{ from: "search", query: q, position: i + 1 }}>
                  <ProductCard product={p} localName={names[p.id]} />
                </AddSourceProvider>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center">
              <p className="text-section font-extrabold">{word("common.nothingMatchesTheseFilters")}</p>
              <button type="button" className="mt-2 cursor-pointer text-label font-bold text-primary-ink underline" onClick={() => setFilters({ q, v: {} })}>{word("search.clearAllFilters")}</button>
            </div>
          )}
          <RequestIt initial={q} className="mt-5 sm:mt-[var(--section-gap)]" />
          </div>
          </div>
        </div>
      ) : (
        <div className="py-8 text-center">
          <h1 className="text-section font-extrabold">{word("search.noResultsFor")}{q}”</h1>
          <p className="mx-auto mt-1 max-w-sm text-body text-muted">{word("search.tryADifferentSpelling")}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <RequestButton q={q} open={asking} setOpen={setAsking} />
            <Link href="/categories" className="inline-flex h-11 items-center rounded-xl border-[1.5px] border-primary-ink px-4 text-label font-extrabold text-primary-ink hover:bg-mint">{word("search.browseCategories")}</Link>
          </div>
          <Suggested />
        </div>
      )}
    </div>
  );
}

/** "Request it" on no results (visitors log in first). */
function RequestButton({ q, open, setOpen }: { q: string; open: boolean; setOpen: (v: boolean) => void }) {
  const userId = useUserId();
  if (!userId) return <Link href={`/login?next=${encodeURIComponent(`/search?q=${q}`)}`} className="inline-flex h-11 items-center rounded-xl bg-gold px-4 text-label font-extrabold text-on-gold">{word("common.requestIt")}</Link>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex h-11 cursor-pointer items-center rounded-xl bg-gold px-4 text-label font-extrabold text-on-gold hover:brightness-95">{word("common.requestIt")}</button>
      <RequestSheet key={q} open={open} onClose={() => setOpen(false)} initial={q} />
    </>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center"><Spinner /></div>}>
      <StoreGate explore>{(storeId) => <Results storeId={storeId} />}</StoreGate>
    </Suspense>
  );
}
