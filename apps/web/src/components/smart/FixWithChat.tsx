"use client";

import { describeAiError, type PhotoFix } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { AiBadge, Button } from "@/components/ui";
import { aiApi } from "@/lib/api";

import { applyFix, fixInput, type WorkLine } from "./photoLines";

/**
 * Fix with AI chat (decided 28 Nov 2026): the customer types what is wrong ("the last one is ajwain,
 * not agarbatti; make the atta 10 kg"); the assistant shows only the changed lines, marked AI with
 * Report. Nothing reaches the cart until the customer taps "Yes, add to cart"; "Change more" keeps the
 * changes on their list and lets them say more.
 */
export function FixWithChat({ storeId, requestId, lines, onLines, onAddToCart, adding }: {
  storeId: string;
  requestId: string;
  lines: WorkLine[];
  onLines: (lines: WorkLine[]) => void;
  /** The customer said yes: add these lines to the cart (and close the request as fixed). */
  onAddToCart: (lines: WorkLine[], fixRecommendationId: string | null) => void;
  adding: boolean;
}) {
  const [text, setText] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ id: string | null; fix: PhotoFix } | null>(null);
  const ask = useMutation({
    mutationFn: () => aiApi.photoFix(storeId, text.trim(), fixInput(lines), requestId),
    onSuccess: (r) => { setAnswer({ id: r.recommendation_id, fix: r.output }); setSaid(text.trim()); setText(""); },
  });
  const changed = answer ? applyFix(lines, answer.fix) : lines;
  const more = () => {
    if (!answer) return;
    // The customer kept the changes on their list (not in the cart yet).
    if (answer.id) void aiApi.decide(answer.id, "accepted", "Kept on the list: Change more").catch(() => {});
    onLines(changed);
    setAnswer(null);
    setSaid(null);
  };
  return (
    <section className="space-y-3 rounded-box bg-sunken p-3.5" aria-labelledby="fix-chat">
      <p className="flex items-center gap-2"><span id="fix-chat" className="text-small font-extrabold tracking-[0.06em] text-mint-ink">FIX WITH AI CHAT</span><AiBadge /></p>
      {said ? <p className="ml-auto max-w-[88%] rounded-box bg-primary px-3 py-2 text-body text-on-primary">{said}</p> : null}
      {answer ? (
        <div className="max-w-[92%] space-y-2 rounded-box border border-line bg-card px-3 py-2.5 text-body">
          <p>{answer.fix.changes.length ? <>Changed: {answer.fix.summary}. Look right?</> : "I didn't find anything to change. Try saying it another way."}</p>
          {answer.fix.changes.length ? (
            <ul className="space-y-1 text-caption">
              {answer.fix.changes.map((c, i) => {
                const p = c.candidates.find((x) => x.available);
                return (
                  <li key={i} className="flex justify-between gap-2">
                    <span>{c.action === "remove" ? <s className="text-muted">{c.before ?? c.as_written}</s> : <>{c.before ? <span className="text-muted">{c.before} → </span> : <span className="text-muted">New: </span>}<b>{p ? p.name : c.as_written}</b>{c.packs > 1 ? ` × ${c.packs}` : ""}</>}</span>
                    {p && c.action !== "remove" ? <span className="shrink-0 font-bold">{formatInr(p.price * Math.max(1, c.packs))}</span> : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {answer.fix.unclear.length ? <p className="text-caption text-gold-ink">Not sure about: {answer.fix.unclear.join(", ")}. Say a little more, or fix it by yourself.</p> : null}
          <AiBadge report={{ feature: "photo_reading", asked: said, recommendationId: answer.id, answer: () => answer.fix.summary }} />
        </div>
      ) : null}
      {answer?.fix.changes.length ? (
        <div className="flex flex-wrap gap-2">
          <Button loading={adding} onClick={() => onAddToCart(changed, answer.id)}>Yes, add to cart</Button>
          <Button variant="secondary" onClick={more}>Change more</Button>
        </div>
      ) : null}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 2) ask.mutate(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={400} aria-label="What should change?"
          placeholder={answer ? "Anything else to change?" : "e.g. the last one is ajwain, not agarbatti"}
          className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-card px-3 text-body text-ink outline-none placeholder:text-muted focus:border-primary-ink" />
        <Button type="submit" loading={ask.isPending} disabled={text.trim().length < 2}>Send</Button>
      </form>
      {ask.isError ? <p className="text-caption text-danger-ink" role="alert">{describeAiError(ask.error)}</p> : null}
      <p className="text-small text-muted">Only your list is sent; leave out phone numbers and addresses.</p>
    </section>
  );
}
