"use client";

import { PHOTO_STEPS, describePhotoCallError, type MyPhotoRequest } from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui";
import { formatTime } from "@/components/ui";
import { photoCallApi } from "@/lib/discover";
import { word } from "@ration/shared/src/words";

/** Where each step stands for the request's current step. */
const stepIndex = (step: MyPhotoRequest["step"]): number =>
  step === "sent" ? 0 : step === "reading" ? 1 : step === "call" ? 2 : step === "bill" || step === "done" ? 3 : -1;

/** Sent → Store is reading it → We call to confirm → Bill ready to accept (the mockup's four bars). */
export function PhotoSteps({ step }: { step: MyPhotoRequest["step"] }) {
  const at = stepIndex(step);
  return (
    <ol className="grid grid-cols-4 gap-1.5" aria-label={word("smart.whereYourListIs")}>
      {PHOTO_STEPS.map((s, i) => {
        const state = i < at || (i === at && step === "done") ? "done" : i === at ? "now" : "next";
        return (
          <li key={s.key} aria-current={state === "now" ? "step" : undefined} className="text-center">
            <span className={`block h-1.5 rounded-full ${state === "done" ? "bg-primary" : state === "now" ? "bg-gold" : "bg-line"}`} />
            <span className={`mt-1.5 block text-small font-bold leading-tight ${state === "done" ? "text-primary-ink" : state === "now" ? "text-gold-ink" : "text-muted"}`}>{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

const HEADLINE: Record<MyPhotoRequest["step"], string> = {
  choose: "Your list is ready to send",
  sent: "Your list is with the store",
  reading: "Your store is reading your list",
  call: "We'll call you to confirm",
  bill: "Your bill is ready",
  done: "All done, thank you!",
  closed: "This list is closed",
};

/**
 * A sent list: the four steps, the store's messages with Reply, and the bill to accept when it is
 * ready (on the orders page, as before). Refreshed while the page is open.
 */
export function PhotoProgress({ request }: { request: MyPhotoRequest }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const reply = useMutation({
    mutationFn: () => photoCallApi.reply(request.id, text.trim()),
    onSuccess: () => { setText(""); void qc.invalidateQueries({ queryKey: ["my-photo-request", request.id] }); },
  });
  const step = request.step;
  return (
    <section className="space-y-4 rounded-[20px] border border-line bg-card p-4" aria-labelledby="photo-progress">
      <div>
        <h2 id="photo-progress" className="text-section font-extrabold">{HEADLINE[step]}</h2>
        <p className="mt-0.5 text-caption text-muted">
          {step === "bill" ? word("smart.checkTheItemsAnd")
            : step === "done" ? word("smart.yourOrderIsOnIts")
            : step === "closed" ? word("smart.youCanAlwaysSnap")
            : word("smart.ourStoreTeamReads")}
        </p>
      </div>
      {step !== "closed" ? <PhotoSteps step={step} /> : null}
      {step === "bill" ? <Link href="/account/orders" className="inline-flex h-11 items-center rounded-xl bg-primary px-4 text-label font-extrabold text-on-primary hover:bg-primary-dark">{word("smart.seeAndAcceptThe")}</Link> : null}
      {request.order_id ? <Link href={`/account/orders/${request.order_id}`} className="inline-flex h-11 items-center rounded-xl border-[1.5px] border-primary-ink px-4 text-label font-extrabold text-primary-ink hover:bg-mint">{word("common.openTheOrder")}</Link> : null}
      {request.messages.length ? (
        <div className="space-y-2" aria-label={word("smart.messagesWithTheStore")}>
          {request.messages.map((m, i) => (
            <div key={i} className={`max-w-[88%] rounded-box px-3 py-2 text-body ${m.from === "you" ? "ml-auto bg-primary text-on-primary" : "bg-sunken text-ink"}`}>
              <p className={`text-micro font-bold ${m.from === "you" ? "text-on-primary-muted" : "text-muted"}`}>{m.from === "you" ? word("common.you") : word("smart.yourStore")} · {formatTime(m.at)}</p>
              <p>{m.body}</p>
            </div>
          ))}
        </div>
      ) : null}
      {request.messages.some((m) => m.from === "store") && (step === "sent" || step === "reading" || step === "call") ? (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) reply.mutate(); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder={word("smart.replyToYourStore")} aria-label={word("smart.replyToYourStore")}
            className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-card px-3 text-body text-ink outline-none placeholder:text-muted focus:border-primary-ink" />
          <Button type="submit" loading={reply.isPending} disabled={!text.trim()}>{word("common.reply")}</Button>
        </form>
      ) : null}
      {reply.isError ? <p className="text-caption text-danger-ink" role="alert">{describePhotoCallError(reply.error)}</p> : null}
    </section>
  );
}
