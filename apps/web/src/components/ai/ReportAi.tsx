"use client";

import { AI_REPORT_REASONS, describeReportError, type AiReportFeature, type AiReportReason } from "@ration/api";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { aiReportsApi } from "@/lib/api";

/**
 * Report on an AI answer (Google Play's AI-generated content rule, 0112): what is wrong, an optional
 * note, sent to RationMart's team (Console > AI features > AI reports) with what was asked and the
 * answer. Phone numbers and e-mail addresses are removed before it is saved.
 */
export function ReportAi({ feature, answer, asked, recommendationId, className = "" }: {
  feature: AiReportFeature;
  /** The answer as shown; a function when it is only known at the time of the report. */
  answer: string | (() => string);
  asked?: string | null;
  recommendationId?: string | null;
  className?: string;
}) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<AiReportReason | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (sent) return <p className={`text-xs text-muted ${className}`} role="status">Thanks. RationMart&apos;s team reads every report.</p>;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`text-xs font-semibold text-muted underline hover:text-ink ${className}`} aria-label="Report this AI answer">
        Report
      </button>
    );
  }
  const send = async () => {
    if (!reason) return setError("Choose what is wrong.");
    setBusy(true);
    setError(null);
    try {
      const text = typeof answer === "function" ? answer() : answer;
      await aiReportsApi.report({ feature, answer: text || "(empty answer)", reason, asked: asked ?? null, note, recommendationId: recommendationId ?? null, surface: "website" });
      setSent(true);
    } catch (e) {
      setError(describeReportError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`space-y-2 rounded-card border border-line bg-card p-3 text-sm ${className}`} role="group" aria-label="Report this AI answer">
      <p className="font-semibold">What is wrong with this AI answer?</p>
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">Reason</legend>
        {AI_REPORT_REASONS.map((r) => (
          <label key={r.key} className={`cursor-pointer rounded-full border px-3 py-1 text-xs ${reason === r.key ? "border-primary-ink bg-mint font-semibold text-primary-ink" : "border-line"}`}>
            <input type="radio" name={`ai-report-${uid}`} value={r.key} checked={reason === r.key} onChange={() => setReason(r.key)} className="sr-only" />
            {r.label}
          </label>
        ))}
      </fieldset>
      <label className="block text-xs text-muted" htmlFor={`ai-report-note-${uid}`}>Tell us more (optional). Leave out phone numbers and addresses.</label>
      <input id={`ai-report-note-${uid}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
        className="h-9 w-full rounded-lg border border-line bg-card px-2 text-sm outline-none focus:border-primary-ink" />
      {error ? <p className="text-xs text-danger-ink" role="alert">{error}</p> : null}
      <div className="flex gap-2">
        <Button size="sm" loading={busy} onClick={() => void send()}>Send report</Button>
        <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setError(null); }}>Cancel</Button>
      </div>
    </div>
  );
}
