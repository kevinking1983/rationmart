"use client";

import { AI_PROVIDER_LABEL, AI_REPORT_REASONS, describeReportError, type AiProvider, type AiReportRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Badge, Button, Card, Select, Spinner, fmtDate } from "@/components/ui";
import { aiReports } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const REASON_LABEL = Object.fromEntries(AI_REPORT_REASONS.map((r) => [r.key, r.label])) as Record<AiReportRow["reason"], string>;
const STATUS_LABEL: Record<AiReportRow["status"], string> = { new: "New", reviewed: "Reviewed", dismissed: "Dismissed" };
const STATUS_TONE: Record<AiReportRow["status"], string> = { new: "new", reviewed: "resolved", dismissed: "closed" };

function ReportCard({ r }: { r: AiReportRow }) {
  const qc = useQueryClient();
  const [note, setNote] = useState(r.staff_note ?? "");
  const [error, setError] = useState<string | null>(null);
  const handle = useMutation({
    mutationFn: (status: AiReportRow["status"]) => aiReports.handle(r.id, status, note),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ai-reports"] }),
    onError: (e) => setError(describeReportError(e)),
  });
  return (
    <li className="space-y-2 py-3">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Badge value={STATUS_TONE[r.status]} label={STATUS_LABEL[r.status]} />
        <b>{REASON_LABEL[r.reason] ?? r.reason}</b>
        <span className="text-muted">· {r.feature_name} · {r.surface === "website" ? "Website" : "App"} · {fmtDate(r.created_at)}</span>
        {r.provider ? <span className="text-xs text-muted">· answered by {AI_PROVIDER_LABEL[r.provider as AiProvider] ?? r.provider}{r.model ? ` (${r.model})` : ""}</span> : null}
      </p>
      <div className="grid gap-2 md:grid-cols-2">
        <div className="rounded-lg bg-surface-muted p-2 text-sm">
          <p className="text-xs font-semibold text-muted">Asked</p>
          <p className="whitespace-pre-wrap">{r.asked ?? "(not given)"}</p>
        </div>
        <div className="rounded-lg border border-accent bg-accent-tint p-2 text-sm">
          <p className="text-xs font-semibold text-muted"><span className="mr-1 rounded bg-accent px-1 text-[10px] font-bold text-ink">AI</span>Answer</p>
          <p className="whitespace-pre-wrap">{r.answer}</p>
        </div>
      </div>
      {r.note ? <p className="text-sm">Customer&apos;s note: &quot;{r.note}&quot;</p> : null}
      {r.handled_at ? <p className="text-xs text-muted">{STATUS_LABEL[r.status]} by {r.handled_by_name ?? "an admin"} on {fmtDate(r.handled_at)}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="What was done" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="What was done (e.g. fixed the search word, told the provider)"
          className="h-8 min-w-64 flex-1 rounded-lg border border-border bg-surface px-2 text-sm" />
        <Button size="sm" loading={handle.isPending} onClick={() => handle.mutate("reviewed")}>Reviewed</Button>
        <Button size="sm" variant="ghost" disabled={handle.isPending} onClick={() => handle.mutate("dismissed")}>Dismiss</Button>
        {r.status !== "new" ? <Button size="sm" variant="ghost" disabled={handle.isPending} onClick={() => handle.mutate("new")}>Back to new</Button> : null}
      </div>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </li>
  );
}

/**
 * Reports customers sent on an AI answer (0112, Google Play's AI-generated content rule): what was
 * asked, what the AI answered, why it was reported. Phone numbers and e-mail addresses were removed
 * before saving. Reviewing a report changes nothing by itself: fixes go through the AI features'
 * settings, the customer words or the provider.
 */
export default function AiReportsPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [status, setStatus] = useState<AiReportRow["status"] | "">("new");
  const list = useQuery({ queryKey: ["ai-reports", status], queryFn: () => aiReports.list(status || null, 300), enabled: adminUser });
  if (!adminUser) return <p className="text-muted">Only admins read AI reports.</p>;
  const data = list.data;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">AI reports</h1>
        <p className="max-w-3xl text-sm text-muted">
          Every AI answer customers see (the shopping assistant, AI and photo search, Shopping list to cart) has a Report button. Read each one, fix what caused it, and mark it reviewed
          with what was done. Back to <Link href="/ai" className="text-primary hover:underline">AI features</Link>.
        </p>
      </div>
      <Card title="Reports" actions={
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as AiReportRow["status"] | "")}>
          <option value="new">New{data ? ` (${data.counts.new})` : ""}</option>
          <option value="reviewed">Reviewed{data ? ` (${data.counts.reviewed})` : ""}</option>
          <option value="dismissed">Dismissed{data ? ` (${data.counts.dismissed})` : ""}</option>
          <option value="">All</option>
        </Select>
      }>
        {list.isLoading ? <Spinner /> : list.error ? <p className="text-sm text-danger">{describeReportError(list.error)}</p> : !data?.reports.length ? <p className="text-sm text-muted">No reports here.</p> : (
          <ul className="divide-y divide-divider">{data.reports.map((r) => <ReportCard key={r.id} r={r} />)}</ul>
        )}
      </Card>
    </div>
  );
}
