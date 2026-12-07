"use client";

import {
  APPROVAL_KIND_LABEL,
  LANGUAGE_CHOICE_SHOWN,
  APPROVAL_RULE_LABEL,
  FAILED_GOODS_LABEL,
  FAILED_REASON_LABEL,
  STATUS_LABEL,
  STOCK_KIND_LABEL,
  type Approval,
  type FailedGoods,
  type FailedReason,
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
  SITUATIONS,
  type SituationKey,
  situationTemplate,
  defaultRefundDestination,
  describeTwoDayRulesError, // twoday build (0194)
} from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { AiSuggestion, useAiFeature } from "@/components/ai";
import { useDialog } from "@/components/dialog";
import { MessageTranslation, ReplyTranslation, ThreadSummary, TriageCard } from "@/components/support-ai";
import { DESTINATION_LABEL, MAX_PHOTO_BYTES, PHOTO_TYPES, PRIORITY_LABEL, SOURCE_LABEL, TicketPhoto, requestSummary, textarea, useDeskRefs } from "@/components/support";
import { PageHead } from "@/components/page-head";
import { AiBadge, Badge, Button, Card, Checkbox, Field, Select, Spinner, fmtDate, rupees, toPaise } from "@/components/ui";
import { useWalletOn } from "@/components/wallet-switch";
import { CHANNEL_LABEL, KIND_LABEL, PAYMENT_LABEL, admin as adminApi, ai, describeDeskError, desk, qk, supportApi } from "@/lib/api";
import { COLD_LABEL, productsCold } from "@/lib/store-ops";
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
const PAID_TO: Record<RefundDestination, string> = { wallet: "to the customer's RATION wallet", original: "to the original payment method", manual: "by manual transfer", coupon: "as a coupon (the customer gets its code in the messages)" };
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
        const tone = m.internal ? "border-gold bg-cream" : agent ? "border-mint bg-mint" : "border-line bg-sunken";
        return (
          <li key={m.id} className={`max-w-[85%] rounded-card border p-3 text-sm ${tone} ${agent ? "ml-auto" : ""}`}>
            <p className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted">
              {m.internal ? <span className="rounded-tag bg-gold px-1.5 py-0.5 font-semibold text-ink">Internal note</span> : null}
              <span className="font-semibold text-ink">{agent ? (refs.agentName(m.author_id) ?? "Agent") : customer}</span>
              <span>{fmtDate(m.created_at)}</span>
            </p>
            <p className="whitespace-pre-wrap">{m.body}</p>
            {m.attachments.length ? <div className="mt-2 flex flex-wrap gap-2">{m.attachments.map((p) => <TicketPhoto key={p} path={p} />)}</div> : null}
            {!agent && !m.internal ? <MessageTranslation messageId={m.id} /> : null}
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
function Composer({ ticketId, onSent, orderNumber = null, customerText = "" }: { ticketId: string; onSent: () => void; orderNumber?: string | null; customerText?: string }) {
  const [internal, setInternal] = useState(false);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [inputKey, setInputKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // AI draft: shown as a suggestion; the agent uses, edits or rejects it, and sends it themselves.
  const aiOn = useAiFeature("support_reply_draft");
  const [draft, setDraft] = useState<{ id: string; output: SupportReplyDraft; provider: string } | null>(null);
  const [usedDraft, setUsedDraft] = useState<{ id: string; text: string } | null>(null);
  // The reply translated into the customer's language (AI), put in the box by the agent.
  const [usedTranslation, setUsedTranslation] = useState<{ id: string | null; text: string } | null>(null);
  // Suggested replies by situation: an AI draft when reply drafts are on, else RATION's fixed template.
  const [templateLang, setTemplateLang] = useState<"en" | "hi" | "te">("en");
  const [templateNote, setTemplateNote] = useState<string | null>(null);
  const askDraft = useMutation({
    mutationFn: () => ai.supportReplyDraft(ticketId),
    onSuccess: (r) => setDraft({ id: r.recommendation_id ?? "", output: r.output, provider: AI_PROVIDER_LABEL[r.provider] }),
    onError: (e) => setError(describeAiError(e)),
  });
  const applyTemplate = (key: SituationKey, why: string) => {
    setBody(situationTemplate(key, templateLang, orderNumber));
    setUsedDraft(null);
    setTemplateNote(why);
  };
  const askSituation = useMutation({
    mutationFn: (key: SituationKey) => ai.supportSituationReply(ticketId, key),
    onSuccess: (r) => setDraft({ id: r.recommendation_id ?? "", output: r.output, provider: `${AI_PROVIDER_LABEL[r.provider]} · ${SITUATIONS.find((x) => x.key === r.output.situation)?.title ?? ""}` }),
    // No AI answered: the fixed template, so the agent is never stuck.
    onError: (e, key) => applyTemplate(key, `${describeAiError(e)} RATION's fixed template is in the box instead (no AI).`),
  });
  const pickSituation = (key: SituationKey) => {
    setError(null);
    setTemplateNote(null);
    if (aiOn) askSituation.mutate(key);
    else applyTemplate(key, "RATION's fixed template for this situation (no AI). Edit it before sending.");
  };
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
      // The agent sent it: record whether the AI draft went out as written or edited (with what was sent).
      const same = (t: string) => body.trim() === t.trim();
      if (usedDraft?.id && !internal) void ai.decideFinal(usedDraft.id, same(usedDraft.text) ? "accepted" : "edited", same(usedDraft.text) ? null : { reply: body.trim() }).catch(() => {});
      if (usedTranslation?.id && !internal) void ai.decideFinal(usedTranslation.id, same(usedTranslation.text) ? "accepted" : "edited", same(usedTranslation.text) ? null : { translation: body.trim() }).catch(() => {});
      setUsedDraft(null);
      setUsedTranslation(null);
      setTemplateNote(null);
      setBody("");
      setFiles([]);
      setInputKey((k) => k + 1);
      onSent();
    },
    onError: (e) => setError(describeDeskError(e)),
  });
  return (
    <form className="space-y-2 border-t border-line-soft pt-4" onSubmit={(e) => { e.preventDefault(); setError(null); send.mutate(); }}>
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
          <p className="whitespace-pre-wrap rounded-btn bg-card p-2">{draft.output.reply}</p>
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
      {usedDraft && !internal ? <p className="flex flex-wrap items-center gap-1.5 text-xs text-gold-ink"><AiBadge /> Using the AI draft. Edit it as needed; it is sent only when you press Send reply.</p> : null}
      {!internal ? (
        <div className="flex flex-wrap items-end gap-2">
          <Select label="Reply for a situation" value="" disabled={askSituation.isPending} onChange={(e) => e.target.value && pickSituation(e.target.value as SituationKey)} className="w-56">
            <option value="">{askSituation.isPending ? "Drafting…" : aiOn ? "Choose (AI draft)…" : "Choose (template)…"}</option>
            {SITUATIONS.map((x) => <option key={x.key} value={x.key}>{x.title}</option>)}
          </Select>
          {/* Templates in English only until the language upgrade (LANGUAGE_CHOICE_SHOWN, decided 25 Nov 2026). */}
          {LANGUAGE_CHOICE_SHOWN ? (
            <Select label="Template language" value={templateLang} onChange={(e) => setTemplateLang(e.target.value as "en" | "hi" | "te")} className="w-36">
              <option value="en">English</option>
              <option value="hi">Hindi (Latin)</option>
              <option value="te">Telugu (Latin)</option>
            </Select>
          ) : null}
        </div>
      ) : null}
      {templateNote && !internal ? <p className="text-xs text-muted">{templateNote}</p> : null}
      {!internal ? <ReplyTranslation ticketId={ticketId} body={body} customerText={customerText} onUse={(r) => { setBody(r.text); setUsedTranslation(r); }} /> : null}
      {usedTranslation && !internal ? <p className="flex flex-wrap items-center gap-1.5 text-xs text-gold-ink"><AiBadge /> Using the AI translation. Check it against your English; it is sent only when you press Send reply.</p> : null}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={4000} className={`${textarea} ${internal ? "bg-cream" : ""}`} placeholder={internal ? "Only agents and admins see internal notes" : "The customer sees this in the app and gets a notification"} />
      <div className="flex flex-wrap items-center gap-3">
        <input
          key={inputKey}
          type="file"
          multiple
          accept={PHOTO_TYPES.join(",")}
          onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
          className="min-w-0 flex-1 text-sm file:mr-3 file:rounded-lg file:border file:border-primary-ink file:bg-card file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-primary-ink"
          aria-label="Attach photos"
        />
        <Button type="submit" variant={internal ? "accent" : "primary"} loading={send.isPending}>{internal ? "Add note" : "Send reply"}</Button>
      </div>
      {!internal ? <p className="text-xs text-muted">Sending a reply moves a new or open ticket to Waiting for customer.</p> : null}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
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
          <dt className="text-muted">Refunded tickets, 30 days</dt><dd className={repeat ? "font-semibold text-danger-ink" : ""}>{s.refunded_tickets_30d}</dd>
          <dt className="text-muted">Refunded in total</dt><dd>{formatInr(s.refunded_total)}</dd>
        </dl>
      ) : null}
      {repeat ? <p className="mt-2 rounded-btn bg-danger-tint p-2 text-xs text-danger-ink">Repeat claimant: another refund needs approval ({settings?.repeat_claims} claims in {settings?.repeat_claims_days} days).</p> : null}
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
    <Card title="Order" actions={<Link href={`/orders/${o.id}`} className="text-sm font-semibold text-primary-ink">Open order</Link>}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold">#{o.order_number}</span>
          <Badge value={o.status} label={STATUS_LABEL[o.status as OrderStatus]} />
          <span className="text-muted">{CHANNEL_LABEL[o.channel] ?? o.channel}</span>
        </div>
        <ul className="divide-y divide-line-soft rounded-lg border border-line">
          {o.order_items.map((i) => {
            const hit = affected.get(i.id);
            const back = refunded.get(i.id);
            return (
              <li key={i.id} className={`flex justify-between gap-3 px-3 py-2 ${hit ? "bg-cream" : ""}`}>
                <span>
                  {i.name} <span className="text-muted">· {i.unit_label} × {i.quantity}</span>
                  {hit ? <span className="ml-2 text-xs font-semibold text-gold-ink">customer reports {hit}</span> : null}
                  {back ? <span className="ml-2 text-xs font-semibold text-mint-ink">refunded {back}</span> : null}
                </span>
                <span>{formatInr(i.line_total)}</span>
              </li>
            );
          })}
          <li className="flex justify-between px-3 py-2 font-semibold"><span>Total</span><span>{formatInr(o.total)}</span></li>
        </ul>
        <div>
          <p><span className="text-muted">Payment</span> {o.wallet_paid && o.payment_method !== "ration_wallet" ? `${PAYMENT_LABEL.ration_wallet} ${formatInr(o.wallet_paid)} + ` : ""}{PAYMENT_LABEL[o.payment_method as PaymentMethod] ?? o.payment_method}</p>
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
          <dd>{o.delivered_at ? fmtDate(o.delivered_at) : "Not delivered"}{lateMin !== null && lateMin > 0 ? <span className="ml-2 font-semibold text-danger-ink">{lateMin} min late</span> : null}</dd>
          {o.cancelled_at ? <><dt className="text-muted">Cancelled</dt><dd>{fmtDate(o.cancelled_at)}{o.cancel_reason ? ` · ${o.cancel_reason}` : ""}</dd></> : null}
        </dl>
        {events.length ? (
          <ol className="space-y-0.5 border-t border-line-soft pt-2 text-xs">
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
    return `Late-delivery credit (to the wallet, or a coupon while the wallet is Off): ${tiers}${r.two_day_missed_slot ? `; 2-day slot missed ${formatInr(r.two_day_missed_slot)}` : ""}.`;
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
        <p className="rounded-btn bg-mint p-2">Suggested remedy: <b>{suggested > 0 ? formatInr(suggested) : "none"}</b></p>
      </div>
    </Card>
  );
}

