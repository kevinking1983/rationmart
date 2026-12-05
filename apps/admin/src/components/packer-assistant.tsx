"use client";

import {
  LANGUAGE_CHOICE_SHOWN, NEXT_STATUS, OFFERED_LANGUAGES, offeredLang, STATUS_LABEL, assistantLanguage, describeOpsError, opsPhrases, type AssistantLang, type CommandResult, type PackerRead,
  type PackingCallOutcome, type PickLine, type StockCheckSuggestion, type SubstituteSuggestion,
} from "@ration/api";
import { canListen, listen, speak, stopSpeaking } from "@ration/shared/src/speech";
import { formatInr, type OrderStatus } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { AiSuggestion } from "@/components/ai";
import { AiBadge, Button, Card, Checkbox, Select } from "@/components/ui";
import { CALL_OUTCOME_LABEL } from "@/components/substitute";
import { admin, ai, ops, qk, subs as subsApi, supportApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/**
 * The packer's assistant (feature packer_assistant, migration 0058), on the order page while
 * packing. Company rule (CLAUDE.md): AI recommends and serves; the packer decides.
 *
 * The picking list (racks, the batch to take first, quantities) is RATION's own data, read aloud in
 * fixed sentences. A spoken or typed command is read by fixed rules (or the AI when they are not
 * sure); nothing then happens until the packer confirms on a card, and the normal action runs as
 * them: Mark packing / ready (staff_advance_order), Can't find (report_pick_failure), what the customer
 * said on the call about an item that is out (staff_packing_out_of_stock, 0176), a stock check (a store ticket, create_store_ticket). Substitutes and stock
 * checks are suggestions labelled AI with Accept / Edit / Reject; every decision is recorded.
 */

const LANG_KEY = "ration-packer-lang";
const picksKey = (orderId: string) => `ration-packer-picked-${orderId}`;
const readLocal = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeLocal = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private window: not remembered */
  }
};

