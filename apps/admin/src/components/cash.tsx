"use client";

// Rider cash, confirmed at every hand (cash build, 0171; review point 128). Fixed rules the owner sets here;
// nothing is AI. Console 1 builds it, so Console 2 has it too.
// * Ops > Cash: what needs a look (handovers that don't match, riders who have not confirmed), the riders' cash
//   (pause one above the limit, with a reason; unpause), and the cash at each store (the store records handing it
//   to the admin; an admin confirms what they took).
// * Riders > Delivery rules > Cash: the rider cash limit, the store alert amount and the two handover times.
// * Dashboard > Alerts: the cash alerts.
import { cashAlertText, createCashApi, describeCashError, type CashHandover, type CashMatch, type CashRules, type ConsoleAlert } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Badge, Button, Card, Field, Spinner, Table, fmtDate } from "@/components/ui";
import { describeError } from "@/lib/api";
import { correctedPaise } from "@/lib/handover-amount";
import { supabase } from "@/lib/supabase";
import { SettingChanges } from "./setting-changes";

export const cashApi = createCashApi(supabase);
export const cashError = (e: unknown) => describeCashError(e) ?? describeError(e);
/** Every query of this build starts with this key (one invalidation refreshes them). */
export const CASH_KEY = "admin-cash" as const;
const overviewKey = (storeId: string | null) => [CASH_KEY, "overview", storeId ?? "all"] as const;

const MATCH_LABEL: Record<CashMatch, string> = { waiting: "Waiting", confirmed: "Confirmed", mismatch: "Doesn't match" };
const MATCH_TONE: Record<CashMatch, string> = { waiting: "pending", confirmed: "approved", mismatch: "rejected" };
export function MatchBadge({ match }: { match: CashMatch }) {
  return <Badge value={MATCH_TONE[match]} label={MATCH_LABEL[match]} />;
}

/** On the day's handover list: what the rider said about the store's record. */
export function RiderAnswer({ h }: { h: CashHandover }) {
  if (!h.rider_match) return <span className="text-xs text-muted">recorded before riders confirmed handovers</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      <MatchBadge match={h.rider_match} />
      {h.rider_match === "mismatch" ? (
        <span className="text-danger-ink">
          Rider says {formatInr(h.rider_amount ?? 0)}{h.rider_store_ok === false ? ", not at this store" : ""}{h.rider_note ? `: "${h.rider_note}"` : ""}
        </span>
      ) : h.rider_match === "waiting" ? <span className="text-muted">the rider has not confirmed it yet</span> : <span className="text-muted">by the rider</span>}
      {h.checked_at ? <span className="text-muted">· checked by {h.checked_by}: {h.check_note}</span> : null}
    </span>
  );
}

