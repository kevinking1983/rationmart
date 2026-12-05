"use client";

import { useState } from "react";

import { Sheet } from "@/components/home/Sheet";
import { Chip } from "@/components/ui";
import { word } from "@ration/shared/src/words";

/** One group of the filter sheet: Sort by, Brand, Diet, Price, Size, Offers. */
export interface FilterGroup {
  key: string;
  label: string;
  /** radio: one at a time (Sort, a price band); checkbox: several. */
  type: "radio" | "checkbox";
  options: { value: string; label: string; count?: number }[];
}

/** What is chosen, per group key (the sort is a group too). */
export type FilterValue = Record<string, string[]>;

/** Filters on, without the sort ("Filters · 2"). */
export const filtersOn = (v: FilterValue, sortKey = "sort"): number => Object.entries(v).reduce((n, [k, xs]) => n + (k === sortKey ? 0 : xs.length), 0);

/**
 * The mockup's "Filters and sort" sheet: filter names on the left with how many are on, their choices
 * on the right with counts, a search over the filters, and Clear all / Show N items. Nothing changes
 * on the page until Show.
 */
export function FilterSheet({ open, onClose, groups, value, onApply, count, startAt }: {
  open: boolean;
  onClose: () => void;
  groups: FilterGroup[];
  value: FilterValue;
  onApply: (v: FilterValue) => void;
  /** How many items a choice would show (null: not known until applied). */
  count?: (v: FilterValue) => number | null;
  startAt?: string;
}) {
  const [draft, setDraft] = useState<FilterValue>(value);
  const [tab, setTab] = useState(startAt ?? groups[0]?.key ?? "");
  const [find, setFind] = useState("");
  const q = find.trim().toLowerCase();
  const shown = q ? groups.map((g) => ({ ...g, options: g.options.filter((o) => o.label.toLowerCase().includes(q) || g.label.toLowerCase().includes(q)) })).filter((g) => g.options.length) : groups;
  const group = shown.find((g) => g.key === tab) ?? shown[0];
  const pick = (g: FilterGroup, v: string) => setDraft((d) => {
    const cur = d[g.key] ?? [];
    if (g.type === "radio") return { ...d, [g.key]: cur[0] === v && g.key !== "sort" ? [] : [v] };
    return { ...d, [g.key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] };
  });
  const n = count?.(draft) ?? null;
  return (
    <Sheet open={open} onClose={onClose} title={word("product.filtersAndSort")} wide bodyClass="p-0"
      footer={
        <div className="grid grid-cols-[1fr_1.6fr] gap-2.5">
          <button type="button" onClick={() => setDraft({})} className="h-12 cursor-pointer rounded-box border-[1.5px] border-primary-ink bg-card text-body font-extrabold text-primary-ink hover:bg-mint">{word("product.clearAll")}</button>
          <button type="button" disabled={n === 0} onClick={() => { onApply(draft); onClose(); }}
            className="h-12 cursor-pointer rounded-box bg-primary text-body font-extrabold text-on-primary hover:bg-primary-dark disabled:opacity-50">
            {n === null ? word("product.showItems") : n === 0 ? word("product.noItemsMatch") : word("product.show", { n, value: n === 1 ? word("common.item3") : word("common.items2") })}
          </button>
        </div>
      }>
      <div className="px-4 pb-3">
        <label className="flex h-11 items-center gap-2 rounded-btn bg-sunken px-3">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-muted" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={word("product.searchTheFilters2")} aria-label={word("product.searchTheFilters")} className="h-full w-full bg-transparent text-body text-ink outline-none placeholder:text-muted" />
        </label>
      </div>
      <div className="grid min-h-[50vh] grid-cols-[minmax(0,2fr)_minmax(0,3fr)] border-t border-line-soft">
        <ul className="bg-sunken" role="tablist" aria-label={word("product.filters")}>
          {shown.map((g) => {
            const on = g.key === group?.key;
            const k = g.key === "sort" ? 0 : (draft[g.key]?.length ?? 0);
            return (
              <li key={g.key}>
                <button type="button" role="tab" aria-selected={on} onClick={() => setTab(g.key)}
                  className={`flex w-full cursor-pointer items-center gap-1.5 border-l-4 px-3 py-3.5 text-left text-label font-bold ${on ? "border-primary-ink bg-card text-primary-ink" : "border-transparent text-ink"}`}>
                  {g.label}{k ? <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 text-micro text-on-primary">{k}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
        <ul role="tabpanel" aria-label={group?.label} className="min-w-0">
          {group?.options.map((o) => {
            const on = (draft[group.key] ?? (group.key === "sort" ? [group.options[0].value] : [])).includes(o.value);
            return (
              <li key={o.value}>
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 border-b border-line-soft px-3 py-2.5 text-label">
                  <span className="min-w-0 flex-1">{o.label}{o.count != null ? <span className="text-muted"> ({o.count})</span> : null}</span>
                  <input type={group.type} name={group.key} checked={on} onChange={() => pick(group, o.value)} className="h-5 w-5 shrink-0 accent-[var(--primary)]" />
                </label>
              </li>
            );
          })}
          {!group ? <li className="p-4 text-caption text-muted">{word("product.noFilterByThat")}</li> : null}
        </ul>
      </div>
    </Sheet>
  );
}

/**
 * The row above results: "Filters · N", "Sort ▾" and a removable chip for each filter on (the mockup).
 * Opening the sheet starts it from what is on the page.
 */
export function FilterBar({ groups, value, onChange, count, sortLabel, panel = false }: {
  groups: FilterGroup[];
  value: FilterValue;
  onChange: (v: FilterValue) => void;
  count?: (v: FilterValue) => number | null;
  sortLabel?: string;
  /** A FilterPanel stands beside the results on a laptop: the "Filters" button is then not needed there. */
  panel?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const on = filtersOn(value);
  const chips = groups.filter((g) => g.key !== "sort").flatMap((g) => (value[g.key] ?? []).map((v) => ({ g, v, label: g.options.find((o) => o.value === v)?.label ?? v })));
  const sortOn = (value.sort?.[0] ?? null) !== null && value.sort?.[0] !== groups.find((g) => g.key === "sort")?.options[0]?.value;
  return (
    <div className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" role="group" aria-label={word("common.sortAndFilter")}>
      <button type="button" onClick={() => setOpen(groups.find((g) => g.key !== "sort")?.key ?? "sort")}
        className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3.5 text-caption font-extrabold ${on ? "bg-primary text-on-primary" : "border border-line bg-card text-ink hover:bg-sunken"} ${panel ? "lg:hidden" : ""}`}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden><path d="M4 6h16M7 12h10M10 18h4" /></svg>
        {on ? word("product.filters2", { on }) : word("product.filters")}
      </button>
      {groups.some((g) => g.key === "sort") ? (
        <Chip menu selected={sortOn} onClick={() => setOpen("sort")} className="shrink-0">{sortOn && sortLabel ? sortLabel : word("product.sort")}</Chip>
      ) : null}
      {chips.map((c) => (
        <Chip key={`${c.g.key}:${c.v}`} selected removable className="shrink-0" aria-label={word("product.remove", { label: c.label })}
          onClick={() => onChange({ ...value, [c.g.key]: (value[c.g.key] ?? []).filter((x) => x !== c.v) })}>{c.label}</Chip>
      ))}
      {open ? <FilterSheet key={open} open onClose={() => setOpen(null)} groups={groups} value={value} onApply={onChange} count={count} startAt={open} /> : null}
    </div>
  );
}

/** How many choices a panel group shows before "+ N more". */
const PANEL_SHOWN = 5;

/**
 * The filters as a side panel on a laptop (the mockup's search: filters on the left). The same groups
 * and choices as the sheet, without the sort (the Sort chip above the results keeps it); a choice
 * applies at once, with how many items each would leave, and Clear all.
 */
export function FilterPanel({ groups, value, onChange, className = "" }: {
  groups: FilterGroup[];
  value: FilterValue;
  onChange: (v: FilterValue) => void;
  className?: string;
}) {
  const [more, setMore] = useState<Record<string, boolean>>({});
  const shown = groups.filter((g) => g.key !== "sort" && g.options.length);
  if (!shown.length) return null;
  const pick = (g: FilterGroup, v: string) => {
    const cur = value[g.key] ?? [];
    if (g.type === "radio") onChange({ ...value, [g.key]: cur[0] === v ? [] : [v] });
    else onChange({ ...value, [g.key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  return (
    <section aria-label={word("product.filters")} className={`rounded-tile border border-line bg-card p-4 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-card-title font-extrabold">{word("product.filters")}</h2>
        {filtersOn(value) ? (
          <button type="button" onClick={() => onChange(value.sort ? { sort: value.sort } : {})} className="cursor-pointer text-label font-bold text-primary-ink underline">{word("product.clearAll")}</button>
        ) : null}
      </div>
      {shown.map((g) => {
        const open = more[g.key] || g.options.length <= PANEL_SHOWN + 1;
        const list = open ? g.options : g.options.slice(0, PANEL_SHOWN);
        return (
          <fieldset key={g.key} className="mt-4">
            <legend className="text-small font-extrabold uppercase tracking-[0.06em] text-muted">{g.label}</legend>
            <ul className="mt-1.5 space-y-0.5">
              {list.map((o) => (
                <li key={o.value}>
                  <label className="flex min-h-8 cursor-pointer items-center gap-2.5 text-body">
                    <input type={g.type} name={`panel-${g.key}`} checked={(value[g.key] ?? []).includes(o.value)} onChange={() => pick(g, o.value)}
                      onClick={() => { if (g.type === "radio" && (value[g.key] ?? [])[0] === o.value) pick(g, o.value); }}
                      className="h-4 w-4 shrink-0 accent-[var(--primary)]" />
                    <span className="min-w-0 flex-1">{o.label}{o.count != null ? <span className="text-muted"> ({o.count})</span> : null}</span>
                  </label>
                </li>
              ))}
            </ul>
            {open ? null : (
              <button type="button" onClick={() => setMore((m) => ({ ...m, [g.key]: true }))} className="mt-1 cursor-pointer text-label font-bold text-primary-ink underline">+ {g.options.length - PANEL_SHOWN}{word("common.more")}</button>
            )}
          </fieldset>
        );
      })}
    </section>
  );
}