const savedLang = (): AssistantLang => {
  const saved = readLocal(LANG_KEY);
  // Only an offered language (English only for now), whatever was chosen before.
  return offeredLang(saved);
};
const savedPicks = (orderId: string): string[] => {
  try {
    const v = JSON.parse(readLocal(picksKey(orderId)) ?? "[]") as unknown;
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

type Card =
  | { kind: "done"; line: PickLine; rec: string | null }
  | { kind: "out_of_stock"; line: PickLine; rec: string | null }
  | { kind: "cant_find"; line: PickLine; rec: string | null }
  | { kind: "count"; line: PickLine; count: number; rec: string | null }
  | { kind: "advance"; to: OrderStatus; rec: string | null };

export function PackerAssistant({ orderId, status, onChanged }: { orderId: string; status: OrderStatus; onChanged: () => void }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const list = useQuery({ queryKey: ["packer-pick-list", orderId], queryFn: () => ops.packer.pickList(orderId) });
  // Rendered only in the browser (after the order loaded): the microphone, this person's language and ticks on this device.
  const [lang, setLang] = useState<AssistantLang>(savedLang);
  const [voice, setVoice] = useState(true);
  const [mic] = useState(canListen);
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string[]>(() => savedPicks(orderId));
  const [heard, setHeard] = useState<{ said: string; read: CommandResult<PackerRead> } | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [subs, setSubs] = useState<{ rec: string | null; line: PickLine; suggestions: SubstituteSuggestion[] } | null>(null);
  const [check, setCheck] = useState<{ rec: string | null; suggestion: StockCheckSuggestion } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => () => { stop.current?.(); stopSpeaking(); }, []);

  const lines = list.data?.lines ?? [];
  const line = lines[Math.min(index, Math.max(0, lines.length - 1))] ?? null;
  const p = opsPhrases(lang);
  const locale = assistantLanguage(lang).locale;
  const say = (sentence: string) => {
    setMessage(sentence);
    if (voice) void speak(sentence, locale);
  };
  const itemSentence = (l: PickLine, i: number) =>
    p.item({ n: i + 1, total: lines.length, name: l.name, unit: l.unit_label, quantity: l.quantity, bin: l.bin, batch: l.batches[0]?.batch_code ?? null, expiry: l.batches[0]?.expiry_date ?? null });
  const goTo = (i: number) => {
    const n = Math.max(0, Math.min(i, lines.length - 1));
    setIndex(n);
    if (lines[n]) say(itemSentence(lines[n], n));
  };
  const markPicked = (l: PickLine, on = true) => {
    const next = on ? [...new Set([...picked, l.order_item_id])] : picked.filter((x) => x !== l.order_item_id);
    setPicked(next);
    writeLocal(picksKey(orderId), JSON.stringify(next));
    return next;
  };
  const decide = async (rec: string | null, s: "accepted" | "edited" | "rejected", applied?: Record<string, unknown>, note?: string) => {
    if (rec) await ai.decide(rec, s, note, applied).catch(() => {});
  };
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["packer-pick-list", orderId] });
    void qc.invalidateQueries({ queryKey: qk.order(orderId) });
    onChanged();
  };

  // What was said: read by the fixed rules or the AI; navigation happens at once (it changes nothing), anything else waits for a card.
  const command = useMutation({
    mutationFn: (said: string) => ops.packer.command(said, lang, orderId, true),
    onSuccess: (read, said) => {
      setError(null);
      setHeard({ said, read });
      const rec = read.recommendation_id;
      const o = read.output;
      if (!line && !["start", "ready", "help"].includes(o.intent)) return say(p.notUnderstood);
      switch (o.intent) {
        case "next":
          void decide(rec, "accepted");
          if (index + 1 < lines.length) return goTo(index + 1);
          // At the end: back to the first item not picked yet, or all done.
          return lines.some((l) => !picked.includes(l.order_item_id)) ? goTo(lines.findIndex((l) => !picked.includes(l.order_item_id))) : say(p.allPicked);
        case "previous":
          void decide(rec, "accepted");
          return goTo(index - 1);
        case "repeat":
          void decide(rec, "accepted");
          return goTo(index);
        case "done":
        case "out_of_stock":
        case "cant_find":
          setCard({ kind: o.intent, line: line!, rec } as Card);
          return say(p.confirm);
        case "count":
          setCard({ kind: "count", line: line!, count: o.slots.count ?? 0, rec });
          return say(p.confirm);
        case "start":
        case "ready": {
          const to = NEXT_STATUS[status];
          if (!to || (o.intent === "start" && !["accepted", "packing"].includes(to)) || (o.intent === "ready" && to !== "ready")) {
            void decide(rec, "rejected", undefined, `not available at ${status}`);
            return say(to ? `${STATUS_LABEL[to]}?` : p.notUnderstood);
          }
          setCard({ kind: "advance", to, rec });
          return say(p.confirm);
        }
        default:
          void decide(rec, "rejected", undefined, "not understood");
          return say(p.notUnderstood);
      }
    },
    onError: (e) => setError(describeOpsError(e)),
  });

  const heardText = (said: string) => {
    if (!said.trim()) return;
    setText("");
    command.mutate(said.trim());
  };
  const toggleMic = () => {
    if (listening) {
      stop.current?.();
      setListening(false);
      return;
    }
    stopSpeaking();
    setListening(true);
    stop.current = listen({
      locale,
      onText: (t, final) => {
        setText(t);
        if (final) {
          stop.current?.();
          setListening(false);
          heardText(t);
        }
      },
      onEnd: () => setListening(false),
      onError: () => {
        setListening(false);
        setError("The microphone did not work here. Type the command instead.");
      },
    });
  };

  // The confirmed card runs the normal action as the packer, then records the decision.
  const confirm = useMutation({
    mutationFn: async (c: Card) => {
      if (c.kind === "done") {
        const next = markPicked(c.line);
        await decide(c.rec, "accepted", { picked: c.line.order_item_id });
        const left = lines.findIndex((l) => !next.includes(l.order_item_id));
        return left < 0 ? say(p.allPicked) : goTo(left);
      }
      if (c.kind === "cant_find") {
        await admin.stockChecks.reportCantFind(c.line.order_item_id, "Reported with the packer assistant");
        await decide(c.rec, "accepted", { pick_failure: c.line.order_item_id });
        say(p.cantFind(c.line.name));
        return goTo(index + 1 < lines.length ? index + 1 : index);
      }
      if (c.kind === "out_of_stock") {
        await decide(c.rec, "accepted", { out_of_stock: c.line.order_item_id });
        const r = await ops.packer.substitutes(c.line.order_item_id);
        setSubs({ rec: r.recommendation_id, line: c.line, suggestions: r.output.suggestions });
        return say(p.outOfStock(c.line.name));
      }
      if (c.kind === "count") {
        await decide(c.rec, "accepted", { counted: c.count });
        const r = await ops.packer.stockCheck(c.line.order_item_id, c.count);
        if (!r.output.matches && r.output.suggestion) {
          setCheck({ rec: r.recommendation_id, suggestion: r.output.suggestion });
          return say(p.countDiffers(c.line.name, c.count, r.output.expected));
        }
        return setMessage(r.output.matches ? `The count matches what RATION expects (${r.output.expected}).` : "This location does not use store tickets; tell the store owner.");
      }
      await admin.orders.advance(orderId, c.to);
      await decide(c.rec, "accepted", { status: c.to });
      refresh();
      return setMessage(`Marked ${STATUS_LABEL[c.to]}.`);
    },
    onSuccess: () => setCard(null),
    onError: (e) => setError(describeOpsError(e)),
  });
  const cancelCard = () => {
    if (card) void decide(card.rec, "rejected", undefined, "cancelled by the packer");
    setCard(null);
  };

  if (list.isLoading) return <Card title="Packer assistant"><p className="text-sm text-muted">Loading the picking list…</p></Card>;
  if (list.isError || !list.data) return <Card title="Packer assistant"><p className="text-sm text-danger-ink">{describeOpsError(list.error)}</p></Card>;
  const pickedCount = lines.filter((l) => picked.includes(l.order_item_id)).length;

  return (
    <Card
      title="Packer assistant"
      actions={
        <span className="flex items-center gap-2 text-xs">
          {LANGUAGE_CHOICE_SHOWN ? (
            <Select aria-label="Language" value={lang} onChange={(e) => { setLang(e.target.value as AssistantLang); writeLocal(LANG_KEY, e.target.value); }}>
              {OFFERED_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.native}</option>)}
            </Select>
          ) : null}
          <Checkbox label="Speak" checked={voice} onChange={(e) => { setVoice(e.target.checked); if (!e.target.checked) stopSpeaking(); }} />
        </span>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">
          {pickedCount} of {lines.length} picked · status {STATUS_LABEL[status]}. The list, racks and batches are RATION&apos;s own data. Say or type
          &quot;next&quot;, &quot;repeat&quot;, &quot;done&quot;, &quot;out of stock&quot;, &quot;can&apos;t find&quot;, &quot;only 2 here&quot; or &quot;order ready&quot;; nothing changes until you confirm.
        </p>
        <ol className="divide-y divide-line-soft rounded-lg border border-line">
          {lines.map((l, i) => (
            <li key={l.order_item_id} className={`flex flex-wrap items-center gap-2 px-2 py-1.5 ${i === index ? "bg-cream" : ""}`}>
              <button className="text-left" onClick={() => goTo(i)} aria-current={i === index}>
                <span className="mr-2 rounded-tag bg-sunken px-1.5 font-mono text-xs">{l.bin ?? "no rack"}</span>
                <span className={picked.includes(l.order_item_id) ? "text-muted line-through" : "font-medium"}>{l.name}</span>
                <span className="text-muted"> · {l.unit_label} × {l.quantity}</span>
                {l.weigh ? <span className="ml-2 rounded-tag bg-cream px-1.5 text-xs font-semibold text-gold-ink">{l.weigh}</span> : null}
              </button>
              <span className="ml-auto text-xs text-muted">
                {l.batches[0] ? <>take batch <b>{l.batches[0].batch_code ?? "without a code"}</b>{l.batches[0].expiry_date ? ` (expires ${l.batches[0].expiry_date})` : ""} first{l.batches[0].breaks_freshness ? " · near expiry" : ""}</> : "no batch recorded"}
              </span>
              <button className="text-xs text-primary-ink underline" onClick={() => markPicked(l, !picked.includes(l.order_item_id))}>{picked.includes(l.order_item_id) ? "Undo" : "Picked"}</button>
            </li>
          ))}
        </ol>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); heardText(text); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type or say a command" aria-label="Command" className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-card px-3" />
          {mic ? <Button type="button" variant={listening ? "danger" : "secondary"} onClick={toggleMic}>{listening ? "Stop" : "Speak"}</Button> : null}
          <Button type="submit" loading={command.isPending}>Send</Button>
          <Button type="button" variant="ghost" onClick={() => goTo(index)}>Read item</Button>
        </form>
        {heard ? (
          <p className="text-xs text-muted">
            Heard “{heard.said}” → {heard.read.output.by === "ai" ? <><AiBadge /> read</> : "read"} <b>{heard.read.output.intent.replace(/_/g, " ")}</b>
            {heard.read.output.ai_unavailable ? " (no AI answered: use the buttons)" : ""}
          </p>
        ) : null}
        {message ? <p className="rounded-btn bg-sunken p-2">{message}</p> : null}

        {card ? (
          <div className="space-y-2 rounded-lg border border-primary-ink p-3" role="dialog" aria-label="Confirm">
            <p className="font-semibold">
              {card.kind === "done" ? `Picked ${card.line.name} (${card.line.unit_label} × ${card.line.quantity})?`
                : card.kind === "cant_find" ? `Report that ${card.line.name} cannot be found on the rack? Stock does not change; it goes to Stock checks.`
                : card.kind === "out_of_stock" ? `${card.line.name} is out? See what to offer when you call the customer.`
                : card.kind === "count" ? `${card.count} of ${card.line.name} on the shelf? RATION compares it with what it expects.`
                : `Mark the order ${STATUS_LABEL[card.to]}?`}
            </p>
            <div className="flex gap-2">
              <Button size="sm" loading={confirm.isPending} onClick={() => confirm.mutate(card)}>Yes</Button>
              <Button size="sm" variant="ghost" onClick={cancelCard}>No</Button>
            </div>
          </div>
        ) : null}

        {subs ? <Substitutes {...subs} onDone={(msg) => { setSubs(null); setMessage(msg); refresh(); }} /> : null}
        {check ? <StockCheck {...check} userId={userId} onDone={(msg) => { setCheck(null); setMessage(msg); }} /> : null}
        {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
      </div>
    </Card>
  );
}

