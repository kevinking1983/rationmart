"use client";

import { SORT_LABEL, type BrowseOptions, type BrowseSort } from "@ration/api";
import { word } from "@ration/shared/src/words";

const SORTS: BrowseSort[] = ["shelf", "popular", "price_asc", "price_desc"];

/** Sort and filter (price, popular, veg, brand) above a category's or a search's products. */
export function BrowseControls({ value, onChange, brands, hasVeg = true }: { value: BrowseOptions; onChange: (v: BrowseOptions) => void; brands: { name: string; count: number }[]; hasVeg?: boolean }) {
  const chip = (on: boolean) => `min-h-9 rounded-full border px-3 text-sm font-semibold ${on ? "border-primary-ink bg-mint text-primary-ink" : "border-line bg-card hover:bg-sunken"}`;
  const sort = value.sort ?? "shelf";
  const any = value.veg != null || !!value.brand || sort !== "shelf";
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label={word("common.sortAndFilter")}>
      <label className="flex items-center gap-1 text-sm">
        <span className="sr-only">{word("common.sortBy")}</span>
        <select value={sort} onChange={(e) => onChange({ ...value, sort: e.target.value as BrowseSort })} className={chip(sort !== "shelf")}>
          {SORTS.map((s) => <option key={s} value={s}>{s === "shelf" ? word("catalog.sortRelevance") : SORT_LABEL[s]}</option>)}
        </select>
      </label>
      {hasVeg ? (
        <>
          <button type="button" aria-pressed={value.veg === true} className={chip(value.veg === true)} onClick={() => onChange({ ...value, veg: value.veg === true ? null : true })}>{word("common.veg2")}</button>
          <button type="button" aria-pressed={value.veg === false} className={chip(value.veg === false)} onClick={() => onChange({ ...value, veg: value.veg === false ? null : false })}>{word("common.nonVeg2")}</button>
        </>
      ) : null}
      {brands.length ? (
        <label className="flex items-center gap-1 text-sm">
          <span className="sr-only">{word("common.brand")}</span>
          <select value={value.brand ?? ""} onChange={(e) => onChange({ ...value, brand: e.target.value || null })} className={chip(!!value.brand)}>
            <option value="">{word("catalog.allBrands")}</option>
            {brands.map((b) => <option key={b.name} value={b.name}>{b.name} ({b.count})</option>)}
          </select>
        </label>
      ) : null}
      {any ? <button type="button" className="min-h-9 px-2 text-sm font-semibold text-primary-ink underline" onClick={() => onChange({})}>{word("common.clear")}</button> : null}
    </div>
  );
}
