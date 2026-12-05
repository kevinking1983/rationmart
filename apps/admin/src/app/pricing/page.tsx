"use client";

import {
  describePricingError, formatPricingValue, parsePricingInput, parsePricingProposal, pricingInputText, PRICING_SECTIONS,
  type PricingMargins, type PricingProposal, type PricingSection, type PricingValue,
} from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { FilterNote } from "@/components/filter-note";
// signals build (0181): real figures beside the stop cost and the bags' cost, and the bag purchases.
import { BagCostReal, BagPurchasesCard, StopCostReal } from "@/components/real-figures";
import { ExtensionStatsFilter } from "@/extension";
import { EmptyState, NotForRole, PageHead, Tag } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import { Button, Card, Checkbox, Field, Select, Spinner } from "@/components/ui";
import { pricing } from "@/lib/api";
import { useUrlParams } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";

const KEY = ["pricing-margins"] as const;

/**
 * Console > Pricing and margins (review point 14; admins only, Console 1 = Console 2): every value
 * that shapes the margin, in sections (10-minute, 2-day, B2B, morning deliveries, shared values),
 * city-wide with a store's own value where one is set, each marked "to review" until the owner's
 * price review. Rider pay is the very value of Riders > Delivery rules (one source). Every change is
 * logged (the settings log); the What-if page sends values here to use after a confirmation box.
 * Fixed values the team sets, not AI.
 */
export default function PricingPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: KEY, queryFn: pricing.margins, enabled: adminUser });
  // Values the What-if page sent (pricingProposalHref): shown in a banner, used only after a yes.
  const [proposal, setProposal] = useState<PricingProposal[]>([]);
  // needs build (0178): "Needs you today" opens this with only the values still "to review".
  const [toReviewOnly, setToReviewOnly] = useState(false);
  useUrlParams((p) => { setProposal(parsePricingProposal(p)); setToReviewOnly(p.get("view") === "to_review"); });
  if (!adminUser) return <NotForRole crumbs={["Admin"]} title="Pricing and margins" />;
  const data = q.data;
  return (
    <div className="space-y-4">
      <PageHead
        crumbs={["Admin"]}
        title="Pricing and margins"
        sub="The fees, minimums and costs that shape every order's margin. City-wide, with a store's own value where one is set. Each value says “to review” until your price review."
        actions={<ExtensionStatsFilter report="realFigures" />}
      />
      {q.error ? <p className="text-sm text-danger-ink">{describePricingError(q.error)}</p> : null}
      {!data ? <Spinner /> : (
        <>
          {proposal.length ? <WhatIfBanner data={data} proposal={proposal} onDone={() => setProposal([])} /> : null}
          {toReviewOnly ? <FilterNote onClear={() => setToReviewOnly(false)}>the values still to review ({data.values.filter((v) => v.to_review).length}).</FilterNote> : null}
          {PRICING_SECTIONS.filter((sec) => !toReviewOnly || data.values.some((v) => v.section === sec.key && v.to_review)).map((sec) => (
            <SectionCard key={sec.key} section={sec.key} title={sec.title} sub={sec.sub} data={data} toReviewOnly={toReviewOnly} />
          ))}
          <BagPurchasesCard />
        </>
      )}
    </div>
  );
}

/** The city-wide value as words: "₹30", "25%", "Not set". */
const valueText = (v: PricingValue) => formatPricingValue(v.unit, v.value);

/** The confirmation box's body: each change on its own line. */
function ChangeList({ lines }: { lines: string[] }) {
  return (
    <>
      <ul className="list-disc space-y-0.5 pl-4 text-ink">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
      <p className="mt-2">New orders use them at once. Each change is logged under your name.</p>
    </>
  );
}

function WhatIfBanner({ data, proposal, onDone }: { data: PricingMargins; proposal: PricingProposal[]; onDone: () => void }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const rows = proposal.map((p) => {
    const v = data.values.find((x) => x.key === p.key);
    const store = p.storeId ? data.stores.find((s) => s.id === p.storeId) : null;
    const now = v ? (p.storeId ? v.overrides.find((o) => o.store_id === p.storeId)?.value ?? v.value : v.value) : null;
    return { p, v, store, line: v ? `${v.label}${store ? ` (${store.code})` : ""}: ${formatPricingValue(v.unit, now)} → ${formatPricingValue(v.unit, p.value)}` : null };
  }).filter((r) => r.v && r.line);
  const use = useMutation({
    mutationFn: () => pricing.useThisValue({ values: rows.map((r) => r.p), confirmed: true }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
      onDone();
      router.replace("/pricing");
    },
    onError: (e) => setError(describePricingError(e)),
  });
  if (!rows.length) return null;
  return (
    <Card tone="cream" title="Values from the What-if page" sub="Tried on the practice copy. Nothing has changed for real customers yet.">
      <ul className="space-y-1 text-sm">{rows.map((r) => <li key={`${r.p.key}@${r.p.storeId ?? ""}`}>{r.line}</li>)}</ul>
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button loading={use.isPending} onClick={async () => {
          if (await ask.confirm({
            title: rows.length === 1 ? "Change this value for real customers?" : `Change these ${rows.length} values for real customers?`,
            body: <ChangeList lines={rows.map((r) => r.line!)} />,
            confirmLabel: "Yes, change them",
            cancelLabel: "Go back",
          })) use.mutate();
        }}>Use these values…</Button>
        <Button variant="ghost" onClick={() => { onDone(); router.replace("/pricing"); }}>Not now</Button>
      </div>
    </Card>
  );
}

