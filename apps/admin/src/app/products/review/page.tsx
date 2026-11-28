"use client";

import { MARK_FIELD_LABEL, markValueText, sourceUrl, type MarkField, type ToReviewItem } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { TO_REVIEW_KEY } from "@/components/product-details";
import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead, Toolbar } from "@/components/page-head";
import { AiBadge, Button, Card, Field, Select, Spinner, Table } from "@/components/ui";
import { describeDetailError, productDetails } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const PAGE = 100;
const CONFIDENCE: Record<string, string> = { high: "Sure", medium: "Fairly sure", low: "Not sure" };
const BRAND_FIELDS = new Set<MarkField>(["manufacturer", "manufacturer_address", "customer_care", "country_of_origin"]);

/** A brand's researched value, changed in place (the edit clears its mark, under the admin's name). */
function EditBrandValue({ item, onDone }: { item: ToReviewItem; onDone: () => void }) {
  const [value, setValue] = useState(item.value);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => productDetails.saveBrand(item.brand_id!, { [item.field]: value }),
    onSuccess: onDone,
    onError: (e) => setError(describeDetailError(e)),
  });
  return (
    <form className="mt-1 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="min-w-64 flex-1"><Field aria-label={MARK_FIELD_LABEL[item.field]} value={value} onChange={(e) => setValue(e.target.value)} /></div>
      <Button size="sm" type="submit" loading={save.isPending}>Save</Button>
      {error ? <span className="text-xs text-danger-ink">{error}</span> : null}
    </form>
  );
}

/**
 * Console > Products > To review (0109): every researched value still waiting for the prime review,
 * by batch, brand or field, with its source and how sure the research was. Reviewed (one, or the
 * ones ticked) or an edit clears a mark, with who and when. Customers never see the marks.
 */
