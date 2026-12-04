"use client";

import {
  AI_PROVIDER_LABEL, describeAiError, isOfferedLang, type AdminAnswer, type AdminDocument, type AdminPriceItem, type AdminRecommendation, type AiDecision, type AiImage, type AiResult,
  type AiRecommendationRow,
} from "@ration/api";
import { canListen, listen, speak, stopSpeaking } from "@ration/shared/src/speech";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AiSuggestion, fileToAiImage } from "@/components/ai";
import { PriceSuggestionList } from "@/components/prices";
import { Button, Card, Select, Spinner } from "@/components/ui";
import { admin, ai, describeError, qk } from "@/lib/api";
import {
  applyMerges, applyPrices, applyReceive, applyReorder, applyRider, applySupplierCosts, applyTicketPriority, type Applied, priceOffMrp, saveDescription, saveProductName,
} from "@/lib/assistant-apply";
import { rupeesText, typedRupees } from "@/lib/typed-price";
import { isAdmin, useAuth } from "@/stores/auth";

/**
 * The Business Console's assistant (AI). Typed or spoken (English; Hindi or Telugu mixed in is
 * understood), answers in English. The AI only works out what was asked; figures, lists and
 * suggestions come from RATION. Every answer is labelled AI. Suggestions wait for the person:
 * Accept (or Edit, then Accept) runs the console's own action as this person, Reject records why.
 */
type Turn = { at: number; asked: string; photo: boolean; result?: AiResult<AdminAnswer>; error?: string };

