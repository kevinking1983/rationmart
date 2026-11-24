"use client";

import { SORT_LABEL, type BrowseOptions, type BrowseSort } from "@ration/api";

const SORTS: BrowseSort[] = ["shelf", "popular", "price_asc", "price_desc"];

/** Sort and filter (price, popular, veg, brand) above a category's or a search's products. */
export function BrowseControls({ value, onChange, brands, hasVeg = true }: { value: BrowseOptions; onChange: (v: BrowseOptions) => void; brands: { name: string; count: number }[]; hasVeg?: boolean }) {
  const chip = (on: boolean) => `min-h-9 rounded-full border px-3 text-sm font-semibold ${on ? "border-primary bg-primary-tint text-primary" : "border-border bg-surface hover:bg-surface-muted"}`;
  const sort = value.sort ?? "shelf";
  const any = value.veg != null || !!value.brand || sort !== "shelf";
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Sort and filter">
      <label className="flex items-center gap-1 text-sm">
        <span className="sr-only">Sort by</span>
        <select value={sort} onChange={(e) => onChange({ ...value, sort: e.target.value as BrowseSort })} className={chip(sort !== "shelf")}>
          {SORTS.map((s) => <option key={s} value={s}>{s === "shelf" ? "Sort: Relevance" : SORT_LABEL[s]}</option>)}
        </select>
      </label>
      {hasVeg ? (
        <>
          <button type="button" aria-pressed={value.veg === true} className={chip(value.veg === true)} onClick={() => onChange({ ...value, veg: value.veg === true ? null : true })}>Veg</button>
          <button type="button" aria-pressed={value.veg === false} className={chip(value.veg === false)} onClick={() => onChange({ ...value, veg: value.veg === false ? null : false })}>Non-veg</button>
        </>
      ) : null}
      {brands.length ? (
        <label className="flex items-center gap-1 text-sm">
          <span className="sr-only">Brand</span>
          <select value={value.brand ?? ""} onChange={(e) => onChange({ ...value, brand: e.target.value || null })} className={chip(!!value.brand)}>
            <option value="">All brands</option>
            {brands.map((b) => <option key={b.name} value={b.name}>{b.name} ({b.count})</option>)}
          </select>
        </label>
      ) : null}
      {any ? <button type="button" className="min-h-9 px-2 text-sm font-semibold text-primary underline" onClick={() => onChange({})}>Clear</button> : null}
    </div>
  );
}
