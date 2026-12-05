"use client";

import { RATING_TAGS, createRiderAppApi, describeRiderAppError, type RatingTag } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Card } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { word } from "@ration/shared/src/words";

const riderApp = createRiderAppApi(supabase);

/**
 * After delivery: rate the delivery partner (stars and quick tags), for a few days (a setting).
 * The rider sees only their average, never a single rating.
 */
export function RateDelivery({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const current = useQuery({ queryKey: ["delivery-rating", orderId], queryFn: () => riderApp.customer.rating(orderId) });
  const [stars, setStars] = useState<number | null>(null);
  const [tags, setTags] = useState<RatingTag[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = current.data?.rating;
  const shownStars = stars ?? saved?.stars ?? 0;
  const shownTags = tags ?? saved?.tags ?? [];
  const save = useMutation({
    mutationFn: () => riderApp.customer.rate(orderId, shownStars, shownTags),
    onSuccess: (r) => { qc.setQueryData(["delivery-rating", orderId], r); setStars(null); setTags(null); setError(null); },
    onError: (e) => setError(describeRiderAppError(e) ?? word("orders.couldNotSaveThe")),
  });
  if (!current.data || (!current.data.can_rate && !saved)) return null;
  const canRate = current.data.can_rate;
  const changed = stars !== null || tags !== null;
  return (
    <Card>
      <h2 className="text-card-title font-extrabold">{saved && !changed ? word("orders.yourRatingOfThe") : word("orders.howWasTheDelivery")}</h2>
      <div className="mt-2 flex items-center gap-1" role="radiogroup" aria-label={word("orders.rateTheDeliveryPartner")}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={n === shownStars} aria-label={word("orders.of5", { n })} disabled={!canRate}
                  className={`text-display leading-none ${shownStars >= n ? "text-gold-ink" : "text-line"}`} onClick={() => setStars(n)}>★</button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {RATING_TAGS.map((t) => {
          const on = shownTags.includes(t.tag);
          return (
            <button key={t.tag} type="button" aria-pressed={on} disabled={!canRate}
                    className={`rounded-full border px-3 py-1 text-body ${on ? "border-primary-ink bg-primary text-on-primary" : "border-line"}`}
                    onClick={() => setTags(on ? shownTags.filter((x) => x !== t.tag) : [...shownTags, t.tag])}>{t.label}</button>
          );
        })}
      </div>
      {canRate && changed ? (
        <div className="mt-3"><Button size="sm" loading={save.isPending} disabled={shownStars < 1} onClick={() => save.mutate()}>{saved ? word("orders.updateRating") : word("common.sendRating")}</Button></div>
      ) : null}
      {saved && !changed ? <p className="mt-2 text-caption text-muted">{word("orders.thankYou")}{canRate ? word("orders.youCanChangeIt") : ""}</p> : null}
      {error ? <p className="mt-2 text-body text-danger-ink">{error}</p> : null}
    </Card>
  );
}
