"use client";

import type { MarketPricesResult, PriceImportRow, PriceSuggestionGroup, PriceSuggestionHere, PriceTarget } from "@ration/api";
import { describeAiError } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";

import { AiSuggestion, useAiFeature } from "@/components/ai";
import { Button, Card, Checkbox, Field, Select, Spinner, rupees, toPaise } from "@/components/ui";
import { ai, describePriceError, prices } from "@/lib/api";
import { downloadCsv, parseCsv } from "@/lib/csv";
import { indiaDay } from "@ration/shared";
import { SettingChanges } from "./setting-changes";

/**
 * Real prices (0078), admins only. Company rule (CLAUDE.md): every price here from AI or a web
 * search is a suggestion, labelled AI, with Accept, Edit or Reject. Accept sets the price through
 * Inventory's own action as you, and the change is logged under you; nothing changes on its own.
 * Suggestions stay within the owner's guard limits (Settings > Price guard limits).
 */

const PRICES_KEY = ["price-suggestions"] as const;

/** A store's pending price suggestions by item (one read for the whole inventory list). */
export function useStoreSuggestions(storeId: string, enabled: boolean): Map<string, PriceSuggestionHere> {
  const list = useQuery({ queryKey: [...PRICES_KEY, storeId, "any"], queryFn: () => prices.suggestions({ storeId }), enabled });
  return useMemo(() => {
    const out = new Map<string, PriceSuggestionHere>();
    for (const g of list.data ?? []) {
      const h = hereFrom(g, storeId);
      if (h) out.set(g.product_id, h);
    }
    return out;
  }, [list.data, storeId]);
}
const rs = (paise: number | null | undefined) => (paise === null || paise === undefined ? "—" : `₹${rupees(paise)}`);
const FEATURE_LABEL: Record<string, string> = { price_review: "Price review (web research)", market_prices: "Government market prices", admin_pricing: "Assistant (demand, stock, cost)" };
const dateLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

// ---------------------------------------------------------------------------------------------
// The suggestions list: grouped rows, sizes together under their product
// ---------------------------------------------------------------------------------------------

