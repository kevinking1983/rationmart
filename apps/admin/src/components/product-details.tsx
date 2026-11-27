"use client";

import { DEFAULT_LIST_SECTION_LABEL, MAKER_KIND_LABEL, markValueText, sourceUrl, type BrandDetails, type MakerKind, type MarkField, type ValueMark } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { describeDetailError, productDetails } from "@/lib/api";

import { AiBadge, Button, Field, Select, fmtDate } from "./ui";

// Product details the law requires (0109), on the Console's product page: what the customer's page
// shows and what is still missing, the brand's own details (every product of the brand shows them),
// and the "Researched, to review" marks next to each researched value. Built once here, so Console 2
// has it too. Customers never see the marks.

export const productLegalKey = (productId: string) => ["product-legal", productId] as const;
export const TO_REVIEW_KEY = ["details-to-review"] as const;

export const useProductLegal = (productId: string | undefined) =>
  useQuery({ queryKey: productLegalKey(productId ?? ""), queryFn: () => productDetails.productLegal(productId!), enabled: !!productId });

/** The mark on one field: the product's own first, else its brand's. */
export const markFor = (marks: ValueMark[] | undefined, field: MarkField): ValueMark | undefined =>
  (marks ?? []).find((m) => m.field === field && m.target === "product") ?? (marks ?? []).find((m) => m.field === field && m.target === "brand");

const CONFIDENCE: Record<string, string> = { high: "sure", medium: "fairly sure", low: "not sure" };

/**
 * "Researched, to review" next to a value: what the research found, its source (a link), how sure
 * it is, and Reviewed (an edit of the value clears it too). A decided mark says who and when.
 */
export function MarkNote({ mark, className = "" }: { mark: ValueMark | undefined; className?: string }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const reviewed = useMutation({
    mutationFn: () => productDetails.markReviewed([mark!.id]),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ["product-legal"] });
      void qc.invalidateQueries({ queryKey: TO_REVIEW_KEY });
    },
    onError: (e) => setError(describeDetailError(e)),
  });
  if (!mark) return null;
  const url = sourceUrl(mark.source);
  if (mark.status !== "to_review") {
    const what = mark.status === "reviewed" ? "Reviewed" : mark.status === "edited" ? "Changed by hand" : "Replaced";
    return <p className={`text-xs text-muted ${className}`}>{what}{mark.decided_by ? ` by ${mark.decided_by}` : ""}{mark.decided_at ? `, ${fmtDate(mark.decided_at)}` : ""}</p>;
  }
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-gold bg-cream px-2 py-1 text-xs ${className}`}>
      <span className="inline-flex items-center gap-1 font-semibold text-gold-ink" title="Found by AI research under the owner's permission of 26 Nov 2026; the prime review before launch checks it."><AiBadge />Researched, to review</span>
      <span>{markValueText(mark.field, mark.value)}{mark.target === "brand" ? " · on the brand" : ""}</span>
      {mark.confidence ? <span className="text-muted">{CONFIDENCE[mark.confidence] ?? mark.confidence}</span> : null}
      {url ? <a href={url} target="_blank" rel="noreferrer noopener" className="text-primary-ink underline" title={mark.source}>Source</a> : <span className="text-muted">Source: {mark.source}</span>}
      {mark.batch ? <span className="text-muted">{mark.batch}</span> : null}
      <Button type="button" size="sm" variant="secondary" loading={reviewed.isPending} onClick={() => reviewed.mutate()}>Reviewed</Button>
      {error ? <span className="text-danger-ink">{error}</span> : null}
      {mark.notes ? <span className="basis-full text-muted">Research notes: {mark.notes}</span> : null}
    </div>
  );
}

/** The brand's own details, edited for every product of the brand (an edit clears its mark). */
function BrandEditor({ brand, marks }: { brand: BrandDetails; marks: ValueMark[] }) {
  const qc = useQueryClient();
  const [f, setF] = useState(brand);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => productDetails.saveBrand(brand.id, { manufacturer: f.manufacturer, manufacturer_address: f.manufacturer_address, customer_care: f.customer_care, country_of_origin: f.country_of_origin, maker_kind: f.maker_kind }),
    onSuccess: () => {
      setSaved(true);
      setError(null);
      void qc.invalidateQueries({ queryKey: ["product-legal"] });
      void qc.invalidateQueries({ queryKey: TO_REVIEW_KEY });
    },
    onError: (e) => setError(describeDetailError(e)),
  });
  const set = <K extends keyof BrandDetails>(k: K, v: BrandDetails[K]) => { setF((x) => ({ ...x, [k]: v })); setSaved(false); };
  const brandMark = (field: MarkField) => marks.find((m) => m.target === "brand" && m.field === field);
  return (
    <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <p className="text-xs text-muted md:col-span-2">The brand&apos;s details: each of its {brand.products} product{brand.products === 1 ? "" : "s"} shows them unless the product has its own (above).</p>
      <div>
        <Select label="They are the" value={f.maker_kind ?? ""} onChange={(e) => set("maker_kind", (e.target.value || null) as MakerKind | null)}>
          <option value="">Not set (shown as manufacturer or packer)</option>
          {(Object.keys(MAKER_KIND_LABEL) as MakerKind[]).map((k) => <option key={k} value={k}>{MAKER_KIND_LABEL[k]}</option>)}
        </Select>
        <MarkNote mark={brandMark("maker_kind")} className="mt-1" />
      </div>
      <div>
        <Field label="Name" value={f.manufacturer ?? ""} onChange={(e) => set("manufacturer", e.target.value || null)} maxLength={200} />
        <MarkNote mark={brandMark("manufacturer")} className="mt-1" />
      </div>
      <div className="md:col-span-2">
        <Field label="Their address" value={f.manufacturer_address ?? ""} onChange={(e) => set("manufacturer_address", e.target.value || null)} maxLength={500} />
        <MarkNote mark={brandMark("manufacturer_address")} className="mt-1" />
      </div>
      <div>
        <Field label="Consumer care (phone, email)" value={f.customer_care ?? ""} onChange={(e) => set("customer_care", e.target.value || null)} maxLength={300} />
        <MarkNote mark={brandMark("customer_care")} className="mt-1" />
      </div>
      <div>
        <Field label="Country of origin" value={f.country_of_origin ?? ""} onChange={(e) => set("country_of_origin", e.target.value || null)} maxLength={80} />
        <MarkNote mark={brandMark("country_of_origin")} className="mt-1" />
      </div>
      {error ? <p className="text-sm text-danger-ink md:col-span-2">{error}</p> : null}
      <div className="md:col-span-2"><Button type="submit" variant="secondary" loading={save.isPending}>{saved ? "Saved" : `Save ${brand.name}'s details`}</Button></div>
    </form>
  );
}

