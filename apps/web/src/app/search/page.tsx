"use client";

import { assistantLanguage, brandsOf, describeAiError, isVisionUnavailable, sortAndFilter, storeIdOf, type AiReportFeature, type BrowseOptions } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";

import { useAiFeature } from "@/components/ai";
import { AiResults, MicNotice, readPhoto } from "@/components/ai/AiResults";
import { BrowseControls } from "@/components/catalog/BrowseControls";
import { ProductGrid } from "@/components/catalog/ProductCard";
import { StoreGate } from "@/components/catalog/StoreGate";
import { Empty, Spinner } from "@/components/ui";
import { analytics } from "@/lib/analytics";
import { aiApi, catalogApi, queryKeys } from "@/lib/api";
import { canListen, listen } from "@/lib/speech";
import { useLocation } from "@/stores/location";
import { useAssistantLang, useMicBusy, useVoice } from "@/stores/voice";
import { useRecentSearches } from "@/stores/recentSearches";

/** An AI search or product-photo answer, shown above the normal results. */
type AiAnswer = { id: string | null; note: string; ids: string[]; searches?: string[]; used: boolean; query: string; feature: AiReportFeature };
/** A request in words ("breakfast things under 100") rather than an item name. */
const looksLikeRequest = (q: string) => q.split(/\s+/).length >= 3 || /\d/.test(q);

/**
 * AI search, voice search and product photos, each only when its AI feature is open to the customer.
 * The normal search below never depends on them: when the AI is off or fails, it is all there is.
 */
function AiTools({ storeId, q }: { storeId: string; q: string }) {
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
      setError(`${describeAiError(e)} Showing the normal search.`);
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
            const note = r.output.not_indexed ? "Lens is still learning the catalogue's photos. Try again later, or type a search." : `The closest-looking products here, the best match first.${read}`;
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
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {smartOn && q.length >= 2 && !shown ? (
          <button type="button" onClick={() => void ask()} disabled={busy}
            className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm ${looksLikeRequest(q) ? "border-accent bg-accent-tint" : "border-border bg-surface"}`}
            aria-label={`Ask RationMart AI: ${q}`}>
            <span className="rounded bg-accent px-1 text-[10px] font-bold text-ink">AI</span>
            Ask RationMart AI: “{q}”
            {busy ? <Spinner className="h-4 w-4" /> : null}
          </button>
        ) : null}
        {voiceOn && mic ? (
          <button type="button" onClick={dictate} className="min-h-11 rounded-xl border border-primary px-3 text-sm font-semibold text-primary" aria-pressed={listening}>
            {listening ? "Listening…" : "Search by voice"}
          </button>
        ) : null}
        {photoOn || lensOn ? (
          <label className="flex min-h-11 cursor-pointer items-center rounded-xl border border-primary px-3 text-sm font-semibold text-primary">
            {lensOn ? "Lens: search with a photo" : "Find a product from a photo"}
            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        ) : null}
      </div>
      {micNotice ? <MicNotice onOk={() => { useVoice.getState().setMicNoticeSeen(); setMicNotice(false); dictate(); }} onCancel={() => setMicNotice(false)} /> : null}
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
      {shown ? (
        <AiResults storeId={storeId} note={shown.note} ids={shown.ids} searches={shown.searches}
          onSearch={(t) => { drop(null); router.push(`/search?q=${encodeURIComponent(t)}`); }}
          onAdded={used} onReject={() => drop("rejected")}
          report={{ feature: shown.feature, asked: shown.feature === "smart_search" ? shown.query : "(a photo, not kept)", recommendationId: shown.id }} />
      ) : null}
    </div>
  );
}

function Results({ storeId }: { storeId: string }) {
  const q = (useSearchParams().get("q") ?? "").trim();
  const results = useQuery({ queryKey: queryKeys.search(storeId, q), queryFn: () => catalogApi.search(storeId, q, 100), enabled: q.length >= 2 });
  const section = useLocation((s) => s.section);
  const [options, setOptions] = useState<BrowseOptions>({});
  const shown = useMemo(() => sortAndFilter(results.data ?? [], options), [results.data, options]);
  const brands = useMemo(() => brandsOf(results.data ?? []), [results.data]);
  const recent = useRecentSearches();
  // The search (with how many results were in stock) goes to the demand report; one that found
  // something goes to the recent searches (this browser only).
  useEffect(() => {
    if (!results.data) return;
    analytics.search(q, results.data, { section, store_id: storeIdOf(storeId) });
    if (results.data.length) useRecentSearches.getState().add(q);
  }, [results.data, q, section, storeId]);
  return (
    <div className="space-y-4 py-6">
      {/* The AI tools search a store: not before a location is set (the default list, 0098). */}
      {storeIdOf(storeId) ? <AiTools storeId={storeId} q={q} /> : null}
      {q.length < 2 ? (
        <>
          {recent.list.length ? (
            <section aria-labelledby="recent-searches">
              <div className="flex items-center gap-3">
                <h2 id="recent-searches" className="text-sm font-semibold text-muted">Recent searches</h2>
                <button type="button" className="text-sm font-semibold text-primary" onClick={recent.clear}>Clear</button>
              </div>
              <ul className="mt-2 flex flex-wrap gap-2">
                {recent.list.map((t) => <li key={t}><Link href={`/search?q=${encodeURIComponent(t)}`} className="inline-flex min-h-9 items-center rounded-full border border-border bg-surface px-3 text-sm hover:bg-surface-muted">{t}</Link></li>)}
              </ul>
            </section>
          ) : null}
          <Empty title="Search for products" body="Try milk, atta, chips or your favourite brand." />
        </>
      ) : results.isLoading ? (
        <div className="py-20 text-center"><Spinner /></div>
      ) : (
        <div>
          <h1 className="mb-4 text-xl font-bold">Results for “{q}”</h1>
          {results.data?.length ? <BrowseControls value={options} onChange={setOptions} brands={brands} hasVeg={results.data.some((p) => p.is_veg !== null)} /> : null}
          {results.data?.length ? (shown.length ? <ProductGrid products={shown} /> : <Empty title="Nothing matches these filters" body="Clear a filter to see more." />) : <Empty title={`No results for “${q}”`} body="Try a different spelling or browse categories." action="Browse categories" href="/categories" />}
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center"><Spinner /></div>}>
      <StoreGate explore>{(storeId) => <Results storeId={storeId} />}</StoreGate>
    </Suspense>
  );
}
