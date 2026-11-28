"use client";

import { AI_PROVIDER_LABEL, describeAiError, type AiResult, type DataAnswer } from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { AiSuggestion, useAiFeature } from "@/components/ai";
import { NotForRole, PageHead } from "@/components/page-head";
import { AiBadge, Button, Card } from "@/components/ui";
import { ai } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const REPORT_LINK: Record<string, [string, string]> = {
  margin_report: ["/reports/margin", "Profit by location"],
  stock_health: ["/reports/stock-health", "Stock health"],
  unmet_demand: ["/reports/unmet-demand", "Unmet customer demand"],
  control_room: ["/control-room", "Control room"],
  sales: ["/orders", "Orders"],
  failed_deliveries: ["/orders/failed", "Failed deliveries"],
  expiring_batches: ["/stock/batches", "Batches and expiry"],
  low_stock: ["/buying/suggestions", "Reorder suggestions"],
  register_mismatches: ["/inventory/registers?view=net", "Registers"],
  rider_performance: ["/assistant", "Riders (assistant)"],
  tickets: ["/support", "Support inbox"],
};

/** A value longer than a figure (a sentence the AI put in the table): its first words, the rest on tap. */
const SHORT_WORDS = 6;
const shortFigure = (value: string): string | null => {
  const words = value.trim().split(/\s+/);
  if (value.length <= 40 && words.length <= SHORT_WORDS) return null;
  return `${words.slice(0, SHORT_WORDS).join(" ").slice(0, 40).trimEnd()}…`;
};

function FigureValue({ value }: { value: string }) {
  const [open, setOpen] = useState(false);
  const short = shortFigure(value);
  if (!short) return <span className="font-semibold">{value}</span>;
  return (
    <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} title={open ? "Show less" : value} className="text-left">
      <span className={open ? "font-normal" : "font-semibold"}>{open ? value : short}</span>
      <span className="ml-1 whitespace-nowrap text-xs text-primary-ink underline">{open ? "less" : "more"}</span>
    </button>
  );
}

const EXAMPLES = ["Which location made the least margin last week?", "What did customers look for that we did not have this month?", "What needs attention right now?"];

/** Plain-language questions answered from the fixed reports. The answer is a suggestion: open the report to act on it. */
export default function AskDataPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const aiOn = useAiFeature("ask_data");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<{ id: string; q: string; output: DataAnswer; provider: AiResult<DataAnswer>["provider"]; decided?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ask = useMutation({
    mutationFn: (q: string) => ai.askData(q),
    onSuccess: (r, q) => setAnswer({ id: r.recommendation_id ?? "", q, output: r.output, provider: r.provider }),
    onError: (e) => setError(describeAiError(e)),
  });
  const decide = (status: "accepted" | "rejected") => {
    if (!answer?.id) return;
    void ai.decide(answer.id, status).catch(() => {});
    setAnswer({ ...answer, decided: status });
  };
  if (!adminUser) return <NotForRole crumbs={["Reports"]} title="Ask your data (AI)" />;
  // console3 build (p30): the question and "What it reads" side by side, the AI answer full width under them.
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title={<>Ask your data <AiBadge /></>} sub={<>
        <p>
          The AI reads the fixed reports and answers in plain words, listing the figures it used. It cannot change anything. Check important figures in the report itself.
          To open pages, get summaries, drafts and suggestions, use the <Link href="/assistant" className="font-bold text-primary-ink hover:underline">Assistant</Link>.
        </p>
      </>} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      {!aiOn ? (
        <Card>
          <p className="text-sm">This AI feature is off. Turn it on in <Link href="/ai" className="font-bold text-primary-ink hover:underline">AI features</Link> (admins only while testing).</p>
        </Card>
      ) : (
        <Card title="Ask a question">
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (question.trim()) { setError(null); ask.mutate(question.trim()); } }}>
            <label className="block text-sm font-semibold" htmlFor="ask">Your question</label>
            <textarea id="ask" value={question} onChange={(e) => setQuestion(e.target.value)} rows={2} maxLength={1000} className="w-full rounded-lg border border-line bg-card p-2 text-sm outline-none focus:border-primary-ink" />
            <div className="flex flex-col items-start gap-2">
              {EXAMPLES.map((x) => <button key={x} type="button" className="rounded-lg bg-mint px-2.5 py-1 text-left text-xs font-bold text-primary-ink hover:brightness-95" onClick={() => setQuestion(x)}>{x}</button>)}
            </div>
            <Button type="submit" loading={ask.isPending}>Ask</Button>
          </form>
          {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
        </Card>
      )}
        <Card title="What it reads">
          <p className="text-sm text-muted">The fixed reports: {Object.values(REPORT_LINK).map(([, label]) => label).join(", ")}. It cannot change anything.</p>
        </Card>
      </div>
      {answer ? (
        <AiSuggestion
          title={`AI answer to: ${answer.q} · ${AI_PROVIDER_LABEL[answer.provider]}`}
          actions={answer.decided ? <span className="text-xs text-muted">Marked {answer.decided === "accepted" ? "right" : "wrong"}. Thank you.</span> : (
            <>
              <Button size="sm" onClick={() => decide("accepted")}>This is right</Button>
              <Button size="sm" variant="secondary" onClick={() => decide("rejected")}>This is wrong</Button>
            </>
          )}
        >
          <p className="whitespace-pre-wrap text-base">{answer.output.answer}</p>
          {answer.output.figures.length ? (
            <table className="w-full text-left">
              <thead className="text-[11px] font-bold text-muted"><tr><th className="py-1">Figure</th><th>Value</th><th>From</th></tr></thead>
              <tbody className="divide-y divide-line-soft">
                {answer.output.figures.map((f, i) => (
                  <tr key={i}><td className="py-1">{f.label}</td><td><FigureValue value={String(f.value ?? "")} /></td><td>{REPORT_LINK[f.report]?.[1] ?? f.report}</td></tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {answer.output.checked === false ? (
            <p className="rounded-lg bg-danger-tint p-2 text-danger-ink">Not matched to the reports: {(answer.output.unchecked_figures ?? []).join("; ")}. Check these in the report before using them.</p>
          ) : answer.output.checked ? <p className="text-xs text-mint-ink">Every figure was found in the reports.</p> : null}
          {answer.output.caveats ? <p className="text-gold-ink">{answer.output.caveats}</p> : null}
          <p className="flex flex-wrap gap-3 text-sm">
            {answer.output.reports_used.map((r) => REPORT_LINK[r] ? <Link key={r} href={REPORT_LINK[r][0]} className="font-bold text-primary-ink hover:underline">Open {REPORT_LINK[r][1]} ›</Link> : null)}
          </p>
        </AiSuggestion>
      ) : null}
    </div>
  );
}
