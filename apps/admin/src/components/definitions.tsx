"use client";

import { useQuery } from "@tanstack/react-query";

import { reports } from "@/lib/api";

/** The fixed definitions behind a report's figures. */
export function Definitions({ keys }: { keys: string[] }) {
  const defs = useQuery({ queryKey: ["metric-definitions"], queryFn: reports.definitions, staleTime: 60 * 60_000 });
  const rows = (defs.data ?? []).filter((d) => keys.includes(d.key));
  if (!rows.length) return null;
  return (
    <details className="text-xs text-muted">
      {/* console3 build (p30): the mockups draw the disclosure as a small green link. */}
      <summary className="inline-block cursor-pointer rounded-lg px-2 py-1 text-[13px] font-bold text-primary-ink hover:bg-mint">How these figures are worked out</summary>
      <dl className="mt-2 space-y-1">{rows.map((d) => <div key={d.key}><dt className="inline font-semibold">{d.name}: </dt><dd className="inline">{d.definition}</dd></div>)}</dl>
    </details>
  );
}
