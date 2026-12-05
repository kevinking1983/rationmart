"use client";

import { describeBrowseError, type MyRating } from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { browseApi } from "@/lib/browse";
import { word } from "@ration/shared/src/words";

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
      <span role="radiogroup" aria-label={locked ? word("orders.yourRatingOfOf", { name, rating }) : word("orders.rate", { name })} className="inline-flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((v) => (
          <button key={v} type="button" role="radio" aria-checked={v === rating} aria-label={word("orders.star", { v, value: v > 1 ? word("common.s") : "" })} disabled={locked || save.isPending}
            onClick={() => { setPicked(v); save.mutate(v); }}
            className={`text-title leading-none disabled:cursor-default ${v <= rating ? "text-gold-ink" : "text-line"}`}>★</button>
        ))}
        {locked ? <span className="ml-1 text-[11px] text-muted">{word("orders.locked")}</span> : null}
      </span>
      {save.isError ? <span className="block text-caption text-danger-ink" role="alert">{describeBrowseError(save.error)}</span>
        : locked ? <span className="block text-caption text-muted">{word("common.yourRating")}{mine?.rated_at ? word("orders.from", { rated_at: day(mine.rated_at) }) : ""}</span>
        : rating && until ? <span className="block text-caption text-muted">{word("orders.yourRatingYouCan")}{day(until)}</span> : null}
    </span>
  );
}