/** Ops > Cash, admins: handovers that don't match (correct or mark checked) and those still waiting for the rider. */
/** only (needs build, 0178): "unconfirmed" leaves out the mismatches, for "Needs you today"'s link. */
export type CashOnly = "unconfirmed" | "over" | null;
export function CashNeedsLook({ storeId, only = null }: { storeId: string | null; only?: CashOnly }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: overviewKey(storeId), queryFn: () => cashApi.overview(storeId) });
  const [checking, setChecking] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const check = useMutation({
    mutationFn: (id: string) => {
      if (note.trim().length < 3) throw new Error("Write what you found (for example: counted the drawer, the store's record is right).");
      return cashApi.admin.checkHandover(id, note.trim());
    },
    onSuccess: () => { setChecking(null); setNote(""); setError(null); void qc.invalidateQueries({ queryKey: [CASH_KEY] }); },
    onError: (e) => setError(e instanceof Error && !("code" in e) && !describeCashError(e) ? e.message : cashError(e)),
  });
  const mism = only ? [] : q.data?.mismatches ?? [];
  const waiting = q.data?.waiting ?? [];
  const late = waiting.filter((w) => w.late);
  if (!mism.length && !late.length) return null;
  return (
    <Card title="Needs a look" sub="Nothing changes by itself: correct the store's record on the rider's day (Handovers, Correct), or mark it checked with what you found.">
      <div className="space-y-3 text-sm">
        {mism.length ? (
          <ul className="divide-y divide-line-soft rounded-lg border border-danger/30">
            {mism.map((m) => (
              <li key={m.id} className="space-y-2 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <MatchBadge match="mismatch" />
                  <span className="min-w-0 flex-1">
                    <b>{m.rider}</b> · {m.store} recorded {formatInr(m.amount)} on {fmtDate(m.created_at)} (received by {m.received_by});
                    the rider says <b>{formatInr(m.rider_amount)}</b>{m.rider_store_ok ? "" : ", and not at this store"}{m.rider_note ? `: "${m.rider_note}"` : ""}.
                    {m.corrections ? <span className="text-muted"> Corrected {m.corrections} time{m.corrections === 1 ? "" : "s"}.</span> : null}
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => { setChecking(checking === m.id ? null : m.id); setNote(""); setError(null); }}>{checking === m.id ? "Close" : "Mark checked"}</Button>
                </div>
                {checking === m.id ? (
                  <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); check.mutate(m.id); }}>
                    <div className="min-w-64 flex-1"><Field label="What you found" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Counted the drawer: the store's ₹2,000 is right" autoFocus /></div>
                    <Button type="submit" loading={check.isPending}>Mark checked</Button>
                    {error ? <p className="w-full text-sm text-danger-ink">{error}</p> : null}
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {late.length ? (
          <div>
            <p className="mb-1 text-xs text-muted">Handovers the rider has not confirmed in the app within {q.data?.rules.rider_handover_hours} hours.</p>
            <ul className="divide-y divide-line-soft rounded-lg border border-line">
              {late.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                  <MatchBadge match="waiting" />
                  <span className="min-w-0 flex-1"><b>{w.rider}</b> · {formatInr(w.amount)} at {w.store} · {fmtDate(w.created_at)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

/** Ops > Cash, admins: each rider's cash now; above the limit an admin may pause them (with a reason) and unpause. */
export function RiderCashCard({ only = null }: { only?: CashOnly }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: overviewKey(null), queryFn: () => cashApi.overview(null) });
  const [open, setOpen] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const done = () => { setOpen(null); setReason(""); setError(null); void qc.invalidateQueries({ queryKey: [CASH_KEY] }); void qc.invalidateQueries({ queryKey: ["console-alerts"] }); };
  const fail = (e: unknown) => setError(e instanceof Error && !("code" in e) && !describeCashError(e) ? e.message : cashError(e));
  const pause = useMutation({
    mutationFn: (riderId: string) => {
      if (reason.trim().length < 3) throw new Error("Write the reason: the rider sees it in the app.");
      return cashApi.admin.pause(riderId, reason.trim());
    },
    onSuccess: done,
    onError: fail,
  });
  const unpause = useMutation({ mutationFn: (riderId: string) => cashApi.admin.unpause(riderId, reason.trim() || null), onSuccess: done, onError: fail });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <p className="text-sm text-danger-ink">{cashError(q.error)}</p>;
  const riders = (q.data?.riders ?? []).filter((r) => only !== "over" || r.over);
  const limit = q.data?.rules.rider_cash_limit ?? 0;
  return (
    <Card
      title="Riders' cash now"
      sub={<>Cash each rider holds: everything collected minus everything handed over, across days and stores. Limit {formatInr(limit)}; above it you may pause the rider from delivering (no new orders; orders already with them carry on). Never paused by itself. <Link href="/riders/rules" className="font-semibold text-primary-ink">Limits and times</Link></>}
    >
      {!riders.length ? <p className="text-sm text-muted">No rider is holding cash.</p> : (
        <Table head={["Rider", "Holding", `Older than ${q.data?.rules.rider_handover_hours ?? ""} h`, ""]}>
          {riders.map((r) => (
            <tr key={r.rider_id} className="align-top">
              <td className="px-3 py-2">
                <span className="font-medium">{r.name}</span><span className="block text-xs text-muted">{r.phone ?? ""}</span>
                {r.paused ? <span className="mt-1 block text-xs text-danger-ink">Paused by {r.paused.by}, {fmtDate(r.paused.at)}: {r.paused.reason}</span> : null}
              </td>
              <td className={`px-3 py-2 font-semibold ${r.over ? "text-danger-ink" : ""}`}>{formatInr(r.held)}{r.over ? <span className="block text-xs font-normal">above the limit</span> : null}</td>
              <td className={`px-3 py-2 ${r.late > 0 ? "text-danger-ink" : "text-muted"}`}>{r.late > 0 ? formatInr(r.late) : "—"}</td>
              <td className="px-3 py-2 text-right">
                {r.paused || r.over ? (
                  <Button size="sm" variant={r.paused ? "secondary" : "ghost"} onClick={() => { setOpen(open === r.rider_id ? null : r.rider_id); setReason(""); setError(null); }}>
                    {open === r.rider_id ? "Close" : r.paused ? "Unpause" : "Pause from delivering"}
                  </Button>
                ) : null}
                {open === r.rider_id ? (
                  <form className="mt-2 flex flex-wrap items-end justify-end gap-2 text-left" onSubmit={(e) => { e.preventDefault(); (r.paused ? unpause : pause).mutate(r.rider_id); }}>
                    <div className="w-72"><Field label={r.paused ? "Note (optional)" : "Reason (the rider sees it)"} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={r.paused ? "e.g. Handed over at the store" : "e.g. Hand the cash over at the store, then call the admin"} autoFocus /></div>
                    <Button type="submit" loading={pause.isPending || unpause.isPending}>{r.paused ? "Unpause" : "Pause"}</Button>
                    {error ? <p className="w-full text-sm text-danger-ink">{error}</p> : null}
                  </form>
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

/** Ops > Cash: per store, received from riders, handed to the admin, still at the store; the store records handing cash to the admin, an admin confirms. */
export function StoreCashCard({ storeId, admin, only = null }: { storeId: string | null; admin: boolean; only?: CashOnly }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: overviewKey(storeId), queryFn: () => cashApi.overview(storeId) });
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [took, setTook] = useState("");
  const [tookNote, setTookNote] = useState("");
  const refresh = () => { void qc.invalidateQueries({ queryKey: [CASH_KEY] }); void qc.invalidateQueries({ queryKey: ["console-alerts"] }); };
  const fail = (e: unknown) => { setDone(null); setError(e instanceof Error && !("code" in e) && !describeCashError(e) ? e.message : cashError(e)); };
  const record = useMutation({
    mutationFn: () => {
      const p = correctedPaise(amount);
      if (!storeId) throw new Error("Choose your location first.");
      if (!p) throw new Error("Enter the amount handed to the admin in rupees.");
      return cashApi.recordStoreCash(storeId, p, note.trim() || null);
    },
    onSuccess: () => { setDone(`Recorded: ${formatInr(correctedPaise(amount) ?? 0)} handed to the admin. An admin confirms it.`); setAmount(""); setNote(""); setError(null); refresh(); },
    onError: fail,
  });
  const confirm = useMutation({
    mutationFn: (id: string) => {
      const p = correctedPaise(took);
      if (p === null) throw new Error("Enter the amount you took in rupees.");
      return cashApi.admin.confirmStoreCash(id, p, tookNote.trim() || null);
    },
    onSuccess: (r) => { setConfirming(null); setError(null); setDone(r.matches ? "Confirmed." : "Saved: it shows as \"Doesn't match\"."); refresh(); },
    onError: fail,
  });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <p className="text-sm text-danger-ink">{cashError(q.error)}</p>;
  const stores = (q.data?.stores ?? []).filter((s) => only !== "over" || s.over);
  const list = (q.data?.to_admin ?? []).filter((c) => only === "over" ? false : only === "unconfirmed" ? !c.admin_answered_at && c.late : true);
  const rules = q.data?.rules;
  const here = storeId ? stores.find((s) => s.store_id === storeId) : null;
  return (
    <Card
      title="Cash at the stores"
      sub={<>Rider cash each store received, handed to the admin (the admin collects in person and confirms what they took), and still at the store. Alerts: not handed within {rules?.store_handover_hours ?? "—"} hours, not confirmed in that time, or more than {formatInr(rules?.store_alert_amount ?? 0)} at a store.</>}
    >
      <div className="space-y-4 text-sm">
        {!stores.length ? <p className="text-muted">No rider cash received {storeId ? "at this location" : "yet"}.</p> : (
          <Table head={["Store", "Received from riders", "Handed to the admin", "Still at the store", ""]}>
            {stores.map((s) => (
              <tr key={s.store_id}>
                <td className="px-3 py-2 font-medium">{s.name}{s.code ? <span className="text-muted"> · {s.code}</span> : null}</td>
                <td className="px-3 py-2">{formatInr(s.received)}</td>
                <td className="px-3 py-2">{formatInr(s.handed)}{s.waiting ? <span className="block text-xs text-gold-ink">{formatInr(s.waiting)} not confirmed yet</span> : null}</td>
                <td className={`px-3 py-2 font-semibold ${s.over || s.late > 0 ? "text-danger-ink" : ""}`}>
                  {formatInr(s.at_store)}
                  {s.over ? <span className="block text-xs font-normal">above the alert amount</span> : null}
                  {s.late > 0 ? <span className="block text-xs font-normal">{formatInr(s.late)} older than {rules?.store_handover_hours} h</span> : null}
                </td>
                <td />
              </tr>
            ))}
          </Table>
        )}
        {storeId ? (
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); record.mutate(); }}>
            <div className="w-40"><Field label="Handed to the admin (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder={here ? (here.at_store / 100).toFixed(0) : undefined} /></div>
            <div className="min-w-48 flex-1"><Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Given to the admin at the store, 6 pm" /></div>
            <Button type="submit" variant="secondary" loading={record.isPending}>Record handed to the admin</Button>
          </form>
        ) : <p className="text-xs text-muted">Choose a location to record cash handed to the admin.</p>}
        {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        {done ? <p className="rounded-btn bg-mint px-3 py-2 text-sm text-mint-ink">{done}</p> : null}
        {list.length ? (
          <ul className="divide-y divide-line-soft rounded-lg border border-line">
            {list.map((c) => (
              <li key={c.id} className="space-y-2 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <MatchBadge match={c.match} />
                  <span className="min-w-0 flex-1">
                    <b>{c.store}</b> handed <b>{formatInr(c.amount)}</b> to the admin · {fmtDate(c.recorded_at)} by {c.recorded_by}{c.note ? ` · ${c.note}` : ""}
                    {c.admin_answered_at ? (
                      <span className={c.match === "mismatch" ? "block text-danger-ink" : "block text-muted"}>
                        {c.admin_by} took {formatInr(c.admin_amount ?? 0)} ({fmtDate(c.admin_answered_at)}){c.admin_note ? `: ${c.admin_note}` : ""}
                      </span>
                    ) : c.late ? <span className="block text-danger-ink">Not confirmed within {rules?.store_handover_hours} hours.</span> : null}
                  </span>
                  {admin && !c.admin_answered_at && !c.mine ? (
                    <Button size="sm" variant={confirming === c.id ? "ghost" : "secondary"} onClick={() => { setConfirming(confirming === c.id ? null : c.id); setTook((c.amount / 100).toFixed(2)); setTookNote(""); setError(null); setDone(null); }}>
                      {confirming === c.id ? "Close" : "I took it"}
                    </Button>
                  ) : admin && !c.admin_answered_at ? <span className="text-xs text-muted">you recorded it: another admin confirms</span> : null}
                </div>
                {confirming === c.id ? (
                  <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); confirm.mutate(c.id); }}>
                    <div className="w-40"><Field label="I took (₹)" value={took} onChange={(e) => setTook(e.target.value)} inputMode="decimal" autoFocus /></div>
                    <div className="min-w-48 flex-1"><Field label="Note (needed if the amount differs)" value={tookNote} onChange={(e) => setTookNote(e.target.value)} /></div>
                    <Button type="submit" loading={confirm.isPending}>Confirm</Button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Card>
  );
}

type RuleKey = "rider_cash_limit" | "store_alert_amount" | "rider_handover_hours" | "store_handover_hours";
const RULE_ROWS: { key: RuleKey; label: string; money: boolean; hint: string }[] = [
  { key: "rider_cash_limit", label: "Rider cash limit", money: true, hint: "Above it the admins get an alert and may pause the rider from delivering (Ops > Cash). Never paused by itself." },
  { key: "rider_handover_hours", label: "Rider hands cash to a store within", money: false, hint: "Hours from collecting it. The rider also confirms each handover in the app within this time. Later: an alert to the admins." },
  { key: "store_handover_hours", label: "Store hands rider cash to the admin within", money: false, hint: "Hours from receiving it. The admin also confirms taking it within this time. Later: an alert to the admins." },
  { key: "store_alert_amount", label: "Alert when a store's uncollected cash passes", money: true, hint: "No limit at the store: only an alert to the admins." },
];

/** Riders > Delivery rules > Cash: the rider cash limit, the store alert amount and the two handover times. */
export function CashRulesCard({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: [CASH_KEY, "rules"], queryFn: cashApi.admin.rules, enabled: admin });
  const [edit, setEdit] = useState<Record<RuleKey, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const patch: Partial<CashRules> = {};
      for (const r of RULE_ROWS) {
        const t = (edit?.[r.key] ?? "").trim();
        if (r.money) {
          const p = correctedPaise(t);
          if (!p) throw new Error(`Enter ${r.label.toLowerCase()} in rupees.`);
          patch[r.key] = p;
        } else {
          const n = Number(t);
          if (!t || !Number.isInteger(n)) throw new Error("Enter the hours as whole numbers.");
          patch[r.key] = n;
        }
      }
      return cashApi.admin.setRules(patch);
    },
    onSuccess: (r) => { qc.setQueryData([CASH_KEY, "rules"], r); void qc.invalidateQueries({ queryKey: [CASH_KEY] }); setEdit(null); setError(null); },
    onError: (e) => setError(e instanceof Error && !("code" in e) && !describeCashError(e) ? e.message : cashError(e)),
  });
  if (!admin) return null;
  const r = rules.data;
  const shown = (row: (typeof RULE_ROWS)[number]) => (r ? (row.money ? formatInr(r[row.key]) : `${r[row.key]} hours`) : "");
  return (
    <Card title="Rider cash" actions={r && !edit ? <Button size="sm" variant="secondary" onClick={() => setEdit(Object.fromEntries(RULE_ROWS.map((x) => [x.key, x.money ? String(r[x.key] / 100) : String(r[x.key])])) as Record<RuleKey, string>)}>Change</Button> : null}>
      {rules.isLoading ? <Spinner /> : rules.error ? <p className="text-sm text-danger-ink">{cashError(rules.error)}</p> : r ? (
        <div className="space-y-3">
          {RULE_ROWS.map((row) => (
            <div key={row.key}>
              {edit ? (
                <Field label={`${row.label} (${row.money ? "₹" : "hours"})`} value={edit[row.key]} inputMode={row.money ? "decimal" : "numeric"} onChange={(e) => setEdit({ ...edit, [row.key]: e.target.value })} />
              ) : (
                <p className="text-sm"><span className="text-muted">{row.label}: </span><span className="font-semibold">{shown(row)}</span></p>
              )}
              <p className="text-xs text-muted">{row.hint}</p>
            </div>
          ))}
          {edit ? (
            <div className="flex gap-3">
              <Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
              <Button variant="ghost" onClick={() => { setEdit(null); setError(null); }}>Cancel</Button>
            </div>
          ) : r.updated_by_name ? <p className="text-xs text-muted">Last changed by {r.updated_by_name}{r.updated_at ? `, ${fmtDate(r.updated_at)}` : ""}.</p> : null}
          {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        </div>
      ) : null}
      <SettingChanges setting="cash_rules" />
    </Card>
  );
}

/** Dashboard > Alerts (admins): the cash alerts; each closes by itself once the cash is handed over or confirmed. */
export function CashAlerts({ alerts, onSeen, busy }: { alerts: ConsoleAlert[]; onSeen: (id: string) => void; busy: boolean }) {
  const cash = (alerts as (Omit<ConsoleAlert, "kind"> & { kind: string })[]).filter((a) => a.kind === "cash");
  if (!cash.length) return null;
  return (
    <div>
      <p className="mb-1 text-xs text-muted">
        Rider cash: handovers not done or not confirmed in time, riders above the limit, stores above their alert amount. Each closes by itself once settled.{" "}
        <Link href="/ops/cash" className="font-semibold text-primary-ink">Cash and UPI</Link>
      </p>
      <ul className="divide-y divide-line-soft rounded-lg border border-danger/30 bg-danger-tint">
        {cash.map((a) => (
          <li key={a.id} className={`flex flex-wrap items-center gap-2 px-3 py-1.5 ${a.seen_at ? "opacity-60" : ""}`}>
            <span className="min-w-0 flex-1">{cashAlertText(String(a.details.what ?? ""), a.details, formatInr)}</span>
            {a.seen_at ? <span className="text-xs text-muted">seen</span> : <Button size="sm" variant="ghost" loading={busy} onClick={() => onSeen(a.id)}>Seen</Button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