const EXAMPLES: Record<string, string[]> = {
  admin: ["Show today's failed deliveries at RC01", "Sales this week by location", "What should we reorder at RC01?", "Daily brief",
          "Why did margin fall this week?", "Which tickets first?", "Price cuts for batches expiring in 3 days", "kal kitne orders aaye"],
  store_staff: ["Orders today", "Riders this week", "Rider for RT26482910365571", "Open photo orders"],
  support: ["Which tickets first?", "Ticket themes this week", "Draft a reply for RTT260000012", "Open the inbox"],
};
const DOCUMENTS: Record<AdminDocument, string> = { supplier_bill: "Supplier bill", delivery_slip: "Delivery slip", price_list: "Supplier price list" };
const rs = (paise: number | null | undefined) => (paise === null || paise === undefined ? "—" : `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);

export function AdminAssistant({ feature }: { feature: boolean }) {
  const profile = useAuth((s) => s.profile);
  const role = isAdmin(profile) ? "admin" : profile?.role ?? "";
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<{ image: AiImage; name: string } | null>(null);
  const [document, setDocument] = useState<AdminDocument>("supplier_bill");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [listening, setListening] = useState(false);
  const [speakAnswers, setSpeakAnswers] = useState(false);
  const [mic, setMic] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => setMic(canListen()), []);
  useEffect(() => () => { stop.current?.(); stopSpeaking(); }, []);

  const send = useMutation({
    mutationFn: (input: { text: string; image?: AiImage; document?: AdminDocument }) => ai.adminAssist(input),
    onMutate: (input) => setTurns((t) => [{ at: Date.now(), asked: input.text || `(${DOCUMENTS[input.document ?? "supplier_bill"]} photo)`, photo: !!input.image }, ...t]),
    onSuccess: (result) => {
      setTurns((t) => [{ ...t[0], result }, ...t.slice(1)]);
      if (speakAnswers && result.output.reply) void speak(result.output.reply, "en-IN");
    },
    onError: (e) => setTurns((t) => [{ ...t[0], error: describeAiError(e) }, ...t.slice(1)]),
  });
  const submit = (said = text) => {
    const words = said.trim();
    if (!words && !photo) return;
    send.mutate({ text: words, ...(photo ? { image: photo.image, document } : {}) });
    setText("");
    setPhoto(null);
  };
  const toggleMic = () => {
    if (listening) {
      stop.current?.();
      setListening(false);
      return;
    }
    stopSpeaking();
    setListening(true);
    let heard = "";
    stop.current = listen({
      locale: "en-IN",
      onText: (t, final) => {
        heard = t;
        setText(t);
        if (final) {
          stop.current?.();
          setListening(false);
          submit(t);
        }
      },
      onEnd: () => {
        setListening(false);
        if (heard) submit(heard);
      },
      onError: () => setListening(false),
    });
  };
  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      setPhoto({ image: await fileToAiImage(file), name: file.name });
    } catch (e) {
      setTurns((t) => [{ at: Date.now(), asked: file.name, photo: true, error: e instanceof Error ? e.message : String(e) }, ...t]);
    }
  };

  if (!feature) {
    return (
      <Card>
        <p className="text-sm">The assistant is off. {role === "admin" ? <>Turn on <b>Admin assistant</b> in <Link href="/ai" className="text-primary-ink hover:underline">AI features</Link> (admins only while testing).</> : "Ask an admin to turn it on."}</p>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <Card>
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label className="block text-sm font-medium" htmlFor="assistant-ask">Ask, or tell it what you need</label>
          <div className="flex gap-2">
            <textarea id="assistant-ask" value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={800}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
                      placeholder={listening ? "Listening…" : "e.g. show today's failed deliveries at RC01"}
                      className="min-w-0 flex-1 rounded-lg border border-line bg-card p-2 text-sm outline-none focus:border-primary-ink" />
            {mic ? (
              <Button type="button" variant={listening ? "danger" : "secondary"} onClick={toggleMic} aria-label={listening ? "Stop listening" : "Speak"} title="Speak (English)">
                {listening ? "Stop" : "🎤"}
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {role === "admin" ? (
              <>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
                <Button type="button" size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>📷 Photo of a bill, slip or price list</Button>
                {photo ? (
                  <span className="flex items-center gap-2 text-xs">
                    <span className="rounded-tag bg-sunken px-2 py-0.5">{photo.name}</span>
                    <select value={document} onChange={(e) => setDocument(e.target.value as AdminDocument)} className="h-8 rounded-lg border border-line bg-card px-2" aria-label="What the photo is">
                      {(Object.keys(DOCUMENTS) as AdminDocument[]).map((d) => <option key={d} value={d}>{DOCUMENTS[d]}</option>)}
                    </select>
                    <button type="button" className="text-danger-ink" onClick={() => setPhoto(null)}>Remove</button>
                  </span>
                ) : null}
              </>
            ) : null}
            <label className="ml-auto flex items-center gap-1 text-xs text-muted"><input type="checkbox" checked={speakAnswers} onChange={(e) => setSpeakAnswers(e.target.checked)} /> Read answers aloud</label>
            <Button type="submit" loading={send.isPending}>Ask</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {(EXAMPLES[role] ?? []).map((x) => <button key={x} type="button" className="rounded-full border border-line px-3 py-1 text-xs hover:border-primary-ink" onClick={() => setText(x)}>{x}</button>)}
          </div>
        </form>
      </Card>
      {turns.map((t) => (
        <div key={t.at} className="space-y-2">
          <p className="text-sm"><span className="text-muted">You:</span> <b>{t.asked}</b>{t.photo ? " 📷" : ""}</p>
          {t.error ? <p className="rounded-btn bg-danger-tint p-2 text-sm text-danger-ink">{t.error}</p> : t.result ? <AnswerCard result={t.result} /> : <Spinner />}
        </div>
      ))}
      <WaitingSuggestions shown={turns.map((t) => t.result?.recommendation_id).filter((x): x is string => !!x)} />
    </div>
  );
}

/** An answer: always labelled AI, with how the reply was written and where the figures came from. */
export function AnswerCard({ result }: { result: Pick<AiResult<AdminAnswer>, "output" | "provider" | "recommendation_id"> }) {
  const o = result.output;
  const id = result.recommendation_id;
  const router = useRouter();
  const setStoreId = useAuth((s) => s.setStoreId);
  const [decided, setDecided] = useState<string | null>(null);
  const mark = (status: AiDecision, applied?: Applied, note?: string) => {
    if (id) void ai.decide(id, status, note, applied).catch(() => {});
    setDecided(status);
  };
  return (
    <AiSuggestion title={`${o.title || "Answer"} · ${AI_PROVIDER_LABEL[result.provider]}`}>
      <p className="whitespace-pre-wrap text-base">{o.reply}</p>
      {o.kind === "answer" || o.kind === "recommendation" ? (
        <p className="text-xs text-muted">{o.summary_by_ai ? "Summary written by AI from RATION's figures (every number checked)." : "RATION's own figures and sentences."}</p>
      ) : null}
      {o.figures.length ? (
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted"><tr><th className="py-1">Figure (RATION)</th><th>Value</th></tr></thead>
          <tbody className="divide-y divide-line-soft">{o.figures.map((f, i) => <tr key={i}><td className="py-1">{f.label}</td><td className="font-semibold">{f.value}</td></tr>)}</tbody>
        </table>
      ) : null}
      {o.tables.filter((t) => t.rows.length).map((t, i) => (
        <details key={i} open={i === 0 && t.rows.length <= 12} className="rounded-lg border border-line bg-card p-2">
          <summary className="cursor-pointer text-xs font-semibold">{t.title} ({t.rows.length})</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-muted"><tr>{t.columns.map((c) => <th key={c} className="py-1 pr-3">{c}</th>)}</tr></thead>
              <tbody className="divide-y divide-line-soft">{t.rows.map((r, j) => <tr key={j}>{r.map((v, k) => <td key={k} className="py-1 pr-3">{v ?? "—"}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </details>
      ))}
      {o.notes.map((n, i) => <p key={i} className="text-gold-ink">{n}</p>)}
      {o.navigate ? (
        <Button size="sm" onClick={() => {
          mark("accepted", { opened: o.navigate!.href });
          if (o.navigate!.store_id) setStoreId(o.navigate!.store_id);
          router.push(o.navigate!.href);
        }}>Open {o.navigate.label}</Button>
      ) : null}
      {o.drafts ? <Drafts answer={o} onDecide={mark} decided={decided} /> : null}
      {o.recommendation?.type === "price_change" && id ? (
        // Price changes are stored as price suggestions, one per item: each decided here or in Inventory > Prices,
        // within the guard limits, and set through Inventory's own action as this person.
        <div className="space-y-1">
          <PriceSuggestionList recommendationId={id} empty="Nothing left to decide here (or nothing was suggested)." />
          {decided ? null : <Button type="button" size="sm" variant="ghost" onClick={() => mark("rejected")}>Not useful (close this answer)</Button>}
        </div>
      ) : o.recommendation ? <Recommendation rec={o.recommendation} onDecide={mark} decided={decided} /> : null}
      {o.links.length ? <p className="flex flex-wrap gap-3 text-xs">{o.links.map((l) => <Link key={l.href} href={l.href} className="text-primary-ink hover:underline">{l.label}</Link>)}</p> : null}
      {o.kind === "answer" && id ? (
        decided ? <p className="text-xs text-muted">Marked {decided === "accepted" ? "right" : "wrong"}. Thank you.</p> : (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => mark("accepted")}>This is right</Button>
            <Button size="sm" variant="ghost" onClick={() => mark("rejected")}>This is wrong</Button>
          </div>
        )
      ) : null}
    </AiSuggestion>
  );
}

// ---------------------------------------------------------------------------------------------
// Drafts: edit, copy, and (for a product) save through the product's own edit
// ---------------------------------------------------------------------------------------------
function Drafts({ answer, onDecide, decided }: { answer: AdminAnswer; onDecide: (s: AiDecision, applied?: Applied) => void; decided: string | null }) {
  // Drafts in offered languages only (English only until the language upgrade, OFFERED_LANGUAGES, 25 Nov 2026).
  const all = answer.drafts ?? [];
  const original = all.filter((d) => isOfferedLang(d.language));
  const [texts, setTexts] = useState(original.map((d) => d.text));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const product = answer.subject?.kind === "product" ? answer.subject : null;
  const products = useQuery({ queryKey: qk.products, queryFn: admin.products.list, enabled: !!product && answer.topic === "product_description" });
  const status = (): AiDecision => (texts.some((t, i) => t !== original[i]?.text) ? "edited" : "accepted");
  const save = async (i: number) => {
    if (!product) return;
    setBusy(true);
    setError(null);
    try {
      const d = original[i];
      const applied = answer.topic === "regional_names" && (d.language === "te" || d.language === "hi")
        ? await saveProductName(product.id, d.language, texts[i])
        : await saveDescription(product.id, texts[i], products.data ?? []);
      await qc.invalidateQueries({ queryKey: qk.products });
      onDecide(status(), applied);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      {all.length && !original.length ? <p className="text-sm text-muted">Drafts are written in English only for now.</p> : null}
      {original.map((d, i) => (
        <label key={i} className="block space-y-1">
          <span className="text-xs font-semibold">{d.label} ({d.language})</span>
          <textarea value={texts[i]} onChange={(e) => setTexts(texts.map((t, j) => (j === i ? e.target.value : t)))} rows={Math.min(8, 2 + Math.ceil(texts[i].length / 90))}
                    className="w-full rounded-lg border border-line bg-card p-2 text-sm" disabled={!!decided} />
          {!decided ? (
            <span className="flex gap-2">
              <Button type="button" size="sm" variant="secondary" onClick={() => { void navigator.clipboard?.writeText(texts[i]); onDecide(status(), { used: "copied", label: d.label }); }}>Copy and use</Button>
              {product && (answer.topic === "product_description" || answer.topic === "regional_names") ? (
                <Button type="button" size="sm" loading={busy} onClick={() => void save(i)}>
                  {answer.topic === "product_description" ? `Save as ${product.name}'s description` : `Save as ${product.name}'s ${d.language === "te" ? "Telugu" : "Hindi"} name`}
                </Button>
              ) : null}
            </span>
          ) : null}
        </label>
      ))}
      {answer.check_before_using.length ? <p className="text-xs">Check before using: {answer.check_before_using.join("; ")}</p> : null}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      {decided ? <p className="text-xs text-muted">{decided === "rejected" ? "Not used." : "Used. Recorded as your decision."}</p> : (
        <Button type="button" size="sm" variant="ghost" onClick={() => onDecide("rejected")}>Not useful</Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Recommendations: Accept / Edit / Reject; Accept runs the console's own action as this person
// ---------------------------------------------------------------------------------------------
type Decide = (s: AiDecision, applied?: Applied, note?: string) => void;

function Recommendation({ rec, onDecide, decided }: { rec: AdminRecommendation; onDecide: Decide; decided: string | null }) {
  const [draft, setDraft] = useState<AdminRecommendation>(rec);
  const [edited, setEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(decided);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [rider, setRider] = useState(rec.type === "rider_for_order" ? rec.rider_id ?? "" : "");
  const qc = useQueryClient();
  const needsProducts = rec.type === "merge_duplicates";
  const products = useQuery({ queryKey: qk.products, queryFn: admin.products.list, enabled: needsProducts });
  const edit = (next: AdminRecommendation) => {
    setDraft(next);
    setEdited(true);
  };
  const accept = useMutation({
    mutationFn: async (): Promise<Applied> => {
      switch (draft.type) {
        case "reorder": return applyReorder(draft);
        case "expiry_price_cut":
        case "price_change": return applyPrices(draft.items);
        case "ticket_priority": return applyTicketPriority(draft);
        case "merge_duplicates": return applyMerges(draft, products.data ?? []);
        case "rider_for_order": return applyRider(draft, rider);
        case "staffing": return { noted: true, busy_hours: draft.busy_hours };
        case "receive_goods": return applyReceive(draft);
        case "supplier_costs": return applySupplierCosts(draft);
      }
    },
    onSuccess: (applied) => {
      const changed = edited || (rec.type === "rider_for_order" && rider !== rec.rider_id);
      onDecide(changed ? "edited" : "accepted", applied);
      setDone(changed ? "edited" : "accepted");
      void qc.invalidateQueries();
    },
    onError: (e) => setError(describeError(e)),
  });
  const reject = () => {
    onDecide("rejected", undefined, note);
    setDone("rejected");
  };
  const label = ACCEPT_LABEL[draft.type];
  return (
    <div className="space-y-2">
      <RecommendationBody rec={draft} edit={edit} rider={rider} setRider={(r) => { setRider(r); }} locked={!!done} />
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      {done ? (
        <p className="text-xs font-semibold">{done === "rejected" ? "Rejected. Nothing was changed." : `Done (${done}). It was done as you, and your decision is recorded.`}</p>
      ) : rejecting ? (
        <div className="flex flex-wrap items-center gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why not? (optional)" className="h-8 flex-1 rounded-lg border border-line px-2 text-sm" />
          <Button size="sm" variant="danger" onClick={reject}>Reject</Button>
          <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>Back</Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" loading={accept.isPending} disabled={(draft.type === "rider_for_order" && !rider) || (needsProducts && !products.data)} onClick={() => { setError(null); accept.mutate(); }}>
            {edited ? `Accept as edited: ${label}` : `Accept: ${label}`}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setRejecting(true)}>Reject</Button>
          <span className="self-center text-xs text-muted">Edit the lines above before accepting. Nothing changes until you accept.</span>
        </div>
      )}
    </div>
  );
}

const ACCEPT_LABEL: Record<AdminRecommendation["type"], string> = {
  reorder: "create the draft purchase orders", expiry_price_cut: "set these prices", price_change: "set these prices", ticket_priority: "set these priorities",
  merge_duplicates: "hide the duplicates", rider_for_order: "assign this rider", staffing: "record that I will arrange this", receive_goods: "record the goods received",
  supplier_costs: "update the supplier's prices",
};

const num = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? 0 : Math.max(0, Math.round(Number(v))));
const Qty = ({ value, onChange, locked, label }: { value: number; onChange: (n: number) => void; locked: boolean; label: string }) =>
  <input type="number" min={0} value={value} disabled={locked} onChange={(e) => onChange(num(e.target.value))} aria-label={label} className="h-7 w-20 rounded-lg border border-line px-1 text-right text-sm" />;

function RecommendationBody({ rec, edit, rider, setRider, locked }: { rec: AdminRecommendation; edit: (r: AdminRecommendation) => void; rider: string; setRider: (r: string) => void; locked: boolean }) {
  switch (rec.type) {
    case "reorder":
      return (
        <div className="space-y-2">
          {rec.orders.map((o, oi) => (
            <div key={oi} className="rounded-lg border border-line bg-card p-2 text-sm">
              <p className="font-semibold">{o.supplier} → {o.store_code}</p>
              <table className="w-full text-xs">
                <thead className="text-muted"><tr><th className="text-left">Item</th><th>Quantity</th><th>Price</th><th className="text-left">Why</th></tr></thead>
                <tbody>{o.lines.map((l, li) => (
                  <tr key={li}><td>{l.name} {l.unit_label}</td>
                    <td className="text-center"><Qty value={l.quantity} locked={locked} label={`Quantity of ${l.name}`} onChange={(n) => edit({ ...rec, orders: rec.orders.map((x, i) => (i !== oi ? x : { ...x, lines: x.lines.map((y, j) => (j !== li ? y : { ...y, quantity: n })) })) })} /></td>
                    <td className="text-center">{rs(l.unit_price)}</td><td className="text-muted">{l.why}</td></tr>
                ))}</tbody>
              </table>
            </div>
          ))}
          {rec.without_supplier.length ? <p className="text-xs text-gold-ink">No preferred supplier: {rec.without_supplier.map((w) => `${w.name} at ${w.store_code} (${w.quantity})`).join(", ")}.</p> : null}
        </div>
      );
    case "expiry_price_cut":
    case "price_change":
      return <PriceLines items={rec.items} locked={locked} onChange={(items) => edit({ ...rec, items })} />;
    case "ticket_priority":
      return (
        <table className="w-full text-xs">
          <thead className="text-muted"><tr><th className="text-left">Ticket</th><th>Now</th><th>Suggested</th><th className="text-left">Why</th></tr></thead>
          <tbody>{rec.tickets.map((t, i) => (
            <tr key={t.ticket_id}><td><Link href={`/support/${t.ticket_id}`} className="text-primary-ink hover:underline">{t.ticket_number}</Link> <span className="text-muted">{t.category}</span></td>
              <td className="text-center">{t.priority_now}</td>
              <td className="text-center">
                <select value={t.priority} disabled={locked} onChange={(e) => edit({ ...rec, tickets: rec.tickets.map((x, j) => (j !== i ? x : { ...x, priority: e.target.value as typeof x.priority })) })} className="h-7 rounded-lg border border-line">
                  {["normal", "high", "urgent"].map((p) => <option key={p}>{p}</option>)}
                </select>
              </td><td className="text-muted">{t.why}</td></tr>
          ))}</tbody>
        </table>
      );
    case "merge_duplicates":
      return (
        <ul className="space-y-1 text-sm">
          {rec.groups.map((g, i) => (
            <li key={i} className="flex items-start gap-2">
              <input type="checkbox" checked disabled={locked} onChange={() => edit({ ...rec, groups: rec.groups.filter((_, j) => j !== i) })} aria-label="Include this group" />
              <span>{g.why}</span>
            </li>
          ))}
          {!rec.groups.length ? <li className="text-muted">Nothing to merge.</li> : null}
        </ul>
      );
    case "rider_for_order":
      return (
        <div className="space-y-1 text-sm">
          <p>Order <Link href={`/orders/${rec.order_id}`} className="text-primary-ink hover:underline">{rec.order_number}</Link> at {rec.store_code} ({rec.status}){rec.has_rider ? ": already has a rider; accepting replaces it." : "."}</p>
          {rec.options.length ? (
            <Select label="Rider" value={rider} disabled={locked} onChange={(e) => setRider(e.target.value)}>
              {rec.options.map((r) => <option key={r.rider_id} value={r.rider_id}>{r.name}: {r.why}</option>)}
            </Select>
          ) : <p className="text-muted">No rider online nearby.</p>}
          <p className="text-xs text-muted">{rec.auto_assign ? "Auto-assign (Settings) is on here and stays as it is." : "Auto-assign is off here."}</p>
        </div>
      );
    case "staffing":
      return (
        <table className="w-full text-xs">
          <thead className="text-muted"><tr><th className="text-left">Hour</th><th>Orders a day</th><th>Busiest day</th><th>Packers</th><th>Riders</th></tr></thead>
          <tbody>{rec.hours.map((h) => <tr key={h.hour} className={rec.busy_hours.includes(h.hour) ? "font-semibold" : ""}><td>{h.hour}:00</td><td className="text-center">{h.orders_per_day}</td><td className="text-center">{h.busiest_day}</td><td className="text-center">{h.packers}</td><td className="text-center">{h.riders}</td></tr>)}</tbody>
        </table>
      );
    case "receive_goods":
      return (
        <div className="space-y-1">
          <p className="text-sm">{rec.po_number} ({rec.status}){rec.bill_reference ? ` · ${rec.document === "delivery_slip" ? "slip" : "bill"} ${rec.bill_reference}` : ""}</p>
          <table className="w-full text-xs">
            <thead className="text-muted"><tr><th className="text-left">Item (as printed)</th><th>Ordered</th><th>Received so far</th><th>Received now</th><th>Rejected</th><th>Price</th><th>Batch / expiry</th></tr></thead>
            <tbody>{rec.lines.map((l, i) => (
              <tr key={l.line_id}><td>{l.name} <span className="text-muted">({l.as_printed})</span></td><td className="text-center">{l.ordered}</td><td className="text-center">{l.received_so_far}</td>
                <td className="text-center"><Qty value={l.received} locked={locked} label={`Received ${l.name}`} onChange={(n) => edit({ ...rec, lines: rec.lines.map((x, j) => (j !== i ? x : { ...x, received: n })) })} /></td>
                <td className="text-center"><Qty value={l.rejected} locked={locked} label={`Rejected ${l.name}`} onChange={(n) => edit({ ...rec, lines: rec.lines.map((x, j) => (j !== i ? x : { ...x, rejected: n })) })} /></td>
                <td className="text-center">{rs(l.unit_price)}{l.expected_unit_price && l.unit_price && l.unit_price !== l.expected_unit_price ? <span className="text-gold-ink"> (PO {rs(l.expected_unit_price)})</span> : null}</td>
                <td className="text-center">{l.batch_code ?? "—"} / {l.expiry ?? "—"}</td></tr>
            ))}</tbody>
          </table>
          {rec.unmatched.length ? <p className="text-xs text-gold-ink">Not matched (enter by hand): {rec.unmatched.map((u) => `${u.as_printed} (${u.notes})`).join("; ")}</p> : null}
        </div>
      );
    case "supplier_costs":
      return (
        <div className="space-y-1">
          <table className="w-full text-xs">
            <thead className="text-muted"><tr><th className="text-left">Item</th><th>Old</th><th>New (₹)</th><th>Change</th></tr></thead>
            <tbody>{rec.lines.map((l, i) => (
              <tr key={l.product_id} className={l.change_pct !== null && Math.abs(l.change_pct) > 5 ? "text-gold-ink" : ""}><td>{l.name} {l.unit_label} <span className="text-muted">({l.as_printed})</span></td>
                <td className="text-center">{rs(l.old_price)}</td>
                <td className="text-center"><PriceBox paise={l.new_price} locked={locked} label={`New price of ${l.name}`} className="w-24"
                  onPrice={(p) => edit({ ...rec, lines: rec.lines.map((x, j) => (j !== i ? x : { ...x, new_price: p })) })} /></td>
                <td className="text-center">{l.change_pct === null ? "new" : `${l.change_pct > 0 ? "+" : ""}${l.change_pct}%`}</td></tr>
            ))}</tbody>
          </table>
          {rec.unmatched.length ? <p className="text-xs text-gold-ink">Not matched: {rec.unmatched.map((u) => u.as_printed).join("; ")}</p> : null}
        </div>
      );
  }
}

/**
 * console build (b2): a price box that keeps what is typed (lib/typed-price.ts). A valid amount goes to
 * the suggestion as it is typed; the saved price shows again when the box loses focus.
 */
function PriceBox({ paise, label, locked, className, onPrice }: { paise: number; label: string; locked: boolean; className: string; onPrice: (paise: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input type="text" inputMode="decimal" disabled={locked} value={text ?? rupeesText(paise)} aria-label={label} className={`h-7 rounded-lg border border-line px-1 text-right ${className}`}
      onChange={(e) => {
        setText(e.target.value);
        const p = typedRupees(e.target.value);
        if (p !== null) onPrice(p);
      }}
      onBlur={() => setText(null)} />
  );
}

function PriceLines({ items, onChange, locked }: { items: AdminPriceItem[]; onChange: (items: AdminPriceItem[]) => void; locked: boolean }) {
  if (!items.length) return <p className="text-sm text-muted">No price change suggested.</p>;
  return (
    <table className="w-full text-xs">
      <thead className="text-muted"><tr><th className="text-left">Item</th><th>MRP</th><th>Now</th><th>New (₹)</th><th className="text-left">Why</th><th /></tr></thead>
      <tbody>{items.map((i, k) => (
        <tr key={`${i.store_id}-${i.product_id}`}><td>{i.name} {i.unit_label} <span className="text-muted">at {i.store_code}</span></td>
          <td className="text-center">{rs(i.mrp)}</td><td className="text-center">{rs(i.price_now)}</td>
          <td className="text-center"><PriceBox paise={i.new_price} locked={locked} label={`New price of ${i.name}`} className="w-20"
            onPrice={(p) => onChange(items.map((x, j) => (j !== k ? x : { ...x, new_price: priceOffMrp(x.mrp, Math.max(0, 100 - (p * 100) / x.mrp)) })))} />
            {i.unit_cost !== null && i.new_price < i.unit_cost ? <span className="block text-danger-ink">below cost {rs(i.unit_cost)}</span> : null}</td>
          <td className="text-muted">{i.why}</td>
          <td>{locked ? null : <button type="button" className="text-danger-ink" onClick={() => onChange(items.filter((_, j) => j !== k))}>Leave out</button>}</td></tr>
      ))}</tbody>
    </table>
  );
}

/** Suggestions still waiting for this person (stored; decided here or later). */
function WaitingSuggestions({ shown }: { shown: string[] }) {
  const recent = useQuery({ queryKey: ["assistant-waiting"], queryFn: () => ai.recent(undefined, 100), refetchInterval: 60_000 });
  const me = useAuth((s) => s.session?.user.id);
  const waiting = (recent.data ?? []).filter((r: AiRecommendationRow) => r.status === "pending" && r.requested_by === me && r.output && (r.output as { recommendation?: unknown }).recommendation
    && /^admin_|^bill_reader$/.test(r.feature) && !shown.includes(r.id));
  if (!waiting.length) return null;
  return (
    <Card title={`Suggestions waiting for you (${waiting.length})`}>
      <div className="space-y-3">
        {waiting.slice(0, 10).map((r) => (
          <div key={r.id} className="space-y-1">
            <p className="text-xs text-muted">{new Date(r.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} · {String(r.input_summary?.request ?? r.subject_type ?? "")}</p>
            <AnswerCard result={{ recommendation_id: r.id, provider: r.provider ?? "rules", output: r.output as unknown as AdminAnswer }} />
          </div>
        ))}
      </div>
    </Card>
  );
}
