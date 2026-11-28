"use client";

import type { LoginCodeAdvice } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { AiSuggestion } from "@/components/ai";
import { NotForRole, PageHead, StatGrid, Toolbar } from "@/components/page-head";
import { Button, Card, Select, Spinner, Stat } from "@/components/ui";
import { ai, controls, describeControlError } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const istHour = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric" });

/**
 * The AI card (login_code_advice): a higher ceiling on real growth, or a warning on an attack-like
 * pattern. Accept and Edit change the ceiling through the admin's own Settings path, then record
 * the decision (ai_decide) under the admin; Reject only records it.
 */
function Advice({ id, advice, onDone }: { id: string; advice: LoginCodeAdvice; onDone: () => void }) {
  const [edit, setEdit] = useState(String(advice.suggested ?? advice.current));
  const [editing, setEditing] = useState(false);
  const decide = useMutation({
    mutationFn: async (how: "accept" | "edit" | "reject") => {
      if (how === "reject") return ai.decide(id, "rejected");
      if (advice.kind === "warning") return ai.decide(id, "accepted", "Warning read; ceiling kept");
      const perHour = how === "edit" ? Number(edit) : Number(advice.suggested);
      if (!Number.isInteger(perHour) || perHour < 10 || perHour > 3000) throw new Error("Enter a ceiling from 10 to 3000 codes an hour");
      await controls.loginCodes.update({ per_hour: perHour });
      return ai.decide(id, how === "edit" && perHour !== advice.suggested ? "edited" : "accepted", undefined, { per_hour: perHour });
    },
    onSuccess: onDone,
  });
  return (
    <AiSuggestion
      title={advice.kind === "raise" ? `Raise the ceiling to ${advice.suggested} an hour` : "This looks like an attack, not growth"}
      actions={
        <>
          <Button size="sm" loading={decide.isPending && decide.variables === "accept"} onClick={() => decide.mutate("accept")}>{advice.kind === "raise" ? "Accept" : "Accept (keep the ceiling)"}</Button>
          {advice.kind === "raise" ? (editing ? (
            <span className="flex items-center gap-1"><input value={edit} onChange={(e) => setEdit(e.target.value.replace(/\D/g, ""))} className="h-8 w-20 rounded-lg border border-line bg-card px-2 text-sm text-ink outline-none focus:border-primary-ink" inputMode="numeric" aria-label="Ceiling to set" /><Button size="sm" variant="secondary" loading={decide.isPending && decide.variables === "edit"} onClick={() => decide.mutate("edit")}>Save</Button></span>
          ) : <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Edit</Button>) : null}
          <Button size="sm" variant="ghost" loading={decide.isPending && decide.variables === "reject"} onClick={() => decide.mutate("reject")}>Reject</Button>
        </>
      }
    >
      <p>{advice.reason}</p>
      {decide.error ? <p className="text-xs text-danger-ink">{describeControlError(decide.error)}</p> : null}
    </AiSuggestion>
  );
}

/**
 * Reports > Login codes (0087): codes sent per hour (India time) against the ceiling, how many were
 * refused, how many numbers asked and how many logins were verified. Admins are alerted on the
 * Dashboard at about half the ceiling or 3 times the usual rate (Settings > Login codes).
 */
export default function LoginCodesPage() {
  const qc = useQueryClient();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [days, setDays] = useState(2);
  const q = useQuery({ queryKey: ["login-codes", days], queryFn: () => controls.loginCodes.get(days), enabled: adminUser, refetchInterval: 60_000 });
  if (!adminUser) return <NotForRole crumbs={["Reports"]} title="Login codes" />;
  const d = q.data;
  const max = Math.max(1, d?.settings.per_hour ?? 1, ...(d?.hours ?? []).map((h) => h.codes + h.refused));
  const totals = (d?.hours ?? []).reduce((t, h) => ({ codes: t.codes + h.codes, refused: t.refused + h.refused, verified: t.verified + (h.verified ?? 0), fresh: t.fresh + (h.new_customers ?? 0) }), { codes: 0, refused: 0, verified: 0, fresh: 0 });
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title="Login codes" sub={<>
          <p>Every login code is a paid SMS. The ceiling is for all customers together in an hour; change it in <Link href="/settings#login-codes" className="font-bold text-primary-ink">Settings › Login codes</Link>. Verified logins are counted once an hour is over.</p>
      </>} />
      {/* console3 build (p30): the filter in its card, the AI card under it, then the numbers. */}
      <Toolbar card>
        <div className="w-40"><Select label="Show" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}><option value="1">Last day</option><option value="2">Last 2 days</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></Select></div>
      </Toolbar>
      {q.error ? <p className="text-sm text-danger-ink">{describeControlError(q.error)}</p> : null}
      {q.isLoading ? <Spinner /> : d ? (
        <>
          {d.suggestion ? <Advice id={d.suggestion.id} advice={d.suggestion.output} onDone={() => void qc.invalidateQueries({ queryKey: ["login-codes"] })} />
            : !d.advice_open ? <p className="text-xs text-muted">The AI card that suggests a higher ceiling or warns of an attack is off (<Link href="/ai" className="font-bold text-primary-ink">AI features</Link>: Login-code advice).</p> : null}
          <StatGrid cols={5}>
            {([
              ["Last hour", `${d.last_hour} of ${d.settings.per_hour}`],
              ["Usual for this hour", d.usual_now === null ? "not known yet" : String(d.usual_now)],
              ["Codes sent", String(totals.codes)],
              ["Refused (a limit)", String(totals.refused)],
              ["Logins verified", `${totals.verified} (${totals.fresh} new)`],
            ] as [string, string][]).map(([l, v]) => <Stat key={l} label={l} value={v} />)}
          </StatGrid>
          <Card title="Codes per hour">
            <div className="relative flex h-48 items-end gap-px" role="img" aria-label="Login codes per hour against the ceiling">
              <div className="absolute inset-x-0 border-t border-dashed border-danger" style={{ bottom: `${(d.settings.per_hour / max) * 100}%` }} title={`Ceiling ${d.settings.per_hour}`} />
              {d.hours.map((h) => (
                <div key={h.hour} className="flex flex-1 flex-col justify-end" title={`${istHour(h.hour)}: ${h.codes} sent to ${h.numbers} numbers, ${h.refused} refused, ${h.verified ?? "?"} verified (${h.new_customers ?? "?"} new)`}>
                  <div className="bg-danger" style={{ height: `${(h.refused / max) * 100}%` }} />
                  <div className="bg-primary" style={{ height: `${(h.codes / max) * 100}%` }} />
                </div>
              ))}
            </div>
            {/* console3 build (p30): the caption names the bars' real colour (they are the primary green). */}
            <p className="mt-1 text-xs text-muted">Green: codes sent; red: refused. Dashed line: the ceiling ({d.settings.per_hour}). {d.hours[0] ? istHour(d.hours[0].hour) : ""} to now, India time. Point at a bar for its numbers.</p>
          </Card>
        </>
      ) : null}
    </div>
  );
}
