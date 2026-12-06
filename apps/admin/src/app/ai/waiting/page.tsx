"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { EmptyState, LinkButton, NotForRole, PageHead } from "@/components/page-head";
import { AiBadge, Card, Spinner, Table, fmtDate } from "@/components/ui";
import { describeError } from "@/lib/api";
import { AI_WAITING_KEY, aiWaiting } from "@/lib/ai-waiting";
import { aboutText, expiresText, pageText } from "@/lib/ai-waiting-words";
import { waitedText } from "@/lib/needs-words";
import { isAdmin, useAuth } from "@/stores/auth";

/**
 * Console > AI > Waiting for you (aiwait build, 0196; review point 149): every AI suggestion that waits for a staff
 * decision, by feature, the oldest first. Nothing is decided here: Open goes to the page where a person accepts,
 * edits or rejects it, as before. A suggestion nobody decides within the days in Settings is marked Expired.
 */
export default function AiWaitingPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: AI_WAITING_KEY, queryFn: aiWaiting, enabled: adminUser, refetchInterval: 60_000 });
  if (!adminUser) return <NotForRole crumbs={["Admin"]} title="Waiting for you" />;
  const v = q.data;
  return (
    <div className="max-w-5xl space-y-4">
      <PageHead crumbs={["Admin"]} title="Waiting for you" tags={<AiBadge note="it suggests; you decide" />} sub={<p>
        Every AI suggestion waiting for a person to decide, by feature, the oldest first. Nothing is decided on this list: Open goes to the page where
        you accept, edit or reject it, as always. Suggestions customers decide (shopping lists, AI search) are not here.
        {v ? <> A suggestion nobody decides within {v.expire_days} days is marked Expired (<Link href="/settings#ai-waiting" className="font-bold text-primary-ink hover:underline">Settings</Link>) and
          counted on the <Link href="/ai/scorecard" className="font-bold text-primary-ink hover:underline">AI scorecard</Link>.</> : null}
      </p>} />
      {q.error ? <p className="text-sm text-danger-ink">{describeError(q.error)}</p> : null}
      {q.isLoading ? <Spinner /> : !v ? null : !v.total ? (
        <EmptyState title="Nothing waiting for you." hint="AI suggestions that need a person's decision show here as they come in." />
      ) : (
        <>
          <p className="text-sm"><b>{v.total.toLocaleString("en-IN")}</b> waiting{v.oldest_at ? <>, the oldest for {waitedText(v.oldest_at)}</> : null}.</p>
          {v.groups.map((g) => (
            <Card key={g.feature} title={<span className="inline-flex flex-wrap items-center gap-2"><AiBadge />{g.name} ({g.count.toLocaleString("en-IN")})</span>}
              sub={`Oldest waiting ${waitedText(g.oldest_at) ?? ""}`}>
              <Table head={["Waiting since", "What", "Asked by", "Expires", ""]}>
                {g.items.map((i) => (
                  <tr key={i.id}>
                    <td className="whitespace-nowrap px-3 py-2">{fmtDate(i.created_at)}<span className="block text-xs text-muted">{waitedText(i.created_at)}</span></td>
                    <td className="px-3 py-2">{aboutText(i.about)}</td>
                    <td className="px-3 py-2 text-muted">{i.asked_by ?? "The AI's timed job"}{i.href.startsWith("/assistant") && i.asked_by ? <span className="block text-xs">on their Assistant page</span> : null}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-muted">{expiresText(i.expires_at)}</td>
                    <td className="px-3 py-2 text-right"><LinkButton size="sm" variant="secondary" href={i.href}>Open {pageText(i.href)}</LinkButton></td>
                  </tr>
                ))}
              </Table>
              {g.count > g.items.length ? <p className="mt-2 text-xs text-muted">The oldest {g.items.length} of {g.count.toLocaleString("en-IN")} are listed; the page has them all.</p> : null}
            </Card>
          ))}
        </>
      )}
    </div>
  );
}
