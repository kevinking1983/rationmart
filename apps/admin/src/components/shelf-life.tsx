"use client";

import { sourceUrl } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { admin, describeDetailError, productDetails, qk } from "@/lib/api";

import { SettingChanges } from "./setting-changes";
import { AiBadge, Button, Card, Field, Select, fmtDate } from "./ui";
import { useDialog } from "@/components/dialog";
// signals build (0181).
import { ShelfLifeReal } from "@/components/real-figures";

const KEY = ["shelf-life-rules"] as const;
const CONFIDENCE: Record<string, string> = { high: "sure", medium: "fairly sure", low: "not sure" };

/** "6 months from packing", as the product page words it (core.shelf_life_text). */
const bestBefore = (days: number) =>
  days < 60 ? `${days} day${days === 1 ? "" : "s"} from packing` : days % 365 === 0 ? `${days / 365} year${days === 365 ? "" : "s"} from packing` : `${Math.round(days / 30)} months from packing`;

function Row({ r, onError }: { r: { category_slug: string; category: string | null; days: number; best_before: string; source: string | null; confidence: string | null; reviewed_by: string | null; reviewed_at: string | null }; onError: (m: string) => void }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [days, setDays] = useState(String(r.days));
  const done = () => { void qc.invalidateQueries({ queryKey: KEY }); void qc.invalidateQueries({ queryKey: ["product-legal"] }); };
  const save = useMutation({ mutationFn: (d: number | null) => productDetails.shelfLife.set(r.category_slug, d), onSuccess: done, onError: (e) => onError(describeDetailError(e)) });
  const reviewed = useMutation({ mutationFn: () => productDetails.shelfLife.reviewed(r.category_slug), onSuccess: done, onError: (e) => onError(describeDetailError(e)) });
  const url = r.source ? sourceUrl(r.source) : null;
  return (
    <tr className="align-top">
      <td className="py-2 pr-2"><span className="font-medium">{r.category ?? r.category_slug}</span><span className="block text-xs text-muted">{r.category_slug}</span></td>
      <td className="py-2">
        <div className="flex items-end gap-2">
          <div className="w-24"><Field aria-label={`Shelf life of ${r.category ?? r.category_slug} in days`} value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={4} /></div>
          {Number(days) !== r.days && Number(days) > 0 ? <Button size="sm" loading={save.isPending} onClick={() => save.mutate(Number(days))}>Save</Button> : null}
        </div>
        <span className="text-xs text-muted">{Number(days) > 0 ? bestBefore(Number(days)) : r.best_before}</span>
        {/* signals build (0181, point 215): the real days from the batches received, and Use the real figure. */}
        <ShelfLifeReal slug={r.category_slug} after={done} />
      </td>
      <td className="py-2 text-xs">
        {r.source ? (
          <>
            {r.reviewed_at ? null : <span className="inline-flex items-center gap-1 font-semibold text-gold-ink" title="Found by AI research under the owner's permission of 26 Nov 2026; the prime review before launch checks it."><AiBadge />Researched, to review · </span>}
            {url ? <a href={url} target="_blank" rel="noreferrer noopener" className="text-primary-ink underline">Source</a> : <span className="text-muted">{r.source}</span>}
            {r.confidence ? <span className="text-muted"> · {CONFIDENCE[r.confidence] ?? r.confidence}</span> : null}
          </>
        ) : <span className="text-muted">Set by the team</span>}
        {r.reviewed_at ? <span className="block text-muted">Reviewed{r.reviewed_by ? ` by ${r.reviewed_by}` : ""}, {fmtDate(r.reviewed_at)}</span> : null}
      </td>
      <td className="whitespace-nowrap py-2 text-right">
        {r.source && !r.reviewed_at ? <Button size="sm" variant="secondary" loading={reviewed.isPending} onClick={() => reviewed.mutate()}>Reviewed</Button> : null}
        <Button size="sm" variant="ghost" loading={save.isPending && save.variables === null} onClick={() => void ask.confirm({ title: `Remove the shelf life of ${r.category ?? r.category_slug}?`, body: "Its products without their own best before then lack one.", confirmLabel: "Remove", danger: true }).then((yes) => yes && save.mutate(null))}>Remove</Button>
      </td>
    </tr>
  );
}

/**
 * Console > Settings > Shelf life by kind (0109): the average shelf life in normal storage per
 * category (and everything under it). A product shows it as its best before ("6 months from
 * packing") when neither its pack's best before nor its own shelf life is set. A fixed setting the
 * team controls; researched rows show their source until someone presses Reviewed or changes them.
 */
export function ShelfLifeSettingsCard() {
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: KEY, queryFn: productDetails.shelfLife.list });
  const categories = useQuery({ queryKey: qk.categories, queryFn: admin.categories.list });
  const [slug, setSlug] = useState("");
  const [days, setDays] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => productDetails.shelfLife.set(slug, Number(days)),
    onSuccess: () => { setSlug(""); setDays(""); setError(null); void qc.invalidateQueries({ queryKey: KEY }); void qc.invalidateQueries({ queryKey: ["product-legal"] }); },
    onError: (e) => setError(describeDetailError(e)),
  });
  const have = new Set((rules.data ?? []).map((r) => r.category_slug));
  const open = (categories.data ?? []).filter((c) => !have.has(c.slug));
  const toReview = (rules.data ?? []).filter((r) => r.source && !r.reviewed_at).length;
  return (
    <Card title="Shelf life by kind (best before)">
      <p className="mb-3 text-xs text-muted">
        The average shelf life in normal storage of each kind of product (a category and everything under it; the nearest one counts). A product&apos;s page shows it as the best
        before (&ldquo;6 months from packing&rdquo;) when the product has no best before of its own. A product with no best before at all counts as &ldquo;details missing&rdquo; and is kept off the active lists.
        {toReview ? ` ${toReview} researched row${toReview === 1 ? " waits" : "s wait"} for review.` : ""}
      </p>
      {error ? <p className="mb-2 text-sm text-danger-ink">{error}</p> : null}
      {rules.isLoading ? <p className="text-sm text-muted">Loading…</p> : !(rules.data ?? []).length ? <p className="text-sm text-muted">No shelf life set for any kind yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] font-bold text-muted"><tr><th className="py-1 pr-2">Kind</th><th>Days</th><th>Where it comes from</th><th /></tr></thead>
            <tbody className="divide-y divide-line-soft">{(rules.data ?? []).map((r) => <Row key={`${r.category_slug}:${r.days}`} r={r} onError={setError} />)}</tbody>
          </table>
        </div>
      )}
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (slug && Number(days) > 0) add.mutate(); }}>
        <Select label="Add a kind" value={slug} onChange={(e) => setSlug(e.target.value)}>
          <option value="">Choose a category…</option>
          {open.map((c) => <option key={c.id} value={c.slug}>{c.parent_id ? "— " : ""}{c.name}</option>)}
        </Select>
        <div className="w-28"><Field label="Days" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={4} /></div>
        <Button type="submit" variant="secondary" loading={add.isPending} disabled={!slug || !(Number(days) > 0)}>Add</Button>
      </form>
      <SettingChanges setting="shelf_life" />
    </Card>
  );
}
