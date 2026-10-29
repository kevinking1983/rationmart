"use client";

import {
  APPROVAL_RULE_LABEL,
  STATUS_LABEL,
  TICKET_STATUS_LABEL,
  suggestedRemedy,
  type Order,
  type Playbook,
  type RefundDestination,
  type StockChangeInput,
  type SupportSettings,
  type Ticket,
  type TicketAction,
  type TicketStatus,
  AI_PROVIDER_LABEL,
  describeAiError,
  type SupportReplyDraft,
} from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { AiSuggestion, useAiFeature } from "@/components/ai";
import { DESTINATION_LABEL, MAX_PHOTO_BYTES, PHOTO_TYPES, PRIORITY_LABEL, SOURCE_LABEL, TicketPhoto, textarea, useDeskRefs } from "@/components/support";
import { Badge, Button, Card, Checkbox, Field, Select, Spinner, fmtDate, rupees, toPaise } from "@/components/ui";
import { CHANNEL_LABEL, KIND_LABEL, PAYMENT_LABEL, admin as adminApi, ai, describeDeskError, desk, qk, supportApi } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr, type OrderStatus, type PaymentMethod } from "@ration/shared";

// desk.ticket's inferred type says `order: null` (its `as typeof order` cast sees the narrowed
// type), so the order's real shape is restated here.
type TicketOrder = Order & { order_events?: { status: string; note: string | null; created_at: string }[] };
type TicketData = Omit<NonNullable<Awaited<ReturnType<typeof desk.ticket>>>, "order"> & { order: TicketOrder | null };
type Refs = ReturnType<typeof useDeskRefs>;

const AGENT_STATUSES: TicketStatus[] = ["open", "waiting_customer", "resolved", "closed"];
const FINAL_ORDER: string[] = ["delivered", "cancelled", "refunded"];
const PAID_TO: Record<RefundDestination, string> = { wallet: "to the customer's RATION wallet", original: "to the original payment method", manual: "by manual transfer" };
const rulesText = (rules: string[] | undefined) => (rules ?? []).map((r) => APPROVAL_RULE_LABEL[r] ?? r).join(", ");

/** Invalidate everything a change on a ticket can move: the ticket, the inbox and the approvals. */
function useRefresh(id: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: qk.supportTicket(id) });
    void qc.invalidateQueries({ queryKey: qk.supportInbox() });
    void qc.invalidateQueries({ queryKey: qk.supportApprovals() });
  };
}

// ---------------------------------------------------------------------------
// Left: the conversation
// ---------------------------------------------------------------------------

function Conversation({ data, refs }: { data: TicketData; refs: Refs }) {
  const customer = data.ticket.profiles?.full_name ?? "Customer";
  return (
    <ol className="space-y-3">
      {data.messages.map((m) => {
        if (m.author_kind === "system") return <li key={m.id} className="text-center text-xs text-muted">{m.body} · {fmtDate(m.created_at)}</li>;
        const agent = m.author_kind === "agent";
        const tone = m.internal ? "border-accent bg-accent-tint" : agent ? "border-primary-tint bg-primary-tint" : "border-border bg-surface-muted";
        return (
          <li key={m.id} className={`max-w-[85%] rounded-xl border p-3 text-sm ${tone} ${agent ? "ml-auto" : ""}`}>
            <p className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted">
              {m.internal ? <span className="rounded bg-accent px-1.5 py-0.5 font-semibold text-ink">Internal note</span> : null}
              <span className="font-semibold text-ink">{agent ? (refs.agentName(m.author_id) ?? "Agent") : customer}</span>
              <span>{fmtDate(m.created_at)}</span>
            </p>
            <p className="whitespace-pre-wrap">{m.body}</p>
            {m.attachments.length ? <div className="mt-2 flex flex-wrap gap-2">{m.attachments.map((p) => <TicketPhoto key={p} path={p} />)}</div> : null}
          </li>
        );
      })}
    </ol>
  );
}

const REMEDY_LABEL: Record<SupportReplyDraft["suggested_remedy"], string> = {
  none: "No remedy",
  refund: "Refund",
  credit: "Wallet credit",
  replacement: "Replacement",
  redelivery: "Redelivery",
  escalate: "Escalate",
};

