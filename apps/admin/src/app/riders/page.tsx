"use client";

import {
  PAY_METHOD_LABEL, TAB_ENTRY_LABEL, VEHICLE_LABEL, VOID_REASON_LABEL, createRiderTabsApi, describeRiderTabError,
  type RiderPayMethod, type RiderPayRates, type RiderTabEntryKind, type RiderTabRow, type RiderVehicle,
} from "@ration/api";
import { formatInr, formatIndiaDay, indiaDay, indiaDaysAgo } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { RiderWorkCard } from "@/components/rider-work";
import { RetripsCard, RiderHistoryCard } from "@/components/riders-app";
import { EmptyState, LinkButton, PageHead } from "@/components/page-head";
import { Button, Card, Field, Select, Spinner, Table, fmtDate, rupees, toPaise } from "@/components/ui";
import { SettingChanges } from "@/components/setting-changes";
import { describeError } from "@/lib/api";
import { supabase } from "@/lib/supabase";

const tabs = createRiderTabsApi(supabase);
const tabError = (e: unknown) => describeRiderTabError(e) ?? describeError(e);
/** YYYY-MM-DD in India time. */
const todayIst = () => indiaDay();
const fmtDay = (d: string) => formatIndiaDay(d);
const money = (paise: number) => (paise < 0 ? `-${formatInr(-paise)}` : formatInr(paise));

type RateKey = Exclude<keyof RiderPayRates, "updated_at" | "updated_by_name">;
const RATE_ROWS: [RiderVehicle, string][] = [["own", "Own bike"], ["company", "RATION bike (we pay fuel)"]];

/** The pay rates: per drop, per km and the minimum for each bike, and the road factor. */
function RatesCard() {
  const qc = useQueryClient();
  const rates = useQuery({ queryKey: ["rider-pay-rates"], queryFn: tabs.rates });
  const [edit, setEdit] = useState<Record<RateKey, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      if (!edit) throw new Error("Nothing to save");
      const n = (k: RateKey) => {
        const v = edit[k].trim();
        if (v === "" || !Number.isFinite(Number(v)) || Number(v) < 0) throw new Error("Enter every rate as a number, 0 or more.");
        return k === "road_factor" ? Number(v) : toPaise(v);
      };
      return tabs.setRates({
        own_per_drop: n("own_per_drop"), own_per_km: n("own_per_km"), own_minimum: n("own_minimum"),
        company_per_drop: n("company_per_drop"), company_per_km: n("company_per_km"), company_minimum: n("company_minimum"),
        road_factor: n("road_factor"),
      });
    },
    onSuccess: (r) => { qc.setQueryData(["rider-pay-rates"], r); setEdit(null); setError(null); },
    onError: (e) => setError(e instanceof Error && !("code" in e) ? e.message : tabError(e)),
  });
  const r = rates.data;
  const start = () => r && setEdit({
    own_per_drop: rupees(r.own_per_drop), own_per_km: rupees(r.own_per_km), own_minimum: rupees(r.own_minimum),
    company_per_drop: rupees(r.company_per_drop), company_per_km: rupees(r.company_per_km), company_minimum: rupees(r.company_minimum),
    road_factor: String(r.road_factor),
  });
  return (
    <Card title="Pay rates" actions={r && !edit ? <Button size="sm" variant="secondary" onClick={start}>Change rates</Button> : null}>
      {rates.isLoading ? <Spinner /> : rates.error ? <p className="text-sm text-danger-ink">{tabError(rates.error)}</p> : r ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Pay for a delivery = per drop + per km, never less than the minimum, plus the customer&apos;s tip. Distance is the straight line from the
            location to the customer&apos;s pin × the road factor; the per-km rate covers the ride back. A change reaches deliveries allotted from then on;
            lines already on a tab keep their rates.
          </p>
          <Table head={["Bike", "Per drop (₹)", "Per km (₹)", "Minimum (₹)"]}>
            {RATE_ROWS.map(([v, label]) => (
              <tr key={v}>
                <td className="px-3 py-2 font-medium">{label}</td>
                {(["per_drop", "per_km", "minimum"] as const).map((f) => {
                  const k = `${v}_${f}` as RateKey;
                  return (
                    <td key={k} className="px-3 py-2">
                      {edit ? <Field aria-label={`${label} ${f.replace("_", " ")}`} value={edit[k]} inputMode="decimal" onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /> : formatInr(r[k])}
                    </td>
                  );
                })}
              </tr>
            ))}
          </Table>
          <div className="flex flex-wrap items-end gap-3">
            {edit ? (
              <>
                <div className="w-40"><Field label="Road factor" value={edit.road_factor} inputMode="decimal" onChange={(e) => setEdit({ ...edit, road_factor: e.target.value })} /></div>
                <Button loading={save.isPending} onClick={() => save.mutate()}>Save rates</Button>
                <Button variant="ghost" onClick={() => { setEdit(null); setError(null); }}>Cancel</Button>
              </>
            ) : (
              <p className="text-sm">Road factor <span className="font-semibold">{r.road_factor}</span>
                {r.updated_by_name ? <span className="text-muted"> · last changed by {r.updated_by_name}{r.updated_at ? `, ${fmtDate(r.updated_at)}` : ""}</span> : null}</p>
            )}
          </div>
          {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        </div>
      ) : null}
      <SettingChanges setting="rider_pay" />
    </Card>
  );
}