/** The approval rules this refund would meet, as the database applies them (admins are paid at once). */
// Refunds on one ticket count together against approval_above; goodwill (no items named) against
// goodwill_limit (the database counts every ticket on the order; this sees this ticket's).
const predictedRules = (amount: number, offPolicy: boolean, data: TicketData, s: SupportSettings | undefined, goodwill = false) => {
  if (!s || amount <= 0) return [];
  const rules: string[] = [];
  const waiting = data.approvals.filter((a) => a.status === "pending" && (a.kind === "refund" || a.kind === "missing_items"));
  const soFar = data.refunds.reduce((n, r) => n + r.amount, 0) + waiting.reduce((n, a) => n + a.amount, 0);
  if (soFar + amount > s.approval_above) rules.push("above_amount");
  const goodwillSoFar = data.refunds.filter((r) => !r.items.length).reduce((n, r) => n + r.amount, 0);
  if (goodwill && goodwillSoFar + amount > (s.goodwill_limit ?? 5000)) rules.push("goodwill_limit");
  if (s.approve_full_order && data.order && amount >= data.order.total) rules.push("full_order");
  if (data.customer && data.customer.refunded_tickets_30d + 1 >= s.repeat_claims) rules.push("repeat_claimant");
  if (offPolicy) rules.push("off_policy");
  return rules;
};

