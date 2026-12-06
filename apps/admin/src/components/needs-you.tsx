"use client";

import { formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { Card, Spinner } from "@/components/ui";
import { describeError } from "@/lib/api";
import { needs, needsKey, notThereYet } from "@/lib/needs";
import { NEED_WORDS, groupNeeds, needText, shortItemsText, waitedText } from "@/lib/needs-words";
import { useNow } from "@/lib/live";

/**
 * The morning page's "Needs you today" (needs build, 0178; review point 211): everything waiting for a person,
 * grouped by kind of work, the most urgent group first, a group only when it has something. Each line: what it
 * is, the count, how long the oldest has waited and "Open" straight to that list, already filtered. It only
 * shows; a person does each one. Plain figures from the database, no AI. Console 2 the same.
 */
export function NeedsYouCard({ storeId }: { storeId: string | null }) {
  const now = useNow();
  const q = useQuery({ queryKey: needsKey(storeId), queryFn: () => needs.today(storeId), refetchInterval: 60_000, retry: (n, e) => !notThereYet(e) && n < 2 });
  if (q.error && notThereYet(q.error)) return null;
  if (q.isLoading) return <Card title="Needs you today"><Spinner /></Card>;
  if (q.error) return <Card title="Needs you today"><p className="text-sm text-danger-ink">{describeError(q.error)}</p></Card>;
  const groups = groupNeeds(q.data?.lines ?? []);
  if (!groups.length) {
    return (
      <Card title="Needs you today">
        <p className="text-sm text-mint-ink">Nothing is waiting for you{storeId ? " at this store" : ""}.</p>
      </Card>
    );
  }
  return (
    <Card title="Needs you today" sub="The most urgent first. Open takes you to the list with only these items.">
      <div className="space-y-4">
        {groups.map((g) => (
          <section key={g.key} aria-label={g.title}>
            <h3 className="mb-1 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-muted">
              {g.title}
              <span className="rounded-full bg-danger-tint px-1.5 text-[11px] text-danger-ink">{g.count.toLocaleString("en-IN")}</span>
            </h3>
            <ul className="divide-y divide-line-soft rounded-lg border border-line">
              {g.lines.map((l) => {
                const waited = waitedText(l.oldest_at, now);
                return (
                  <li key={l.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      {needText(l)}
                      {l.amount ? <span className="text-muted"> · {formatInr(l.amount)}</span> : null}
                      {/* forecast build (0188, point 144): the item, the store and the shortfall. */}
                      {l.items?.length ? <span className="block text-xs text-muted">{shortItemsText(l).join(" · ")}</span> : null}
                    </span>
                    {waited ? <span className={`text-xs ${/day/.test(waited) ? "font-bold text-danger-ink" : "text-muted"}`}>oldest waiting {waited}</span> : null}
                    <Link href={l.href} className="font-bold text-primary-ink hover:underline" aria-label={`Open ${NEED_WORDS[l.key]?.list ?? "the list"}`}>
                      Open {NEED_WORDS[l.key]?.list ?? ""} ›
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <p className="text-xs text-muted">It only shows: you or your team do each one on its own page. Plain figures, no AI.</p>
      </div>
    </Card>
  );
}
