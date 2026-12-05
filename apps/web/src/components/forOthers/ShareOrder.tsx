"use client";

import { describeForOthersError, firstName, forWhomOfKind, orderShareMessage, orderShareUrl, type Order } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui";
import { forOthersApi } from "@/lib/api";
import { env } from "@/lib/env";
import { shareMessage, shareNote, whatsappLink, type ShareResult } from "@/lib/share";
import { word } from "@ration/shared/src/words";

/**
 * "Share with Ravi" on the order page (0120): a private link that shows only this order's progress
 * (no prices, no phone numbers, no street), opened in the RationMart app. Only a hash of a link is
 * kept (0127), so each share makes a new link (earlier ones keep working); sharing off stops them all
 * at once. No SMS: WhatsApp or any app.
 */
export function ShareOrder({ order }: { order: Pick<Order, "id" | "address_snapshot"> }) {
  const qc = useQueryClient();
  const key = ["order-share", order.id];
  const kind = forWhomOfKind(order.address_snapshot.kind);
  const receiver = kind === "me" ? null : kind === "family" ? order.address_snapshot.for_name ?? order.address_snapshot.recipient_name ?? null : order.address_snapshot.recipient_name ?? null;
  const first = kind === "family" ? receiver : firstName(receiver);
  const mine = useQuery({ queryKey: key, queryFn: () => forOthersApi.share.mine(order.id) });
  const [shared, setShared] = useState<ShareResult | null>(null);
  // The link made on this page (it cannot be read back later), for the WhatsApp button.
  const [token, setToken] = useState<string | null>(null);
  const message = (token: string) => orderShareMessage(orderShareUrl(env.siteUrl, token), kind === "someone_else" ? receiver : null);
  const start = useMutation({
    mutationFn: () => forOthersApi.share.create(order.id),
    onSuccess: async (made) => {
      setToken(made);
      void qc.invalidateQueries({ queryKey: key });
      setShared(await shareMessage(message(made)));
    },
  });
  const stop = useMutation({
    mutationFn: () => forOthersApi.share.stop(order.id),
    onSuccess: () => {
      setShared(null);
      setToken(null);
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const s = mine.data;
  if (mine.isLoading || mine.isError) return null;
  const on = !!s?.working;
  return (
    <section className="rounded-box border border-line bg-card p-4" aria-labelledby="share-order">
      <h2 id="share-order" className="text-card-title font-extrabold">{first ? word("forOthers.shareWith", { first }) : word("forOthers.shareThisOrder")}</h2>
      <p className="mt-0.5 text-caption text-muted">
        {on ? word("forOthers.sharingIsOnThey") : word("forOthers.aPrivateLinkTo", { value: first ? word("forOthers.sees", { first }) : word("forOthers.theySee") })}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {on ? (
          <>
            <Button size="sm" loading={start.isPending} onClick={() => start.mutate()}>{word("common.shareTheLinkAgain")}</Button>
            {token ? <a href={whatsappLink(message(token))} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-xl px-3 text-label font-extrabold text-primary-ink hover:bg-mint">{word("common.whatsapp")}</a> : null}
            <Button size="sm" variant="ghost" loading={stop.isPending} onClick={() => stop.mutate()}>{word("forOthers.turnOffSharing")}</Button>
          </>
        ) : (
          <Button size="sm" loading={start.isPending} onClick={() => start.mutate()}>{first ? word("forOthers.shareWith", { first }) : word("common.share")}</Button>
        )}
      </div>
      {shareNote(shared) ? <p className="mt-2 text-caption text-muted" role="status">{shareNote(shared)}</p> : null}
      {start.isError || stop.isError ? <p className="mt-2 text-caption text-danger-ink" role="alert">{describeForOthersError(start.error ?? stop.error)}</p> : null}
    </section>
  );
}
