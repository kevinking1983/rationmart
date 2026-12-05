"use client";

import { APPROVAL_KIND_LABEL, APPROVAL_RULE_LABEL, type Approval } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { PenaltyFacts } from "@/components/door";
import { DESTINATION_LABEL, requestSummary, textarea, useDeskRefs } from "@/components/support";
import { FilterNote } from "@/components/filter-note";
import { EmptyState, NotForRole, PageHead, Tabs } from "@/components/page-head";
import { Badge, Button, Card, Field, Spinner, fmtDate, rupees, toPaise } from "@/components/ui";
import { describeDeskError, desk, qk } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

type Row = Awaited<ReturnType<typeof desk.approvals>>[number];
type Refs = ReturnType<typeof useDeskRefs>;

/** desk.approvals lists oldest first, which suits the queue; decisions are wanted newest first. */
const recentDecisions = async (): Promise<Row[]> => {
  const { data, error } = await supabase.from("support_approvals").select("*, support_tickets(ticket_number, category)").in("status", ["approved", "rejected"]).order("decided_at", { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []) as unknown as Row[];
};

/** What approving does, per kind. */
const APPROVE_TEXT: Record<Approval["kind"], string> = {
  refund: "Approving pays the refund at once.",
  failed_delivery: "Approving cancels the order as a failed delivery, gives back money paid in advance (wallet at once, online through the refund queue) less any penalty, records the goods back in stock or lost, and puts what the refund does not cover on the customer's dues.",
  missing_items: "Approving refunds the items and puts them back in the stock register (missing from the order). The order is not changed.",
  stock_left: "Approving records the difference as stock lost or found, with the ticket number.",
};

/** A request from a ticket: what it asks for and who asked. */
function RequestFacts({ a, refs }: { a: Row; refs: Refs }) {
  const d = a.details;
  return (
    <div className="space-y-2 text-sm">
      <p>{requestSummary(a)}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 sm:grid-cols-[auto_1fr_auto_1fr]">
        {d.order_number ? <><dt className="text-muted">Order</dt><dd>{d.order_id ? <Link href={`/orders/${d.order_id}`} className="text-primary-ink">#{d.order_number}</Link> : `#${d.order_number}`}{d.order_total !== undefined ? ` · ${formatInr(d.order_total)}` : ""}</dd></> : null}
        {a.kind === "failed_delivery" ? <><dt className="text-muted">Paid in advance</dt><dd>{formatInr(d.prepaid ?? 0)}</dd></> : null}
        {a.kind === "missing_items" ? <><dt className="text-muted">Refund to</dt><dd>{DESTINATION_LABEL[a.destination ?? ""] ?? a.destination}{a.reference ? ` · ref ${a.reference}` : ""}</dd></> : null}
        <dt className="text-muted">Asked by</dt><dd>{refs.agentName(a.requested_by) ?? "An agent"} · {fmtDate(a.created_at)}</dd>
        {a.kind === "stock_left" && d.raised_by ? <><dt className="text-muted">Raised by</dt><dd>{refs.agentName(d.raised_by) ?? "Store staff"}</dd></> : null}
      </dl>
      {a.kind === "failed_delivery" ? <PenaltyFacts penalty={d.penalty} door={d.door} /> : null}
      {a.note ? <p className="rounded-btn bg-sunken p-2">“{a.note}”</p> : <p className="text-xs text-muted">No note from the agent.</p>}
    </div>
  );
}

/** What the agent saw when asking, and why approval is needed. */
function Facts({ a, refs }: { a: Row; refs: Refs }) {
  if (a.kind !== "refund") return <RequestFacts a={a} refs={refs} />;
  const f = a.facts;
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap gap-1">{a.rules.map((r) => <span key={r} className="rounded-full bg-danger-tint px-2 py-0.5 text-xs font-semibold text-danger-ink">{APPROVAL_RULE_LABEL[r] ?? r}</span>)}</div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 sm:grid-cols-[auto_1fr_auto_1fr]">
        <dt className="text-muted">Order total</dt><dd>{f.order_total === null ? "No order" : formatInr(f.order_total)}</dd>
        <dt className="text-muted">Claims in {f.window_days} days</dt><dd>{f.claims_in_window}</dd>
        <dt className="text-muted">Refund to</dt><dd>{DESTINATION_LABEL[a.destination ?? ""] ?? a.destination}{a.reference ? ` · ref ${a.reference}` : ""}</dd>
        <dt className="text-muted">Outside policy</dt><dd>{f.off_policy ? "Yes" : "No"}</dd>
        <dt className="text-muted">Items</dt><dd>{a.items.length ? `${a.items.reduce((n, i) => n + i.quantity, 0)} item(s)` : "None chosen"}</dd>
        <dt className="text-muted">Asked by</dt><dd>{refs.agentName(a.requested_by) ?? "An agent"} · {fmtDate(a.created_at)}</dd>
      </dl>
      {a.note ? <p className="rounded-btn bg-sunken p-2">“{a.note}”</p> : <p className="text-xs text-muted">No note from the agent.</p>}
    </div>
  );
}

function Header({ a }: { a: Row }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link href={`/support/${a.ticket_id}`} className="font-bold text-primary-ink">{a.support_tickets?.ticket_number ?? "Ticket"}</Link>
      <span className="font-semibold">{APPROVAL_KIND_LABEL[a.kind] ?? a.kind}</span>
      {a.kind === "refund" || a.kind === "missing_items" ? <span className="text-lg font-bold">{formatInr(a.amount)}</span> : null}
      {a.status !== "pending" ? <Badge value={a.status} label={a.status === "approved" ? "Approved" : "Rejected"} /> : null}
    </div>
  );
}

function PendingCard({ a, refs, me, onDone }: { a: Row; refs: Refs; me: string | null; onDone: (message: string) => void }) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The database refuses this too (SELF_APPROVAL); saying so up front saves a click.
  const own = a.requested_by === me;
  const money = a.kind === "refund" || a.kind === "missing_items";
  const fail = (e: unknown) => setError(describeDeskError(e));
  const approve = useMutation({
    mutationFn: () => {
      const paise = amount.trim() ? toPaise(amount) : undefined;
      if (paise !== undefined && !(paise > 0 && paise <= a.amount)) throw new Error(`Enter an amount above ₹0 and up to ₹${rupees(a.amount)}, or leave it empty to approve the full amount`);
      return desk.decide(a.id, true, paise, note.trim()).then(() => paise ?? a.amount);
    },
    onSuccess: (paid) => onDone(`${a.support_tickets?.ticket_number ?? "Ticket"}: ${APPROVAL_KIND_LABEL[a.kind].toLowerCase()} approved${money ? `, ${formatInr(paid)} paid` : ""}.`),
    onError: fail,
  });
  const reject = useMutation({
    mutationFn: () => {
      if (!note.trim()) throw new Error("Add a note saying why it is rejected");
      return desk.decide(a.id, false, undefined, note.trim());
    },
    onSuccess: () => onDone(`${a.support_tickets?.ticket_number ?? "Ticket"}: rejected.`),
    onError: fail,
  });
  const busy = approve.isPending || reject.isPending;
  return (
    <Card>
      <div className="space-y-3">
        <Header a={a} />
        <Facts a={a} refs={refs} />
        {own ? (
          <p className="rounded-btn bg-cream px-3 py-2 text-sm text-gold-ink">You asked for this, so another admin must decide it.</p>
        ) : (
          <div className={`grid gap-3 border-t border-line-soft pt-3 ${money ? "sm:grid-cols-[160px_1fr]" : ""}`}>
            {money ? <Field label="Approve a lower amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder={rupees(a.amount)} /> : null}
            <label className="block space-y-1 text-sm"><span className="font-medium">Note (required to reject)</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={textarea} /></label>
          </div>
        )}
        {!own ? <p className="text-xs text-muted">{APPROVE_TEXT[a.kind]} Check the ticket first.</p> : null}
        {error ? <p className="rounded-btn bg-danger-tint px-3 py-2 text-sm text-danger-ink">{error}</p> : null}
        <div className="flex gap-2">
          <Button disabled={own || busy} loading={approve.isPending} onClick={() => { setError(null); approve.mutate(); }}>Approve{amount.trim() ? ` ₹${rupees(toPaise(amount))}` : ""}</Button>
          <Button variant="danger" disabled={own || busy} loading={reject.isPending} onClick={() => { setError(null); reject.mutate(); }}>Reject</Button>
        </div>
      </div>
    </Card>
  );
}

function DecidedCard({ a, refs }: { a: Row; refs: Refs }) {
  return (
    <Card>
      <div className="space-y-3">
        <Header a={a} />
        <Facts a={a} refs={refs} />
        <p className="border-t border-line-soft pt-2 text-sm">
          {a.status === "approved" ? (a.kind === "refund" || a.kind === "missing_items" ? `Approved ${formatInr(a.decided_amount ?? a.amount)}` : "Approved and made") : "Rejected"} by {refs.agentName(a.decided_by) ?? "an admin"}
          {a.decided_note ? `: ${a.decided_note}` : ""}
        </p>
      </div>
    </Card>
  );
}

export default function ApprovalsPage() {
  const qc = useQueryClient();
  const profile = useAuth((s) => s.profile);
  const me = useAuth((s) => s.session?.user.id ?? null);
  const refs = useDeskRefs();
  const [tab, setTab] = useState<"pending" | "decided">("pending");
  const [done, setDone] = useState<string | null>(null);
  // needs build (0178): "Needs you today" opens this with only refund claims or only failed deliveries.
  const [only, setOnly] = useState<"refunds" | "failed_delivery" | null>(null);
  useUrlFilters({ view: (v) => { if (v === "refunds" || v === "failed_delivery") setOnly(v); } });
  const pending = useQuery({ queryKey: qk.supportApprovals("pending"), queryFn: () => desk.approvals("pending"), refetchInterval: 30_000, enabled: tab === "pending" });
  const decided = useQuery({ queryKey: qk.supportApprovals("decided"), queryFn: recentDecisions, enabled: tab === "decided" });
  const list = tab === "pending" ? pending : decided;
  const rows: Row[] = (list.data ?? []).filter((a) => tab !== "pending" || !only || (only === "refunds" ? a.kind === "refund" || a.kind === "missing_items" : a.kind === only));
  const waiting = pending.data?.length ?? 0;

  const decidedOne = (a: Pick<Approval, "ticket_id" | "details">, message: string) => {
    setDone(message);
    void qc.invalidateQueries({ queryKey: qk.supportApprovals() });
    void qc.invalidateQueries({ queryKey: qk.supportInbox() });
    void qc.invalidateQueries({ queryKey: qk.supportTicket(a.ticket_id) });
    if (a.details.order_id) void qc.invalidateQueries({ queryKey: qk.order(a.details.order_id) });
  };

  if (!isAdmin(profile)) return <NotForRole crumbs={["Support"]} title="Approvals" />;
  return (
    <div className="max-w-4xl space-y-4">
      <PageHead crumbs={["Support"]} title="Approvals" sub="Refunds that policy says need a second person, and what support asks for from tickets: failed deliveries, missing items and stock left. Approving makes it happen at once; whoever asked cannot approve it." />
      <Tabs label="Approvals" value={tab} onChange={(v) => { setTab(v); if (v === "decided") setDone(null); }} tabs={[{ value: "pending", label: "Pending", count: waiting || null }, { value: "decided", label: "Decided" }]} />
      {only && tab === "pending" ? <FilterNote onClear={() => setOnly(null)}>{only === "refunds" ? "refund and missing-item claims" : "failed deliveries"} waiting for approval.</FilterNote> : null}
      {done ? <p className="rounded-btn bg-mint px-3 py-2 text-sm text-mint-ink">{done}</p> : null}
      {list.isLoading ? <Spinner /> : list.error ? <p className="text-sm text-danger-ink">{describeDeskError(list.error)}</p> : !rows.length ? (
        <EmptyState title={tab === "pending" ? "Nothing waiting for approval" : "No decisions yet"} hint={tab === "pending" ? "Refunds and requests that need a second person show here." : undefined} />
      ) : (
        <div className="space-y-3">
          {rows.map((a) => (tab === "pending" ? <PendingCard key={a.id} a={a} refs={refs} me={me} onDone={(m) => decidedOne(a, m)} /> : <DecidedCard key={a.id} a={a} refs={refs} />))}
          {tab === "decided" ? <p className="text-xs text-muted">The 100 most recent decisions.</p> : null}
        </div>
      )}
    </div>
  );
}