/**
 * "Details the law requires" on the product page: the customer's page as it will read, the
 * missing ones, the backup batches it is parked in, and the brand's details with their marks.
 */
export function LegalDetailsPanel({ productId }: { productId: string }) {
  const q = useProductLegal(productId);
  const l = q.data;
  if (q.isLoading) return <p className="mt-4 text-sm text-muted">Loading the product details…</p>;
  if (!l?.details) return null;
  const d = l.details;
  const fromBrand = (field: string) => (d.inherited.includes(field) && l.brand ? ` (from ${l.brand.name})` : "");
  const rows: [string, string | null][] = d.kind === "loose"
    ? [["Packed by", "RationMart, at the store's address"], ["Net quantity", d.net_quantity], ["Best before", d.best_before]]
    : [[d.maker_label, d.maker ? d.maker + fromBrand("manufacturer") : null], ["Address", d.address ? d.address + fromBrand("manufacturer_address") : null],
       ["Country of origin", d.country_of_origin ? d.country_of_origin + fromBrand("country_of_origin") : null], ["Net quantity", d.net_quantity],
       ["Best before", d.best_before], ["Consumer care", d.customer_care ? d.customer_care + fromBrand("customer_care") : null]];
  return (
    <section className="mt-4 space-y-3 border-t border-line-soft pt-4">
      <div>
        <h3 className="font-semibold">Details the law requires</h3>
        <p className="text-xs text-muted">{d.kind === "loose" ? "A loose or unbranded item: the product page says \"Packed by RationMart\" with the store's address and RationMart's customer care." : "A packed item: the product page shows what the pack says, with MRP (inclusive of all taxes) and the price per kg or litre."}</p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v ?? <span className="text-danger-ink">missing</span>}</dd></div>
        ))}
      </dl>
      {d.missing.length ? (
        <p className="text-sm text-danger-ink">Missing: {d.missing.join(", ")}. Until they are filled in, &ldquo;Park products with details missing&rdquo; (Default lists) keeps it off the active lists.</p>
      ) : <p className="text-sm text-mint-ink">Every required detail is there.</p>}
      {l.parked.length ? (
        <p className="text-xs text-muted">On the backup list: {l.parked.map((x) => `${DEFAULT_LIST_SECTION_LABEL[x.section]}, ${x.label}`).join("; ")}.</p>
      ) : null}
      {l.brand ? <BrandEditor key={`${l.brand.id}:${l.brand.manufacturer}:${l.brand.customer_care}:${l.brand.manufacturer_address}:${l.brand.country_of_origin}:${l.brand.maker_kind}`} brand={l.brand} marks={l.marks} /> : null}
    </section>
  );
}
