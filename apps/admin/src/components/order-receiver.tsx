"use client";

import { forWhomOfKind, type ForWhom } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";

// console-a build (wave 2): who receives an order placed for family or someone else (0120), on the
// order page and the order boards, so staff hand it to the right person and know who ordered it.

type Snapshot = { kind?: string | null; for_name?: string | null; recipient_name?: string | null } | null | undefined;
type OrderLike = { for_whom?: string | null; user_id: string; address_snapshot: Snapshot };

export type Receiver = { forWhom: Exclude<ForWhom, "me">; label: string; name: string | null };

/**
 * Family or someone else, with the receiver's name; null for the customer's own orders. orders.for_whom
 * is set from the address's kind when the order is saved, so the snapshot's kind gives the same answer
 * where a list does not load the column.
 */
export function receiverOf(order: OrderLike): Receiver | null {
  const snap = order.address_snapshot ?? {};
  const forWhom = (order.for_whom as ForWhom | null | undefined) ?? forWhomOfKind(snap.kind as never);
  if (forWhom === "me") return null;
  const name = (forWhom === "family" ? snap.for_name || snap.recipient_name : snap.recipient_name || snap.for_name)?.trim() || null;
  return { forWhom, label: forWhom === "family" ? "For their family" : "For someone else", name };
}

/** The names of the customers who placed these orders, only for orders that are not for themselves. */
export function useOrderedBy(orders: OrderLike[] | undefined) {
  const ids = [...new Set((orders ?? []).filter((o) => receiverOf(o)).map((o) => o.user_id))].sort();
  const names = useQuery({
    queryKey: ["ordered-by", ids],
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("id, full_name").in("id", ids);
      if (error) throw error;
      return new Map((data ?? []).map((p) => [p.id as string, (p.full_name as string | null) ?? null]));
    },
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
  });
  return (userId: string) => names.data?.get(userId) ?? null;
}

/**
 * The gold line on an order: "For someone else · Ravi" and "Ordered by Lakshmi". `compact` is the
 * board's one line; the order page shows it as a block.
 */
export function ReceiverLine({ order, orderedBy, compact }: { order: OrderLike; orderedBy: string | null; compact?: boolean }) {
  const r = receiverOf(order);
  if (!r) return null;
  if (compact) {
    return (
      <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
        <span className="rounded-tag bg-cream px-1.5 py-0.5 text-[11px] font-extrabold text-gold-ink">{r.label}</span>
        {r.name ? <span className="font-semibold">{r.name}</span> : null}
        <span className="text-muted">· Ordered by {orderedBy ?? "the customer"}</span>
      </p>
    );
  }
  return (
    <div className="rounded-card bg-cream px-3 py-2 text-sm">
      <p className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-gold-ink">{r.label}</p>
      <p className="font-semibold">Hand it to {r.name ?? "the person named on the address"}</p>
      <p className="text-xs text-muted">Ordered by {orderedBy ?? "the customer"}</p>
    </div>
  );
}