function RefundForm({ data, suggested, settings, admin, onDone }: { data: TicketData; suggested: number; settings: SupportSettings | undefined; admin: boolean; onDone: () => void }) {
  const o = data.order;
  const lines = o?.order_items ?? [];
  // 'original' needs an online (Cashfree or Razorpay) payment that can still be refunded.
  const canOriginal = data.payments.some((p) => (p.provider === "razorpay" || p.provider === "cashfree") && (p.status === "captured" || p.status === "partially_refunded"));
  const [amount, setAmount] = useState(suggested > 0 ? rupees(suggested) : "");
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((i) => [i.id, String(data.items.find((t) => t.order_item_id === i.id)?.quantity ?? 0)])));
  // The customer's answer, else back to how they paid; never the wallet while it is Off (0114). Worked
  // out until the agent picks, so it follows the switch once it is read.
  const wallet = useWalletOn();
  const [picked, setDestination] = useState<RefundDestination | null>(null);
  const destination: RefundDestination = picked ?? defaultRefundDestination({ preference: data.ticket.refund_preference, canOriginal, walletOn: wallet.on, paidFromWallet: o?.payment_method === "ration_wallet" });
  const [reference, setReference] = useState("");
  const [offPolicy, setOffPolicy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const itemsValue = lines.reduce((sum, i) => sum + i.unit_price * (Number(qty[i.id]) || 0), 0);
  const chosenItems = lines.some((i) => (Number(qty[i.id]) || 0) > 0);
  const rules = admin ? [] : predictedRules(toPaise(amount), offPolicy, data, settings, !chosenItems);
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
      if (destination === "original" && !canOriginal) throw new Error(`This order was not paid online. Refund by manual transfer (bank or UPI) with a reference${wallet.on ? ", or to the wallet" : ""}.`);
      if (destination === "manual" && !reference.trim()) throw new Error("Enter the bank or UPI transfer reference");
      if (offPolicy && !note.trim()) throw new Error("Explain in the note why this is outside policy");
      return desk.refund(data.ticket.id, { amount: paise, destination, items, offPolicy, note: note.trim(), reference: reference.trim() });
    },
    onSuccess: (r) => {
      setResult(r.status === "paid" ? `Paid ${formatInr(toPaise(amount))} ${PAID_TO[destination]}.` : `Sent for approval: ${rulesText(r.rules)}.`);
      // hunt-console: the form starts empty again, so a second press never pays (or asks) the same refund twice.
      setAmount("");
      setQty(Object.fromEntries(lines.map((i) => [i.id, "0"])));
      setReference("");
      setNote("");
      setOffPolicy(false);
      onDone();
    },
    onError: (e) => setError(describeDeskError(e)),
  });

  return (
    <Card title="Refund">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (pay.isPending) return; setError(null); setResult(null); pay.mutate(); }}>
        {pending ? <p className="rounded-btn bg-cream p-2 text-xs text-gold-ink">A refund on this ticket is waiting for approval.</p> : null}
        {lines.length ? (
          <div className="space-y-1 text-sm">
            <p className="font-medium">Items refunded</p>
            <ul className="divide-y divide-line-soft rounded-lg border border-line">
              {lines.map((i) => (
                <li key={i.id} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate">{i.name} <span className="text-muted">· ₹{rupees(i.unit_price)} × {i.quantity}</span></span>
                  <input value={qty[i.id] ?? "0"} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value.replace(/\D/g, "") })} className="h-8 w-14 rounded-lg border border-line px-2 text-sm" inputMode="numeric" aria-label={`Quantity of ${i.name} to refund`} />
                </li>
              ))}
            </ul>
            {itemsValue > 0 ? (
              <p className="text-xs text-muted">Items chosen: ₹{rupees(itemsValue)} <button type="button" className="font-semibold text-primary-ink hover:underline" onClick={() => setAmount(rupees(itemsValue))}>Use this amount</button></p>
            ) : null}
          </div>
        ) : null}
        <Field label="Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" />
        <Select label="Refund to" value={destination} onChange={(e) => setDestination(e.target.value as RefundDestination)}>
          {wallet.on ? <option value="wallet">RATION wallet (instant)</option> : null}
          <option value="original" disabled={!canOriginal}>Original payment method{canOriginal ? "" : " (not paid online)"}</option>
          <option value="coupon">Coupon (one use, 90 days, any store; only if the customer chose it)</option>
          <option value="manual">Manual transfer (bank/UPI)</option>
        </Select>
        {destination === "manual" ? <Field label="Transfer reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Bank or UPI transaction reference" /> : null}
        {destination === "original" && settings ? <p className="text-xs text-muted">Settles in {settings.refund_settlement_text}.</p> : null}
        <Checkbox label="Outside policy" checked={offPolicy} onChange={(e) => setOffPolicy(e.target.checked)} />
        <label className="block space-y-1 text-sm"><span className="font-medium">Note{offPolicy ? "" : " (optional)"}</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={textarea} placeholder="Why this amount; the approver reads it" /></label>
        <p className="text-xs text-muted">{admin ? "You are an admin: the refund is paid at once." : rules.length ? `Needs approval: ${rulesText(rules)}.` : "Within policy: paid at once."}</p>
        {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        {result ? <p className="rounded-btn bg-mint px-3 py-2 text-sm text-mint-ink">{result}</p> : null}
        <Button type="submit" loading={pay.isPending}>{!admin && rules.length ? "Ask for approval" : "Pay refund"}</Button>
      </form>
    </Card>
  );
}

