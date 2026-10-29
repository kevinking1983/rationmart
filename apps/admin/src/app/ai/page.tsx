"use client";

import type { AiFeature, AiFeatureRow, AiMode } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Badge, Button, Card, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { ai, describeError } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const MODE_LABEL: Record<AiMode, string> = { off: "Off", admins_only: "Admins only (testing)", on: "On for everyone it serves" };
const STATUS_TONE: Record<string, string> = { pending: "open", accepted: "resolved", edited: "waiting_customer", rejected: "closed", failed: "cancelled" };

function FeatureCard({ f, stats }: { f: AiFeatureRow; stats?: { suggestions: number; accepted: number; edited: number; rejected: number; failed: number; cost_usd: number; avg_latency_ms: number | null } }) {
  const qc = useQueryClient();
  const [owner, setOwner] = useState(f.owner ?? "");
  const [budget, setBudget] = useState(String(f.monthly_budget_usd));
  const [notes, setNotes] = useState(f.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (patch: Parameters<typeof ai.updateFeature>[1]) => ai.updateFeature(f.key, patch),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ["ai-features"] });
      void qc.invalidateQueries({ queryKey: ["ai-modes"] });
    },
    onError: (e) => setError(describeError(e)),
  });
  const decided = stats ? stats.accepted + stats.edited + stats.rejected : 0;
  return (
    <Card title={f.name} actions={<Badge value={f.mode === "on" ? "resolved" : f.mode === "off" ? "closed" : "open"} label={MODE_LABEL[f.mode]} />}>
      <div className="space-y-3 text-sm">
        <p>{f.purpose}</p>
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[10rem_1fr]">
          <dt className="text-muted">Success measure</dt><dd>{f.success_measure}</dd>
          <dt className="text-muted">When off or failing</dt><dd>{f.fallback}</dd>
          <dt className="text-muted">Model</dt><dd>{f.model}</dd>
          <dt className="text-muted">Last 30 days</dt>
          <dd>
            {stats ? (
              <>
                {stats.suggestions} suggestions · {decided ? `${Math.round(((stats.accepted + stats.edited) / decided) * 100)}% used (${stats.accepted} as is, ${stats.edited} edited), ${stats.rejected} rejected` : "none decided yet"}
                {stats.failed ? ` · ${stats.failed} failed` : ""} · ${Number(stats.cost_usd).toFixed(2)}{stats.avg_latency_ms ? ` · ${(stats.avg_latency_ms / 1000).toFixed(1)} s average` : ""}
              </>
            ) : "No suggestions yet"}
          </dd>
          <dt className="text-muted">Last reviewed</dt><dd>{f.last_reviewed ?? "Never"}</dd>
        </dl>
        <div className="grid gap-3 sm:grid-cols-3">
          <Select label="Mode" value={f.mode} onChange={(e) => save.mutate({ mode: e.target.value as AiMode })}>
            {(Object.keys(MODE_LABEL) as AiMode[]).map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
          </Select>
          <Field label="Owner (answerable for it)" value={owner} onChange={(e) => setOwner(e.target.value)} />
          <Field label="Monthly budget (US$)" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" />
        </div>
        <Field label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" loading={save.isPending} onClick={() => save.mutate({ owner, monthly_budget_usd: Number(budget) || 0, notes })}>Save</Button>
          <Button size="sm" variant="ghost" onClick={() => save.mutate({ last_reviewed: new Date().toISOString().slice(0, 10) })}>Mark reviewed today</Button>
        </div>
        {error ? <p className="text-danger">{error}</p> : null}
      </div>
    </Card>
  );
}

/** The register of AI features: what each is for, who owns it, its mode, budget and results. */
export default function AiFeaturesPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [filter, setFilter] = useState<AiFeature | "">("");
  const features = useQuery({ queryKey: ["ai-features"], queryFn: ai.features, enabled: adminUser });
  const stats = useQuery({ queryKey: ["ai-stats"], queryFn: () => ai.stats(30), enabled: adminUser });
  const recent = useQuery({ queryKey: ["ai-recent", filter], queryFn: () => ai.recent(filter || undefined, 50), enabled: adminUser });
  if (!adminUser) return <p className="text-muted">Only admins manage AI features.</p>;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">AI features</h1>
        <p className="max-w-3xl text-sm text-muted">
          Company rule: AI recommends and serves; people decide. Every AI output is a suggestion shown with an AI label, and a person accepts, edits or rejects it.
          The AI service has its own database role that can only read what it needs and record its suggestions. Every feature starts off. Use Admins only to test it first.
        </p>
      </div>
      {features.error ? <p className="text-sm text-danger">{describeError(features.error)}</p> : null}
      {features.isLoading ? <Spinner /> : (
        <div className="grid gap-4 xl:grid-cols-2">
          {(features.data ?? []).map((f) => <FeatureCard key={f.key} f={f} stats={stats.data?.find((s) => s.feature === f.key)} />)}
        </div>
      )}
      <Card title="Recent suggestions" actions={
        <Select aria-label="Feature" value={filter} onChange={(e) => setFilter(e.target.value as AiFeature | "")}>
          <option value="">All features</option>
          {(features.data ?? []).map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}
        </Select>
      }>
        {recent.isLoading ? <Spinner /> : !recent.data?.length ? <p className="text-sm text-muted">No suggestions yet.</p> : (
          <Table head={["When", "Feature", "For", "Decision", "Model", "Cost", "Time"]}>
            {recent.data.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2 text-xs">{fmtDate(r.created_at)}</td>
                <td className="px-3 py-2">{features.data?.find((f) => f.key === r.feature)?.name ?? r.feature}</td>
                <td className="px-3 py-2 text-xs">{r.subject_type ?? ""}</td>
                <td className="px-3 py-2"><Badge value={STATUS_TONE[r.status] ?? r.status} label={r.status} />{r.error ? <span className="ml-1 text-xs text-danger" title={r.error}>{r.error.slice(0, 60)}</span> : null}</td>
                <td className="px-3 py-2 text-xs">{r.model ?? ""}</td>
                <td className="px-3 py-2 text-xs">{r.cost_usd !== null ? `$${Number(r.cost_usd).toFixed(4)}` : ""}</td>
                <td className="px-3 py-2 text-xs">{r.latency_ms !== null ? `${(r.latency_ms / 1000).toFixed(1)} s` : ""}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