/**
 * Substitutes for an item that is out (checkout build, 0176, point 135): the packer calls the customer
 * first, then records what they said. "Replace with this" (Accept, or Edit for another suggestion),
 * "Refunded" or "No answer" (left out and refunded) run staff_packing_out_of_stock as the packer: the
 * item goes on the recount list and the normal replacement or refund runs. No swap without a call.
 */
function Substitutes({ rec, line, suggestions, onDone }: { rec: string | null; line: PickLine; suggestions: SubstituteSuggestion[]; onDone: (msg: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ outcome: PackingCallOutcome; s?: SubstituteSuggestion; edited?: boolean; label: string } | null>(null);
  const recordCall = async (p: NonNullable<typeof picked>) => {
    setBusy(p.s?.product_id ?? p.outcome);
    setError(null);
    try {
      const r = await subsApi.outOfStock(line.order_item_id, p.outcome, p.s?.product_id);
      if (rec) {
        if (p.s) await ai.decide(rec, p.edited ? "edited" : "accepted", p.edited ? `chose ${p.s.name}` : undefined, { order_item_id: line.order_item_id, product_id: p.s.product_id, outcome: "replaced" }).catch(() => {});
        else await ai.decide(rec, "rejected", p.outcome === "refunded" ? "the customer chose a refund" : "no answer on the call", { order_item_id: line.order_item_id, outcome: p.outcome }).catch(() => {});
      }
      const back = r.refunded > 0 ? ` ${formatInr(r.refunded)} goes back to the customer.` : "";
      onDone(p.s ? `${line.name} replaced with ${p.s.name}.${back}` : `${line.name} left out of the order.${back} It is on the recount list.`);
    } catch (e) {
      setError(describeOpsError(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <AiSuggestion
      title={`Substitutes for ${line.name}`}
      actions={
        <>
          <Button size="sm" variant="secondary" onClick={() => setPicked({ outcome: "refunded", label: CALL_OUTCOME_LABEL.refunded })}>Refunded</Button>
          <Button size="sm" variant="secondary" onClick={() => setPicked({ outcome: "no_answer", label: CALL_OUTCOME_LABEL.no_answer })}>No answer</Button>
          <Button size="sm" variant="ghost" onClick={() => { if (rec) void ai.decide(rec, "rejected", "closed before the call was recorded").catch(() => {}); onDone(`Nothing recorded for ${line.name} yet. Use Out of stock? on the item after the call.`); }}>Close</Button>
        </>
      }
    >
      <p>Call the customer first (their number is on this page), then record what they said. Recording puts the item on the recount list.</p>
      {suggestions.length ? (
        <ul className="space-y-1">
          {suggestions.map((s, i) => (
            <li key={s.product_id} className="flex flex-wrap items-center gap-2">
              <span>{s.name} <span className="text-muted">· {s.unit_label} · {formatInr(s.unit_price)} · {s.available} free</span></span>
              <span className="text-xs text-gold-ink">{s.why}</span>
              <Button size="sm" className="ml-auto" onClick={() => setPicked({ outcome: "replaced", s, edited: i > 0, label: `Replaced with ${s.name} (${s.unit_label})` })}>{i === 0 ? "Accept: they chose this" : "They chose this instead"}</Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-muted">Nothing similar is in stock. Offer their money back.</p>}
      {picked ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary-ink p-2" role="dialog" aria-label="Record the call">
          <span>Record: <b>{picked.label}</b>? This is logged under you.</span>
          <Button size="sm" className="ml-auto" loading={busy !== null} onClick={() => void recordCall(picked)}>Record it</Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>Back</Button>
        </div>
      ) : null}
      {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
    </AiSuggestion>
  );
}

/** A stock check: Accept opens the store ticket "Stock shown is wrong" as the packer; an admin approves the stock left later. */
function StockCheck({ rec, suggestion, userId, onDone }: { rec: string | null; suggestion: StockCheckSuggestion; userId: string; onDone: (msg: string) => void }) {
  const [body, setBody] = useState(suggestion.ticket.body);
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: async () => {
      const id = await supportApi.createStoreTicket(userId, { store_id: suggestion.store_id, category: suggestion.ticket.category, body: body.trim() });
      if (rec) await ai.decide(rec, body.trim() === suggestion.ticket.body ? "accepted" : "edited", undefined, { ticket_id: id });
      return id;
    },
    onSuccess: () => onDone("Store ticket sent. Support records the stock left; an admin approves it."),
    onError: (e) => setError(describeOpsError(e)),
  });
  return (
    <AiSuggestion
      title={`Stock check: ${suggestion.name}`}
      actions={
        <>
          <Button size="sm" loading={send.isPending} onClick={() => send.mutate()}>{body.trim() === suggestion.ticket.body ? "Accept: send to store support" : "Send edited"}</Button>
          <Button size="sm" variant="ghost" onClick={() => { if (rec) void ai.decide(rec, "rejected").catch(() => {}); onDone("No stock check sent."); }}>Reject</Button>
        </>
      }
    >
      <p>Counted <b>{suggestion.counted}</b>; RATION expects <b>{suggestion.expected}</b> on the shelf ({suggestion.in_stock} in stock, {suggestion.packed_elsewhere} packed for other orders). Stock does not change from here.</p>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={4000} aria-label="Ticket text" className="w-full rounded-lg border border-line bg-card p-2" />
      {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
    </AiSuggestion>
  );
}
