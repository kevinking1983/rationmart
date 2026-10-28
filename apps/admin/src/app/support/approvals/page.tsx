"use client";

import { APPROVAL_RULE_LABEL, type Approval, type OrderEdit } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { DESTINATION_LABEL, textarea, useDeskRefs } from "@/components/support";
import { Badge, Button, Card, Field, Spinner, fmtDate, rupees, toPaise } from "@/components/ui";
import { describeDeskError, desk, qk } from "@/lib/api";
import { supabase } from "@/lib/supabase";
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

/** What the agent saw when asking, and why approval is needed. */
function Facts({ a, refs }: { a: Row; refs: Refs }) {
  const f = a.facts;
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap gap-1">{a.rules.map((r) => <span key={r} className="rounded-full bg-danger-tint px-2 py-0.5 text-xs font-semibold text-danger">{APPROVAL_RULE_LABEL[r] ?? r}</span>)}</div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 sm:grid-cols-[auto_1fr_auto_1fr]">
        <dt className="text-muted">Order total</dt><dd>{f.order_total === null ? "No order" : formatInr(f.order_total)}</dd>
        <dt className="text-muted">Claims in {f.window_days} days</dt><dd>{f.claims_in_window}</dd>
        <dt className="text-muted">Refund to</dt><dd>{DESTINATION_LABEL[a.destination] ?? a.destination}{a.reference ? ` · ref ${a.reference}` : ""}</dd>
        <dt className="text-muted">Outside policy</dt><dd>{f.off_policy ? "Yes" : "No"}</dd>
        <dt className="text-muted">Items</dt><dd>{a.items.length ? `${a.items.reduce((n, i) => n + i.quantity, 0)} item(s)` : "None chosen"}</dd>
        <dt className="text-muted">Asked by</dt><dd>{refs.agentName(a.requested_by) ?? "An agent"} · {fmtDate(a.created_at)}</dd>
      </dl>
      {a.note ? <p className="rounded bg-surface-muted p-2">“{a.note}”</p> : <p className="text-xs text-muted">No note from the agent.</p>}
    </div>
  );
}

function Header({ a }: { a: Row }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link href={`/support/${a.ticket_id}`} className="font-bold text-primary">{a.support_tickets?.ticket_number ?? "Ticket"}</Link>
      <span className="text-lg font-bold">{formatInr(a.amount)}</span>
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
  const fail = (e: unknown) => setError(describeDeskError(e));
  const approve = useMutation({
    mutationFn: () => {
      const paise = amount.trim() ? toPaise(amount) : undefined;
      if (paise !== undefined && !(paise > 0 && paise <= a.amount)) throw new Error(`Enter an amount above ₹0 and up to ₹${rupees(a.amount)}, or leave it empty to approve the full amount`);
      return desk.decide(a.id, true, paise, note.trim()).then(() => paise ?? a.amount);
    },
    onSuccess: (paid) => onDone(`${a.support_tickets?.ticket_number ?? "Ticket"}: approved and paid ${formatInr(paid)}.`),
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
          <p className="rounded-lg bg-accent-tint px-3 py-2 text-sm text-gold-text">You asked for this refund, so another admin must decide it.</p>
        ) : (
          <div className="grid gap-3 border-t border-divider pt-3 sm:grid-cols-[160px_1fr]">
            <Field label="Approve a lower amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder={rupees(a.amount)} />
            <label className="block space-y-1 text-sm"><span className="font-medium">Note (required to reject)</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={textarea} /></label>
          </div>
        )}
        {error ? <p className="rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger">{error}</p> : null}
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
        <p className="border-t border-divider pt-2 text-sm">
          {a.status === "approved" ? `Approved ${formatInr(a.decided_amount ?? a.amount)}` : "Rejected"} by {refs.agentName(a.decided_by) ?? "an admin"}
          {a.decided_note ? `: ${a.decided_note}` : ""}
        </p>
      </div>
    </Card>
  );
}

type EditRow = Awaited<ReturnType<typeof desk.orderEdits>>[number];

