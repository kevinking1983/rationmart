"use client";

import { SUBSTITUTION_LABEL, type SubstitutionMode } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { describeError, qk, subs } from "@/lib/api";
import { formatInr } from "@ration/shared";

import { Button, Checkbox } from "./ui";

type Pref = { mode?: SubstitutionMode; max_price_increase_pct?: number; same_brand_only?: boolean } | null;

export const prefText = (p: Pref) => {
  const mode = p?.mode ?? "call_me";
  if (mode !== "replace_similar") return SUBSTITUTION_LABEL[mode];
  return `${SUBSTITUTION_LABEL[mode]} (up to ${p?.max_price_increase_pct ?? 10} % more${p?.same_brand_only ? ", same brand only" : ""})`;
};

/** An out-of-stock line: linked pack sizes and equivalents in stock, within the customer's choice. */
export function SubstitutePanel({ orderId, itemId, name, pref, onClose }: { orderId: string; itemId: string; name: string; pref: Pref; onClose: () => void }) {
  const qc = useQueryClient();
  const options = useQuery({ queryKey: ["sub-options", itemId], queryFn: () => subs.options(itemId) });
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const replace = useMutation({
    mutationFn: (productId: string) => subs.substitute(itemId, productId, agreed),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: qk.order(orderId) }); onClose(); },
    onError: (e) => setError(describeError(e)),
  });
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-border bg-surface-muted p-3 text-sm">
      <p><b>{name}</b> is out of stock. The customer chose: <b>{prefText(pref)}</b>.</p>
      {options.isLoading ? <p className="text-muted">Looking for linked items in stock…</p> : options.data?.length ? (
        <ul className="space-y-1">
          {options.data.map((o) => (
            <li key={o.product_id} className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-muted">{o.item_code}</span>
              <span>{o.name} <span className="text-muted">· {o.unit_label} · {formatInr(o.unit_price)} · {o.available} free</span></span>
              {o.allowed ? <span className="text-xs text-success">within their choice</span> : <span className="text-xs text-gold-text">{o.why}</span>}
              <Button size="sm" className="ml-auto" disabled={!o.allowed && !agreed} loading={replace.isPending && replace.variables === o.product_id} onClick={() => replace.mutate(o.product_id)}>Replace</Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-muted">No linked pack size or equivalent is in stock. Call the customer or ask support to remove the item.</p>}
      <Checkbox label="The customer agreed on the phone" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
      {error ? <p className="text-danger">{error}</p> : null}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
        <span className="text-xs text-muted">Prepaid orders are never charged more than the original line. The customer sees the replacement on their order.</span>
      </div>
    </div>
  );
}
