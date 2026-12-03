"use client";

import { DOOR_EVENT_LABEL, DUES_PAID_VIA_LABEL, DUES_REASON_LABEL, DUES_STATUS_LABEL, describeDoorError, mapLink, penaltyLines, type DoorRules, type PenaltyPreview } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { Button, Card, Checkbox, Field, fmtDate, fmtTime } from "@/components/ui";
import { door } from "@/lib/api";
import { formatInr } from "@ration/shared";
import { SettingChanges } from "./setting-changes";

/**
 * At the door (0073, owner's point 29) and rider help (point 77) in Console 1, and so in Console 2.
 * Fixed rules the team sets here; nothing is AI. The record at the door is the proof support reads
 * before a customer is charged a penalty.
 */

// ---------------------------------------------------------------------------------------------
// SOS alerts: a banner on every Console page for admins while any alert is open.
// ---------------------------------------------------------------------------------------------
export function SosBanner() {
  const qc = useQueryClient();
  const alerts = useQuery({ queryKey: ["sos-alerts"], queryFn: () => door.admin.sos(true), refetchInterval: 15_000, refetchIntervalInBackground: true });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const handle = useMutation({
    mutationFn: (id: string) => door.admin.handleSos(id, notes[id]),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["sos-alerts"] }),
    onError: (e) => alert(describeDoorError(e)),
  });
  const open = alerts.data ?? [];
  if (!open.length) return null;
  return (
    <div className="space-y-2 border-b-4 border-danger-ink bg-danger px-4 py-3 text-on-primary" role="alert">
      {open.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center gap-3 text-sm">
          <span className="rounded-tag bg-card px-2 py-0.5 text-xs font-bold uppercase text-danger-ink">Emergency</span>
          <b>{a.rider ?? "A rider"}</b>
          {a.rider_phone ? <a href={`tel:+${a.rider_phone}`} className="underline">{a.rider_phone}</a> : null}
          <span>pressed emergency at {fmtTime(a.created_at)}</span>
          {a.order_id ? <Link href={`/orders/${a.order_id}`} className="underline">Order #{a.order_number}{a.store ? ` · ${a.store}` : ""}</Link> : <span>no open order</span>}
          {a.live_lat !== null && a.live_lng !== null ? (
            <a href={mapLink(a.live_lat, a.live_lng)} target="_blank" rel="noreferrer" className="font-semibold underline">Live location{a.live_at ? ` (${fmtTime(a.live_at)})` : ""}</a>
          ) : null}
          {a.lat !== null && a.lng !== null ? <a href={mapLink(a.lat, a.lng)} target="_blank" rel="noreferrer" className="underline">Where they pressed it</a> : null}
          <input
            value={notes[a.id] ?? ""}
            onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })}
            placeholder="What was done (optional)"
            className="h-8 min-w-48 flex-1 rounded-lg border-0 px-2 text-ink"
            aria-label="What was done"
          />
          <Button size="sm" variant="secondary" loading={handle.isPending && handle.variables === a.id} onClick={() => handle.mutate(a.id)}>Mark handled</Button>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Settings: Delivery rules > At the door.
// ---------------------------------------------------------------------------------------------
type NumKey = "radius_m" | "location_fresh_min" | "wait_min" | "wait_calls" | "b2b_wait_min" | "b2b_wait_calls" | "code_cash_above" | "code_any_above" | "code_tries" | "packing_cost" | "gateway_fee_pct" | "cod_off_years";
type Row = { key: NumKey | "support_phone" | "emergency_phone"; label: string; unit?: string; money?: boolean };
const RULE_GROUPS: { title: string; hint: string; rows: Row[] }[] = [
  {
    title: "Arriving and waiting",
    hint: "Arrived and Delivered work only this close to the customer's pin. Customer not answering opens only after the wait and the calls, from Arrived.",
    rows: [
      { key: "radius_m", label: "Distance from the pin", unit: "m" },
      { key: "location_fresh_min", label: "Rider's location counts for", unit: "min" },
      { key: "wait_min", label: "Wait, 10-minute and 2-day orders", unit: "min" },
      { key: "wait_calls", label: "Calls, 10-minute and 2-day orders" },
      { key: "b2b_wait_min", label: "Wait, B2B orders", unit: "min" },
      { key: "b2b_wait_calls", label: "Calls, B2B orders" },
    ],
  },
  {
    title: "Delivery code",
    hint: "The rider enters the customer's 4-digit code for these orders, and for any delivery away from the pin.",
    rows: [
      { key: "code_cash_above", label: "Cash orders over", unit: "₹", money: true },
      { key: "code_any_above", label: "Any order over", unit: "₹", money: true },
      { key: "code_tries", label: "Wrong codes before it locks" },
    ],
  },
  {
    title: "Penalty and cash on delivery",
    hint: "Not reachable or refused: delivery fee + carry bags and small cart fee + the rider's pay for the trip + packing material + the gateway fee (online payments). Kept from a prepaid refund; for cash orders, owed as dues. Open dues turn cash on delivery off.",
    rows: [
      { key: "packing_cost", label: "Packing material per order", unit: "₹", money: true },
      { key: "gateway_fee_pct", label: "Gateway fee on online payments", unit: "%" },
      { key: "cod_off_years", label: "A penalty counts for", unit: "years" },
    ],
  },
  {
    title: "Rider help",
    hint: "What the delivery app dials. Support: empty uses the company's support number.",
    rows: [
      { key: "support_phone", label: "Support number" },
      { key: "emergency_phone", label: "Emergency number" },
    ],
  },
];