/** An order change support prepared from a ticket: approving makes it now (company side only, silently). */
function OrderEditCard({ e, refs, me, onDone }: { e: EditRow; refs: Refs; me: string | null; onDone: (message: string) => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const own = e.requested_by === me;
  const decide = useMutation({
    mutationFn: (approve: boolean) => {
      if (!approve && !note.trim()) throw new Error("Add a note saying why it is rejected");
      return desk.decideOrderEdit(e.id, approve, note.trim()).then(() => approve);
    },
    onSuccess: (approved) => onDone(`${e.support_tickets?.ticket_number ?? "Ticket"}: order change ${approved ? "approved and made" : "rejected"}.`),
    onError: (err) => setError(describeDeskError(err)),
  });
  const pending = e.status === "pending";
  return (
    <Card>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <Link href={`/support/${e.ticket_id}`} className="font-bold text-primary">{e.support_tickets?.ticket_number ?? "Ticket"}</Link>
          <span className="font-semibold">Order change</span>
          <Link href={`/orders/${e.order_id}`} className="text-primary">#{e.order_number}</Link>
          {!pending ? <Badge value={e.status === "approved" ? "resolved" : "rejected"} label={e.status === "approved" ? "Approved" : e.status === "rejected" ? "Rejected" : "Withdrawn"} /> : null}
        </div>
        <ul className="space-y-0.5">{e.lines.map((l) => <li key={l.item_id}>{l.name} <span className="text-muted">· {l.unit_label}</span>: {l.from} → <b>{l.to === 0 ? "removed" : l.to}</b></li>)}</ul>
        <p className="text-xs text-muted">Prepared by {refs.agentName(e.requested_by) ?? "an agent"} · {fmtDate(e.created_at)}. Check the ticket first. Approved, the order changes on the company side only (the customer keeps seeing the order as placed; the ticket shows them the change), the stock register follows for a delivered order, and nobody is alerted.</p>
        {e.note ? <p className="rounded bg-surface-muted p-2">“{e.note}”</p> : null}
        {pending ? (
          own ? <p className="rounded-lg bg-accent-tint px-3 py-2 text-gold-text">You prepared this change, so another admin must decide it.</p> : (
            <>
              <label className="block space-y-1"><span className="font-medium">Note (required to reject)</span><textarea value={note} onChange={(ev) => setNote(ev.target.value)} rows={2} className={textarea} /></label>
              {error ? <p className="rounded-lg bg-danger-tint px-3 py-2 text-danger">{error}</p> : null}
              <div className="flex gap-2">
                <Button loading={decide.isPending && decide.variables} disabled={decide.isPending} onClick={() => { setError(null); decide.mutate(true); }}>Approve and make the change</Button>
                <Button variant="danger" loading={decide.isPending && !decide.variables} disabled={decide.isPending} onClick={() => { setError(null); decide.mutate(false); }}>Reject</Button>
              </div>
            </>
          )
        ) : (
          <p className="border-t border-divider pt-2">{e.status === "withdrawn" ? "Withdrawn" : e.status === "approved" ? "Approved" : "Rejected"} by {refs.agentName(e.decided_by) ?? "an admin"}{e.decided_note ? `: ${e.decided_note}` : ""}</p>
        )}
      </div>
    </Card>
  );
}

const recentEditDecisions = async (): Promise<EditRow[]> => {
  const { data, error } = await supabase.from("support_order_edits").select("*, support_tickets(ticket_number, category)").in("status", ["approved", "rejected"]).order("decided_at", { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []) as unknown as EditRow[];
};

export default function ApprovalsPage() {
  const qc = useQueryClient();
  const profile = useAuth((s) => s.profile);
  const me = useAuth((s) => s.session?.user.id ?? null);
  const refs = useDeskRefs();
  const [tab, setTab] = useState<"pending" | "decided">("pending");
  const [done, setDone] = useState<string | null>(null);
  const pending = useQuery({ queryKey: qk.supportApprovals("pending"), queryFn: () => desk.approvals("pending"), refetchInterval: 30_000, enabled: tab === "pending" });
  const decided = useQuery({ queryKey: qk.supportApprovals("decided"), queryFn: recentDecisions, enabled: tab === "decided" });
  const pendingEdits = useQuery({ queryKey: [...qk.supportApprovals("pending"), "edits"], queryFn: () => desk.orderEdits("pending"), refetchInterval: 30_000, enabled: tab === "pending" });
  const decidedEdits = useQuery({ queryKey: [...qk.supportApprovals("decided"), "edits"], queryFn: recentEditDecisions, enabled: tab === "decided" });
  const list = tab === "pending" ? pending : decided;
  const rows: Row[] = list.data ?? [];
  const edits: EditRow[] = (tab === "pending" ? pendingEdits.data : decidedEdits.data) ?? [];
  const waiting = (pending.data?.length ?? 0) + (pendingEdits.data?.length ?? 0);

  const decidedOne = (a: Pick<Approval | OrderEdit, "ticket_id">, message: string) => {
    setDone(message);
    void qc.invalidateQueries({ queryKey: qk.supportApprovals() });
    void qc.invalidateQueries({ queryKey: qk.supportInbox() });
    void qc.invalidateQueries({ queryKey: qk.supportTicket(a.ticket_id) });
  };

  if (!isAdmin(profile)) return <p className="text-muted">Only admins decide refunds and order changes.</p>;
  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Approvals</h1>
        <p className="text-sm text-muted">Refunds that policy says need a second person, and order changes support prepared from tickets. Approving pays the refund, or makes the order change, at once; whoever asked cannot approve it.</p>
      </div>
      <div className="flex gap-1">
        <Button size="sm" variant={tab === "pending" ? "primary" : "ghost"} onClick={() => setTab("pending")}>Pending{waiting ? ` (${waiting})` : ""}</Button>
        <Button size="sm" variant={tab === "decided" ? "primary" : "ghost"} onClick={() => { setTab("decided"); setDone(null); }}>Decided</Button>
      </div>
      {done ? <p className="rounded-lg bg-success-tint px-3 py-2 text-sm text-success">{done}</p> : null}
      {edits.length ? (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">Order changes</h2>
          {edits.map((e) => <OrderEditCard key={e.id} e={e} refs={refs} me={me} onDone={(m) => { decidedOne(e, m); void qc.invalidateQueries({ queryKey: qk.order(e.order_id) }); }} />)}
          <h2 className="pt-2 text-lg font-semibold">Refunds</h2>
        </div>
      ) : null}
      {list.isLoading ? <Spinner /> : list.error ? <p className="text-sm text-danger">{describeDeskError(list.error)}</p> : !rows.length ? (
        <p className="text-sm text-muted">{tab === "pending" ? "Nothing waiting for approval." : "No decisions yet."}</p>
      ) : (
        <div className="space-y-3">
          {rows.map((a) => (tab === "pending" ? <PendingCard key={a.id} a={a} refs={refs} me={me} onDone={(m) => decidedOne(a, m)} /> : <DecidedCard key={a.id} a={a} refs={refs} />))}
          {tab === "decided" ? <p className="text-xs text-muted">The 100 most recent decisions.</p> : null}
        </div>
      )}
    </div>
  );
}