/** Record a payment made in person, a bonus or a deduction. */
function RecordForm({ rider, onDone }: { rider: RiderTabRow; onDone: (msg: string) => void }) {
  const [kind, setKind] = useState<RiderTabEntryKind>("payment");
  const [amount, setAmount] = useState(rider.balance > 0 ? rupees(rider.balance) : "");
  const [method, setMethod] = useState<RiderPayMethod>("cash");
  const [paidOn, setPaidOn] = useState(todayIst);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      if (!(toPaise(amount) > 0)) throw new Error("Enter the amount in rupees.");
      if (kind !== "payment" && !note.trim()) throw new Error("Write a short note saying why.");
      return tabs.record(rider.rider_id, kind, toPaise(amount), { method, paidOn, note });
    },
    onSuccess: () => onDone(`${TAB_ENTRY_LABEL[kind]} of ${formatInr(toPaise(amount))} recorded for ${rider.name ?? "the rider"}.`),
    onError: (e) => setError(e instanceof Error && !("code" in e) ? e.message : tabError(e)),
  });
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="w-40">
        <Select label="What" value={kind} onChange={(e) => setKind(e.target.value as RiderTabEntryKind)}>
          <option value="payment">Paid to rider</option>
          <option value="bonus">Bonus</option>
          <option value="deduction">Deduction</option>
        </Select>
      </div>
      <div className="w-32"><Field label="Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></div>
      {kind === "payment" ? (
        <div className="w-36">
          <Select label="How" value={method} onChange={(e) => setMethod(e.target.value as RiderPayMethod)}>
            {(Object.keys(PAY_METHOD_LABEL) as RiderPayMethod[]).map((m) => <option key={m} value={m}>{PAY_METHOD_LABEL[m]}</option>)}
          </Select>
        </div>
      ) : null}
      <div className="w-40"><Field label="Date" type="date" value={paidOn} max={todayIst()} onChange={(e) => setPaidOn(e.target.value)} /></div>
      <div className="min-w-48 flex-1"><Field label={kind === "payment" ? "Note (optional)" : "Why"} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></div>
      <Button type="submit" loading={save.isPending}>Record</Button>
      {error ? <p className="w-full text-sm text-danger-ink">{error}</p> : null}
    </form>
  );
}