/** Reply to the customer (the first reply stops the response clock) or leave an internal note. */
function Composer({ ticketId, onSent }: { ticketId: string; onSent: () => void }) {
  const [internal, setInternal] = useState(false);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [inputKey, setInputKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // AI draft: shown as a suggestion; the agent uses, edits or rejects it, and sends it themselves.
  const aiOn = useAiFeature("support_reply_draft");
  const [draft, setDraft] = useState<{ id: string; output: SupportReplyDraft; provider: string } | null>(null);
  const [usedDraft, setUsedDraft] = useState<{ id: string; text: string } | null>(null);
  const askDraft = useMutation({
    mutationFn: () => ai.supportReplyDraft(ticketId),
    onSuccess: (r) => setDraft({ id: r.recommendation_id ?? "", output: r.output, provider: AI_PROVIDER_LABEL[r.provider] }),
    onError: (e) => setError(describeAiError(e)),
  });
  const rejectDraft = () => {
    if (draft?.id) void ai.decide(draft.id, "rejected").catch(() => {});
    setDraft(null);
  };
  const send = useMutation({
    mutationFn: () => {
      if (!body.trim()) throw new Error(internal ? "Write the note" : "Write the reply");
      if (files.length > 5) throw new Error("Attach up to 5 photos");
      for (const f of files) {
        if (!PHOTO_TYPES.includes(f.type)) throw new Error(`${f.name} is not a JPG, PNG or WebP image`);
        if (f.size > MAX_PHOTO_BYTES) throw new Error(`${f.name} is over 8 MB`);
      }
      return desk.reply(ticketId, body.trim(), internal, files.map((f) => ({ body: f, contentType: f.type })));
    },
    onSuccess: () => {
      // The agent sent it: record whether the AI draft went out as written or edited.
      if (usedDraft?.id && !internal) void ai.decide(usedDraft.id, body.trim() === usedDraft.text.trim() ? "accepted" : "edited").catch(() => {});
      setUsedDraft(null);
      setBody("");
      setFiles([]);
      setInputKey((k) => k + 1);
      onSent();
    },
    onError: (e) => setError(describeDeskError(e)),
  });
  return (
    <form className="space-y-2 border-t border-divider pt-4" onSubmit={(e) => { e.preventDefault(); setError(null); send.mutate(); }}>
      <div className="flex gap-1">
        <Button type="button" size="sm" variant={!internal ? "primary" : "ghost"} onClick={() => setInternal(false)}>Reply to customer</Button>
        <Button type="button" size="sm" variant={internal ? "accent" : "ghost"} onClick={() => setInternal(true)}>Internal note</Button>
        {aiOn && !internal ? (
          <Button type="button" size="sm" variant="ghost" className="ml-auto" loading={askDraft.isPending} onClick={() => { setError(null); askDraft.mutate(); }}>
            Draft a reply (AI)
          </Button>
        ) : null}
      </div>
      {draft ? (
        <AiSuggestion
          title={`AI draft reply · ${draft.provider}`}
          actions={
            <>
              <Button type="button" size="sm" onClick={() => { setBody(draft.output.reply); setUsedDraft({ id: draft.id, text: draft.output.reply }); setDraft(null); }}>
                Use this draft
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={rejectDraft}>Reject</Button>
            </>
          }
        >
          <p className="whitespace-pre-wrap rounded-lg bg-surface p-2">{draft.output.reply}</p>
          <p><span className="font-semibold">Suggested remedy:</span> {REMEDY_LABEL[draft.output.suggested_remedy]}{draft.output.remedy_reason ? ` — ${draft.output.remedy_reason}` : ""}</p>
          {draft.output.check_before_sending.length ? (
            <div>
              <p className="font-semibold">Check before sending</p>
              <ul className="list-disc pl-5">{draft.output.check_before_sending.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </div>
          ) : null}
          <p className="text-xs text-muted">A remedy is only a suggestion: offer it through the normal refund or credit steps on this ticket.</p>
        </AiSuggestion>
      ) : null}
      {usedDraft && !internal ? <p className="text-xs text-gold-text">Using the AI draft. Edit it as needed; it is sent only when you press Send reply.</p> : null}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={4000} className={`${textarea} ${internal ? "bg-accent-tint" : ""}`} placeholder={internal ? "Only agents and admins see internal notes" : "The customer sees this in the app and gets a notification"} />
      <div className="flex flex-wrap items-center gap-3">
        <input
          key={inputKey}
          type="file"
          multiple
          accept={PHOTO_TYPES.join(",")}
          onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
          className="min-w-0 flex-1 text-sm file:mr-3 file:rounded-lg file:border file:border-primary file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-primary"
          aria-label="Attach photos"
        />
        <Button type="submit" variant={internal ? "accent" : "primary"} loading={send.isPending}>{internal ? "Add note" : "Send reply"}</Button>
      </div>
      {!internal ? <p className="text-xs text-muted">Sending a reply moves a new or open ticket to Waiting for customer.</p> : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Right: the context
// ---------------------------------------------------------------------------

function CustomerCard({ data, settings }: { data: TicketData; settings: SupportSettings | undefined }) {
  const p = data.ticket.profiles;
  const s = data.customer;
  const repeat = !!s && !!settings && s.refunded_tickets_30d + 1 >= settings.repeat_claims;
  if (data.ticket.kind === "store") {
    return (
      <Card title="Raised by (store staff)">
        <p className="text-sm font-semibold">{p?.full_name ?? "Store staff"}</p>
        <p className="text-sm text-muted">{p?.phone}</p>
      </Card>
    );
  }
  return (
    <Card title="Customer">
      <p className="text-sm font-semibold">{p?.full_name ?? "Customer"}</p>
      <p className="text-sm text-muted">{p?.phone}</p>
      <p className="mt-2 text-sm">Wallet balance <b>{formatInr(p?.wallet_balance ?? 0)}</b></p>
      {s ? (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">Delivered orders</dt><dd>{s.orders}</dd>
          <dt className="text-muted">Tickets</dt><dd>{s.tickets}</dd>
          <dt className="text-muted">Refunded tickets, 30 days</dt><dd className={repeat ? "font-semibold text-danger" : ""}>{s.refunded_tickets_30d}</dd>
          <dt className="text-muted">Refunded in total</dt><dd>{formatInr(s.refunded_total)}</dd>
        </dl>
      ) : null}
      {repeat ? <p className="mt-2 rounded bg-danger-tint p-2 text-xs text-danger">Repeat claimant: another refund needs approval ({settings?.repeat_claims} claims in {settings?.repeat_claims_days} days).</p> : null}
    </Card>
  );
}

function OrderCard({ data }: { data: TicketData }) {
  const o = data.order;
  if (!o) return <Card title="Order"><p className="text-sm text-muted">This ticket is not about an order.</p></Card>;
  const affected = new Map(data.items.map((i) => [i.order_item_id, i.quantity]));
  const refunded = new Map<string, number>();
  for (const r of data.refunds) for (const i of r.items) refunded.set(i.order_item_id, (refunded.get(i.order_item_id) ?? 0) + i.quantity);
  const lateMin = o.promised_at && o.delivered_at ? Math.round((Date.parse(o.delivered_at) - Date.parse(o.promised_at)) / 60_000) : null;
  const events = [...(o.order_events ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return (
    <Card title="Order" actions={<Link href={`/orders/${o.id}`} className="text-sm font-semibold text-primary">Open order</Link>}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold">#{o.order_number}</span>
          <Badge value={o.status} label={STATUS_LABEL[o.status as OrderStatus]} />
          <span className="text-muted">{CHANNEL_LABEL[o.channel] ?? o.channel}</span>
        </div>
        <ul className="divide-y divide-divider rounded-lg border border-border">
          {o.order_items.map((i) => {
            const hit = affected.get(i.id);
            const back = refunded.get(i.id);
            return (
              <li key={i.id} className={`flex justify-between gap-3 px-3 py-2 ${hit ? "bg-accent-tint" : ""}`}>
                <span>
                  {i.name} <span className="text-muted">· {i.unit_label} × {i.quantity}</span>
                  {hit ? <span className="ml-2 text-xs font-semibold text-gold-text">customer reports {hit}</span> : null}
                  {back ? <span className="ml-2 text-xs font-semibold text-success">refunded {back}</span> : null}
                </span>
                <span>{formatInr(i.line_total)}</span>
              </li>
            );
          })}
          <li className="flex justify-between px-3 py-2 font-semibold"><span>Total</span><span>{formatInr(o.total)}</span></li>
        </ul>
        <div>
          <p><span className="text-muted">Payment</span> {PAYMENT_LABEL[o.payment_method as PaymentMethod] ?? o.payment_method}</p>
          {data.payments.length ? (
            <ul className="mt-1 space-y-0.5 text-xs">
              {data.payments.map((p) => (
                <li key={p.id} className="flex justify-between gap-2">
                  <span className="capitalize">{p.provider} · {p.method.replace("_", " ")}{p.collected_via ? ` · collected by ${p.collected_via}` : ""}</span>
                  <span>{formatInr(p.amount)} <span className="text-muted">{p.status.replace("_", " ")}</span></span>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-muted">No payment records.</p>}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <dt className="text-muted">Placed</dt><dd>{fmtDate(o.created_at)}</dd>
          {o.slot_start ? <><dt className="text-muted">Slot</dt><dd>{fmtDate(o.slot_start)}{o.slot_end ? ` to ${fmtDate(o.slot_end)}` : ""}</dd></> : null}
          {o.promised_at ? <><dt className="text-muted">Promised</dt><dd>{fmtDate(o.promised_at)}</dd></> : null}
          <dt className="text-muted">Delivered</dt>
          <dd>{o.delivered_at ? fmtDate(o.delivered_at) : "Not delivered"}{lateMin !== null && lateMin > 0 ? <span className="ml-2 font-semibold text-danger">{lateMin} min late</span> : null}</dd>
          {o.cancelled_at ? <><dt className="text-muted">Cancelled</dt><dd>{fmtDate(o.cancelled_at)}{o.cancel_reason ? ` · ${o.cancel_reason}` : ""}</dd></> : null}
        </dl>
        {events.length ? (
          <ol className="space-y-0.5 border-t border-divider pt-2 text-xs">
            {events.map((e, n) => <li key={n} className="flex gap-2"><span className="w-28 shrink-0 text-muted">{fmtDate(e.created_at)}</span><span><b>{STATUS_LABEL[e.status as OrderStatus] ?? e.status}</b>{e.note ? ` · ${e.note}` : ""}</span></li>)}
          </ol>
        ) : null}
      </div>
    </Card>
  );
}

const remedyText = (r: Playbook["remedy"]) => {
  if (r.kind === "refund") return `Refund ${r.percent ?? 100}% of the affected items' price.`;
  if (r.kind === "credit") {
    const tiers = (r.tiers ?? []).map((t) => `${t.from}+ min late ${formatInr(t.amount)}`).join(", ");
    return `Late-delivery wallet credit: ${tiers}${r.two_day_missed_slot ? `; 2-day slot missed ${formatInr(r.two_day_missed_slot)}` : ""}.`;
  }
  return "No automatic remedy.";
};

function PlaybookCard({ playbook, suggested }: { playbook: Playbook | undefined; suggested: number }) {
  if (!playbook) return null;
  return (
    <Card title={`Playbook · ${playbook.title}`}>
      <div className="space-y-2 text-sm">
        <pre className="whitespace-pre-wrap font-sans">{playbook.steps}</pre>
        <p className="text-xs text-muted">{remedyText(playbook.remedy)}{playbook.photo_required ? " A photo is required." : ""}</p>
        <p className="rounded bg-primary-tint p-2">Suggested remedy: <b>{suggested > 0 ? formatInr(suggested) : "none"}</b></p>
      </div>
    </Card>
  );
}

/** The approval rules this refund would meet, as the database applies them (admins are paid at once). */
const predictedRules = (amount: number, offPolicy: boolean, data: TicketData, s: SupportSettings | undefined) => {
  if (!s || amount <= 0) return [];
  const rules: string[] = [];
  if (amount > s.approval_above) rules.push("above_amount");
  if (s.approve_full_order && data.order && amount >= data.order.total) rules.push("full_order");
  if (data.customer && data.customer.refunded_tickets_30d + 1 >= s.repeat_claims) rules.push("repeat_claimant");
  if (offPolicy) rules.push("off_policy");
  return rules;
};

function RefundForm({ data, suggested, settings, admin, onDone }: { data: TicketData; suggested: number; settings: SupportSettings | undefined; admin: boolean; onDone: () => void }) {
  const o = data.order;
  const lines = o?.order_items ?? [];
  // 'original' needs an online (Razorpay) payment that can still be refunded.
  const canOriginal = data.payments.some((p) => p.provider === "razorpay" && (p.status === "captured" || p.status === "partially_refunded"));
  const [amount, setAmount] = useState(suggested > 0 ? rupees(suggested) : "");
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((i) => [i.id, String(data.items.find((t) => t.order_item_id === i.id)?.quantity ?? 0)])));
  const [destination, setDestination] = useState<RefundDestination>(data.ticket.refund_preference === "original" && canOriginal ? "original" : "wallet");
  const [reference, setReference] = useState("");
  const [offPolicy, setOffPolicy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const itemsValue = lines.reduce((sum, i) => sum + i.unit_price * (Number(qty[i.id]) || 0), 0);
  const rules = admin ? [] : predictedRules(toPaise(amount), offPolicy, data, settings);
  const pending = data.approvals.some((a) => a.status === "pending");

  const pay = useMutation({
    mutationFn: () => {
      const paise = toPaise(amount);
      if (!(paise > 0)) throw new Error("Enter the refund amount in rupees");
      if (o && paise > o.total) throw new Error(`The order total is ${formatInr(o.total)}: a refund cannot be more`);
      const items = [];
      for (const i of lines) {
        const v = qty[i.id] ?? "0";
        const n = Number(v || 0);
        if (!Number.isInteger(n) || n < 0 || n > i.quantity) throw new Error(`Enter 0 to ${i.quantity} for ${i.name}`);
        if (n > 0) items.push({ order_item_id: i.id, quantity: n });
      }
      if (destination === "original" && !canOriginal) throw new Error("This order was not paid online. Refund to the wallet, or by manual transfer with a reference.");
      if (destination === "manual" && !reference.trim()) throw new Error("Enter the bank or UPI transfer reference");
      if (offPolicy && !note.trim()) throw new Error("Explain in the note why this is outside policy");
      return desk.refund(data.ticket.id, { amount: paise, destination, items, offPolicy, note: note.trim(), reference: reference.trim() });
    },
    onSuccess: (r) => {
      setResult(r.status === "paid" ? `Paid ${formatInr(toPaise(amount))} ${PAID_TO[destination]}.` : `Sent for approval: ${rulesText(r.rules)}.`);
      setNote("");
      setOffPolicy(false);
      onDone();
    },
    onError: (e) => setError(describeDeskError(e)),
  });

  return (
    <Card title="Refund">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setError(null); setResult(null); pay.mutate(); }}>
        {pending ? <p className="rounded bg-accent-tint p-2 text-xs text-gold-text">A refund on this ticket is waiting for approval.</p> : null}
        {lines.length ? (
          <div className="space-y-1 text-sm">
            <p className="font-medium">Items refunded</p>
            <ul className="divide-y divide-divider rounded-lg border border-border">
              {lines.map((i) => (
                <li key={i.id} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate">{i.name} <span className="text-muted">· ₹{rupees(i.unit_price)} × {i.quantity}</span></span>
                  <input value={qty[i.id] ?? "0"} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value.replace(/\D/g, "") })} className="h-8 w-14 rounded border border-border px-2 text-sm" inputMode="numeric" aria-label={`Quantity of ${i.name} to refund`} />
                </li>
              ))}
            </ul>
            {itemsValue > 0 ? (
              <p className="text-xs text-muted">Items chosen: ₹{rupees(itemsValue)} <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setAmount(rupees(itemsValue))}>Use this amount</button></p>
            ) : null}
          </div>
        ) : null}
        <Field label="Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" />
        <Select label="Refund to" value={destination} onChange={(e) => setDestination(e.target.value as RefundDestination)}>
          <option value="wallet">RATION wallet (instant)</option>
          <option value="original" disabled={!canOriginal}>Original payment method{canOriginal ? "" : " (not paid online)"}</option>
          <option value="manual">Manual transfer (bank/UPI)</option>
        </Select>
        {destination === "manual" ? <Field label="Transfer reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Bank or UPI transaction reference" /> : null}
        {destination === "original" && settings ? <p className="text-xs text-muted">Settles in {settings.refund_settlement_text}.</p> : null}
        <Checkbox label="Outside policy" checked={offPolicy} onChange={(e) => setOffPolicy(e.target.checked)} />
        <label className="block space-y-1 text-sm"><span className="font-medium">Note{offPolicy ? "" : " (optional)"}</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={textarea} placeholder="Why this amount; the approver reads it" /></label>
        <p className="text-xs text-muted">{admin ? "You are an admin: the refund is paid at once." : rules.length ? `Needs approval: ${rulesText(rules)}.` : "Within policy: paid at once."}</p>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        {result ? <p className="rounded-lg bg-success-tint px-3 py-2 text-sm text-success">{result}</p> : null}
        <Button type="submit" loading={pay.isPending}>{!admin && rules.length ? "Ask for approval" : "Pay refund"}</Button>
      </form>
    </Card>
  );
}

function RefundsCard({ data, refs, admin }: { data: TicketData; refs: Refs; admin: boolean }) {
  if (!data.refunds.length && !data.approvals.length) return null;
  return (
    <Card title="Refunds and approvals" actions={admin && data.approvals.some((a) => a.status === "pending") ? <Link href="/support/approvals" className="text-sm font-semibold text-primary">Decide</Link> : null}>
      <div className="space-y-3 text-sm">
        {data.refunds.length ? (
          <ul className="space-y-1">
            {data.refunds.map((r) => (
              <li key={r.id} className="flex justify-between gap-2">
                <span>
                  <Badge value="resolved" label="Paid" /> {DESTINATION_LABEL[r.destination]}
                  <span className="block text-xs text-muted">{fmtDate(r.created_at)}{r.items.length ? ` · ${r.items.reduce((n, i) => n + i.quantity, 0)} item(s)` : ""}{r.reference ? ` · ref ${r.reference}` : ""}{r.approved_by ? ` · approved by ${refs.agentName(r.approved_by) ?? "an admin"}` : ""}</span>
                </span>
                <span className="font-semibold">{formatInr(r.amount)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {data.approvals.length ? (
          <ul className="space-y-2 border-t border-divider pt-2">
            {data.approvals.map((a) => (
              <li key={a.id}>
                <p className="flex justify-between gap-2"><span><Badge value={a.status} label={a.status === "pending" ? "Waiting for approval" : a.status === "approved" ? "Approved" : "Rejected"} /> {DESTINATION_LABEL[a.destination]}</span><span className="font-semibold">{formatInr(a.amount)}</span></p>
                <p className="text-xs text-muted">{rulesText(a.rules)} · asked by {refs.agentName(a.requested_by) ?? "an agent"} · {fmtDate(a.created_at)}</p>
                {a.note ? <p className="text-xs">“{a.note}”</p> : null}
                {a.status !== "pending" ? <p className="text-xs">{a.status === "approved" ? `Approved ${formatInr(a.decided_amount ?? a.amount)}` : "Rejected"} by {refs.agentName(a.decided_by) ?? "an admin"}{a.decided_note ? `: ${a.decided_note}` : ""}</p> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Card>
  );
}

/** Close this ticket as a duplicate of another, found by its ticket number. */
function LinkDuplicate({ ticket, onDone }: { ticket: Ticket; onDone: () => void }) {
  const [number, setNumber] = useState("");
  const [error, setError] = useState<string | null>(null);
  const linked = useQuery({
    queryKey: qk.supportTicketNumber(ticket.linked_ticket_id),
    queryFn: async () => {
      const { data, error: e } = await supabase.from("support_tickets").select("id, ticket_number").eq("id", ticket.linked_ticket_id!).maybeSingle();
      if (e) throw e;
      return data;
    },
    enabled: !!ticket.linked_ticket_id,
  });
  const lookup = useMutation({
    mutationFn: async () => {
      const n = number.trim().toUpperCase();
      if (!n) throw new Error("Enter the other ticket's number");
      const { data, error: e } = await supabase.from("support_tickets").select("id, ticket_number, status, category, created_at").eq("ticket_number", n).maybeSingle();
      if (e) throw e;
      if (!data) throw new Error(`No ticket ${n}`);
      if (data.id === ticket.id) throw new Error("That is this ticket");
      return data as { id: string; ticket_number: string; status: TicketStatus; category: string; created_at: string };
    },
    onError: (e) => setError(describeDeskError(e)),
  });
  const link = useMutation({ mutationFn: (originalId: string) => desk.linkDuplicate(ticket.id, originalId), onSuccess: onDone, onError: (e) => setError(describeDeskError(e)) });

  if (ticket.linked_ticket_id) {
    return <p className="text-sm">Duplicate of {linked.data ? <Link href={`/support/${linked.data.id}`} className="font-semibold text-primary">{linked.data.ticket_number}</Link> : "another ticket"}.</p>;
  }
  const found = lookup.data;
  return (
    <div className="space-y-2">
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); setError(null); lookup.mutate(); }}>
        <div className="flex-1"><Field label="Duplicate of ticket" value={number} onChange={(e) => { setNumber(e.target.value); lookup.reset(); }} placeholder="e.g. RTT26-0000123" /></div>
        <Button type="submit" variant="secondary" loading={lookup.isPending}>Look up</Button>
      </form>
      {found ? (
        <div className="rounded-lg border border-border p-2 text-sm">
          <p><Link href={`/support/${found.id}`} className="font-semibold text-primary">{found.ticket_number}</Link> · {TICKET_STATUS_LABEL[found.status]} · {fmtDate(found.created_at)}</p>
          <Button size="sm" className="mt-2" loading={link.isPending} onClick={() => confirm(`Close ${ticket.ticket_number} as a duplicate of ${found.ticket_number}?`) && link.mutate(found.id)}>Close as duplicate</Button>
        </div>
      ) : null}
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </div>
  );
}

function CancelOrder({ data, onDone }: { data: TicketData; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const cancel = useMutation({
    mutationFn: () => {
      if (!reason.trim()) throw new Error("Enter the reason for cancelling");
      return desk.cancelOrder(data.ticket.id, reason.trim());
    },
    onSuccess: () => { setReason(""); onDone(); },
    onError: (e) => setError(describeDeskError(e)),
  });
  const o = data.order;
  if (!o || FINAL_ORDER.includes(o.status)) return null;
  return (
    <form className="space-y-2 border-t border-divider pt-3" onSubmit={(e) => { e.preventDefault(); setError(null); if (confirm(`Cancel order #${o.order_number}? This cannot be undone.`)) cancel.mutate(); }}>
      <Field label="Cancel the order" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason, e.g. Customer asked to cancel" />
      <Button type="submit" size="sm" variant="danger" loading={cancel.isPending}>Cancel order #{o.order_number}</Button>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </form>
  );
}

const EDIT_STATUS: Record<string, string> = { pending: "Waiting for an admin", approved: "Approved and made", rejected: "Rejected", withdrawn: "Withdrawn" };
const EDIT_TONE: Record<string, string> = { pending: "pending", approved: "resolved", rejected: "rejected", withdrawn: "closed" };

/**
 * Support prepares a change to the ticket's order (fewer units, 0 removes a line). It waits for an
 * admin in Approvals; only then does the order change, on the company side only: the customer keeps
 * seeing the order as placed, and this ticket shows them what changed.
 */
function OrderChangeCard({ data, refs, me, admin, onDone }: { data: TicketData; refs: Refs; me: string | null; admin: boolean; onDone: () => void }) {
  const o = data.order;
  const [qty, setQty] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const pending = data.orderEdits.find((e) => e.status === "pending");
  const closed = ["resolved", "closed"].includes(data.ticket.status);
  const lines = (o?.order_items ?? []).filter((i) => i.quantity > 0);
  const changes = lines.filter((i) => qty[i.id] !== undefined && qty[i.id] !== "" && Number(qty[i.id]) !== i.quantity).map((i) => ({ item_id: i.id, quantity: Number(qty[i.id]) }));
  const propose = useMutation({
    mutationFn: () => {
      if (!changes.length) throw new Error("Change at least one quantity");
      if (changes.some((c) => !Number.isInteger(c.quantity) || c.quantity < 0)) throw new Error("Quantities are whole numbers, 0 or more");
      return desk.proposeOrderEdit(data.ticket.id, changes, note.trim());
    },
    onSuccess: () => { setQty({}); setNote(""); setError(null); onDone(); },
    onError: (e) => setError(describeDeskError(e)),
  });
  const withdraw = useMutation({ mutationFn: desk.withdrawOrderEdit, onSuccess: onDone, onError: (e) => setError(describeDeskError(e)) });
  if (!o) return null;
  return (
    <Card title="Order change" actions={admin && pending ? <Link href="/support/approvals" className="text-sm font-semibold text-primary">Decide</Link> : null}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">Prepare what the ticket needs (e.g. a missing item: one fewer). An admin checks the ticket and approves it; only then does the order change. The customer keeps seeing the order as they placed it, and this ticket shows them what changed.</p>
        {data.orderEdits.length ? (
          <ul className="space-y-2">
            {data.orderEdits.map((e) => (
              <li key={e.id} className="rounded-lg border border-border p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge value={EDIT_TONE[e.status]} label={EDIT_STATUS[e.status]} />
                  <span className="text-xs text-muted">by {refs.agentName(e.requested_by) ?? "an agent"} · {fmtDate(e.created_at)}</span>
                  {e.status === "pending" && (e.requested_by === me || admin) ? (
                    <Button size="sm" variant="ghost" className="ml-auto" loading={withdraw.isPending} onClick={() => withdraw.mutate(e.id)}>Withdraw</Button>
                  ) : null}
                </div>
                <ul className="mt-1 text-xs">{e.lines.map((l) => <li key={l.item_id}>{l.name} <span className="text-muted">· {l.unit_label}</span>: {l.from} → {l.to === 0 ? "removed" : l.to}</li>)}</ul>
                {e.note ? <p className="mt-1 text-xs">Note: {e.note}</p> : null}
                {e.decided_note ? <p className="mt-1 text-xs text-muted">Admin: {e.decided_note}</p> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {!pending && !closed && lines.length ? (
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); setError(null); propose.mutate(); }}>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr><th className="py-1">Item</th><th>Now</th><th>Should be</th></tr></thead>
              <tbody className="divide-y divide-divider">
                {lines.map((i) => (
                  <tr key={i.id}>
                    <td className="py-1.5">{i.name} <span className="text-muted">· {i.unit_label}</span></td>
                    <td>{i.quantity}</td>
                    <td><input type="number" min={0} max={i.quantity - 1} placeholder={String(i.quantity)} value={qty[i.id] ?? ""} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} className="h-8 w-16 rounded border border-border px-2" aria-label={`New quantity of ${i.name}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Field label="Note for the admin" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Photo shows one packet missing" />
            <Button type="submit" size="sm" loading={propose.isPending} disabled={!changes.length}>Send for approval</Button>
          </form>
        ) : null}
        {error ? <p className="text-xs text-danger">{error}</p> : null}
      </div>
    </Card>
  );
}

function ControlsCard({ data, refs, me, onDone }: { data: TicketData; refs: Refs; me: string | null; onDone: () => void }) {
  const t = data.ticket;
  const [error, setError] = useState<string | null>(null);
  const update = useMutation({
    mutationFn: (patch: Parameters<typeof desk.update>[1]) => desk.update(t.id, patch),
    onSuccess: () => { setError(null); onDone(); },
    onError: (e) => setError(describeDeskError(e)),
  });
  return (
    <Card title="Ticket">
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Select label="Status" value={t.status} disabled={update.isPending} onChange={(e) => update.mutate({ status: e.target.value as TicketStatus })}>
            {!AGENT_STATUSES.includes(t.status) ? <option value={t.status} disabled>{TICKET_STATUS_LABEL[t.status]}</option> : null}
            {AGENT_STATUSES.map((s) => <option key={s} value={s}>{TICKET_STATUS_LABEL[s]}</option>)}
          </Select>
          <Select label="Priority" value={t.priority} disabled={update.isPending} onChange={(e) => update.mutate({ priority: e.target.value as Ticket["priority"] })}>
            {(Object.keys(PRIORITY_LABEL) as Ticket["priority"][]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </Select>
        </div>
        <Select label="Category" value={t.category} disabled={update.isPending} onChange={(e) => update.mutate({ category: e.target.value })}>
          {(refs.playbooks.data ?? []).filter((p) => p.kind === t.kind).map((p) => <option key={p.category} value={p.category}>{p.title}</option>)}
        </Select>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Select label="Assigned to" value={t.assignee_id ?? ""} disabled={update.isPending} onChange={(e) => update.mutate(e.target.value ? { assignee: e.target.value } : { unassign: true })}>
              <option value="">Unassigned</option>
              {(refs.agents.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.full_name ?? a.phone}{a.id === me ? " (me)" : ""}</option>)}
            </Select>
          </div>
          {me && t.assignee_id !== me ? <Button variant="secondary" disabled={update.isPending} onClick={() => update.mutate({ assignee: me })}>Assign to me</Button> : null}
        </div>
        {error ? <p className="text-xs text-danger">{error}</p> : null}
        <div className="border-t border-divider pt-3"><LinkDuplicate ticket={t} onDone={onDone} /></div>
        <CancelOrder data={data} onDone={onDone} />
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Stock at the ticket's location (RATION dark stores and godowns): the assigned agent or an admin
// ---------------------------------------------------------------------------

const STOCK_KINDS: { kind: StockChangeInput["kind"]; label: string; hint: string }[] = [
  { kind: "intake", label: "Goods received", hint: "Adds to stock" },
  { kind: "return", label: "Returned to stock", hint: "Adds to stock" },
  { kind: "damage", label: "Damaged or expired", hint: "Takes off stock" },
  { kind: "outtake", label: "Sent out (to supplier)", hint: "Takes off stock" },
  { kind: "count", label: "Physical count", hint: "Sets stock to the counted quantity" },
  { kind: "transfer", label: "Move to another location", hint: "Takes off here, adds there" },
];

type Product = { id: string; name: string; unit_label: string };

function StockCard({ data, me, isAdminUser, onDone }: { data: TicketData; me: string | null; isAdminUser: boolean; onDone: () => void }) {
  const t = data.ticket;
  const qc = useQueryClient();
  const stores = useQuery({ queryKey: qk.stores, queryFn: adminApi.stores.list, staleTime: 5 * 60_000 });
  const location = stores.data?.find((s) => s.id === t.store_id);
  const [search, setSearch] = useState("");
  const [product, setProduct] = useState<Product | null>(null);
  const [f, setF] = useState({ kind: "intake" as StockChangeInput["kind"], quantity: "", note: "", reference: "", cost: "", to: "" });
  const [holding, setHolding] = useState<Awaited<ReturnType<typeof desk.ordersHoldingStock>> | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const matches = useQuery({
    queryKey: ["stock-product-search", search.trim().toLowerCase()],
    queryFn: async () => {
      const { data: rows, error: e } = await supabase.from("products").select("id, name, unit_label").ilike("name", `%${search.trim()}%`).order("name").limit(15);
      if (e) throw e;
      return (rows ?? []) as Product[];
    },
    enabled: search.trim().length >= 2 && !product,
  });
  const stock = useQuery({
    queryKey: qk.stockAt(t.store_id ?? "", product?.id ?? ""),
    queryFn: async () => {
      const { data: row, error: e } = await supabase.from("inventory").select("quantity, reserved").eq("store_id", t.store_id!).eq("product_id", product!.id).maybeSingle();
      if (e) throw e;
      return row ?? { quantity: 0, reserved: 0 };
    },
    enabled: !!product && !!t.store_id,
  });
  const change = useMutation({
    mutationFn: (force: boolean) => {
      const quantity = Number(f.quantity);
      if (!product) throw new Error("Choose the product");
      if (!Number.isInteger(quantity) || quantity < 0 || (f.kind !== "count" && quantity === 0)) throw new Error("Enter a whole number quantity");
      if (!f.note.trim() && !isAdminUser) throw new Error("Write what happened (it is kept in the stock history)");
      if (f.kind === "transfer" && !f.to) throw new Error("Choose where the stock goes");
      return desk.stockChange(t.id, {
        product_id: product.id,
        kind: f.kind,
        quantity,
        note: f.note.trim(),
        reference: f.reference.trim() || undefined,
        unit_cost: f.kind === "intake" && f.cost ? toPaise(f.cost) : null,
        to_store: f.kind === "transfer" ? f.to : null,
        force,
      });
    },
    onSuccess: (after) => {
      setError(null);
      setHolding(null);
      // Admins are not asked first; tell them when open orders now hold more than is left.
      const held = stock.data?.reserved ?? 0;
      setDone(`Done: ${product?.name} is now ${after} in stock.${f.kind !== "transfer" && after < held ? ` Open orders hold ${held}, so some of them cannot be filled: tell the store which ones.` : ""}`);
      setF({ ...f, quantity: "", note: "", reference: "", cost: "" });
      void qc.invalidateQueries({ queryKey: ["stock-at"] });
      onDone();
    },
    onError: async (e) => {
      setDone(null);
      const message = describeDeskError(e);
      if (product && t.store_id && /^STOCK_BELOW_RESERVED/.test(e instanceof Error ? e.message : String((e as { message?: string }).message ?? ""))) {
        setHolding(await desk.ordersHoldingStock(t.store_id, product.id).catch(() => []));
      }
      setError(message);
    },
  });

  if (!location || location.kind === "retailer") return null;
  const closed = t.status === "resolved" || t.status === "closed";
  const canChange = (isAdminUser || t.assignee_id === me) && !closed;
  const targets = (stores.data ?? []).filter((s) => s.kind !== "retailer" && s.id !== location.id);
  return (
    <Card title={`Stock · ${location.name}`}>
      {!canChange ? (
        <p className="text-sm text-muted">{closed ? "Reopen the ticket to change stock." : "Only the agent this ticket is assigned to (or an admin) can change stock from it."}</p>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); change.mutate(false); }}>
          {product ? (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-muted px-3 py-2 text-sm">
              <span><b>{product.name}</b> · {product.unit_label}{stock.data ? <span className="text-muted"> · {stock.data.quantity} in stock, {stock.data.reserved} held by open orders</span> : null}</span>
              <button type="button" className="text-xs font-semibold text-primary" onClick={() => { setProduct(null); setHolding(null); }}>Change</button>
            </div>
          ) : (
            <div className="relative">
              <Field label="Product" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search the catalogue by name" />
              {matches.data?.length ? (
                <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-surface shadow-lg">
                  {matches.data.map((p) => (
                    <li key={p.id}><button type="button" onClick={() => { setProduct(p); setSearch(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-primary-tint">{p.name} <span className="text-muted">· {p.unit_label}</span></button></li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Select label="What happened" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as StockChangeInput["kind"] })}>
              {STOCK_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
            </Select>
            <Field label={f.kind === "count" ? "Counted quantity" : "Quantity"} value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value.replace(/\D/g, "") })} inputMode="numeric" />
          </div>
          <p className="text-xs text-muted">{STOCK_KINDS.find((k) => k.kind === f.kind)?.hint}</p>
          {f.kind === "transfer" ? (
            <Select label="To" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })}>
              <option value="">Choose the location…</option>
              {targets.map((s) => <option key={s.id} value={s.id}>{s.name} ({KIND_LABEL[s.kind]})</option>)}
            </Select>
          ) : null}
          {f.kind === "intake" ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Supplier bill no." value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
              <Field label="Unit cost (₹, optional)" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} inputMode="decimal" />
            </div>
          ) : (
            <Field label="Reference (optional)" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
          )}
          <Field label={isAdminUser ? "What happened (optional)" : "What happened"} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Delivery from Sri Traders, checked against the bill" />
          <Button type="submit" loading={change.isPending && !holding}>Record</Button>
          {holding ? (
            <div className="rounded-lg border border-danger p-3 text-sm">
              <p className="font-semibold">These open orders hold this product:</p>
              <ul className="my-2 list-disc pl-5">
                {holding.map((o) => <li key={o.order_id}><Link href={`/orders/${o.order_id}`} className="text-primary">{o.order_number}</Link> · {o.quantity} · {STATUS_LABEL[o.status as OrderStatus] ?? o.status}</li>)}
              </ul>
              <p className="text-xs text-muted">If you go ahead, some of them cannot be filled: tell the store which ones.</p>
              <Button type="button" variant="danger" size="sm" className="mt-2" loading={change.isPending} onClick={() => change.mutate(true)}>Change anyway</Button>
            </div>
          ) : null}
          {done ? <p className="text-sm text-success">{done}</p> : null}
          {error && !holding ? <p className="text-sm text-danger">{error}</p> : null}
        </form>
      )}
    </Card>
  );
}

const ACTION_LABEL: Record<string, string> = {
  opened: "Opened",
  assigned: "Assigned",
  requeued: "Back in the queue",
  stock_change: "Stock changed",
  updated: "Updated",
  linked_duplicate: "Closed as a duplicate",
  refunded: "Refund paid",
  approval_requested: "Refund sent for approval",
  approval_decided: "Approval decided",
  cancelled_order: "Order cancelled",
  order_edit_requested: "Order change prepared",
  order_edit_withdrawn: "Order change withdrawn",
  order_edit_decided: "Order change decided",
};

/** One line per action, in words, from the action's details. */
function actionDetails(a: TicketAction, refs: Refs): string {
  const d = a.details as Record<string, unknown>;
  const money = (v: unknown) => formatInr(Number(v ?? 0));
  switch (a.kind) {
    case "opened":
      return [SOURCE_LABEL[d.source as Ticket["source"]] ?? d.source, d.category ? refs.playbookTitle(String(d.category)) : null].filter(Boolean).join(" · ");
    case "updated":
      return [
        d.status ? `status ${TICKET_STATUS_LABEL[d.status as TicketStatus] ?? d.status}` : null,
        d.category ? `category ${refs.playbookTitle(String(d.category))}` : null,
        d.priority ? `priority ${PRIORITY_LABEL[d.priority as Ticket["priority"]] ?? d.priority}` : null,
        d.assignee ? `assigned to ${refs.agentName(String(d.assignee)) ?? "an agent"}` : null,
        d.unassigned ? "unassigned" : null,
      ].filter(Boolean).join(", ");
    case "refunded":
      return `${money(d.amount)} to ${DESTINATION_LABEL[String(d.destination)] ?? d.destination}${d.approved_by ? `, approved by ${refs.agentName(String(d.approved_by)) ?? "an admin"}` : ""}`;
    case "approval_requested":
      return `${money(d.amount)} to ${DESTINATION_LABEL[String(d.destination)] ?? d.destination} · ${rulesText(d.rules as string[] | undefined)}`;
    case "approval_decided":
      return `${d.approved ? `Approved ${money(d.amount)}` : "Rejected"}${d.note ? ` · ${d.note}` : ""}`;
    case "cancelled_order":
      return typeof d.status === "string" ? `order now ${STATUS_LABEL[d.status as OrderStatus] ?? d.status}` : "";
    case "assigned":
      return `to ${refs.agentName(String(d.assignee)) ?? "an agent"}${d.auto ? " (automatically)" : ""}`;
    case "requeued":
      return "the agent was away";
    case "stock_change":
      return d.order_number
        ? `order #${String(d.order_number)}: ${(d.lines as { kind: string; quantity: number }[] | undefined)?.map((l) => `${l.kind} ${Math.abs(l.quantity)}`).join(", ") ?? ""}`
        : `${String(d.kind).replace("_", " ")} ${d.quantity} × ${d.product}, stock now ${d.stock_after}${d.forced ? " (below open orders, confirmed)" : ""}`;
    case "order_edit_requested":
      return ((d.lines as { name: string; from: number; to: number }[] | undefined) ?? []).map((l) => `${l.name} ${l.from} → ${l.to}`).join(", ");
    case "order_edit_decided":
      return `${d.approved ? "Approved and made" : "Rejected"}${d.note ? ` · ${d.note}` : ""}`;
    default:
      return Object.keys(d).length ? JSON.stringify(d) : "";
  }
}

function AuditTrail({ data, refs }: { data: TicketData; refs: Refs }) {
  const actor = (id: string | null) => (!id ? "System" : id === data.ticket.user_id ? (data.ticket.profiles?.full_name ?? "Customer") : (refs.agentName(id) ?? "Staff"));
  return (
    <Card title="Audit trail">
      {data.actions.length ? (
        <ol className="space-y-1.5 text-xs">
          {data.actions.map((a) => {
            const details = actionDetails(a, refs);
            return (
              <li key={a.id} className="flex gap-2">
                <span className="w-24 shrink-0 text-muted">{fmtDate(a.created_at)}</span>
                <span><b>{ACTION_LABEL[a.kind] ?? a.kind}</b>{details ? ` · ${details}` : ""} <span className="text-muted">by {actor(a.actor_id)}</span></span>
              </li>
            );
          })}
        </ol>
      ) : <p className="text-sm text-muted">Nothing recorded yet.</p>}
    </Card>
  );
}

export default function SupportTicketPage() {
  const { id } = useParams<{ id: string }>();
  const me = useAuth((s) => s.session?.user.id ?? null);
  const admin = isAdmin(useAuth((s) => s.profile));
  const refs = useDeskRefs();
  const refresh = useRefresh(id);
  const ticket = useQuery({ queryKey: qk.supportTicket(id), queryFn: () => desk.ticket(id), refetchInterval: 15_000 });
  const settings = useQuery({ queryKey: qk.supportSettings, queryFn: supportApi.settings, staleTime: 10 * 60_000 });

  if (ticket.isLoading || refs.playbooks.isLoading) return <Spinner />;
  if (ticket.error) return <p className="text-sm text-danger">{describeDeskError(ticket.error)}</p>;
  const data = ticket.data as TicketData | null | undefined;
  if (!data) return <p className="text-muted">Ticket not found. <Link href="/support" className="font-semibold text-primary">Back to the inbox</Link></p>;
  const t = data.ticket;
  const playbook = refs.playbooks.data?.find((p) => p.category === t.category);
  const suggested = suggestedRemedy(playbook, data.order, data.items);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/support" className="text-sm text-primary">← Inbox</Link>
        <h1 className="text-2xl font-bold">{t.ticket_number}</h1>
        <Badge value={t.status} label={TICKET_STATUS_LABEL[t.status]} />
        {t.priority !== "normal" ? <Badge value={t.priority} label={PRIORITY_LABEL[t.priority]} /> : null}
        <span className="text-sm text-muted">{refs.playbookTitle(t.category)} · {SOURCE_LABEL[t.source]} · {fmtDate(t.created_at)}</span>
        {t.rating ? <span className="text-sm">Rated {t.rating}/5{t.rating_note ? `: “${t.rating_note}”` : ""}</span> : null}
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_440px]">
        <Card title="Conversation">
          <div className="space-y-4">
            <Conversation data={data} refs={refs} />
            <Composer ticketId={t.id} onSent={refresh} />
          </div>
        </Card>
        <div className="space-y-4">
          <CustomerCard data={data} settings={settings.data} />
          {t.kind === "customer" ? <OrderCard data={data} /> : null}
          <PlaybookCard playbook={playbook} suggested={suggested} />
          <StockCard data={data} me={me} isAdminUser={admin} onDone={refresh} />
          {t.kind === "customer" ? (
            <>
              <RefundForm key={`${t.id}:${t.category}`} data={data} suggested={suggested} settings={settings.data} admin={admin} onDone={refresh} />
              <RefundsCard data={data} refs={refs} admin={admin} />
              <OrderChangeCard data={data} refs={refs} me={me} admin={admin} onDone={refresh} />
            </>
          ) : null}
          <ControlsCard data={data} refs={refs} me={me} onDone={refresh} />
          <AuditTrail data={data} refs={refs} />
        </div>
      </div>
    </div>
  );
}
