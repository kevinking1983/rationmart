"use client";

import { HEARD_ANSWERS, type HeardAnswer } from "@ration/api";
import { useMutation, useQuery } from "@tanstack/react-query";
import { word } from "@ration/shared/src/words";

import { Button } from "@/components/ui";
import { sourcesApi } from "@/lib/api";

/**
 * sources build (0190, review point 151): the optional one-tap "How did you hear about us?" on the page of the
 * account's first order (once placed); answered or skipped once, never asked again. No AI; only the answer is kept.
 */
export function HowHeard({ orderId }: { orderId: string }) {
  const ask = useQuery({ queryKey: ["how-heard", orderId], queryFn: () => sourcesApi.heardAsk(orderId), staleTime: Infinity, retry: false });
  const answer = useMutation({ mutationFn: (a: HeardAnswer | "skipped") => sourcesApi.heardAnswer(a) });
  const words: Record<HeardAnswer, string> = {
    friend: word("sources.heardFriend"),
    poster: word("sources.heardPoster"),
    whatsapp: word("common.whatsapp"),
    google: word("sources.heardGoogle"),
    other: word("common.other"),
  };
  if (!ask.data) return null;
  if (answer.isSuccess || answer.isPending) {
    return answer.variables === "skipped" ? null : <p className="rounded-box border border-line bg-card p-3 text-body text-muted" role="status">{word("orders.thankYou")}</p>;
  }
  return (
    <section className="space-y-2 rounded-box border border-line bg-card p-4" aria-labelledby="how-heard">
      <h2 id="how-heard" className="text-body font-extrabold">{word("sources.howDidYouHear")}</h2>
      <p className="text-caption text-muted">{word("sources.oneTapIfYou")}</p>
      <div className="flex flex-wrap gap-2">
        {HEARD_ANSWERS.map((a) => (
          <Button key={a} variant="secondary" size="sm" onClick={() => answer.mutate(a)}>{words[a]}</Button>
        ))}
        <Button variant="ghost" size="sm" onClick={() => answer.mutate("skipped")}>{word("common.skip")}</Button>
      </div>
    </section>
  );
}