export default function ToReviewPage() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const ask = useDialog();
  const [batch, setBatch] = useState("");
  const [brandId, setBrandId] = useState("");
  const [field, setField] = useState<MarkField | "">("");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<number | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: "success" | "danger" } | null>(null);
  const filter = { batch: batch || null, brandId: brandId || null, field: field || null };
  const q = useQuery({ queryKey: [...TO_REVIEW_KEY, filter, offset], queryFn: () => productDetails.toReview(filter, offset, PAGE), enabled: admin });
  const refresh = () => {
    setSelected(new Set());
    void qc.invalidateQueries({ queryKey: TO_REVIEW_KEY });
    void qc.invalidateQueries({ queryKey: ["product-legal"] });
  };
  const reviewed = useMutation({
    mutationFn: (ids: number[]) => productDetails.markReviewed(ids),
    onSuccess: (n) => { setMessage({ text: `${n} value${n === 1 ? "" : "s"} marked reviewed.`, tone: "success" }); refresh(); },
    onError: (e) => setMessage({ text: describeDetailError(e), tone: "danger" }),
  });

  if (!admin) return <NotForRole crumbs={["Main"]} title="To review" />;
  const d = q.data;
  const items = d?.items ?? [];
  const pageAll = items.length > 0 && items.every((i) => selected.has(i.id));
  const reset = () => { setOffset(0); setSelected(new Set()); setMessage(null); };
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main", { label: "Products", href: "/products" }]} title="To review" sub={<p>
          Product details the research filled in (manufacturer or packer and address, consumer care and country of origin for each brand; GST rate, price and shelf life
          for loose and unbranded items), each with its source and how sure it is. Check each against the source or the pack, then press <b>Reviewed</b>, or change the value
          (on the product&apos;s page, or here for a brand): either clears it, logged under your name. Customers never see these marks. A brand&apos;s value shows on every product of the brand.
        </p>} />
      <Toolbar right={selected.size ? (
          <Button loading={reviewed.isPending} onClick={async () => { if (await ask.confirm({ title: `Mark ${selected.size} value${selected.size === 1 ? "" : "s"} as reviewed?`, body: "Only do this once you have checked each one against its source or the pack. It is logged under your name.", confirmLabel: "Reviewed" })) reviewed.mutate([...selected]); }}>
            Reviewed ({selected.size})
          </Button>
        ) : null}>
        <Select label="Batch" value={batch} onChange={(e) => { setBatch(e.target.value); reset(); }}>
          <option value="">Every batch ({(d?.batches ?? []).reduce((t, b) => t + b.n, 0)})</option>
          {(d?.batches ?? []).map((b) => <option key={b.batch ?? ""} value={b.batch ?? ""}>{b.batch ?? "No batch"} ({b.n})</option>)}
        </Select>
        <Select label="Brand" value={brandId} onChange={(e) => { setBrandId(e.target.value); reset(); }}>
          <option value="">Every brand</option>
          {(d?.brands ?? []).map((b) => <option key={b.id} value={b.id}>{b.name} ({b.n})</option>)}
        </Select>
        <Select label="Detail" value={field} onChange={(e) => { setField(e.target.value as MarkField | ""); reset(); }}>
          <option value="">Every detail</option>
          {(d?.fields ?? []).map((f) => <option key={f.field} value={f.field}>{MARK_FIELD_LABEL[f.field] ?? f.field} ({f.n})</option>)}
        </Select>
      </Toolbar>
      {message ? <p className={`rounded-box border px-4 py-3 text-sm ${message.tone === "success" ? "border-mint-ink bg-mint" : "border-danger bg-danger-tint text-danger-ink"}`}>{message.text}</p> : null}
      <Card title={`Waiting for review (${d?.total ?? 0})`}>
        {q.isLoading ? <Spinner /> : q.error ? <p className="text-sm text-danger-ink">{describeDetailError(q.error)}</p> : !items.length ? (
          <EmptyState title="Nothing waits for review here" hint={<>Choose another batch, brand or detail above. Details the research fills in show here.</>} />
        ) : (
          <>
            <p className="mb-2 text-xs text-muted"><AiBadge note="Every value here was found by AI research: check it, then press Reviewed (or change it). Nothing here is shown to customers as checked until you do." /></p>
            <Table head={[
              <input key="all" type="checkbox" className="h-4 w-4 accent-primary" aria-label="Select every value on this page" checked={pageAll} onChange={(e) => setSelected(e.target.checked ? new Set(items.map((i) => i.id)) : new Set())} />,
              "Product or brand", "Detail", "Researched value", "Source", "How sure", "Batch", "",
            ]}>
                  {items.map((i) => {
                    const url = sourceUrl(i.source);
                    return (
                      <tr key={i.id} className={`align-top ${selected.has(i.id) ? "bg-mint/60" : ""}`}>
                        <td className="px-2 py-2"><input type="checkbox" className="h-4 w-4 accent-primary" aria-label={`Select ${MARK_FIELD_LABEL[i.field]} of ${i.product ?? i.brand ?? ""}`} checked={selected.has(i.id)} onChange={(e) => { const next = new Set(selected); if (e.target.checked) next.add(i.id); else next.delete(i.id); setSelected(next); }} /></td>
                        <td className="px-2 py-2">
                          {i.target === "brand"
                            ? <><span className="font-bold">{i.brand}</span><span className="block text-xs text-muted">Brand · {i.brand_products ?? 0} product{i.brand_products === 1 ? "" : "s"}</span></>
                            : <><Link href={`/products?edit=${i.product_id}`} className="font-bold text-primary-ink underline">{i.product}</Link><span className="block text-xs text-muted">{i.unit_label}{i.brand ? ` · ${i.brand}` : ""}</span></>}
                          {/* console2 build (p30): every row here is an AI research value (company rule: marked AI). */}
                          <span className="mt-0.5 block"><AiBadge /></span>
                        </td>
                        <td className="px-2 py-2">{MARK_FIELD_LABEL[i.field] ?? i.field}</td>
                        <td className="px-2 py-2">
                          {markValueText(i.field, i.value)}
                          {editing === i.id ? <EditBrandValue item={i} onDone={() => { setEditing(null); setMessage({ text: "Saved: the mark is cleared under your name.", tone: "success" }); refresh(); }} /> : null}
                        </td>
                        <td className="max-w-xs px-2 py-2">
                          {url ? <a href={url} target="_blank" rel="noreferrer noopener" className="text-primary-ink underline" title={i.source}>Open the source</a> : <span className="text-xs text-muted">{i.source}</span>}
                          {i.notes ? <span className="block text-xs text-muted">{i.notes}</span> : null}
                        </td>
                        <td className="px-2 py-2 text-xs">{i.confidence ? CONFIDENCE[i.confidence] ?? i.confidence : "—"}</td>
                        <td className="px-2 py-2 text-xs text-muted">{i.batch ?? "—"}</td>
                        <td className="whitespace-nowrap px-2 py-2 text-right">
                          <Button size="sm" variant="secondary" disabled={reviewed.isPending} onClick={() => reviewed.mutate([i.id])}>Reviewed</Button>
                          {i.target === "brand" && BRAND_FIELDS.has(i.field) ? <Button size="sm" variant="ghost" onClick={() => setEditing(editing === i.id ? null : i.id)}>{editing === i.id ? "Cancel" : "Edit"}</Button> : null}
                        </td>
                      </tr>
                    );
                  })}
            </Table>
            <div className="mt-3 flex items-center gap-2 text-sm">
              <Button size="sm" variant="secondary" disabled={offset === 0} onClick={() => { setOffset(Math.max(0, offset - PAGE)); setSelected(new Set()); }}>Previous</Button>
              <span>{offset + 1} to {offset + items.length} of {d?.total ?? 0}</span>
              <Button size="sm" variant="secondary" disabled={offset + PAGE >= (d?.total ?? 0)} onClick={() => { setOffset(offset + PAGE); setSelected(new Set()); }}>Next</Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