/** One rider's tab: totals, record form, deliveries and entries in a period. */
function RiderTabPanel({ rider, onChanged }: { rider: RiderTabRow; onChanged: () => void }) {
  const qc = useQueryClient();
  const [from, setFrom] = useState(() => indiaDaysAgo(30));
  const [to, setTo] = useState(todayIst);
  const [done, setDone] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const key = ["rider-tab", rider.rider_id, from, to];
  const tab = useQuery({ queryKey: key, queryFn: () => tabs.tab(rider.rider_id, from, to) });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["rider-tab", rider.rider_id] }); onChanged(); };
  const cancel = useMutation({
    mutationFn: (id: string) => tabs.cancelEntry(id, reason),
    onSuccess: () => { setCancelling(null); setReason(""); setDone("Entry cancelled."); refresh(); },
  });
  const s = tab.data?.summary;
  return (
    <div className="space-y-4">
      {s ? (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Owed now", money(s.balance), s.balance > 0 ? "text-danger-ink" : "text-mint-ink"],
            ["Earned", `${formatInr(s.earned)} · ${s.earned_count}`, ""],
            ["Of which tips", formatInr(s.tips), ""],
            ["Pending", `${formatInr(s.pending)} · ${s.pending_count}`, ""],
            ["Bonuses − deductions", money(s.bonuses - s.deductions), ""],
            ["Paid", `${formatInr(s.paid)}${s.last_paid_on ? ` · last ${fmtDay(s.last_paid_on)}` : ""}`, ""],
          ].map(([label, value, tone]) => (
            <div key={label} className="rounded-lg border border-line bg-card px-3 py-2">
              <p className="text-xs text-muted">{label}</p>
              <p className={`font-semibold ${tone}`}>{value}</p>
            </div>
          ))}
        </div>
      ) : null}
      <p className="text-xs text-muted">Owed now = earned + bonuses − deductions − paid (all time). Pending deliveries count once delivered. Cash the rider collects at the door is not on the tab: it is handed in on the <Link className="underline" href="/ops/cash">Cash and UPI</Link> page.</p>
      {done ? <p className="rounded-btn bg-mint px-3 py-2 text-sm text-mint-ink">{done}</p> : null}
      <Card title="Record a payment, bonus or deduction">
        <RecordForm key={rider.balance} rider={rider} onDone={(msg) => { setDone(msg); refresh(); }} />
      </Card>
      <div className="grid gap-3 sm:grid-cols-2 lg:w-1/2">
        <Field label="From" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        <Field label="To" type="date" value={to} max={todayIst()} onChange={(e) => setTo(e.target.value)} />
      </div>
      {tab.isLoading ? <Spinner /> : tab.error ? <p className="text-sm text-danger-ink">{tabError(tab.error)}</p> : tab.data ? (
        <>
          <h3 className="font-semibold">Deliveries</h3>
          {tab.data.lines.length ? (
            <Table head={["Order", "When", "Status", "Bike", "Km", "Per drop", "Km pay", "Pay", "Tip", "Total"]}>
              {tab.data.lines.map((l) => (
                <tr key={l.id} className={l.status === "void" ? "text-muted line-through" : ""}>
                  <td className="px-3 py-2"><Link className="font-medium underline" href={`/orders/${l.order_id}`}>{l.order_number}</Link><span className="block text-xs text-muted">{l.store_name ?? ""}</span></td>
                  <td className="px-3 py-2 text-sm">{fmtDate(l.earned_at ?? l.allotted_at)}</td>
                  <td className="px-3 py-2 text-sm">{l.status === "earned" ? "Earned" : l.status === "pending" ? "Pending" : <span title={VOID_REASON_LABEL[l.void_reason ?? ""] ?? ""}>Not counted · {VOID_REASON_LABEL[l.void_reason ?? ""] ?? l.void_reason}</span>}</td>
                  <td className="px-3 py-2 text-sm">{VEHICLE_LABEL[l.vehicle]}</td>
                  <td className="px-3 py-2">{l.km}</td>
                  <td className="px-3 py-2">{formatInr(l.drop_pay)}</td>
                  <td className="px-3 py-2">{formatInr(l.km_pay)}</td>
                  <td className="px-3 py-2" title={l.pay > l.drop_pay + l.km_pay ? "Raised to the minimum" : undefined}>{formatInr(l.pay)}{l.pay > l.drop_pay + l.km_pay ? " (min)" : ""}</td>
                  <td className="px-3 py-2">{formatInr(l.tip)}</td>
                  <td className="px-3 py-2 font-semibold">{formatInr(l.amount)}</td>
                </tr>
              ))}
            </Table>
          ) : <p className="text-sm text-muted">No deliveries in this period.</p>}
          <h3 className="font-semibold">Payments, bonuses and deductions</h3>
          {tab.data.entries.length ? (
            <Table head={["Date", "What", "Amount", "How", "Note", "Recorded by", ""]}>
              {tab.data.entries.map((e) => (
                <tr key={e.id} className={e.cancelled_at ? "text-muted" : ""}>
                  <td className="px-3 py-2 text-sm">{fmtDay(e.paid_on)}</td>
                  <td className="px-3 py-2 text-sm">{TAB_ENTRY_LABEL[e.kind]}</td>
                  <td className={`px-3 py-2 font-semibold ${e.cancelled_at ? "line-through" : ""}`}>{e.kind === "bonus" ? "+" : "−"}{formatInr(e.amount)}</td>
                  <td className="px-3 py-2 text-sm">{e.method ? PAY_METHOD_LABEL[e.method] : ""}</td>
                  <td className="px-3 py-2 text-sm">{e.note ?? ""}{e.cancelled_at ? <span className="block text-xs">Cancelled by {e.cancelled_by_name ?? "an admin"}: {e.cancel_reason}</span> : null}</td>
                  <td className="px-3 py-2 text-sm">{e.created_by_name ?? ""}</td>
                  <td className="px-3 py-2 text-right">
                    {e.cancelled_at ? null : cancelling === e.id ? (
                      <form className="flex items-end gap-2" onSubmit={(ev) => { ev.preventDefault(); if (reason.trim()) cancel.mutate(e.id); }}>
                        <Field aria-label="Why cancel" placeholder="Why (e.g. recorded twice)" value={reason} maxLength={300} onChange={(ev) => setReason(ev.target.value)} />
                        <Button size="sm" type="submit" variant="danger" loading={cancel.isPending} disabled={!reason.trim()}>Cancel entry</Button>
                        <Button size="sm" type="button" variant="ghost" onClick={() => setCancelling(null)}>Keep</Button>
                      </form>
                    ) : <Button size="sm" variant="ghost" onClick={() => { setCancelling(e.id); setReason(""); }}>Cancel…</Button>}
                  </td>
                </tr>
              ))}
            </Table>
          ) : <p className="text-sm text-muted">Nothing recorded in this period.</p>}
          {cancel.error ? <p className="text-sm text-danger-ink">{tabError(cancel.error)}</p> : null}
        </>
      ) : null}
    </div>
  );
}

