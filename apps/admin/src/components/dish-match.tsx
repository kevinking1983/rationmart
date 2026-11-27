"use client";

import { splitWords, DISH_UNIT_LABEL, DISH_UNITS, type DishUnit } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { admin, dishesAdmin, qk } from "@/lib/api";
import { useAuth } from "@/stores/auth";

// Shared by Console > Dishes and Festivals (dishes build, 0119): an ingredient or festival item is
// found in the catalogue by its words and shelf, so the editor shows what it matches before saving.

/** Shelves by slug, with the department in front. */
export function useShelfOptions() {
  const cats = useQuery({ queryKey: qk.categories, queryFn: admin.categories.list });
  return useMemo(() => {
    const byId = new Map((cats.data ?? []).map((c) => [c.id, c]));
    return (cats.data ?? [])
      .filter((c) => c.parent_id)
      .map((c) => ({ slug: c.slug, label: `${byId.get(c.parent_id!)?.name ?? ""} › ${c.name}` }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [cats.data]);
}

/** The fields an ingredient and a festival item share, as typed. */
export interface MatchDraft {
  words: string;
  category_slug: string;
  not_words: string;
}

export function ShelfSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { slug: string; label: string }[] }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Shelf" className="h-9 w-full rounded-lg border border-line bg-card px-2 text-xs">
      <option value="">Any shelf</option>
      {options.map((o) => <option key={o.slug} value={o.slug}>{o.label}</option>)}
    </select>
  );
}

export function UnitSelect({ value, onChange }: { value: DishUnit; onChange: (v: DishUnit) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as DishUnit)} aria-label="Unit" className="h-9 w-full rounded-lg border border-line bg-card px-2 text-xs">
      {DISH_UNITS.map((u) => <option key={u} value={u}>{DISH_UNIT_LABEL[u]}</option>)}
    </select>
  );
}

/** "Matches 5: Toor Dal, Tata Sampann Toor Dal …", in stock at the chosen location first. */
export function MatchPreview({ draft }: { draft: MatchDraft }) {
  const storeId = useAuth((s) => s.storeId);
  const [asked, setAsked] = useState<MatchDraft | null>(null);
  const words = asked ? splitWords(asked.words) : [];
  const q = useQuery({
    queryKey: ["dish-matches", asked, storeId],
    queryFn: () => dishesAdmin.matches(words, asked!.category_slug || null, splitWords(asked!.not_words), storeId),
    enabled: !!asked && (words.length > 0 || !!asked.category_slug),
  });
  const stale = asked && (asked.words !== draft.words || asked.category_slug !== draft.category_slug || asked.not_words !== draft.not_words);
  return (
    <div className="text-xs">
      <button type="button" className="text-primary-ink hover:underline" onClick={() => setAsked({ ...draft })}>{asked && !stale ? "Check again" : "What does it match?"}</button>
      {asked && !stale ? (
        q.isLoading ? <span className="ml-2 text-muted">Looking…</span>
          : q.error ? <span className="ml-2 text-danger-ink">Could not check.</span>
          : q.data ? (
            <span className={`ml-2 ${q.data.count === 0 ? "text-danger-ink" : "text-muted"}`}>
              {q.data.count === 0 ? "Matches nothing in the catalogue: customers will see it as not in stock." : `Matches ${q.data.count}: `}
              {q.data.products.map((p) => `${p.name} ${p.unit_label}${storeId && !p.in_stock ? " (not in stock here)" : ""}`).join(", ")}
              {q.data.count > q.data.products.length ? " …" : ""}
            </span>
          ) : null
      ) : null}
    </div>
  );
}
