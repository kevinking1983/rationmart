"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, NotForRole, PageHead, Toolbar } from "@/components/page-head";
import { Card, Select, Spinner, Table } from "@/components/ui";
import { aiScorecard, scorecardText as t } from "@/lib/ai-scorecard";
import { describeError } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const PERIODS = [7, 30, 90];

/** How well each AI assistant serves the people who use it (admin_ai_scorecard; the same numbers as the PC's workshop report). */
export default function AiScorecardPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [days, setDays] = useState(30);
  const card = useQuery({ queryKey: ["ai-scorecard", days], queryFn: () => aiScorecard(days), enabled: adminUser });
  if (!adminUser) return <NotForRole crumbs={["Admin"]} title="AI scorecard" />;
  const rows = card.data;
  const total = rows?.reduce((n, r) => n + r.suggestions, 0) ?? 0;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Admin"]} title="AI scorecard" sub={<>
          <p>
            How each AI assistant serves the people who use it: how many suggestions it made, how many people decided, how many they used as they were,
            and how long the AI and the person took. The AI only suggests; these numbers show how useful its suggestions are. Settings for each one are
            on <Link href="/ai" className="font-bold text-primary-ink hover:underline">AI features</Link>.
          </p>
      </>} />
      {/* console3 build (p30): the period in its card, the table in a card. */}
      <Toolbar card>
        <div className="w-40">
          <Select label="Period" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
            {PERIODS.map((d) => <option key={d} value={d}>Last {d} days</option>)}
          </Select>
        </div>
      </Toolbar>
      {card.error ? <p className="text-sm text-danger-ink">{describeError(card.error)}</p> : null}
      {card.isLoading ? <Spinner /> : !rows?.length ? (
        <EmptyState title={`No AI suggestions in the last ${days} days.`} hint="Assistants start counting once they are on (AI features)." />
      ) : (
        <>
          <Card><Table head={["Assistant", "Tasks", "Done", "Decided", "Accepted", "Accepted as is", "AI time", "Person's time", "Rejected with a note /100", "Expired"]}>
            {rows.map((r) => (
              <tr key={r.feature}>
                <td className="px-3 py-2 font-bold">{r.name}<span className="block text-xs text-muted">{r.feature}</span></td>
                <td className="px-3 py-2">{r.suggestions.toLocaleString("en-IN")}</td>
                <td className="px-3 py-2">{t.pct(r.task_completion)}</td>
                <td className="px-3 py-2">{t.pct(r.decided)}</td>
                <td className="px-3 py-2">{t.pct(r.acceptance)}</td>
                <td className="px-3 py-2">{t.pct(r.accepted_unchanged)}</td>
                <td className="px-3 py-2">{t.seconds(r.ai_ms_median)}</td>
                <td className="px-3 py-2">{t.minutes(r.decide_min_median)}</td>
                <td className={`px-3 py-2 ${r.complaints_per_100 >= 5 ? "font-semibold text-danger-ink" : ""}`}>{r.complaints_per_100.toFixed(1)}</td>
                <td className="px-3 py-2">{t.pct(r.expired)}</td>
              </tr>
            ))}
          </Table></Card>
          <p className="text-xs text-muted">{total.toLocaleString("en-IN")} suggestions in the last {days} days.</p>
        </>
      )}
      <Card title="What the numbers mean">
        <ul className="space-y-1 text-sm">
          <li><b>Tasks</b>: suggestions the assistant made in the period.</li>
          <li><b>Done</b>: the share it answered (did not fail): it did its part.</li>
          <li><b>Decided</b>: the share a person accepted, edited or rejected.</li>
          <li><b>Accepted</b>: of those decided, the share accepted or edited (the person used it).</li>
          <li><b>Accepted as is</b>: of those decided, the share accepted exactly as suggested.</li>
          <li><b>AI time</b>: how long the AI took to answer (the middle value).</li>
          <li><b>Person&apos;s time</b>: from the suggestion to the person&apos;s decision (the middle value).</li>
          <li><b>Expired</b>: the share nobody decided within the days in Settings; the nightly job marked them Expired (<Link href="/ai/waiting" className="font-bold text-primary-ink hover:underline">Waiting for you</Link> lists those still open).</li>
          <li><b>Rejected with a note /100</b>: rejections where the person wrote what was wrong, per 100 suggestions. A high number is worth reading in Recent suggestions on AI features.</li>
        </ul>
        <p className="mt-2 text-xs text-muted">The same definitions as the AI workshop&apos;s nightly report on the server PC (ai/service/scorecard.py).</p>
      </Card>
    </div>
  );
}
