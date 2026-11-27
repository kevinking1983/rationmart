"use client";

/**
 * Support AI for agents on the ticket page (company rule, CLAUDE.md: AI recommends and serves; the
 * agent decides). Every suggestion is shown labelled as AI (AiSuggestion) with the agent's choices:
 * - Triage: Accept sets the category and priority through the ticket's own action (desk.update,
 *   logged under the agent), Edit changes them first, Reject drops it.
 * - Thread summary and a customer message's translation: served; the agent marks them helpful,
 *   corrects them or marks them wrong.
 * - The agent's reply translated into the customer's language: shown next to the English; the agent
 *   puts it in the reply box, can edit it, and sends it themselves.
 * Features that are off are hidden; the fixed templates for situations work without AI.
 */
import {
  AI_PROVIDER_LABEL,
  describeAiError,
  scriptLanguage,
  type SupportSummary,
  type SupportTranslation,
  type SupportTriage,
  type Ticket,
  TRANSLATE_LANGUAGES,
  type TriageUrgency,
} from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { AiSuggestion, useAiFeature } from "@/components/ai";
import { PRIORITY_LABEL, textarea } from "@/components/support";
import { Button, Card, Checkbox, Select } from "@/components/ui";
import { ai, describeDeskError, desk } from "@/lib/api";

const MOOD_LABEL: Record<SupportSummary["mood"], string> = { calm: "Calm", upset: "Upset", angry: "Angry" };
const QUEUE_LABEL: Record<SupportTriage["queue"], string> = { customer: "Customer support", store: "Store support" };
const langName = (code: string) => TRANSLATE_LANGUAGES.find((l) => l.code === code)?.name ?? (code === "other" ? "another language" : code);
const quiet = (p: Promise<unknown>) => void p.catch(() => {});

type Playbooks = { category: string; title: string; kind: string }[];

