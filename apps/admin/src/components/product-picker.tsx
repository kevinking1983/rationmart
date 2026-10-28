"use client";

import type { ProductRow } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { admin, qk } from "@/lib/api";

import { Field } from "./ui";

/** Search the catalogue by name, item ID or a scanned barcode, and pick one product. */
export function ProductPicker({ label = "Add an item", onPick, exclude = [] }: { label?: string; onPick: (p: ProductRow) => void; exclude?: string[] }) {
  const products = useQuery({ queryKey: qk.products, queryFn: admin.products.list });
  const [q, setQ] = useState("");
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return (products.data ?? [])
      .filter((p) => !exclude.includes(p.id) && !p.owner_store_id && (p.barcode === s || p.name.toLowerCase().includes(s) || (p.item_code ?? "").toLowerCase().includes(s)))
      .sort((a, b) => Number(b.barcode === s) - Number(a.barcode === s))
      .slice(0, 20);
  }, [products.data, q, exclude]);
  const pick = (p: ProductRow) => { onPick(p); setQ(""); };
  return (
    <div className="relative">
      <Field label={label} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, item ID or scan a barcode"
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (matches.length === 1) pick(matches[0]); } }} />
      {matches.length ? (
        <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-surface shadow-lg">
          {matches.map((p) => (
            <li key={p.id}><button type="button" onClick={() => pick(p)} className="block w-full px-3 py-2 text-left text-sm hover:bg-primary-tint"><span className="mr-2 font-mono text-xs text-muted">{p.item_code}</span>{p.name} <span className="text-muted">· {p.unit_label}</span></button></li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
