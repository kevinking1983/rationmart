"use client";

// aiwait build (0196, review point 149): Settings > Reports > "AI suggestions nobody decides": the days before the
// nightly job marks a suggestion Expired (a fixed rule the owner sets, not AI). Logged (ai_waiting).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { SettingChanges } from "@/components/setting-changes";
import { Button, Card, Field, Spinner, fmtDate } from "@/components/ui";
import { describeError } from "@/lib/api";
import { AI_WAITING_KEY, aiWaiting, setAiWaitingDays } from "@/lib/ai-waiting";
import { isAdmin, useAuth } from "@/stores/auth";

export function AiWaitingSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const q = useQuery({ queryKey: AI_WAITING_KEY, queryFn: aiWaiting, enabled: admin });
  const [days, setDays] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const n = Number(days?.trim());
      if (!Number.isInteger(n) || n < 3 || n > 90) throw new Error("FORM:Choose between 3 and 90 days.");
      return setAiWaitingDays(n);
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: AI_WAITING_KEY }); setDays(null); setError(null); },
    onError: (e) => setError(e instanceof Error && e.message.startsWith("FORM:") ? e.message.slice(5)
      : e instanceof Error && e.message.startsWith("BAD_DAYS") ? "Choose between 3 and 90 days." : describeError(e)),
  });
  if (!admin) return null;
  const s = q.data?.settings;
  return (
    <Card title="AI suggestions nobody decides"
      actions={s && days === null ? <Button size="sm" variant="secondary" onClick={() => setDays(String(s.expire_days))}>Change</Button> : null}>
      {q.isLoading ? <Spinner /> : q.error ? <p className="text-sm text-danger-ink">{describeError(q.error)}</p> : s ? (
        <div className="space-y-3">
          {days !== null ? (
            <div className="w-48"><Field label="Expired after (days)" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} /></div>
          ) : (
            <p className="text-sm"><span className="text-muted">Expired after: </span><span className="font-semibold">{s.expire_days} days</span></p>
          )}
          <p className="text-xs text-muted">
            An AI suggestion nobody accepted, edited or rejected in this many days is marked Expired by the nightly job: it can no longer be accepted, it stays in
            the record and the <Link href="/ai/scorecard" className="font-semibold text-primary-ink">AI scorecard</Link> counts it. A fixed rule, not AI. What waits now:{" "}
            <Link href="/ai/waiting" className="font-semibold text-primary-ink">Waiting for you</Link>. What-if tries never expire.
          </p>
          {days !== null ? (
            <div className="flex gap-3">
              <Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
              <Button variant="ghost" onClick={() => { setDays(null); setError(null); }}>Cancel</Button>
            </div>
          ) : s.updated_by_name ? <p className="text-xs text-muted">Last changed by {s.updated_by_name}{s.updated_at ? `, ${fmtDate(s.updated_at)}` : ""}.</p> : null}
          {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        </div>
      ) : null}
      <SettingChanges setting="ai_waiting" />
    </Card>
  );
}
