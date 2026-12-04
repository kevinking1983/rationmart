"use client";

// checkout build (0156; next-level review point 26 A): the rider is picked just after the order and
// tried again every minute (a fixed rule in Delivery rules > Riders, not AI). Orders still without one
// past the setting show here in red, longest first; each also rings in the Console.
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { describeError } from "@/lib/api";

import { riderApp } from "./riders-app";
import { fmtTime } from "./ui";

export const riderlessKey = ["riderless-orders"] as const;

/** The control room's red card: orders without a rider past the setting (admins). */
export function NoRiderOrdersCard() {
  const list = useQuery({ queryKey: riderlessKey, queryFn: riderApp.admin.riderless, refetchInterval: 30_000 });
  const rows = list.data ?? [];
  if (list.error) return <p className="text-sm text-danger-ink">{describeError(list.error)}</p>;
  if (!rows.length) return null;
  return (
    <section className="rounded-card border-2 border-danger bg-danger-tint p-4">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-3xl font-bold text-danger-ink">{rows.length}</span>
        <span className="font-semibold text-danger-ink">Order{rows.length === 1 ? "" : "s"} without a rider</span>
        <Link href="/riders/rules" className="ml-auto text-xs text-primary-ink">Alert time in Delivery rules</Link>
      </div>
      <p className="mt-1 text-xs text-muted">Each is tried again every minute. Give one a rider by hand from its order page if someone is free.</p>
      <ul className="mt-2 space-y-1 text-sm">
        {rows.map((o) => (
          <li key={o.id} className="flex flex-wrap gap-2">
            <Link href={`/orders/${o.id}`} className="font-semibold text-primary-ink hover:underline">#{o.order_number}</Link>
            <span>{o.store_name}</span>
            <span className="font-semibold text-danger-ink">no rider for {o.minutes} min</span>
            <span className="text-muted">since {fmtTime(o.waiting_since)} · {o.status === "ready" ? "packed" : "packing"} · tried {o.tries} time{o.tries === 1 ? "" : "s"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