export default function RidersPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["rider-tabs"], queryFn: tabs.list });
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const vehicle = useMutation({
    mutationFn: ({ id, v }: { id: string; v: RiderVehicle }) => tabs.setVehicle(id, v),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["rider-tabs"] }); void qc.invalidateQueries({ queryKey: ["rider-tab"] }); },
    onError: (e) => setError(tabError(e)),
  });
  const rows = list.data ?? [];
  const selected = rows.find((r) => r.rider_id === open) ?? null;
  const owed = rows.reduce((t, r) => t + Math.max(0, r.balance), 0);
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Riders"]} title="Riders and tabs" sub={<>What each RATION rider has earned and been paid. A delivery goes on the rider&apos;s tab when it is allotted to them (pending) and counts once
          delivered, or failed at the door. Pay riders in person, then record it here. A B2B shop&apos;s own delivery partners have no tab.</>} />
      {/* Mockup: what is owed first (the riders' table and the open tab), then re-trips, then rates and vehicles side by side. */}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      {list.isLoading ? <Spinner /> : list.error ? <p className="text-sm text-danger-ink">{tabError(list.error)}</p> : !rows.length ? (
        <EmptyState title="No riders yet" hint="Give someone the rider role on the People page; they show here." action={<LinkButton href="/people" variant="secondary">People</LinkButton>} />
      ) : (
        <Card><Table head={["Rider", "Bike", "Pending", "Earned", "Paid", "Owed now", "Last paid", ""]}>
          {rows.map((r) => (
            <tr key={r.rider_id} className={open === r.rider_id ? "bg-cream/40" : ""}>
              <td className="px-3 py-2"><span className="font-medium">{r.name ?? "Rider"}</span><span className="block text-xs text-muted">{r.phone ?? ""}</span></td>
              <td className="px-3 py-2">
                {r.has_tab ? (
                  <select aria-label={`Bike for ${r.name ?? "rider"}`} className="h-9 rounded-lg border border-line bg-card px-2 text-sm" value={r.vehicle}
                          disabled={vehicle.isPending} onChange={(e) => vehicle.mutate({ id: r.rider_id, v: e.target.value as RiderVehicle })}>
                    {(Object.keys(VEHICLE_LABEL) as RiderVehicle[]).map((v) => <option key={v} value={v}>{VEHICLE_LABEL[v]}</option>)}
                  </select>
                ) : <span className="text-xs text-muted">Shop&apos;s own partner now</span>}
              </td>
              <td className="px-3 py-2">{r.pending_count ? `${formatInr(r.pending)} · ${r.pending_count}` : "—"}</td>
              <td className="px-3 py-2">{formatInr(r.earned + r.bonuses - r.deductions)}</td>
              <td className="px-3 py-2">{formatInr(r.paid)}</td>
              <td className={`px-3 py-2 font-semibold ${r.balance > 0 ? "text-danger-ink" : "text-mint-ink"}`}>{money(r.balance)}</td>
              <td className="px-3 py-2 text-sm">{r.last_paid_on ? fmtDay(r.last_paid_on) : "Never"}</td>
              <td className="px-3 py-2 text-right"><Button size="sm" variant={open === r.rider_id ? "ghost" : "secondary"} onClick={() => setOpen(open === r.rider_id ? null : r.rider_id)}>{open === r.rider_id ? "Close" : "Open tab"}</Button></td>
            </tr>
          ))}
          {rows.length ? (
            <tr className="bg-sunken font-semibold">
              <td className="px-3 py-2" colSpan={5}>Owed to all riders</td>
              <td className="px-3 py-2">{formatInr(owed)}</td>
              <td colSpan={2} />
            </tr>
          ) : null}
        </Table></Card>
      )}
      {selected ? (
        <Card title={`${selected.name ?? "Rider"}'s tab`}>
          <RiderTabPanel key={selected.rider_id} rider={selected} onChanged={() => void qc.invalidateQueries({ queryKey: ["rider-tabs"] })} />
        </Card>
      ) : null}
      <RetripsCard />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <RatesCard />
        <RiderWorkCard />
      </div>
      <RiderHistoryCard riders={rows.map((r) => ({ id: r.rider_id, name: r.name }))} />
    </div>
  );
}
