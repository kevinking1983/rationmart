"use client";

import type { AiImage, AiReportFeature } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { AiLabel } from "@/components/ai";
import { ReportAi } from "@/components/ai/ReportAi";
import { ProductGrid } from "@/components/catalog/ProductCard";
import { Button, Card, Spinner } from "@/components/ui";
import { catalogApi } from "@/lib/api";

/** A picked or captured photo as the AI service takes it (read there, not kept). */
export const readPhoto = (file: File) =>
  new Promise<AiImage>((resolve, reject) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return reject(new Error("Choose a JPG, PNG or WebP photo."));
    if (file.size > 4_500_000) return reject(new Error("The photo is too large. Take it again at a lower size."));
    const reader = new FileReader();
    reader.onload = () => resolve({ media_type: file.type as AiImage["media_type"], data: String(reader.result).replace(/^data:[^,]*,/, "") });
    reader.onerror = () => reject(new Error("Could not read the photo."));
    reader.readAsDataURL(file);
  });

/**
 * Products an AI search or a product photo found: real products at the location, loaded fresh
 * (price and stock), in the AI's order, labelled AI. Adding one (the normal Add button) counts as
 * using the suggestion; "Not what I wanted" rejects it; a search word searches it normally (edit).
 */
export function AiResults({ storeId, note, ids, searches, onSearch, onAdded, onReject, report }: {
  storeId: string;
  /** Report on this answer (0112): which AI feature answered, what was asked, the suggestion. */
  report?: { feature: AiReportFeature; asked: string | null; recommendationId: string | null };
  note: string;
  ids: string[];
  searches?: string[];
  onSearch?: (term: string) => void;
  onAdded: () => void;
  onReject: () => void;
}) {
  const products = useQuery({
    queryKey: ["ai-results", storeId, ids.join(",")],
    queryFn: async () => {
      const list = await catalogApi.byIds(storeId, ids);
      const order = new Map(ids.map((id, i) => [id, i]));
      return list.filter((p) => p.orderable).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    },
    enabled: ids.length > 0,
  });
  return (
    <Card className="space-y-3 border-accent bg-accent-tint">
      <AiLabel>
        <span aria-live="polite">{note}</span>
      </AiLabel>
      <p className="text-xs text-muted">Suggested by AI from this store&apos;s products and prices. Add what you want; nothing is added for you.</p>
      {searches?.length ? (
        <p className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted">Searched for:</span>
          {searches.map((s) => (
            <button key={s} type="button" onClick={() => onSearch?.(s)} className="rounded-full border border-border bg-surface px-2 py-1" title="Edit: search for this word instead">{s}</button>
          ))}
        </p>
      ) : null}
      {products.isLoading ? <Spinner /> : null}
      {!products.isLoading && !(products.data ?? []).length ? <p className="text-sm text-muted">Nothing like that at this store right now.</p> : null}
      {(products.data ?? []).length ? <ProductGrid products={products.data!} onAdd={onAdded} /> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onReject}>Not what I wanted</Button>
        {report ? (
          <ReportAi feature={report.feature} asked={report.asked} recommendationId={report.recommendationId}
            answer={() => [note, ...(searches?.length ? [`Searched for: ${searches.join(", ")}`] : []), ...(products.data ?? []).map((p) => `${p.name} · ${p.unit_label}`)].join("\n")} />
        ) : null}
      </div>
    </Card>
  );
}

/** Shown once, before the microphone is first used (DPDP: say how speech becomes text). */
export function MicNotice({ onOk, onCancel }: { onOk: () => void; onCancel: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-primary-tint p-2 text-sm" role="status">
      <span className="flex-1">Your browser&apos;s speech service turns your voice into text; RationMart gets only the words.</span>
      <Button size="sm" onClick={onOk}>OK, talk</Button>
      <Button size="sm" variant="ghost" onClick={onCancel}>Type instead</Button>
    </div>
  );
}