function RefundsCard({ data, refs, admin }: { data: TicketData; refs: Refs; admin: boolean }) {
  if (!data.refunds.length && !data.approvals.length) return null;
  return (
    <Card title="Refunds and requests" actions={admin && data.approvals.some((a) => a.status === "pending") ? <Link href="/support/approvals" className="text-sm font-semibold text-primary-ink">Decide</Link> : null}>
      <div className="space-y-3 text-sm">
        {data.refunds.length ? (
          <ul className="space-y-1">
            {data.refunds.map((r) => (
              <li key={r.id} className="flex justify-between gap-2">
                <span>
                  <Badge value="resolved" label="Paid" /> {DESTINATION_LABEL[r.destination]}
                  <span className="block text-xs text-muted">{fmtDate(r.created_at)}{r.items.length ? ` · ${r.items.reduce((n, i) => n + i.quantity, 0)} item(s)` : ""}{r.reference ? ` · ref ${r.reference}` : ""}{r.approved_by ? ` · approved by ${refs.agentName(r.approved_by) ?? "an admin"}` : ""}</span>
                  {r.destination === "original" && r.to_wallet ? <span className="block text-xs text-muted">{r.amount > r.to_wallet ? `${formatInr(r.amount - r.to_wallet)} to the payment · ` : ""}{formatInr(r.to_wallet)} back to the wallet (it came from the wallet)</span> : null}
                </span>
                <span className="font-semibold">{formatInr(r.amount)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {data.approvals.length ? (
          <ul className="space-y-2 border-t border-line-soft pt-2">
            {data.approvals.map((a) => (
              <li key={a.id}>
                <p className="flex justify-between gap-2"><span><Badge value={a.status} label={a.status === "pending" ? "Waiting for approval" : a.status === "approved" ? "Approved" : "Rejected"} /> {a.kind === "refund" ? DESTINATION_LABEL[a.destination ?? ""] : requestSummary(a)}</span>{a.kind === "refund" || a.kind === "missing_items" ? <span className="font-semibold">{formatInr(a.amount)}</span> : null}</p>
                <p className="text-xs text-muted">{a.kind === "refund" ? rulesText(a.rules) : APPROVAL_KIND_LABEL[a.kind]} · asked by {refs.agentName(a.requested_by) ?? "an agent"} · {fmtDate(a.created_at)}</p>
                {a.note ? <p className="text-xs">“{a.note}”</p> : null}
                {a.status !== "pending" ? <p className="text-xs">{a.status === "approved" ? (a.kind === "refund" || a.kind === "missing_items" ? `Approved ${formatInr(a.decided_amount ?? a.amount)}` : "Approved and made") : "Rejected"} by {refs.agentName(a.decided_by) ?? "an admin"}{a.decided_note ? `: ${a.decided_note}` : ""}</p> : null}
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
  const ask = useDialog();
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
      // Typed with spaces or hyphens too: ticket numbers are letters and digits only (RTT260000123).
      const n = number.toUpperCase().replace(/[\s#-]/g, "");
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
    return <p className="text-sm">Duplicate of {linked.data ? <Link href={`/support/${linked.data.id}`} className="font-semibold text-primary-ink">{linked.data.ticket_number}</Link> : "another ticket"}.</p>;
  }
  const found = lookup.data;
  return (
    <div className="space-y-2">
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); setError(null); lookup.mutate(); }}>
        <div className="flex-1"><Field label="Duplicate of ticket" value={number} onChange={(e) => { setNumber(e.target.value); lookup.reset(); }} placeholder="e.g. RTT260000123" /></div>
        <Button type="submit" variant="secondary" loading={lookup.isPending}>Look up</Button>
      </form>
      {found ? (
        <div className="rounded-lg border border-line p-2 text-sm">
          <p><Link href={`/support/${found.id}`} className="font-semibold text-primary-ink">{found.ticket_number}</Link> · {TICKET_STATUS_LABEL[found.status]} · {fmtDate(found.created_at)}</p>
          <Button size="sm" className="mt-2" loading={link.isPending} onClick={async () => { if (await ask.confirm({ title: `Close ${ticket.ticket_number} as a duplicate of ${found.ticket_number}?`, confirmLabel: "Close as duplicate" })) link.mutate(found.id); }}>Close as duplicate</Button>
        </div>
      ) : null}
      {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
    </div>
  );
}

/** Once ordered is ordered: support does not cancel orders; a delivery that failed goes through the failed-delivery request (an admin approves). */
function NoCancelNote({ data }: { data: TicketData }) {
  const o = data.order;
  if (!o || FINAL_ORDER.includes(o.status)) return null;
  return <p className="border-t border-line-soft pt-3 text-xs text-muted">Placed orders are not cancelled from a ticket. If the delivery failed, use Failed delivery (an admin approves it).</p>;
}

const EDIT_STATUS: Record<string, string> = { pending: "Waiting for an admin", approved: "Approved and made", rejected: "Rejected", withdrawn: "Withdrawn" };
const EDIT_TONE: Record<string, string> = { pending: "pending", approved: "resolved", rejected: "rejected", withdrawn: "closed" };

/** Order changes made from this ticket before tickets stopped changing orders (read only). */
function OldOrderChanges({ data, refs }: { data: TicketData; refs: Refs }) {
  if (!data.orderEdits.length) return null;
  return (
    <Card title="Order changes (earlier)">
      <ul className="space-y-2 text-sm">
        {data.orderEdits.map((e) => (
          <li key={e.id} className="rounded-lg border border-line p-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge value={EDIT_TONE[e.status]} label={EDIT_STATUS[e.status]} />
              <span className="text-xs text-muted">by {refs.agentName(e.requested_by) ?? "an agent"} · {fmtDate(e.created_at)}</span>
            </div>
            <ul className="mt-1 text-xs">{e.lines.map((l) => <li key={l.item_id}>{l.name} <span className="text-muted">· {l.unit_label}</span>: {l.from} → {l.to === 0 ? "removed" : l.to}</li>)}</ul>
            {e.decided_note ? <p className="mt-1 text-xs text-muted">{e.decided_note}</p> : null}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">Tickets no longer change orders: use Missing items or Failed delivery.</p>
    </Card>
  );
}

const OUT_FOR_DELIVERY: string[] = ["picked_up", "out_for_delivery"];

/**
 * An order that went out but could not be delivered. An admin approves it: the order is cancelled
 * as a failed delivery, money paid in advance goes back, and the stock register follows the goods.
 */
function FailedDeliveryCard({ data, admin, onDone }: { data: TicketData; admin: boolean; onDone: () => void }) {
  const o = data.order;
  const [reason, setReason] = useState<FailedReason>("customer_not_responding");
  const [goods, setGoods] = useState<FailedGoods>("back_in_stock");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const pending = data.approvals.some((a) => a.kind === "failed_delivery" && a.status === "pending");
  const closed = ["resolved", "closed"].includes(data.ticket.status);
  const ask = useDialog();
  const send = useMutation({
    mutationFn: () => {
      if (!admin && !note.trim()) throw new Error("Write what happened (the admin reads it)");
      return desk.requestFailedDelivery(data.ticket.id, reason, goods, note.trim());
    },
    onSuccess: (r) => { setError(null); setNote(""); setDone(r.status === "done" ? "Done: the order is cancelled as a failed delivery." : "Sent to an admin for approval."); onDone(); },
    // twoday build (0194): REDELIVERY_OFFERED while a 2-day customer can still choose another slot.
    onError: (e) => { setDone(null); setError(describeTwoDayRulesError(e) ?? describeDeskError(e)); },
  });
  if (!o || (!OUT_FOR_DELIVERY.includes(o.status) && !done)) return null;
  return (
    <Card title="Failed delivery" actions={admin && pending ? <Link href="/support/approvals" className="text-sm font-semibold text-primary-ink">Decide</Link> : null}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">The order went out but could not be delivered. Once an admin approves: the order is cancelled and marked as a failed delivery, money paid in advance goes back (wallet at once, online through the refund queue), and the stock register shows the goods back in stock or lost. Not reachable or refused, with the rider&apos;s record at the door (open the order): a penalty is kept from the refund or owed as dues, and cash on delivery goes off until it is paid.</p>
        {pending ? <p className="rounded-btn bg-cream p-2 text-xs text-gold-ink">A failed delivery for this order is waiting for an admin.</p> : null}
        {!pending && !closed && OUT_FOR_DELIVERY.includes(o.status) ? (
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); setError(null); void ask.confirm({ title: `Mark order #${o.order_number} as a failed delivery?`, confirmLabel: admin ? "Cancel as a failed delivery" : "Send for approval", danger: true }).then((ok) => { if (ok) send.mutate(); }); }}>
            <div className="grid grid-cols-2 gap-3">
              <Select label="Why" value={reason} onChange={(e) => setReason(e.target.value as FailedReason)}>
                {(Object.keys(FAILED_REASON_LABEL) as FailedReason[]).map((r) => <option key={r} value={r}>{FAILED_REASON_LABEL[r]}</option>)}
              </Select>
              <Select label="The goods" value={goods} onChange={(e) => setGoods(e.target.value as FailedGoods)}>
                {(Object.keys(FAILED_GOODS_LABEL) as FailedGoods[]).map((g) => <option key={g} value={g}>{g === "back_in_stock" ? "Came back: in stock" : "Lost"}</option>)}
              </Select>
            </div>
            <Field label={admin ? "What happened (optional)" : "What happened"} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Called 3 times, no answer; rider brought it back" />
            <Button type="submit" size="sm" variant="danger" loading={send.isPending}>{admin ? "Cancel as a failed delivery" : "Send for approval"}</Button>
          </form>
        ) : null}
        {error ? <p className="text-xs text-danger-ink">{error}</p> : done ? <p className="text-xs text-mint-ink">{done}</p> : null}
      </div>
    </Card>
  );
}

/**
 * Items missing from a delivered order. An admin approves: the items' value is refunded (the usual
 * refund limits) and they go back into the stock register (they never left the store). The order
 * itself is not changed.
 */
function MissingItemsCard({ data, admin, onDone }: { data: TicketData; admin: boolean; onDone: () => void }) {
  const o = data.order;
  const lines = (o?.order_items ?? []).filter((i) => i.quantity > 0);
  const canOriginal = data.payments.some((p) => (p.provider === "razorpay" || p.provider === "cashfree") && (p.status === "captured" || p.status === "partially_refunded"));
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((i) => [i.id, data.ticket.category === "missing_item" ? String(data.items.find((t) => t.order_item_id === i.id)?.quantity ?? "") : ""])));
  // The customer's answer, else back to how they paid; never the wallet while it is Off (0114). Worked
  // out until the agent picks, so it follows the switch once it is read.
  const wallet = useWalletOn();
  const [picked, setDestination] = useState<RefundDestination | null>(null);
  const destination: RefundDestination = picked ?? defaultRefundDestination({ preference: data.ticket.refund_preference, canOriginal, walletOn: wallet.on, paidFromWallet: o?.payment_method === "ration_wallet" });
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const pending = data.approvals.some((a) => a.kind === "missing_items" && a.status === "pending");
  const closed = ["resolved", "closed"].includes(data.ticket.status);
  const value = lines.reduce((sum, i) => sum + i.unit_price * (Number(qty[i.id]) || 0), 0);
  const send = useMutation({
    mutationFn: () => {
      const items = [];
      for (const i of lines) {
        const n = Number(qty[i.id] || 0);
        if (!Number.isInteger(n) || n < 0 || n > i.quantity) throw new Error(`Enter 0 to ${i.quantity} for ${i.name}`);
        if (n > 0) items.push({ order_item_id: i.id, quantity: n });
      }
      if (!items.length) throw new Error("Enter how many of which item were missing");
      if (destination === "manual" && !reference.trim()) throw new Error("Enter the bank or UPI transfer reference");
      if (!admin && !note.trim()) throw new Error("Write what you checked (the admin reads it)");
      return desk.requestMissingItems(data.ticket.id, items, destination, note.trim(), reference.trim());
    },
    onSuccess: (r) => { setError(null); setNote(""); setReference(""); setQty(Object.fromEntries(lines.map((i) => [i.id, ""]))); setDone(r.status === "done" ? `Refunded ${formatInr(value)} and put back in the stock register.` : `Sent to an admin for approval${r.rules?.length ? ` (${r.rules.map((x) => APPROVAL_RULE_LABEL[x] ?? x).join(", ").toLowerCase()})` : ""}.`); onDone(); },
    onError: (e) => { setDone(null); setError(describeDeskError(e)); },
  });
  if (!o || o.status !== "delivered" || !lines.length) return null;
  return (
    <Card title="Missing items" actions={admin && pending ? <Link href="/support/approvals" className="text-sm font-semibold text-primary-ink">Decide</Link> : null}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">Items the customer did not get: they are refunded and go back into the stock register (they never left the store). The order is not changed. Agents settle them alone within the ticket&apos;s refund limit when the ticket has a photo of what arrived; above the limit, without a photo, or for a customer with frequent missing-item claims, an admin approves.</p>
        {pending ? <p className="rounded-btn bg-cream p-2 text-xs text-gold-ink">Missing items on this ticket are waiting for an admin.</p> : null}
        {!pending && !closed ? (
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (send.isPending) return; setError(null); send.mutate(); }}>
            <ul className="divide-y divide-line-soft rounded-lg border border-line">
              {lines.map((i) => (
                <li key={i.id} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate">{i.name} <span className="text-muted">· ₹{rupees(i.unit_price)} × {i.quantity}</span></span>
                  <input value={qty[i.id] ?? ""} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value.replace(/\D/g, "") })} placeholder="0" className="h-8 w-14 rounded-lg border border-line px-2 text-sm" inputMode="numeric" aria-label={`Missing ${i.name}`} />
                </li>
              ))}
            </ul>
            <p className="text-xs">Refund {formatInr(value)}</p>
            <Select label="Refund to" value={destination} onChange={(e) => setDestination(e.target.value as RefundDestination)}>
              {wallet.on ? <option value="wallet">RATION wallet (instant)</option> : null}
              <option value="original" disabled={!canOriginal}>Original payment method{canOriginal ? "" : " (not paid online)"}</option>
              <option value="coupon">Coupon (one use, 90 days, any store; only if the customer chose it)</option>
              <option value="manual">Manual transfer (bank/UPI)</option>
            </Select>
            {destination === "manual" ? <Field label="Transfer reference" value={reference} onChange={(e) => setReference(e.target.value)} /> : null}
            <Field label={admin ? "What you checked (optional)" : "What you checked"} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Photo shows 1 packet; picker confirmed" />
            <Button type="submit" size="sm" loading={send.isPending} disabled={value <= 0}>{admin ? "Refund and put back in stock" : "Refund (or send for approval)"}</Button>
          </form>
        ) : null}
        {error ? <p className="text-xs text-danger-ink">{error}</p> : done ? <p className="text-xs text-mint-ink">{done}</p> : null}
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
        {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
        <div className="border-t border-line-soft pt-3"><LinkDuplicate ticket={t} onDone={onDone} /></div>
        <NoCancelNote data={data} />
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Stock at the ticket's location (RATION dark stores and godowns): the assigned agent or an admin
// ---------------------------------------------------------------------------

type StockAction = StockChangeInput["kind"] | "stock_left";
const STOCK_KINDS: { kind: StockAction; label: string; hint: string }[] = [
  { kind: "intake", label: "Goods received", hint: "Adds to stock" },
  { kind: "return", label: "Returned to stock", hint: "Adds to stock" },
  { kind: "damage", label: "Damaged or expired", hint: "Takes off stock" },
  { kind: "outtake", label: "Sent out (to supplier)", hint: "Takes off stock" },
  { kind: "stock_left", label: "Stock left (after a count)", hint: "An admin approves it; the difference is recorded as stock lost or found" },
  { kind: "transfer", label: "Move to another location", hint: "Takes off here now; adds there when its staff confirm it (Stock › Transfers)" },
];

type Product = { id: string; name: string; unit_label: string };

function StockCard({ data, me, isAdminUser, onDone }: { data: TicketData; me: string | null; isAdminUser: boolean; onDone: () => void }) {
  const t = data.ticket;
  const qc = useQueryClient();
  const stores = useQuery({ queryKey: qk.stores, queryFn: adminApi.stores.list, staleTime: 5 * 60_000 });
  const location = stores.data?.find((s) => s.id === t.store_id);
  const [search, setSearch] = useState("");
  const [product, setProduct] = useState<Product | null>(null);
  const [f, setF] = useState({ kind: "intake" as StockAction, quantity: "", note: "", reference: "", cost: "", to: "", cold: "" });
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
  // Cold chain (0088, 0093): goods in of a chilled or frozen item asks "arrived cold?", as the stock form does.
  const coldOf = useQuery({ queryKey: ["product-cold", product?.id ?? ""], queryFn: () => productsCold([product!.id]), enabled: !!product });
  const cold = product ? (coldOf.data?.get(product.id) ?? null) : null;
  const left = useMutation({
    mutationFn: () => {
      const quantity = Number(f.quantity);
      if (!product) throw new Error("Choose the product");
      if (f.quantity === "" || !Number.isInteger(quantity) || quantity < 0) throw new Error("Enter the stock left, 0 or more");
      if (!f.note.trim() && !isAdminUser) throw new Error("Write what happened (it is kept in the stock history)");
      return desk.requestStockLeft(t.id, product.id, quantity, f.note.trim());
    },
    onSuccess: (r) => {
      setError(null);
      setDone(r.status === "done" ? `Recorded: ${product?.name} is now ${f.quantity} in stock.` : `Sent to an admin: ${f.quantity} left (the register shows ${stock.data?.quantity ?? 0}).`);
      setF({ ...f, quantity: "", note: "" });
      void qc.invalidateQueries({ queryKey: ["stock-at"] });
      onDone();
    },
    onError: (e) => { setDone(null); setError(describeDeskError(e)); },
  });
  const change = useMutation({
    mutationFn: async (force: boolean) => {
      const quantity = Number(f.quantity);
      if (!product) throw new Error("Choose the product");
      if (f.kind === "stock_left") throw new Error("Choose what happened");
      if (!Number.isInteger(quantity) || quantity <= 0) throw new Error("Enter a whole number quantity");
      if (!f.note.trim() && !isAdminUser) throw new Error("Write what happened (it is kept in the stock history)");
      if (f.kind === "transfer" && !f.to) throw new Error("Choose where the stock goes");
      const askCold = f.kind === "intake" && !!cold;
      if (askCold && !f.cold) throw new Error("Say whether it arrived cold.");
      const after = await desk.stockChange(t.id, {
        product_id: product.id,
        kind: f.kind,
        quantity,
        note: f.note.trim(),
        reference: f.reference.trim() || undefined,
        unit_cost: isAdminUser && f.kind === "intake" && f.cost ? toPaise(f.cost) : null,
        to_store: f.kind === "transfer" ? f.to : null,
        force,
        arrived_cold: askCold ? f.cold === "yes" : null,
      });
      return { after, refused: askCold && f.cold === "no" };
    },
    onSuccess: ({ after, refused }) => {
      setError(null);
      setHolding(null);
      // Admins are not asked first; tell them when open orders now hold more than is left.
      const held = stock.data?.reserved ?? 0;
      setDone(refused
        ? `Refused: it did not arrive cold, so nothing entered stock (${product?.name} is still ${after}). The ticket notes why; ask the supplier to replace it.`
        // transfer build (0172): a move is a one-line transfer sheet, on the way until the other place confirms it.
        : f.kind === "transfer" ? `Sent: ${product?.name} is now ${after} here. It is on the way until the other place's staff confirm it (Stock › Transfers).`
        : `Done: ${product?.name} is now ${after} in stock.${after < held ? ` Open orders hold ${held}, so some of them cannot be filled: tell the store which ones.` : ""}`);
      setF({ ...f, quantity: "", note: "", reference: "", cost: "", cold: "" });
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
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (f.kind === "stock_left") left.mutate(); else change.mutate(false); }}>
          {product ? (
            <div className="flex items-center justify-between gap-2 rounded-btn bg-sunken px-3 py-2 text-sm">
              <span><b>{product.name}</b> · {product.unit_label}{stock.data ? <span className="text-muted"> · {stock.data.quantity} in stock, {stock.data.reserved} held by open orders</span> : null}</span>
              <button type="button" className="text-xs font-semibold text-primary-ink" onClick={() => { setProduct(null); setHolding(null); }}>Change</button>
            </div>
          ) : (
            <div className="relative">
              <Field label="Product" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search the catalogue by name" />
              {matches.data?.length ? (
                <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-line bg-card shadow-lg">
                  {matches.data.map((p) => (
                    <li key={p.id}><button type="button" onClick={() => { setProduct(p); setSearch(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-mint">{p.name} <span className="text-muted">· {p.unit_label}</span></button></li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Select label="What happened" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as StockAction })}>
              {STOCK_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
            </Select>
            <Field label={f.kind === "stock_left" ? "Stock left (counted)" : "Quantity"} value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value.replace(/\D/g, "") })} inputMode="numeric" />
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
              {/* Cost prices are for admins only (point 82): an agent's delivery takes its cost from the purchase order and bill. */}
              {isAdminUser ? <Field label="Unit cost (₹, optional)" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} inputMode="decimal" /> : <p className="self-end text-xs text-muted">The cost comes from the purchase order and the bill (admins).</p>}
              {cold ? (
                <div className="col-span-2">
                  <Select label={`Arrived cold? (${COLD_LABEL[cold]})`} value={f.cold} onChange={(e) => setF({ ...f, cold: e.target.value })} required>
                    <option value="">Choose…</option>
                    <option value="yes">Yes, it arrived cold</option>
                    <option value="no">No: refuse it (nothing enters stock)</option>
                  </Select>
                </div>
              ) : null}
            </div>
          ) : f.kind === "stock_left" ? (
            <p className="text-xs text-muted">The register shows {stock.data?.quantity ?? "…"} now.</p>
          ) : (
            <Field label="Reference (optional)" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
          )}
          <Field label={isAdminUser ? "What happened (optional)" : "What happened"} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Delivery from Sri Traders, checked against the bill" />
          <Button type="submit" loading={(change.isPending && !holding) || left.isPending}>{f.kind === "stock_left" && !isAdminUser ? "Send for approval" : "Record"}</Button>
          {holding ? (
            <div className="rounded-lg border border-danger-ink p-3 text-sm">
              <p className="font-semibold">These open orders hold this product:</p>
              <ul className="my-2 list-disc pl-5">
                {holding.map((o) => <li key={o.order_id}><Link href={`/orders/${o.order_id}`} className="text-primary-ink">{o.order_number}</Link> · {o.quantity} · {STATUS_LABEL[o.status as OrderStatus] ?? o.status}</li>)}
              </ul>
              <p className="text-xs text-muted">If you go ahead, some of them cannot be filled: tell the store which ones.</p>
              <Button type="button" variant="danger" size="sm" className="mt-2" loading={change.isPending} onClick={() => change.mutate(true)}>Change anyway</Button>
            </div>
          ) : null}
          {done ? <p className="text-sm text-mint-ink">{done}</p> : null}
          {error && !holding ? <p className="text-sm text-danger-ink">{error}</p> : null}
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
  stock_refused: "Stock refused (did not arrive cold)",
  updated: "Updated",
  linked_duplicate: "Closed as a duplicate",
  refunded: "Refund paid",
  approval_requested: "Sent for approval",
  failed_delivery: "Failed delivery recorded",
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
      return `${money(d.amount)} to ${DESTINATION_LABEL[String(d.destination)] ?? d.destination}${d.to_wallet ? ` (${Number(d.to_original) > 0 ? `${money(d.to_original)} to the payment, ` : ""}${money(d.to_wallet)} back to the wallet it came from)` : ""}${d.approved_by ? `, approved by ${refs.agentName(String(d.approved_by)) ?? "an admin"}` : ""}`;
    case "approval_requested":
      return d.kind && d.kind !== "refund"
        ? requestSummary({ kind: d.kind as Approval["kind"], details: d as Approval["details"], destination: (d.destination as Approval["destination"]) ?? null })
        : `${money(d.amount)} to ${DESTINATION_LABEL[String(d.destination)] ?? d.destination} · ${rulesText(d.rules as string[] | undefined)}`;
    case "failed_delivery":
      return `order #${String(d.order_number)} cancelled · ${FAILED_REASON_LABEL[d.reason as FailedReason] ?? d.reason} · goods ${(FAILED_GOODS_LABEL[d.goods as FailedGoods] ?? String(d.goods)).toLowerCase()}`;
    case "approval_decided":
      return `${d.kind && d.kind !== "refund" ? `${APPROVAL_KIND_LABEL[d.kind as Approval["kind"]] ?? d.kind}: ` : ""}${d.approved ? (d.kind && d.kind !== "refund" && d.kind !== "missing_items" ? "Approved" : `Approved ${money(d.amount)}`) : "Rejected"}${d.note ? ` · ${d.note}` : ""}`;
    case "cancelled_order":
      return typeof d.status === "string" ? `order now ${STATUS_LABEL[d.status as OrderStatus] ?? d.status}` : "";
    case "assigned":
      return `to ${refs.agentName(String(d.assignee)) ?? "an agent"}${d.auto ? " (automatically)" : ""}`;
    case "requeued":
      return "the agent was away";
    case "stock_change":
      return d.order_number
        ? `order #${String(d.order_number)}: ${(d.lines as { kind: string; quantity: number }[] | undefined)?.map((l) => `${l.kind} ${Math.abs(l.quantity)}`).join(", ") ?? ""}`
        : `${STOCK_KIND_LABEL[String(d.kind)] ?? String(d.kind).replace("_", " ")} ${d.quantity} × ${d.product}, stock now ${d.stock_after}${d.arrived_cold ? " (arrived cold)" : ""}${d.forced ? " (below open orders, confirmed)" : ""}`;
    case "stock_refused":
      return `${d.quantity} × ${d.product} not entered: it did not arrive cold (${d.cold === "frozen" ? "frozen" : "chilled"} item), stock still ${d.stock_after}`;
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
  if (ticket.error) return <p className="text-sm text-danger-ink">{describeDeskError(ticket.error)}</p>;
  const data = ticket.data as TicketData | null | undefined;
  if (!data) return <p className="text-muted">Ticket not found. <Link href="/support" className="font-semibold text-primary-ink">Back to the inbox</Link></p>;
  const t = data.ticket;
  const playbook = refs.playbooks.data?.find((p) => p.category === t.category);
  const suggested = suggestedRemedy(playbook, data.order, data.items);

  return (
    <div className="space-y-4">
      <PageHead
        crumbs={[{ label: "Support inbox", href: "/support" }]}
        title={t.ticket_number}
        sub={<>{refs.playbookTitle(t.category)} · {SOURCE_LABEL[t.source]} · {fmtDate(t.created_at)}{t.rating ? <span className="text-ink"> · Rated {t.rating}/5{t.rating_note ? `: “${t.rating_note}”` : ""}</span> : null}</>}
        tags={<>
          <Badge value={t.status} label={TICKET_STATUS_LABEL[t.status]} />
          {t.priority !== "normal" ? <Badge value={t.priority} label={PRIORITY_LABEL[t.priority]} /> : null}
        </>}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_440px]">
        {/* Mockup: the conversation, then what the agent does (refund, missing items, failed delivery,
            stock) under it; the right column keeps the ticket, the customer, the order and the records. */}
        <div className="min-w-0 space-y-4">
        <Card title="Conversation">
          <div className="space-y-4">
            <ThreadSummary ticketId={t.id} messages={data.messages.filter((m) => m.author_kind !== "system").length} />
            <Conversation data={data} refs={refs} />
            <Composer
              ticketId={t.id}
              onSent={refresh}
              orderNumber={data.order?.order_number ?? null}
              customerText={[...data.messages].reverse().find((m) => m.author_kind === "customer")?.body ?? ""}
            />
          </div>
        </Card>
        {/* Hides itself (title included) when none of the forms applies to this ticket. */}
        <div className="space-y-2 [&:not(:has(section))]:hidden">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-muted">What you can do on this ticket</p>
          <div className="gap-4 md:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">
            {t.kind === "customer" ? (
              <>
                <RefundForm key={`${t.id}:${t.category}`} data={data} suggested={suggested} settings={settings.data} admin={admin} onDone={refresh} />
                <MissingItemsCard key={`m-${t.id}`} data={data} admin={admin} onDone={refresh} />
                <FailedDeliveryCard key={`f-${t.id}`} data={data} admin={admin} onDone={refresh} />
              </>
            ) : null}
            <StockCard data={data} me={me} isAdminUser={admin} onDone={refresh} />
            {t.kind === "customer" ? <OldOrderChanges data={data} refs={refs} /> : null}
          </div>
        </div>
        </div>
        <div className="min-w-0 space-y-4">
          <ControlsCard data={data} refs={refs} me={me} onDone={refresh} />
          <CustomerCard data={data} settings={settings.data} />
          {t.kind === "customer" ? <OrderCard data={data} /> : null}
          <PlaybookCard playbook={playbook} suggested={suggested} />
          {t.kind === "customer" ? <RefundsCard data={data} refs={refs} admin={admin} /> : null}
          <TriageCard ticket={t} playbooks={refs.playbooks.data ?? []} onDone={refresh} />
          <AuditTrail data={data} refs={refs} />
        </div>
      </div>
    </div>
  );
}
