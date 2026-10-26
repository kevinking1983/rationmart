"use client";

import { TICKET_STATUS_LABEL, type TicketKind, type TicketStatus } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PRIORITY_LABEL, SOURCE_LABEL, age, useDeskRefs } from "@/components/support";
import { Badge, Button, Checkbox, Spinner, Table } from "@/components/ui";
import { admin, describeDeskError, desk, qk } from "@/lib/api";
import { countdown, useNow } from "@/lib/live";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

type Tab = "open" | "waiting_customer" | "waiting_approval" | "resolved";
type InboxRow = Awaited<ReturnType<typeof desk.inbox>>[number];

const TABS: { key: Tab; label: string; statuses: TicketStatus[] }[] = [
  { key: "open", label: "New and open", statuses: ["new", "open"] },
  { key: "waiting_customer", label: "Waiting for customer", statuses: ["waiting_customer"] },
  { key: "waiting_approval", label: "Waiting for approval", statuses: ["waiting_approval"] },
  { key: "resolved", label: "Resolved", statuses: ["resolved", "closed"] },
];

const INBOX_COLUMNS =
  "id, ticket_number, user_id, kind, store_id, order_id, category, status, priority, source, refund_preference, assignee_id, linked_ticket_id, first_response_due, first_response_at, resolved_at, rating, rating_note, created_at, updated_at, profiles!support_tickets_user_id_fkey(full_name, phone)";

/** desk.inbox lists by first-response deadline (oldest first); finished tickets are wanted newest first. */
const recentlyResolved = async (assignee: string | null, kind: TicketKind | null): Promise<InboxRow[]> => {
  let q = supabase.from("support_tickets").select(INBOX_COLUMNS).in("status", ["resolved", "closed"]);
  if (assignee) q = q.eq("assignee_id", assignee);
  if (kind) q = q.eq("kind", kind);
  const { data, error } = await q.order("updated_at", { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []) as unknown as InboxRow[];
};

/** Time left to the first reply; red once the deadline has passed without one. */
function FirstResponse({ t, now }: { t: InboxRow; now: number }) {
  if (t.first_response_at) return <span className="text-success">Answered</span>;
  if (t.status === "resolved" || t.status === "closed") return <span className="text-muted">—</span>;
  const overdue = new Date(t.first_response_due).getTime() <= now;
  return <span className={overdue ? "font-semibold text-danger" : "text-muted"}>{countdown(t.first_response_due, now)}</span>;
}

export default function SupportInboxPage() {
  const router = useRouter();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const [tab, setTab] = useState<Tab>("open");
  const [mine, setMine] = useState(false);
  const [kind, setKind] = useState<TicketKind | null>(null);
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, staleTime: 5 * 60_000 });
  const now = useNow();
  const { playbookTitle, agentName } = useDeskRefs();
  const statuses = TABS.find((t) => t.key === tab)!.statuses;
  const assignee = mine ? userId : null;
  const tickets = useQuery({
    queryKey: qk.supportInbox(statuses, assignee, kind),
    queryFn: () => (tab === "resolved" ? recentlyResolved(assignee, kind) : desk.inbox(statuses, { assignee, kind })),
    refetchInterval: 15_000,
  });
  const rows = tickets.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Support inbox</h1>
        <Link href="/support/new" className="inline-flex h-8 items-center rounded-lg border border-primary bg-surface px-3 text-xs font-semibold text-primary hover:bg-primary-tint">Log a call or message</Link>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="no-scrollbar flex gap-1 overflow-x-auto">
          {TABS.map((t) => <Button key={t.key} size="sm" variant={tab === t.key ? "primary" : "ghost"} className="shrink-0" onClick={() => setTab(t.key)}>{t.label}</Button>)}
        </div>
        <div className="ml-auto flex items-center gap-3">
          <select value={kind ?? ""} onChange={(e) => setKind((e.target.value || null) as TicketKind | null)} className="h-8 rounded-lg border border-border bg-surface px-2 text-sm" aria-label="Ticket kind">
            <option value="">Customer and store</option>
            <option value="customer">Customer tickets</option>
            <option value="store">Store tickets</option>
          </select>
          <Checkbox label="Mine only" checked={mine} onChange={(e) => setMine(e.target.checked)} />
        </div>
      </div>
      {tickets.isLoading ? <Spinner /> : tickets.error ? <p className="text-sm text-danger">{describeDeskError(tickets.error)}</p> : !rows.length ? (
        <p className="text-sm text-muted">{tab === "open" ? "No new or open tickets. New ones appear here automatically." : "No tickets here."}</p>
      ) : (
        <>
          <Table head={["Ticket", "From", "Category", "Source", "Priority", "Age", "First reply", "Assignee"]}>
            {rows.map((t) => (
              <tr key={t.id} onClick={() => router.push(`/support/${t.id}`)} className="cursor-pointer hover:bg-surface-muted/60">
                <td className="px-3 py-2">
                  <Link href={`/support/${t.id}`} onClick={(e) => e.stopPropagation()} className="font-semibold text-primary">{t.ticket_number}</Link>
                  <span className="mt-0.5 block"><Badge value={t.status} label={TICKET_STATUS_LABEL[t.status]} /></span>
                </td>
                <td className="px-3 py-2">
                  {t.kind === "store" ? <span className="mb-0.5 block text-xs font-semibold text-gold-text">Store · {stores.data?.find((st) => st.id === t.store_id)?.name ?? "location"}</span> : null}
                  <span className="font-medium">{t.profiles?.full_name ?? (t.kind === "store" ? "Store staff" : "Customer")}</span><span className="block text-xs text-muted">{t.profiles?.phone ?? ""}</span>
                </td>
                <td className="px-3 py-2">{playbookTitle(t.category)}</td>
                <td className="px-3 py-2">{SOURCE_LABEL[t.source]}</td>
                <td className="px-3 py-2">{t.priority === "normal" ? <span className="text-muted">Normal</span> : <Badge value={t.priority} label={PRIORITY_LABEL[t.priority]} />}</td>
                <td className="px-3 py-2 text-muted">{age(t.created_at, now)}</td>
                <td className="px-3 py-2"><FirstResponse t={t} now={now} /></td>
                <td className="px-3 py-2 text-muted">{t.assignee_id ? (t.assignee_id === userId ? "Me" : (agentName(t.assignee_id) ?? "Agent")) : "—"}</td>
              </tr>
            ))}
          </Table>
          <p className="text-xs text-muted">{rows.length} ticket{rows.length === 1 ? "" : "s"}{tab === "resolved" ? " · the 100 most recent" : ""} · refreshes every 15 seconds</p>
        </>
      )}
    </div>
  );
}
