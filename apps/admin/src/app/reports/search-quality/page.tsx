"use client";

// search build (0191, review point 148): Reports > Search quality. Plain counts of what the app and website recorded
// (no AI): the share of searches that found nothing, adds to cart by where they came from and by the result's
// position, and the searches typed again. The AI's words for the searches that find nothing wait in Rules > Words.
// Built once here, so Console 2 has it too (no orders or money on this page).
import { ADD_SOURCE_HINT, ADD_SOURCE_LABEL, pctText, type AddSourceKey, type SearchSection } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { NotForRole, PageHead, StatGrid, Tabs, Toolbar } from "@/components/page-head";
import { Card, Select, Spinner, Stat, Table } from "@/components/ui";
import { admin, describeError, qk, searchQuality } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const SOURCES: AddSourceKey[] = ["search", "home", "mira", "dish", "list", "other"];
const SECTIONS = [{ value: "customer", label: "Customers" }, { value: "b2b", label: "Business shops" }] as const;
const placeName = (p: string) => (p ? p.charAt(0).toUpperCase() + p.slice(1).replace(/_/g, " ") : "Not known");
const share = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 1000) / 10}%` : "–");

/** A row with its count and a plain bar (share of the largest). */
function Bar({ label, hint, n, max, of }: { label: string; hint?: string; n: number; max: number; of: number }) {
  return (
    <li className="py-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm"><span><b>{label}</b>{hint ? <span className="block text-xs text-muted">{hint}</span> : null}</span><span className="whitespace-nowrap">{n.toLocaleString("en-IN")} <span className="text-xs text-muted">{share(n, of)}</span></span></div>
      <div className="mt-1 h-1.5 rounded-full bg-sunken" aria-hidden><div className="h-1.5 rounded-full bg-primary" style={{ width: `${max > 0 ? Math.max(2, (n / max) * 100) : 0}%` }} /></div>
    </li>
  );
}

export default function SearchQualityPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [days, setDays] = useState(7);
  const [storeId, setStoreId] = useState("");
  const [section, setSection] = useState<SearchSection>("customer");
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const report = useQuery({ queryKey: ["search-quality", days, storeId, section], queryFn: () => searchQuality.report(days, storeId || null, section), enabled: adminUser });
  if (!adminUser) return <NotForRole crumbs={["Reports"]} title="Search quality" />;
  const r = report.data;
  const maxSource = r ? Math.max(...SOURCES.map((k) => r.adds_by_source[k] ?? 0)) : 0;
  const searchAdds = r?.adds_by_source.search ?? 0;
  const maxPos = r ? Math.max(0, ...r.adds_by_position.map((p) => p.adds)) : 0;
  const homeAdds = r?.adds_by_source.home ?? 0;
  const maxPlace = r ? Math.max(0, ...r.home_places.map((p) => p.adds)) : 0;

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title="Search quality"
        sub="How well search finds what customers want, from what the app and website recorded. Plain counts, no AI. Adds from apps older than this one show under Elsewhere." />
      <Toolbar card>
        <div className="w-40"><Select label="Period" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
          <option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
        </Select></div>
        <div className="w-56"><Select label="Location" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
          <option value="">All locations</option>
          {(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
        </Select></div>
        <Tabs label="Who searched" tabs={SECTIONS} value={section} onChange={setSection} />
      </Toolbar>
      {report.error ? <p className="text-sm text-danger-ink">{describeError(report.error)}</p> : null}
      {!r ? (report.isLoading ? <Spinner /> : null) : (
        <>
          <StatGrid cols={5}>
            <Stat label="Searches" value={r.searches.toLocaleString("en-IN")} />
            <Stat label="Found nothing" value={pctText(r.nothing_pct)} sub={`${r.nothing} searches`} tone={r.nothing_pct !== null && r.nothing_pct >= 10 ? "danger" : "card"} />
            <Stat label="Found only items out of stock" value={pctText(r.out_only_pct)} sub={`${r.out_only} searches`} />
            <Stat label="Typed again within 2 minutes" value={pctText(r.typed_again_pct)} sub={`${r.typed_again} searches: other words, nothing added first`} />
            <Stat label="Led to an add" value={pctText(r.led_to_add_pct)} sub={`${r.led_to_add} of the searches that found something`} />
          </StatGrid>

          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Card title="Adds to cart by where they came from" sub={`${r.adds.toLocaleString("en-IN")} adds in this period.`}>
              <ul className="divide-y divide-line-soft">
                {SOURCES.map((k) => <Bar key={k} label={ADD_SOURCE_LABEL[k]} hint={ADD_SOURCE_HINT[k]} n={r.adds_by_source[k] ?? 0} max={maxSource} of={r.adds} />)}
              </ul>
            </Card>

            <Card title="Adds from search by position" sub="Where in the results the item stood. Most adds near the top means the best match comes first.">
              {searchAdds ? (
                <ul className="divide-y divide-line-soft">
                  {r.adds_by_position.map((p) => <Bar key={p.position} label={p.position === "1" ? "First result" : `Position ${p.position}`} n={p.adds} max={maxPos} of={searchAdds} />)}
                </ul>
              ) : <p className="text-sm text-muted">No adds from search in this period.</p>}
            </Card>
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card title="Searches that found nothing" actions={<Link href="/rules" className="text-xs font-bold text-primary-ink hover:underline">Customer words ›</Link>}>
              {r.top_nothing.length ? (
                <Table head={["Search", "Times", "Visits"]}>
                  {r.top_nothing.map((s) => (
                    <tr key={s.query}><td className="px-3 py-2 font-bold">{s.query}</td><td className="px-3 py-2">{s.times}</td><td className="px-3 py-2">{s.visits}</td></tr>
                  ))}
                </Table>
              ) : <p className="text-sm text-muted">None in this period.</p>}
              <p className="mt-2 text-xs text-muted">
                Add the word customers use in Rules &gt; Words, or the product.
                {r.word_suggestions_waiting ? <> The AI has <Link href="/rules" className="font-bold text-primary-ink hover:underline">{r.word_suggestions_waiting} word {r.word_suggestions_waiting === 1 ? "suggestion" : "suggestions"}</Link> waiting for you.</> : null}
              </p>
            </Card>

            <Card title="Adds from Home by place">
              {r.home_places.length ? (
                <ul className="divide-y divide-line-soft">{r.home_places.map((p) => <Bar key={p.place} label={placeName(p.place)} n={p.adds} max={maxPlace} of={homeAdds} />)}</ul>
              ) : <p className="text-sm text-muted">No adds from Home in this period.</p>}
            </Card>
          </div>

          <Card title="Searches typed again" sub="A search followed within 2 minutes, in the same visit, by other words, with nothing added from the first. Often a misspelling, or a word we do not know.">
            {r.top_again.length ? (
              <Table head={["First typed", "Then typed", "Times"]}>
                {r.top_again.map((a) => (
                  <tr key={`${a.from}>${a.to}`}><td className="px-3 py-2">{a.from}</td><td className="px-3 py-2 font-bold">{a.to}</td><td className="px-3 py-2">{a.times}</td></tr>
                ))}
              </Table>
            ) : <p className="text-sm text-muted">None in this period.</p>}
          </Card>
        </>
      )}
    </div>
  );
}