const shownRule = (r: DoorRules, row: Row): string => {
  const v = r[row.key];
  if (row.money) return ((v as number) / 100).toString();
  return v === null || v === undefined ? "" : String(v);
};

export function DoorRulesCard({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ["door-rules"], queryFn: door.admin.rules });
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (patch: Partial<DoorRules>) => door.admin.setRules(patch),
    onSuccess: (r) => { qc.setQueryData(["door-rules"], r); setEdit(null); setError(null); setDone("Saved."); },
    onError: (e) => { setDone(null); setError(describeDoorError(e)); },
  });
  const r = rules.data;
  if (!r) return rules.error ? <p className="text-sm text-danger-ink">{describeDoorError(rules.error)}</p> : null;
  const submit = () => {
    if (!edit) return;
    const patch: Record<string, number | string | null> = {};
    for (const g of RULE_GROUPS) for (const row of g.rows) {
      const v = (edit[row.key] ?? "").trim();
      if (row.key === "support_phone" || row.key === "emergency_phone") {
        patch[row.key] = v || (row.key === "support_phone" ? null : v);
        continue;
      }
      if (v === "" || !Number.isFinite(Number(v))) return setError("Enter every value as a number.");
      patch[row.key] = row.money ? Math.round(Number(v) * 100) : Number(v);
    }
    save.mutate(patch as Partial<DoorRules>);
  };
  return (
    <Card title="At the door" actions={admin && !edit ? <Button size="sm" variant="secondary" onClick={() => { setDone(null); setEdit(Object.fromEntries(RULE_GROUPS.flatMap((g) => g.rows.map((row) => [row.key, shownRule(r, row)])))); }}>Change</Button> : null}>
      <div className="space-y-4">
        <div>
          <Checkbox label="Every B2B order needs the delivery code" checked={r.code_b2b} disabled={!admin || save.isPending} onChange={(e) => save.mutate({ code_b2b: e.target.checked })} />
        </div>
        {RULE_GROUPS.map((g) => (
          <div key={g.title}>
            <h3 className="text-sm font-semibold">{g.title}</h3>
            <p className="mb-2 text-xs text-muted">{g.hint}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {g.rows.map((row) => (
                <div key={row.key}>
                  {edit ? (
                    <Field label={`${row.label}${row.unit ? ` (${row.unit})` : ""}`} value={edit[row.key] ?? ""} inputMode={row.key.endsWith("_phone") ? "tel" : "decimal"} onChange={(e) => setEdit({ ...edit, [row.key]: e.target.value })} />
                  ) : (
                    <p className="text-sm">
                      <span className="text-muted">{row.label}: </span>
                      <span className="font-semibold">
                        {row.key === "support_phone" && !r.support_phone ? `Company number${r.brand_support_phone ? ` (${r.brand_support_phone})` : " (not set)"}` : `${row.money ? "₹" : ""}${shownRule(r, row)}${row.unit && !row.money ? ` ${row.unit}` : ""}`}
                      </span>
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
        {edit ? (
          <div className="flex gap-3">
            <Button loading={save.isPending} onClick={submit}>Save</Button>
            <Button variant="ghost" onClick={() => { setEdit(null); setError(null); }}>Cancel</Button>
          </div>
        ) : null}
        {r.updated_by_name ? <p className="text-xs text-muted">Last changed by {r.updated_by_name}{r.updated_at ? `, ${fmtDate(r.updated_at)}` : ""}.</p> : null}
        {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        {done ? <p className="text-sm text-mint-ink">{done}</p> : null}
      </div>
      <SettingChanges setting="door_rules" />
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// The order page: what happened at the door.
// ---------------------------------------------------------------------------------------------
export function OrderDoorCard({ orderId, admin, onChanged }: { orderId: string; admin: boolean; onChanged: () => void }) {
  const qc = useQueryClient();
  const d = useQuery({ queryKey: ["order-door", orderId], queryFn: () => door.admin.order(orderId), refetchInterval: 30_000 });
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["order-door", orderId] }); onChanged(); };
  const ask = useDialog();
  const override = useMutation({ mutationFn: () => door.admin.codeOverride(orderId, note.trim()), onSuccess: () => { setNote(""); setError(null); refresh(); }, onError: (e) => setError(describeDoorError(e)) });
  const clear = useMutation({ mutationFn: () => door.admin.clearFlag(orderId, note.trim()), onSuccess: () => { setNote(""); setError(null); refresh(); }, onError: (e) => setError(describeDoorError(e)) });
  const s = d.data;
  if (!s) return null;
  const open = !["delivered", "cancelled", "refunded"].includes(s.status);
  const flaggedOpen = !!s.flagged_at && !s.flag_cleared_at;
  if (!s.events.length && !open && !s.dues) return null;
  return (
    <Card title="At the door">
      <div className="space-y-2 text-sm">
        {flaggedOpen ? <p className="rounded-btn bg-danger-tint p-2 font-semibold text-danger-ink">Delivered away from the pin{s.delivered_m !== null ? ` (${s.delivered_m} m)` : " (no location)"}: “{s.away_reason}”</p> : null}
        <p className="text-muted">
          {s.code_required ? "Needs the delivery code." : "No delivery code needed at the door."} Wait {s.wait_min} min and {s.calls_needed} calls before giving up.
          {s.code_override ? ` Admin let it go without the code${s.record?.override_by_name ? ` (${s.record.override_by_name})` : ""}.` : ""}
          {s.code_locked ? " The code is locked after wrong tries." : ""}
        </p>
        {s.proof ? <p><b>Proof:</b> {s.proof}</p> : null}
        {s.events.length ? (
          <ol className="space-y-0.5 border-l-2 border-line-soft pl-3">
            {s.events.map((e, i) => (
              <li key={i}>
                <span className="text-muted">{fmtDate(e.at)}</span> · {DOOR_EVENT_LABEL[e.kind] ?? e.kind}
                {e.distance_m !== null ? ` · ${e.distance_m} m from the pin` : e.kind === "call" || e.kind.startsWith("delivered") ? " · no location" : ""}
                {e.by && !["call", "arrived"].includes(e.kind) ? ` · ${e.by}` : ""}
                {e.note ? ` · “${e.note}”` : ""}
                {e.lat !== null && e.lng !== null ? <> · <a href={mapLink(e.lat, e.lng)} target="_blank" rel="noreferrer" className="text-primary-ink">map</a></> : null}
              </li>
            ))}
          </ol>
        ) : null}
        {s.dues ? (
          <p>
            <b>Penalty {formatInr(s.dues.amount)}</b> ({DUES_REASON_LABEL[s.dues.reason].toLowerCase()}): {formatInr(s.dues.from_refund)} kept from the refund
            {s.dues.owed > 0 ? `, ${formatInr(s.dues.owed)} dues ${DUES_STATUS_LABEL[s.dues.status].toLowerCase()}${s.dues.paid_via ? ` (${DUES_PAID_VIA_LABEL[s.dues.paid_via]})` : ""}` : ""}. <Link href="/orders/door" className="text-primary-ink">Dues</Link>
          </p>
        ) : null}
        {s.cod_blocked ? <p className="text-xs text-danger-ink">This customer has open dues: cash on delivery is off for them.</p> : null}
        {(admin && open && !s.code_override) || flaggedOpen ? (
          <div className="space-y-2 border-t border-line-soft pt-2">
            <Field label="Reason" value={note} onChange={(e) => setNote(e.target.value)} placeholder={flaggedOpen ? "e.g. Called the customer: they have it" : "e.g. Customer lost the code, checked on a call"} />
            <div className="flex flex-wrap gap-2">
              {admin && open && !s.code_override ? <Button size="sm" variant="secondary" loading={override.isPending} disabled={!note.trim()} onClick={async () => { if (await ask.confirm({ title: "Let the rider deliver this order without the code?", body: "It is logged under you.", confirmLabel: "Deliver without the code" })) override.mutate(); }}>Deliver without the code</Button> : null}
              {flaggedOpen ? <Button size="sm" variant="secondary" loading={clear.isPending} disabled={!note.trim()} onClick={() => clear.mutate()}>Clear the flag</Button> : null}
            </div>
          </div>
        ) : null}
        {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
      </div>
    </Card>
  );
}

/** The penalty in a failed-delivery request (Approvals and the ticket). */
export function PenaltyFacts({ penalty, door: proof }: { penalty?: PenaltyPreview; door?: string | null }) {
  if (!penalty) return null;
  if (!penalty.applies) {
    return (
      <p className="text-xs text-muted">
        No penalty: {penalty.why === "no_wait" ? "the rider did not record the wait and the calls at the door" : penalty.why === "no_arrival" ? "the rider did not record arriving at the door" : "only for not reachable or refused"}.
      </p>
    );
  }
  return (
    <div className="space-y-1 text-sm">
      <p><b>Penalty {formatInr(penalty.total)}</b>: {penaltyLines(penalty).map((l) => `${l.label.toLowerCase()} ${formatInr(l.amount)}`).join(" + ")}</p>
      <p className="text-xs text-muted">
        {penalty.from_refund > 0 ? `${formatInr(penalty.from_refund)} kept from the refund` : "Nothing paid in advance"}
        {penalty.owed > 0 ? `; ${formatInr(penalty.owed)} owed as dues (cash on delivery off until paid)` : ""}. Worked out again at approval.
      </p>
      {proof ? <p className="text-xs text-muted">At the door: {proof}</p> : null}
    </div>
  );
}