/** Triage for a ticket: the AI's category, urgency and queue; the agent accepts, edits or rejects. */
export function TriageCard({ ticket, playbooks, onDone }: { ticket: Ticket; playbooks: Playbooks; onDone: () => void }) {
  const on = useAiFeature("support_triage");
  const [s, setS] = useState<{ id: string | null; out: SupportTriage; provider: string } | null>(null);
  const [category, setCategory] = useState("");
  const [priority, setPriority] = useState<TriageUrgency>("normal");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const ask = useMutation({
    mutationFn: () => ai.supportTriage(ticket.id),
    onSuccess: (r) => {
      setS({ id: r.recommendation_id, out: r.output, provider: AI_PROVIDER_LABEL[r.provider] });
      setCategory(r.output.same_queue ? r.output.category : ticket.category);
      setPriority(r.output.urgency);
      setDone(null);
    },
    onError: (e) => setError(describeAiError(e)),
  });
  const accept = useMutation({
    mutationFn: async () => {
      if (!s) return;
      const patch: { category?: string; priority?: TriageUrgency } = {};
      if (category !== ticket.category) patch.category = category;
      if (priority !== ticket.priority) patch.priority = priority;
      // The human path: the ticket's own action, as the agent.
      if (Object.keys(patch).length) await desk.update(ticket.id, patch);
      if (s.id) {
        const edited = category !== s.out.category || priority !== s.out.urgency;
        await ai.decideFinal(s.id, edited ? "edited" : "accepted", { category, priority, queue: ticket.kind }, undefined, { category, priority });
      }
    },
    onSuccess: () => {
      setS(null);
      setDone("Category and priority set.");
      onDone();
    },
    onError: (e) => setError(describeDeskError(e)),
  });
  if (!on) return null;
  const reject = () => {
    if (s?.id) quiet(ai.decideFinal(s.id, "rejected", null));
    setS(null);
  };
  const options = playbooks.filter((p) => p.kind === ticket.kind);
  return (
    <Card title="Triage">
      <div className="space-y-2 text-sm">
        {!s ? (
          <Button size="sm" variant="secondary" loading={ask.isPending} onClick={() => { setError(null); ask.mutate(); }}>Suggest category and urgency (AI)</Button>
        ) : (
          <AiSuggestion
            title={s.out.ai_unavailable ? "Fixed rules (no AI could answer)" : `AI triage · ${s.provider}`}
            actions={
              <>
                <Button size="sm" loading={accept.isPending} onClick={() => { setError(null); accept.mutate(); }}>
                  {category !== s.out.category || priority !== s.out.urgency ? "Accept with my changes" : "Accept"}
                </Button>
                <Button size="sm" variant="ghost" onClick={reject}>Reject</Button>
              </>
            }
          >
            <p><span className="font-semibold">Suggested:</span> {s.out.category_title} · {PRIORITY_LABEL[s.out.urgency]} · {QUEUE_LABEL[s.out.queue]}{/* The customer's language only when the Console offers it by name (English only for now, OFFERED_LANGUAGES). */}{s.out.language !== "other" && s.out.language !== "en" && TRANSLATE_LANGUAGES.some((l) => l.code === s.out.language) ? ` · writes ${langName(s.out.language)}` : ""}</p>
            {s.out.reason ? <p className="text-muted">{s.out.reason}</p> : null}
            {!s.out.same_queue ? (
              <p className="rounded-btn bg-danger-tint p-2 text-xs text-danger-ink">
                This looks like a {QUEUE_LABEL[s.out.queue].toLowerCase()} matter. Tickets do not move between queues: pick a category of this ticket below, and raise it with {QUEUE_LABEL[s.out.queue].toLowerCase()} if needed.
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <Select label="Category (edit)" value={category} onChange={(e) => setCategory(e.target.value)}>
                {options.map((p) => <option key={p.category} value={p.category}>{p.title}</option>)}
              </Select>
              <Select label="Priority (edit)" value={priority} onChange={(e) => setPriority(e.target.value as TriageUrgency)}>
                {(Object.keys(PRIORITY_LABEL) as TriageUrgency[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </Select>
            </div>
            <p className="text-xs text-muted">Accept sets them on this ticket as you (it shows in the audit trail).</p>
          </AiSuggestion>
        )}
        {error ? <p className="text-xs text-danger-ink">{error}</p> : done ? <p className="text-xs text-mint-ink">{done}</p> : null}
      </div>
    </Card>
  );
}

/** A short summary of the thread for the agent picking the ticket up. */
export function ThreadSummary({ ticketId, messages }: { ticketId: string; messages: number }) {
  const on = useAiFeature("support_summary");
  const [s, setS] = useState<{ id: string | null; out: SupportSummary; provider: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ask = useMutation({
    mutationFn: () => ai.supportSummary(ticketId),
    onSuccess: (r) => setS({ id: r.recommendation_id, out: r.output, provider: AI_PROVIDER_LABEL[r.provider] }),
    onError: (e) => setError(describeAiError(e)),
  });
  if (!on || messages < 2) return null;
  const decide = (status: "accepted" | "rejected") => {
    if (s?.id) quiet(ai.decide(s.id, status));
    setS(null);
  };
  return (
    <div className="space-y-2">
      {!s ? (
        <Button size="sm" variant="ghost" loading={ask.isPending} onClick={() => { setError(null); ask.mutate(); }}>Summarise this thread (AI)</Button>
      ) : (
        <AiSuggestion
          title={`AI summary · ${s.provider}`}
          actions={
            <>
              <Button size="sm" variant="secondary" onClick={() => decide("accepted")}>Helpful</Button>
              <Button size="sm" variant="ghost" onClick={() => decide("rejected")}>Not helpful</Button>
            </>
          }
        >
          {!s.out.checked ? <p className="rounded-btn bg-danger-tint p-2 text-xs text-danger-ink">It has a number that is not in the conversation: check it against the messages.</p> : null}
          <p>{s.out.summary}</p>
          <p><span className="font-semibold">Wants now:</span> {s.out.customer_wants} · <span className="font-semibold">Mood:</span> {MOOD_LABEL[s.out.mood]}</p>
          {s.out.done_so_far.length ? <div><p className="font-semibold">Done so far</p><ul className="list-disc pl-5">{s.out.done_so_far.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null}
          {s.out.open_points.length ? <div><p className="font-semibold">Still open</p><ul className="list-disc pl-5">{s.out.open_points.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null}
        </AiSuggestion>
      )}
      {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
    </div>
  );
}

/** A customer's message in English for the agent; the agent can correct it or mark it wrong. */
export function MessageTranslation({ messageId }: { messageId: string }) {
  const on = useAiFeature("support_translate");
  const [s, setS] = useState<{ id: string | null; out: SupportTranslation; provider: string } | null>(null);
  const [fix, setFix] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ask = useMutation({
    mutationFn: () => ai.translateMessage(messageId),
    onSuccess: (r) => setS({ id: r.recommendation_id, out: r.output, provider: AI_PROVIDER_LABEL[r.provider] }),
    onError: (e) => setError(describeAiError(e)),
  });
  if (!on) return null;
  const close = (status: "accepted" | "edited" | "rejected", final: Record<string, unknown> | null = null) => {
    if (s?.id) quiet(ai.decideFinal(s.id, status, final));
    setS(null);
    setFix(null);
  };
  if (!s) {
    return (
      <div className="mt-1">
        <button type="button" className="text-xs font-semibold text-primary-ink" disabled={ask.isPending} onClick={() => { setError(null); ask.mutate(); }}>
          {ask.isPending ? "Translating…" : "Translate to English (AI)"}
        </button>
        {error ? <span className="ml-2 text-xs text-danger-ink">{error}</span> : null}
      </div>
    );
  }
  return (
    <div className="mt-2">
      <AiSuggestion
        title={`AI translation from ${langName(s.out.source_language)} · ${s.provider}`}
        actions={fix === null ? (
          <>
            <Button size="sm" variant="secondary" onClick={() => close("accepted")}>Helpful</Button>
            <Button size="sm" variant="ghost" onClick={() => setFix(s.out.translation)}>Correct it</Button>
            <Button size="sm" variant="ghost" onClick={() => close("rejected")}>Wrong</Button>
          </>
        ) : (
          <>
            <Button size="sm" onClick={() => close(fix.trim() === s.out.translation.trim() ? "accepted" : "edited", fix.trim() === s.out.translation.trim() ? null : { translation: fix.trim() })}>Save correction</Button>
            <Button size="sm" variant="ghost" onClick={() => setFix(null)}>Cancel</Button>
          </>
        )}
      >
        {fix === null ? <p className="whitespace-pre-wrap">{s.out.translation}</p> : <textarea value={fix} onChange={(e) => setFix(e.target.value)} rows={3} className={textarea} aria-label="Corrected translation" />}
        {s.out.notes.length ? <p className="text-xs text-muted">Unsure: {s.out.notes.join("; ")}</p> : null}
      </AiSuggestion>
    </div>
  );
}

/**
 * The agent's reply translated into the customer's language, shown next to the English. "Use it"
 * puts it in the reply box (onUse); the agent edits and sends it.
 */
export function ReplyTranslation({ ticketId, body, customerText, onUse }: { ticketId: string; body: string; customerText: string; onUse: (r: { id: string | null; text: string }) => void }) {
  const on = useAiFeature("support_translate");
  const seen = scriptLanguage(customerText);
  const [to, setTo] = useState<string>(seen ?? "hi");
  const [latin, setLatin] = useState(!seen);
  const [s, setS] = useState<{ id: string | null; out: SupportTranslation; provider: string; from: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ask = useMutation({
    mutationFn: () => {
      if (!body.trim()) throw new Error("Write the reply in English first");
      return ai.translateReply(ticketId, body.trim(), to, latin && to !== "en");
    },
    onSuccess: (r) => setS({ id: r.recommendation_id, out: r.output, provider: AI_PROVIDER_LABEL[r.provider], from: body.trim() }),
    onError: (e) => setError(describeAiError(e)),
  });
  // Replies are translated only into offered languages other than English: none for now (OFFERED_LANGUAGES).
  if (!on || !TRANSLATE_LANGUAGES.some((l) => l.code !== "en")) return null;
  return (
    <div className="space-y-2 rounded-lg border border-line p-2">
      <div className="flex flex-wrap items-end gap-2">
        <Select label="Translate my reply into" value={to} onChange={(e) => setTo(e.target.value)} className="w-44">
          {TRANSLATE_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name} ({l.native})</option>)}
        </Select>
        {to !== "en" ? <Checkbox label="In Latin letters (as the customer types)" checked={latin} onChange={(e) => setLatin(e.target.checked)} /> : null}
        <Button type="button" size="sm" variant="secondary" loading={ask.isPending} onClick={() => { setError(null); ask.mutate(); }}>Translate (AI)</Button>
      </div>
      {s ? (
        <AiSuggestion
          title={`AI translation into ${langName(s.out.to)}${s.out.latin ? " (Latin letters)" : ""} · ${s.provider}`}
          actions={
            <>
              <Button type="button" size="sm" onClick={() => { onUse({ id: s.id, text: s.out.translation }); setS(null); }}>Use it in my reply</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => { if (s.id) quiet(ai.decideFinal(s.id, "rejected", null)); setS(null); }}>Reject</Button>
            </>
          }
        >
          {!s.out.checked ? <p className="rounded-btn bg-danger-tint p-2 text-xs text-danger-ink">A number or a hidden detail may be missing: compare it with your English before sending.</p> : null}
          <div className="grid gap-2 sm:grid-cols-2">
            <div><p className="text-xs font-semibold text-muted">Your English</p><p className="whitespace-pre-wrap">{s.from}</p></div>
            <div><p className="text-xs font-semibold text-muted">{langName(s.out.to)}</p><p className="whitespace-pre-wrap" dir={s.out.to === "ur" && !s.out.latin ? "rtl" : undefined}>{s.out.translation}</p></div>
          </div>
          {s.out.notes.length ? <p className="text-xs text-muted">Unsure: {s.out.notes.join("; ")}</p> : null}
        </AiSuggestion>
      ) : null}
      {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
    </div>
  );
}
