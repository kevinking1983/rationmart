"use client";

import { describeBrowseError, type MyRating } from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { browseApi } from "@/lib/browse";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/**
 * Five stars for an item in a delivered order: one rating per product, the newest replacing older
 * ones; the customer's earlier stars show filled in. It can be changed for a few days after it is
 * given (a setting), then it is locked.
 */
export function RateItem({ productId, orderId, mine, name }: { productId: string; orderId: string; mine?: MyRating; name: string }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<number | null>(null);
  const rating = picked ?? mine?.rating ?? 0;
  const locked = !!mine?.locked;
  const save = useMutation({
    mutationFn: (value: number) => browseApi.ratings.rate(orderId, productId, value),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["my-ratings", orderId] }),
    onError: () => setPicked(null),
  });
  const until = save.data?.editable_until ?? mine?.editable_until;
  return (
    <span className="mt-0.5 block">
      <span role="radiogroup" aria-label={locked ? `Your rating of ${name}: ${rating} of 5, locked` : `Rate ${name}`} className="inline-flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((v) => (
          <button key={v} type="button" role="radio" aria-checked={v === rating} aria-label={`${v} star${v > 1 ? "s" : ""}`} disabled={locked || save.isPending}
            onClick={() => { setPicked(v); save.mutate(v); }}
            className={`text-title leading-none disabled:cursor-default ${v <= rating ? "text-gold-ink" : "text-line"}`}>★</button>
        ))}
        {locked ? <span className="ml-1 text-[11px] text-muted">(locked)</span> : null}
      </span>
      {save.isError ? <span className="block text-caption text-danger-ink" role="alert">{describeBrowseError(save.error)}</span>
        : locked ? <span className="block text-caption text-muted">Your rating{mine?.rated_at ? ` from ${day(mine.rated_at)}` : ""}</span>
        : rating && until ? <span className="block text-caption text-muted">Your rating · you can change it until {day(until)}</span> : null}
    </span>
  );
}