function SectionCard({ section, title, sub, data, toReviewOnly = false }: { section: PricingSection; title: string; sub: string; data: PricingMargins; toReviewOnly?: boolean }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const values = data.values.filter((v) => v.section === section);
  const stores = data.stores.filter((s) => s.sections.includes(section));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, { text: string; reviewed: boolean }>>({});
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: KEY });

  const startEdit = () => {
    setDraft(Object.fromEntries(values.map((v) => [v.key, { text: pricingInputText(v.unit, v.value), reviewed: !v.to_review }])));
    setError(null);
    setEditing(true);
  };
  const changes = values.flatMap((v) => {
    const d = draft[v.key];
    if (!d) return [];
    const value = d.text.trim() === "" && v.nullable ? null : parsePricingInput(v.unit, d.text);
    const valueChanged = value !== v.value;
    const reviewChanged = d.reviewed === v.to_review;
    return valueChanged || reviewChanged ? [{ v, value, valueChanged, reviewChanged, reviewed: d.reviewed }] : [];
  });
  const bad = changes.filter((c) => c.valueChanged && c.value === null && !c.v.nullable);
  const save = useMutation({
    mutationFn: async () => {
      for (const c of changes) {
        if (c.valueChanged) await pricing.setValue({ key: c.v.key, value: c.value, reviewed: c.reviewChanged ? c.reviewed : null });
        else await pricing.markReviewed(c.v.key, null, c.reviewed);
      }
    },
    onSuccess: () => { setEditing(false); refresh(); },
    onError: (e) => { setError(describePricingError(e)); refresh(); },
  });
  const removeOverride = useMutation({
    mutationFn: (a: { key: PricingValue["key"]; storeId: string }) => pricing.clearOverride(a.key, a.storeId),
    onSuccess: refresh,
    onError: (e) => setError(describePricingError(e)),
  });
  const toReview = values.filter((v) => v.to_review).length;

  return (
    <Card
      title={title}
      sub={sub}
      actions={editing ? null : <>
        {toReview ? <Tag tone="cream">{toReview === values.length ? "To review" : `${toReview} to review`}</Tag> : <Tag tone="mint">Reviewed</Tag>}
        <Button size="sm" variant="secondary" onClick={startEdit}>Change</Button>
      </>}
    >
      {editing ? (
        <div className="space-y-3">
          {values.map((v) => (
            <div key={v.key} className="grid items-end gap-2 sm:grid-cols-[1fr_180px_auto]">
              <div className="text-sm">
                <p className="font-bold">{v.label}</p>
                {v.hint ? <p className="text-xs text-muted">{v.hint}</p> : null}
                {v.linked ? <p className="text-xs text-muted">Also changes it in <Link className="font-bold text-primary-ink" href="/riders">Riders and tabs</Link>.</p> : null}
              </div>
              <Field
                label={v.unit === "paise" ? "₹" : v.unit === "pct" ? "%" : v.unit === "m" ? "Metres" : "Number"}
                inputMode="decimal"
                value={draft[v.key]?.text ?? ""}
                placeholder={v.nullable ? "Not set" : undefined}
                onChange={(e) => setDraft((d) => ({ ...d, [v.key]: { ...d[v.key], text: e.target.value } }))}
                error={draft[v.key] && draft[v.key].text.trim() !== "" && parsePricingInput(v.unit, draft[v.key].text) === null ? "A number, please" : null}
              />
              <Checkbox label="Reviewed" checked={draft[v.key]?.reviewed ?? false} onChange={(e) => setDraft((d) => ({ ...d, [v.key]: { ...d[v.key], reviewed: e.target.checked } }))} />
            </div>
          ))}
          {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
          <div className="flex gap-2">
            <Button
              loading={save.isPending}
              disabled={!changes.length || bad.length > 0}
              onClick={async () => {
                const lines = changes.map((c) => c.valueChanged
                  ? `${c.v.label}: ${valueText(c.v)} → ${formatPricingValue(c.v.unit, c.value)}`
                  : `${c.v.label}: ${c.reviewed ? "reviewed" : "back to review"}`);
                if (await ask.confirm({
                  title: `Save ${changes.length === 1 ? "this change" : `these ${changes.length} changes`}?`,
                  body: <ChangeList lines={lines} />,
                  confirmLabel: "Save",
                })) save.mutate();
              }}
            >Save</Button>
            <Button variant="ghost" onClick={() => { setEditing(false); setError(null); }}>Cancel</Button>
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-line-soft text-sm">
          {values.filter((v) => !toReviewOnly || v.to_review).map((v) => (
            <li key={v.key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2">
              <span className="min-w-0">
                <span className="font-semibold">{v.label}</span>
                {v.hint ? <span className="block text-xs text-muted">{v.hint}</span> : null}
                {/* signals build (0181, point 215): the real figure beside the two estimates. */}
                {v.key === "morning.stop_cost" ? <StopCostReal after={refresh} /> : v.key === "shared.bag_cost" ? <BagCostReal after={refresh} /> : null}
                {v.overrides.length ? (
                  <span className="mt-1 flex flex-wrap gap-2">
                    {v.overrides.map((o) => (
                      <span key={o.store_id} className="inline-flex items-center gap-1 rounded-tag bg-sunken px-2 py-0.5 text-xs">
                        {o.store_code}: <b>{formatPricingValue(v.unit, o.value)}</b>
                        <button
                          type="button"
                          className="ml-1 cursor-pointer font-bold text-danger-ink"
                          aria-label={`Remove ${o.store_name}'s own value`}
                          onClick={async () => {
                            if (await ask.confirm({ title: `${o.store_name} back to the city-wide value?`, body: `${v.label}: ${formatPricingValue(v.unit, o.value)} → ${valueText(v)}`, confirmLabel: "Remove its own value" })) removeOverride.mutate({ key: v.key, storeId: o.store_id });
                          }}
                        >✕</button>
                      </span>
                    ))}
                  </span>
                ) : null}
              </span>
              <span className="flex items-center gap-2">
                <b>{valueText(v)}</b>
                {v.to_review ? <Tag tone="cream">To review</Tag> : null}
                {v.linked ? <Tag tone="grey" title="The same value as Riders > Delivery rules">Rider pay rates</Tag> : null}
                {v.source === "what_if" ? <Tag tone="grey">From What-if</Tag> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {error && !editing ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
      {!editing && stores.length && values.some((v) => v.store_override) ? (
        adding ? <OverrideForm values={values.filter((v) => v.store_override)} stores={stores} onClose={() => setAdding(false)} />
          : <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAdding(true)}>+ Add a store override</Button>
      ) : null}
      <SettingChanges setting="pricing_margins" />
    </Card>
  );
}

/** One store's own value for one of the section's values. */
function OverrideForm({ values, stores, onClose }: { values: PricingValue[]; stores: PricingMargins["stores"]; onClose: () => void }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
  const [key, setKey] = useState(values[0]?.key ?? "");
  const v = values.find((x) => x.key === key);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const value = v ? parsePricingInput(v.unit, text) : null;
  const save = useMutation({
    mutationFn: () => pricing.setValue({ key: v!.key, value, storeId }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: KEY }); onClose(); },
    onError: (e) => setError(describePricingError(e)),
  });
  if (!stores.length || !v) return <EmptyState compact title="No store can take its own value here." hint="Stores of this kind show here once they exist." />;
  const store = stores.find((s) => s.id === storeId);
  return (
    <div className="mt-3 rounded-card border border-line p-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <Select label="Store" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
          {stores.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
        </Select>
        <Select label="Value" value={key} onChange={(e) => setKey(e.target.value as typeof key)}>
          {values.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
        </Select>
        <Field label={v.unit === "paise" ? "₹" : v.unit === "pct" ? "%" : v.unit === "m" ? "Metres" : "Number"} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)}
          placeholder={pricingInputText(v.unit, v.value)} />
      </div>
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
      <div className="mt-2 flex gap-2">
        <Button size="sm" loading={save.isPending} disabled={value === null || !store} onClick={async () => {
          if (await ask.confirm({
            title: `${store!.name}: its own ${v.label.toLowerCase()}?`,
            body: `${formatPricingValue(v.unit, v.value)} city-wide → ${formatPricingValue(v.unit, value)} at ${store!.name}. New orders there use it at once.`,
            confirmLabel: "Save",
          })) save.mutate();
        }}>Save</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}
