"use client";

import { useMemo } from "react";

import { Field, Select } from "./ui";

/** A category as the inventory tab knows it (a location's tree). */
export type CategoryNode = { id: string; parent_id: string | null; name: string; hidden?: boolean; sort_order?: number };

/** Department › category › sub category for an item; any level can be a new one, made when the item is added. */
export type PathChoice = { dept: string; cat: string; sub: string; newDept: string; newCat: string; newSub: string };
export const NEW = "__new__";
export const emptyPath: PathChoice = { dept: "", cat: "", sub: "", newDept: "", newCat: "", newSub: "" };

const LEVELS = [
  { key: "dept", label: "Department", newKey: "newDept", newLabel: "New department", placeholder: "e.g. Pooja Needs" },
  { key: "cat", label: "Category", newKey: "newCat", newLabel: "New category", placeholder: "e.g. Agarbatti & Dhoop" },
  { key: "sub", label: "Sub category", newKey: "newSub", newLabel: "New sub category", placeholder: "e.g. Dhoop Sticks" },
] as const;

/** What is missing before the item can be added, or null. */
export const pathProblem = (c: PathChoice): string | null => {
  for (const l of LEVELS) {
    if (!c[l.key]) return `Choose the ${l.label.toLowerCase()}, or "+ ${l.newLabel}".`;
    if (c[l.key] === NEW && !c[l.newKey].trim()) return `Type the name of the ${l.newLabel.toLowerCase()}.`;
  }
  return null;
};

/** Makes the new levels (top first) and returns the sub category's id. */
export const resolvePath = async (c: PathChoice, create: (parentId: string | null, name: string) => Promise<string>): Promise<string> => {
  const dept = c.dept === NEW ? await create(null, c.newDept.trim()) : c.dept;
  const cat = c.cat === NEW ? await create(dept, c.newCat.trim()) : c.cat;
  return c.sub === NEW ? create(cat, c.newSub.trim()) : c.sub;
};

/** Three pickers, each with "+ New ..." that opens a name box; a new level makes the levels under it new too. */
export function CategoryPathPicker({ tree, value, onChange }: { tree: CategoryNode[]; value: PathChoice; onChange: (v: PathChoice) => void }) {
  const childrenOf = useMemo(() => {
    const m = new Map<string | null, CategoryNode[]>();
    for (const c of tree) {
      if (c.hidden) continue;
      const list = m.get(c.parent_id) ?? [];
      list.push(c);
      m.set(c.parent_id, list);
    }
    for (const list of m.values()) list.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name));
    return m;
  }, [tree]);
  const parentOf = { dept: null, cat: value.dept, sub: value.cat } as const;
  const set = (key: "dept" | "cat" | "sub", v: string) => {
    if (key === "dept") onChange({ ...value, dept: v, cat: v === NEW ? NEW : "", sub: v === NEW ? NEW : "" });
    else if (key === "cat") onChange({ ...value, cat: v, sub: v === NEW ? NEW : "" });
    else onChange({ ...value, sub: v });
  };
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {LEVELS.map((l) => {
        const parent = parentOf[l.key];
        const parentIsNew = parent === NEW;
        const options = parent === "" ? [] : parentIsNew ? [] : (childrenOf.get(parent) ?? []);
        const disabled = l.key !== "dept" && !parent;
        return (
          <div key={l.key} className="space-y-2">
            <Select label={l.label} value={value[l.key]} disabled={disabled} onChange={(e) => set(l.key, e.target.value)}>
              <option value="">{disabled ? `Choose the ${l.key === "cat" ? "department" : "category"} first` : `Choose…`}</option>
              {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              {!disabled ? <option value={NEW}>+ {l.newLabel}</option> : null}
            </Select>
            {value[l.key] === NEW ? (
              <Field label={l.newLabel} value={value[l.newKey]} onChange={(e) => onChange({ ...value, [l.newKey]: e.target.value })} placeholder={l.placeholder} />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
