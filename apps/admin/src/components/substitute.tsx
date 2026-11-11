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
export function SubstitutePanel({ orderId, itemId, name, quantity, pref, onClose }: { orderId: string; itemId: string; name: string; quantity?: number; pref: Pref; onClose: () => void }) {
  const qc = useQueryClient();
  const options = useQuery({ queryKey: ["sub-options", itemId], queryFn: () => subs.options(itemId) });
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const replace = useMutation({
    mutationFn: (productId: string) => subs.substitute(itemId, productId, agreed),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: qk.order(orderId) }); onClose(); },
    onError: (e) => setError(describeError(e)),
  });
  // Not enough on the shelf and no replacement: record what was found. The customer pays only for
  // that; a prepaid order gets the difference back at once (shown on their order).
  const [found, setFound] = useState("0");
  const [shortDone, setShortDone] = useState<string | null>(null);
  const short = useMutation({
    mutationFn: () => {
      const n = Number(found);
      if (!Number.isInteger(n) || n < 0 || (quantity !== undefined && n >= quantity)) throw new Error(`Enter how many were found: 0 to ${(quantity ?? 1) - 1}`);
      return subs.shortPick(itemId, n);
    },
    onSuccess: (r) => {
      setShortDone(r.refunded > 0 ? `Done. ${formatInr(r.refunded)} goes back to the customer now.` : "Done. The customer pays only for what was found.");
      void qc.invalidateQueries({ queryKey: qk.order(orderId) });
    },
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
      <form className="flex flex-wrap items-center gap-2 border-t border-border pt-2" onSubmit={(e) => { e.preventDefault(); setError(null); short.mutate(); }}>
        <span>No replacement: found</span>
        <input value={found} onChange={(e) => setFound(e.target.value.replace(/\D/g, ""))} className="h-8 w-14 rounded border border-border px-2 text-sm" inputMode="numeric" aria-label={`How many ${name} were found`} />
        <span>of {quantity ?? "the"} ordered</span>
        <Button size="sm" variant="secondary" type="submit" loading={short.isPending}>Record short pick</Button>
        {shortDone ? <span className="text-xs text-success">{shortDone}</span> : null}
      </form>
      {error ? <p className="text-danger">{error}</p> : null}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
        <span className="text-xs text-muted">A replacement never costs the customer more than the original line. Prepaid orders get any difference back at once. The customer sees it on their order.</span>
      </div>
    </div>
  );
}