/** One grouped row: Accept (for all), Edit, Reject; each store or list underneath. */
function SuggestionRow({ g, onDone }: { g: PriceSuggestionGroup; onDone: (text: string, tone: "success" | "danger") => void }) {
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(rupees(g.suggested_price));
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const many = g.ids.length > 1;
  const run = useMutation({
    mutationFn: async (decision: "accept" | "reject") => {
      const edited = decision === "accept" && editing ? toPaise(price) : null;
      if (edited !== null && !(edited > 0)) throw new Error("Enter a price in rupees");
      if (edited !== null && edited > g.mrp) throw new Error(`The price cannot be above the MRP (${rs(g.mrp)})`);
      const opts = { price: edited !== null && edited !== g.suggested_price ? edited : null, note: decision === "reject" ? note : null };
      if (many) return prices.decideGroup(g.ids, decision, opts);
      const r = await prices.decide(g.ids[0], decision, opts);
      return { done: [r], errors: [] };
    },
    onSuccess: (r, decision) => {
      const failed = r.errors.length;
      if (failed) setError(r.errors.map((e) => `${g.targets.find((t) => t.id === e.id)?.code ?? e.id}: ${describePriceError({ message: e.error })}`).join(" · "));
      onDone(decision === "reject" ? `Rejected: ${g.name} ${g.unit_label}. Nothing changed.`
        : `${g.name} ${g.unit_label}: ${r.done.length} price${r.done.length === 1 ? "" : "s"} set as you${failed ? `; ${failed} refused` : ""}.`, failed ? "danger" : "success");
    },
    onError: (e) => setError(describePriceError(e)),
  });
  const reasons = g.reasons.filter((r) => r.kind !== "guard");
  const expected = g.expected as { units_a_day_now?: number; units_a_day_after?: number; elasticity?: number; elasticity_measured?: boolean; margin_a_week_now?: number | null; margin_a_week_after?: number | null } | null;
  const followingNote = (t: PriceTarget) => (t.section ? ` · ${t.following_stores ?? 0} stores follow it and take this price with it; customised stores get it to review`
    : t.follows_list ? " · follows the default list: its own price makes it customised" : "");
  return (
    <li className="space-y-1 rounded-lg border border-border bg-surface p-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="rounded bg-accent px-1.5 py-0.5 text-xs font-bold text-ink" title="AI suggestion">AI</span>
        <span className="font-medium">{g.unit_label}</span>
        <span className="text-muted">{rs(g.price_now)} →</span>
        <span className="font-semibold">{rs(g.suggested_price)}</span>
        <span className={Number(g.change_pct) < 0 ? "text-success" : "text-danger"}>{g.change_pct === null ? "" : `${g.change_pct > 0 ? "+" : ""}${g.change_pct}%`}</span>
        <span className="text-xs text-muted">MRP {rs(g.mrp)} · {g.area_name ?? g.price_area}</span>
        {g.surge ? <span className="text-xs text-gold-text">surge</span> : null}
        {g.clearing ? <span className="text-xs text-gold-text">clearing stock near expiry</span> : null}
      </div>
      <p className="text-xs">
        <span className="font-semibold">{FEATURE_LABEL[g.feature] ?? g.feature}:</span>{" "}
        {g.source_url ? <a href={g.source_url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{g.source}</a> : g.source}, {dateLabel(g.source_date)}
        {g.market_price !== null && g.market_price !== g.suggested_price ? ` · the source said ${rs(g.market_price)}` : ""}
      </p>
      {reasons.length ? <ul className="list-disc pl-5 text-xs">{reasons.map((r, i) => <li key={i}>{r.text}</li>)}</ul> : null}
      {expected && expected.units_a_day_now !== undefined ? (
        <p className="text-xs text-muted">
          Expected: about {expected.units_a_day_now} to {expected.units_a_day_after} a day (elasticity {expected.elasticity}{expected.elasticity_measured ? ", measured" : ", assumed"})
          {expected.margin_a_week_now !== null && expected.margin_a_week_now !== undefined ? `; margin ${rs(expected.margin_a_week_now)} to ${rs(expected.margin_a_week_after)} a week` : ""}.
        </p>
      ) : null}
      {g.guard_notes.length ? <p className="text-xs text-gold-text">Your limits: {g.guard_notes.join("; ")}.</p> : null}
      <ul className="text-xs">
        {g.targets.map((t) => (
          <li key={t.id}>{t.code} · {t.name}{followingNote(t)}{t.wait_until ? ` · can change from ${new Date(t.wait_until).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}` : ""}</li>
        ))}
      </ul>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      {rejecting ? (
        <div className="flex flex-wrap items-center gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why not? (optional)" className="h-8 flex-1 rounded border border-border px-2 text-sm" />
          <Button size="sm" variant="danger" loading={run.isPending} onClick={() => run.mutate("reject")}>Reject{many ? " for all" : ""}</Button>
          <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>Back</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {editing ? <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" aria-label={`Your price for ${g.name} ${g.unit_label}`} className="h-8 w-24 rounded border border-border px-2 text-sm" /> : null}
          <Button size="sm" loading={run.isPending} onClick={() => { setError(null); run.mutate("accept"); }}>
            {editing ? `Accept as edited${many ? " for all" : ""}` : many ? "Accept for all" : "Accept"}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setEditing(!editing)}>{editing ? "Cancel edit" : "Edit"}</Button>
          <Button size="sm" variant="ghost" onClick={() => setRejecting(true)}>Reject{many ? " for all" : ""}</Button>
        </div>
      )}
    </li>
  );
}

/**
 * Pending price suggestions, grouped: one row when the item, price area, current price, suggested
 * price, source and date all match. Sizes are listed together under their product.
 */
export function PriceSuggestionList({ storeId, recommendationId, empty = "No price suggestions waiting." }: { storeId?: string | null; recommendationId?: string | null; empty?: string }) {
  const qc = useQueryClient();
  const [message, setMessage] = useState<{ text: string; tone: "success" | "danger" } | null>(null);
  const list = useQuery({
    queryKey: [...PRICES_KEY, storeId ?? "all", recommendationId ?? "any"],
    queryFn: () => prices.suggestions({ storeId, recommendationId }),
  });
  const products = useMemo(() => {
    const out = new Map<string, { title: string; rows: PriceSuggestionGroup[] }>();
    for (const g of list.data ?? []) {
      const key = g.group_id ?? g.product_id;
      const entry = out.get(key) ?? { title: g.group_name ?? g.name, rows: [] };
      entry.rows.push(g);
      out.set(key, entry);
    }
    return [...out.values()];
  }, [list.data]);
  if (list.isLoading) return <Spinner />;
  if (list.error) return <p className="text-sm text-danger">{describePriceError(list.error)}</p>;
  const done = (text: string, tone: "success" | "danger") => {
    setMessage({ text, tone });
    void qc.invalidateQueries({ queryKey: PRICES_KEY });
    void qc.invalidateQueries({ queryKey: ["location-listing"] });
  };
  return (
    <div className="space-y-3">
      {message ? <p className={`text-sm ${message.tone === "success" ? "text-success" : "text-danger"}`}>{message.text}</p> : null}
      {!products.length ? <p className="text-sm text-muted">{empty}</p> : null}
      {products.map((p) => (
        <div key={p.title + p.rows[0].key} className="space-y-1">
          <p className="text-sm font-semibold">{p.title}</p>
          <ul className="space-y-2">{p.rows.map((g) => <SuggestionRow key={g.key} g={g} onDone={done} />)}</ul>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Beside a price field (adding a product to a store, or editing its price)
// ---------------------------------------------------------------------------------------------
/** The latest suggestion for an item at a store (when adding it, or beside its price field). */
export function RecommendedPrice({ storeId, productId, onDone }: { storeId: string; productId: string; onDone?: () => void }) {
  const here = useQuery({ queryKey: [...PRICES_KEY, "for", storeId, productId], queryFn: () => prices.suggestionFor(storeId, productId), staleTime: 60_000 });
  return here.data ? <InlineSuggestion s={here.data} storeId={storeId} onDone={onDone} /> : null;
}

/** A store's pending suggestion from its grouped list, in the shape of the one beside a price field. */
export const hereFrom = (g: PriceSuggestionGroup, storeId: string): PriceSuggestionHere | null => {
  const t = g.targets.find((x) => x.store_id === storeId);
  return t ? { id: t.id, for_this_store: true, store_id: storeId, section: null, suggested_price: g.suggested_price, market_price: g.market_price, price_now: g.price_now,
               source: g.source, source_url: g.source_url, source_date: g.source_date, feature: g.feature, reasons: g.reasons, guard_notes: g.guard_notes,
               price_area: g.area_name ?? g.price_area, wait_until: t.wait_until } : null;
};

/** One suggestion beside a price field: labelled AI, with Accept, Edit and Reject. */
export function InlineSuggestion({ s, storeId, onDone }: { s: PriceSuggestionHere; storeId: string; onDone?: () => void }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (decision: "accept" | "reject") => {
      const edited = decision === "accept" && editing ? toPaise(price) : null;
      if (edited !== null && !(edited > 0)) throw new Error("Enter a price in rupees");
      return prices.decide(s.id, decision, { price: edited, storeId: s.for_this_store ? null : storeId });
    },
    onSuccess: (r) => {
      setDone(r.status === "rejected" ? "AI price rejected. Nothing changed." : `Set to ${rs(r.price ?? null)} as you.`);
      void qc.invalidateQueries({ queryKey: PRICES_KEY });
      onDone?.();
    },
    onError: (e) => setError(describePriceError(e)),
  });
  if (done) return <p className="mt-1 text-xs text-muted">{done}</p>;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1 text-xs" aria-label="AI price suggestion">
      <span className="rounded bg-accent px-1 font-bold text-ink">AI</span>
      <span title={[...s.reasons.map((r) => r.text), ...s.guard_notes].join(" ")}>
        {rs(s.suggested_price)}{s.for_this_store ? "" : ` (${s.price_area})`} · {s.source}, {dateLabel(s.source_date)}
      </span>
      {editing ? <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" className="h-7 w-20 rounded border border-border px-1" aria-label="Your price" /> : null}
      <button type="button" className="font-semibold text-primary underline" disabled={run.isPending} onClick={() => { setError(null); run.mutate("accept"); }}>{editing ? "Accept as edited" : "Accept"}</button>
      <button type="button" className="text-primary underline" onClick={() => { setEditing(!editing); setPrice(rupees(s.suggested_price)); }}>{editing ? "Cancel" : "Edit"}</button>
      {s.for_this_store ? <button type="button" className="text-muted underline" disabled={run.isPending} onClick={() => run.mutate("reject")}>Reject</button> : null}
      {error ? <span className="text-danger">{error}</span> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Export for price review, Import price recommendations
// ---------------------------------------------------------------------------------------------
const EXPORT_HEAD = ["row_type", "target", "target_name", "kind", "price_area", "lat", "lng", "product_id", "item_code", "product", "brand", "size", "group", "loose",
  "current_price", "mrp", "cost", "sold_last_4_weeks", "following_stores", "recommended_price", "source", "source_url", "source_date", "note"];
const IMPORT_ERROR: Record<string, string> = {
  UNKNOWN_STORE: "no store with that code (keep target as exported)", UNKNOWN_PRODUCT: "product_id changed (keep it as exported)",
  NOT_SOLD_THERE: "that store or list does not sell this item", BAD_PRICE: "recommended_price must be rupees, more than 0",
  SOURCE_REQUIRED: "give the source", BAD_DATE: "source_date must be a date (2026-11-15), not in the future",
};
/** "15/11/2026" or "2026-11-15" as 2026-11-15. */
const isoDay = (s: string) => {
  const t = s.trim();
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : t;
};

export function PriceReviewFile() {
  const qc = useQueryClient();
  const on = useAiFeature("price_review");
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ text: string; errors?: string[]; tone: "success" | "danger" } | null>(null);
  const exp = useMutation({
    mutationFn: prices.exportReview,
    onSuccess: (rows) => {
      downloadCsv(`price-review-${indiaDay()}.csv`, [EXPORT_HEAD, ...rows.map((r) => [
        r.row_type, r.target, r.target_name, r.kind, r.area_name, r.lat ?? "", r.lng ?? "", r.product_id, r.item_code ?? "", r.product, r.brand ?? "", r.size, r.group ?? "",
        r.loose ? "yes" : "no", rupees(r.price_now), rupees(r.mrp), r.cost === null ? "" : rupees(r.cost), r.sold_28d, r.following_stores ?? "", "", "", "", "", ""])]);
      setMessage({ text: `${rows.length} rows exported (every store and the default lists, which count as ${rows.find((r) => r.row_type === "default_list")?.area_name ?? "the default area"}).`, tone: "success" });
    },
    onError: (e) => setMessage({ text: describePriceError(e), tone: "danger" }),
  });
  const imp = useMutation({
    mutationFn: async (file: File) => {
      const table = parseCsv(await file.text());
      const head = (table[0] ?? []).map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
      const col = (n: string) => head.indexOf(n);
      if (col("target") < 0 || col("product_id") < 0 || col("recommended_price") < 0) throw new Error("The file needs the target, product_id and recommended_price columns, as exported.");
      const local: string[] = [];
      const rows: PriceImportRow[] = [];
      table.slice(1).forEach((cells, i) => {
        const line = i + 2;
        const get = (n: string) => (col(n) >= 0 ? (cells[col(n)] ?? "").trim() : "");
        const priceText = get("recommended_price").replace(/[₹,\s]/g, "");
        if (!priceText) return void rows.push({ line, target: get("target"), product_id: get("product_id"), price: null, source: "", source_date: "" });
        if (!(Number(priceText) > 0)) return void local.push(`Line ${line}: recommended_price must be rupees, more than 0`);
        rows.push({ line, target: get("target"), product_id: get("product_id"), price: toPaise(priceText), source: get("source"), source_url: get("source_url") || null,
                    source_date: isoDay(get("source_date")), note: get("note") || null });
      });
      const r = await prices.importReview(file.name, rows);
      return { ...r, errors: [...local, ...r.errors.map((e) => `Line ${e.line}: ${IMPORT_ERROR[e.error] ?? "could not be read; check the row"}`)] };
    },
    onSuccess: (r) => {
      setMessage({
        text: `Imported: ${r.stored} price suggestion${r.stored === 1 ? "" : "s"} to decide (labelled AI, below)${r.unchanged ? `; ${r.unchanged} already at that price within your limits` : ""}${r.blank ? `; ${r.blank} rows without a price left out` : ""}${r.errors.length ? `; ${r.errors.length} rows skipped` : ""}.`,
        errors: r.errors, tone: r.errors.length ? "danger" : "success",
      });
      void qc.invalidateQueries({ queryKey: PRICES_KEY });
    },
    onError: (e) => setMessage({ text: describePriceError(e), tone: "danger" }),
  });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" loading={exp.isPending} onClick={() => exp.mutate()}>Export for price review</Button>
        <Button size="sm" variant="secondary" loading={imp.isPending} disabled={!on} onClick={() => fileRef.current?.click()}>Import price recommendations</Button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) imp.mutate(f); }} />
      </div>
      <p className="text-xs text-muted">
        The export lists every store (kind, price area, map location) and the default lists, with each item&apos;s current price, MRP, cost and the last 4 weeks&apos; sales. Fill
        recommended_price (₹), source, source_url and source_date for each item from research for that store&apos;s area, then import it: each row becomes an AI suggestion to
        accept, edit or reject. Branded selling prices come only this way, from the brand&apos;s or the market&apos;s own prices, never copied from other apps.
        {on ? "" : " Import needs AI features > Price review from the web switched on."}
      </p>
      {message ? (
        <div className={`rounded-card border p-2 text-sm ${message.tone === "success" ? "border-success bg-success-tint" : "border-danger bg-danger-tint"}`}>
          <p>{message.text}</p>
          {message.errors?.length ? <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 text-xs">{message.errors.slice(0, 50).map((e) => <li key={e}>{e}</li>)}</ul> : null}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// One store: its price area, Market prices, its suggestions
// ---------------------------------------------------------------------------------------------
function MarketPrices({ storeId }: { storeId: string }) {
  const qc = useQueryClient();
  const on = useAiFeature("market_prices");
  const [result, setResult] = useState<MarketPricesResult | null>(null);
  const fetchIt = useMutation({
    mutationFn: () => ai.marketPrices(storeId),
    onSuccess: (r) => { setResult(r.output); void qc.invalidateQueries({ queryKey: PRICES_KEY }); },
  });
  return (
    <div className="space-y-2">
      <Button size="sm" variant="secondary" disabled={!on} loading={fetchIt.isPending} onClick={() => fetchIt.mutate()}>Market prices</Button>
      {!on ? <span className="ml-2 text-xs text-muted">Switch on AI features &gt; Government market prices to fetch today&apos;s rates.</span> : null}
      {fetchIt.error ? <p className="text-sm text-danger">{describeAiError(fetchIt.error)}</p> : null}
      {result ? (
        <AiSuggestion title={`Government rates for ${result.area_name}`}>
          <ul className="text-xs">
            {result.sources.map((s) => (
              <li key={s.name}><a href={s.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{s.name}</a>: {s.ok ? `${s.quotes} rates${s.date ? ` for ${dateLabel(s.date)}` : ""}` : s.error ?? "not reached"}</li>
            ))}
          </ul>
          {result.matched.length ? (
            <table className="w-full text-left text-xs">
              <thead className="text-muted"><tr><th>Item</th><th>Price now</th><th>Retail (DCA) for this size</th><th>Mandi (wholesale) for this size</th></tr></thead>
              <tbody>{result.matched.map((m) => (
                <tr key={m.product_id}><td>{m.name} {m.unit_label}</td><td>{rs(m.price)}</td>
                  <td>{m.retail ? `${rs(m.retail.for_size)} (${dateLabel(m.retail.date)})` : "—"}</td><td>{m.mandi ? `${rs(m.mandi.for_size)} (${dateLabel(m.mandi.date)})` : "—"}</td></tr>
              ))}</tbody>
            </table>
          ) : <p className="text-xs text-muted">No loose or unbranded item here matches a commodity the government publishes.</p>}
          {result.unmatched.length ? <p className="text-xs text-muted">Not in kg or litres, so no rate applies: {result.unmatched.join(", ")}.</p> : null}
          <p className="text-xs">{result.price_lines_stored ?? result.price_lines.length} suggestion(s) added to the list below. Branded items never take these rates.</p>
        </AiSuggestion>
      ) : null}
    </div>
  );
}

function StoreArea({ storeId }: { storeId: string }) {
  const qc = useQueryClient();
  const area = useQuery({ queryKey: ["store-price-area", storeId], queryFn: () => prices.storeArea(storeId) });
  const settings = useQuery({ queryKey: ["pricing-settings"], queryFn: prices.settings });
  const set = useMutation({
    mutationFn: (code: string | null) => prices.setStoreArea(storeId, code),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["store-price-area", storeId] }); void qc.invalidateQueries({ queryKey: PRICES_KEY }); },
  });
  if (!area.data) return null;
  const a = area.data;
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <Select label="Price area" value={a.price_area} disabled={set.isPending} onChange={(e) => set.mutate(e.target.value)}>
        {(settings.data?.areas ?? [{ code: a.price_area, name: a.area_name }]).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
      </Select>
      <span className="pb-2 text-xs text-muted">
        {a.set_by_admin ? `Chosen by ${a.set_by ?? "an admin"}; the map location says ${a.from_map}.` : "From the store's map location."} Suggestions use this area&apos;s rates.
      </span>
      {a.set_by_admin ? <Button size="sm" variant="ghost" onClick={() => set.mutate(null)}>Use the map location</Button> : null}
      {set.error ? <span className="text-xs text-danger">{describePriceError(set.error)}</span> : null}
    </div>
  );
}

/** Inventory > Prices (admins): the store's price area, the price review file, market prices and the suggestions. */
export function PricePanel({ store }: { store: { id: string; name: string; code: string } }) {
  const [scope, setScope] = useState<"store" | "all">("store");
  return (
    <Card title="Prices: suggestions (AI)">
      <div className="space-y-3">
        <StoreArea storeId={store.id} />
        <PriceReviewFile />
        <MarketPrices storeId={store.id} />
        <div className="flex gap-1 text-sm">
          {(["store", "all"] as const).map((s) => (
            <button key={s} type="button" onClick={() => setScope(s)} className={`rounded-full border px-3 py-1 ${scope === s ? "border-primary bg-primary text-white" : "border-border bg-surface"}`}>
              {s === "store" ? `${store.code} only` : "All stores and the default lists"}
            </button>
          ))}
        </div>
        <AiSuggestion title="Price suggestions">
          <PriceSuggestionList key={scope} storeId={scope === "store" ? store.id : null} empty={scope === "store" ? `No price suggestions for ${store.name}.` : "No price suggestions waiting."} />
        </AiSuggestion>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// Settings: the owner's guard limits, staffing rates and price areas (fixed settings, not AI)
// ---------------------------------------------------------------------------------------------
export function PricingSettingsCard() {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ["pricing-settings"], queryFn: prices.settings });
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [area, setArea] = useState({ code: "", name: "", state: "", dca_centre: "", mandi_district: "", lat: "", lng: "", radius_km: "60" });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const after = (text: string) => { setError(null); setSaved(text); void qc.invalidateQueries({ queryKey: ["pricing-settings"] }); };
  const save = useMutation({
    mutationFn: async () => {
      const v = f!;
      await prices.setPricing({ max_step_pct: Number(v.max_step_pct), min_days_between: Number(v.min_days_between), profit_floor_pct: Number(v.profit_floor_pct),
                                clearing_days: Number(v.clearing_days), staples_never_surged: v.staples_never_surged === "yes" });
      await prices.setStaffing({ min_orders: Number(v.min_orders), weeks: Number(v.weeks), packer_orders_per_hour: Number(v.packer), rider_orders_per_hour: Number(v.rider) });
    },
    onSuccess: () => after("Saved."),
    onError: (e) => setError(describePriceError(e)),
  });
  const addArea = useMutation({
    mutationFn: () => {
      if (!/^[a-z][a-z0-9_]{1,39}$/.test(area.code)) throw new Error("Code: small letters, numbers and _ (for example vizag)");
      return prices.saveArea(area.code, { name: area.name, state: area.state, dca_centre: area.dca_centre || null, mandi_district: area.mandi_district || null,
                                          lat: Number(area.lat), lng: Number(area.lng), radius_km: Number(area.radius_km) });
    },
    onSuccess: () => { after(`Price area ${area.name} saved; stores inside its circle use it now.`); setArea({ code: "", name: "", state: "", dca_centre: "", mandi_district: "", lat: "", lng: "", radius_km: "60" }); },
    onError: (e) => setError(describePriceError(e)),
  });
  if (!s.data) return <Card title="Price guard limits and staffing"><Spinner /></Card>;
  const d = s.data;
  const v = f ?? {
    max_step_pct: String(d.pricing.max_step_pct), min_days_between: String(d.pricing.min_days_between), profit_floor_pct: String(d.pricing.profit_floor_pct),
    clearing_days: String(d.pricing.clearing_days), staples_never_surged: d.pricing.staples_never_surged ? "yes" : "no",
    min_orders: String(d.staffing.min_orders), weeks: String(d.staffing.weeks), packer: String(d.staffing.packer_orders_per_hour), rider: String(d.staffing.rider_orders_per_hour),
  };
  const field = (key: string, label: string) => <Field label={label} value={v[key]} inputMode="decimal" onChange={(e) => setF({ ...v, [key]: e.target.value })} />;
  return (
    <Card title="Price guard limits, staffing and price areas">
      <div className="space-y-4">
        <p className="text-xs text-muted">Limits on every AI price suggestion (the price review, market prices and the assistant). Suggestions are kept within them, and Accept or Edit beyond them is refused. A price is never above MRP.</p>
        <div className="grid gap-3 md:grid-cols-3">
          {field("max_step_pct", "Largest step (%)")}
          {field("min_days_between", "Days between changes of an item")}
          {field("profit_floor_pct", "Profit floor over cost (%)")}
          {field("clearing_days", "Clearing: expiring within (days)")}
          <div className="flex items-end"><Checkbox label="Staples are never raised for a surge" checked={v.staples_never_surged === "yes"} onChange={(e) => setF({ ...v, staples_never_surged: e.target.checked ? "yes" : "no" })} /></div>
        </div>
        <p className="text-xs text-muted">Staffing suggestions: each store&apos;s own rates from its pick and delivery times once it has enough orders; the fixed rates until then.</p>
        <div className="grid gap-3 md:grid-cols-4">
          {field("min_orders", "Orders needed to learn")}
          {field("weeks", "Within (weeks)")}
          {field("packer", "Fixed: orders an hour per packer")}
          {field("rider", "Fixed: orders an hour per rider")}
        </div>
        <Button size="sm" loading={save.isPending} disabled={!f} onClick={() => save.mutate()}>Save limits and staffing</Button>
        <div className="space-y-2">
          <p className="text-sm font-semibold">Price areas</p>
          <p className="text-xs text-muted">A store takes the nearest area whose circle holds its map location, else the default area; an admin can choose another on Inventory. Each area says whose government rates apply.</p>
          <ul className="text-sm">
            {d.areas.map((a) => <li key={a.code}>{a.name}{a.is_default ? " (default)" : ""} · {a.state} · DCA centre {a.dca_centre ?? "—"} · mandi district {a.mandi_district ?? "whole state"} · {a.radius_km} km around {a.lat}, {a.lng} · {a.stores} stores</li>)}
          </ul>
          <div className="grid gap-2 md:grid-cols-4">
            {(["code", "name", "state", "dca_centre", "mandi_district", "lat", "lng", "radius_km"] as const).map((k) => (
              <Field key={k} label={{ code: "Code", name: "Name", state: "State", dca_centre: "DCA centre", mandi_district: "Mandi district", lat: "Latitude", lng: "Longitude", radius_km: "Radius (km)" }[k]}
                     value={area[k]} onChange={(e) => setArea({ ...area, [k]: e.target.value })} />
            ))}
          </div>
          <Button size="sm" variant="secondary" loading={addArea.isPending} onClick={() => addArea.mutate()}>Add or change a price area</Button>
        </div>
        {error ? <p className="text-sm text-danger">{error}</p> : saved ? <p className="text-sm text-success">{saved}</p> : null}
      </div>
      <SettingChanges setting="pricing" />
      <SettingChanges setting="staffing" />
    </Card>
  );
}
