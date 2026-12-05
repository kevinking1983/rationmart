"use client";

import type { PackingCallOutcome } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { describeError, qk, subs } from "@/lib/api";
import { formatInr } from "@ration/shared";

import { Button } from "./ui";

/** What is recorded, in the executive's words (the order's timeline says the same). */
export const CALL_OUTCOME_LABEL: Record<PackingCallOutcome, string> = {
  replaced: "Replaced",
  refunded: "Refunded: they want their money back",
  no_answer: "No answer: leave it out and refund",
};

/**
 * checkout build (0176, next-level review point 135, the owner's flow): an item found out of stock
 * while packing. The executive calls the customer, who chooses a replacement or their money back on
 * the call; the executive records it here ("Replaced with ...", "Refunded", or "No answer": left out
 * and refunded). Recording flags the item for a recount (Stock > Stock checks) and runs the normal
 * replacement or refund as them. No swap without a call.
 */
export function SubstitutePanel({ orderId, itemId, name, quantity, phone, onClose }: { orderId: string; itemId: string; name: string; quantity?: number; phone?: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const options = useQuery({ queryKey: ["sub-options", itemId], queryFn: () => subs.options(itemId) });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // The answer picked, waiting for "Record it" (money and stock change on Record only).
  const [picked, setPicked] = useState<{ outcome: PackingCallOutcome; productId?: string; label: string } | null>(null);
  const record = useMutation({
    mutationFn: (p: { outcome: PackingCallOutcome; productId?: string }) => subs.outOfStock(itemId, p.outcome, p.productId),
    onSuccess: (r) => {
      setPicked(null);
      setDone(r.refunded > 0 ? `Recorded. ${formatInr(r.refunded)} goes back to the customer now.` : "Recorded. The order is updated; the item is on the recount list.");
      void qc.invalidateQueries({ queryKey: qk.order(orderId) });
    },
    onError: (e) => setError(describeError(e)),
  });
  // Not enough on the shelf for the whole line (some found): record what was found, as before.
  const [found, setFound] = useState("1");
  const [shortDone, setShortDone] = useState<string | null>(null);
  const short = useMutation({
    mutationFn: () => {
      const n = Number(found);
      if (!Number.isInteger(n) || n < 1 || (quantity !== undefined && n >= quantity)) throw new Error(`Enter how many were found: 1 to ${(quantity ?? 2) - 1}`);
      return subs.shortPick(itemId, n);
    },
    onSuccess: (r) => {
      setShortDone(r.refunded > 0 ? `Done. ${formatInr(r.refunded)} goes back to the customer now.` : "Done. The customer pays only for what was found.");
      void qc.invalidateQueries({ queryKey: qk.order(orderId) });
    },
    onError: (e) => setError(describeError(e)),
  });
  const tel = (phone ?? "").replace(/\D/g, "");
  const pick = (outcome: PackingCallOutcome, label: string, productId?: string) => { setError(null); setPicked({ outcome, productId, label }); };
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-line bg-sunken p-3 text-sm">
      <p>
        <b>{name}</b> is out of stock. <b>1.</b> Call the customer{tel ? <> on <a className="font-semibold text-primary-ink underline" href={`tel:+${tel.length === 10 ? `91${tel}` : tel}`}>{phone}</a></> : ""}: a replacement, or their money back.{" "}
        <b>2.</b> Record what they said. Recording also puts the item on the recount list (Stock checks).
      </p>
      {done ? <p className="font-semibold text-mint-ink">{done}</p> : (
        <>
          <p className="text-xs font-semibold uppercase text-muted">The customer said</p>
          {options.isLoading ? <p className="text-muted">Looking for replacements in stock…</p> : options.data?.length ? (
            <ul className="space-y-1">
              {options.data.map((o) => (
                <li key={o.product_id} className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted">{o.item_code}</span>
                  <span>{o.name} <span className="text-muted">· {o.unit_label} · {formatInr(o.unit_price)} · {o.available} free</span></span>
                  <span className={`text-xs ${o.allowed ? "text-mint-ink" : "text-gold-ink"}`}>{o.kind === "pack_size" ? "another pack size" : o.kind === "similar" ? "similar item" : "another brand"}</span>
                  <Button size="sm" variant="secondary" className="ml-auto" onClick={() => pick("replaced", `Replaced with ${o.name} (${o.unit_label})`, o.product_id)}>Replace with this</Button>
                </li>
              ))}
            </ul>
          ) : <p className="text-muted">Nothing similar is in stock to offer. Offer their money back.</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => pick("refunded", CALL_OUTCOME_LABEL.refunded)}>Refunded</Button>
            <Button size="sm" variant="secondary" onClick={() => pick("no_answer", CALL_OUTCOME_LABEL.no_answer)}>No answer</Button>
          </div>
          {picked ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary-ink bg-card p-2" role="dialog" aria-label="Record the call">
              <span>Record: <b>{picked.label}</b>? This is logged under you.</span>
              <Button size="sm" className="ml-auto" loading={record.isPending} onClick={() => record.mutate(picked)}>Record it</Button>
              <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>Back</Button>
            </div>
          ) : null}
        </>
      )}
      {quantity !== undefined && quantity > 1 && !done ? (
        <form className="flex flex-wrap items-center gap-2 border-t border-line pt-2" onSubmit={(e) => { e.preventDefault(); setError(null); short.mutate(); }}>
          <span>Only some on the shelf: found</span>
          <input value={found} onChange={(e) => setFound(e.target.value.replace(/\D/g, ""))} className="h-8 w-14 rounded-lg border border-line px-2 text-sm" inputMode="numeric" aria-label={`How many ${name} were found`} />
          <span>of {quantity} ordered</span>
          <Button size="sm" variant="secondary" type="submit" loading={short.isPending}>Record short pick</Button>
          {shortDone ? <span className="text-xs text-mint-ink">{shortDone}</span> : null}
        </form>
      ) : null}
      {error ? <p className="text-danger-ink">{error}</p> : null}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
        <span className="text-xs text-muted">A replacement never costs the customer more than the original line. Prepaid orders get any difference back at once. The customer sees it on their order.</span>
      </div>
    </div>
  );
}
