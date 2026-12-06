"use client";

import type { CashHandover, CashRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";

import { CASH_KEY, CashNeedsLook, CashRulesCard, RiderAnswer, RiderCashCard, StoreCashCard, type CashOnly } from "@/components/cash";
import { FilterNote } from "@/components/filter-note";
import { EmptyState, PageHead } from "@/components/page-head";
import { Button, Card, Field, Select, Spinner, Stat, Table, fmtTime, rupees, toPaise } from "@/components/ui";
import { KIND_LABEL, admin, describeError, qk } from "@/lib/api";
import { correctedPaise } from "@/lib/handover-amount";
import { useWorkLocations } from "@/lib/shop";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

/** YYYY-MM-DD in India time, the day cash_reconciliation works in. */
const todayIst = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Cash a rider hands over at the location; defaults to what is still due. */
function HandoverForm({ storeId, row, onDone }: { storeId: string; row: CashRow; onDone: () => void }) {
  const [amount, setAmount] = useState(row.cash_due > 0 ? rupees(row.cash_due) : "");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      if (!(toPaise(amount) > 0)) throw new Error("Enter the amount handed over in rupees");
      return admin.cash.recordHandover(storeId, row.rider_id, toPaise(amount), note.trim());
    },
    onSuccess: onDone,
    onError: (e) => setError(describeError(e)),
  });
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="w-36"><Field label="Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" autoFocus /></div>
      <div className="min-w-48 flex-1"><Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Evening handover" /></div>
      <Button type="submit" loading={save.isPending}>Record handover</Button>
      {error ? <p className="w-full text-sm text-danger-ink">{error}</p> : null}
    </form>
  );
}

/** One correction of a handover: admins only, with a reason (riders build, 0163, R12). */
function CorrectForm({ h, onDone }: { h: CashHandover; onDone: () => void }) {
  const [amount, setAmount] = useState(rupees(h.amount));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const paise = correctedPaise(amount);
      if (paise === null) throw new Error("Enter the right amount in rupees (0 if it was recorded by mistake)");
      if (reason.trim().length < 3) throw new Error("Say why it is corrected");
      return admin.cash.correctHandover(h.id, paise, reason.trim());
    },
    onSuccess: onDone,
    onError: (e) => setError(describeError(e)),
  });
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="w-36"><Field label="Right amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" autoFocus /></div>
      <div className="min-w-48 flex-1"><Field label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Counted again: it was ₹3,000" /></div>
      <Button type="submit" loading={save.isPending}>Save correction</Button>
      {error ? <p className="w-full text-sm text-danger-ink">{error}</p> : null}
    </form>
  );
}

/** The rider's handovers on the day, with their corrections; admins can correct one. */
function HandoverList({ day, storeId, riderId, canCorrect }: { day: string; storeId: string; riderId: string; canCorrect: boolean }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin-cash", "handovers", day, storeId, riderId], queryFn: () => admin.cash.handovers(day, riderId, storeId || null) });
  const [fixing, setFixing] = useState<string | null>(null);
  if (list.isLoading) return <Spinner />;
  if (list.error) return <p className="text-sm text-danger-ink">{describeError(list.error)}</p>;
  if (!list.data?.length) return <p className="text-sm text-muted">No handovers on this day.</p>;
  return (
    <ul className="space-y-2 text-sm">
      {list.data.map((h) => (
        <li key={h.id} className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold">{formatInr(h.amount)}</span>
            <span className="text-muted">{fmtTime(h.created_at)} · received by {h.received_by}{h.note ? ` · ${h.note}` : ""}</span>
            {/* cash build (0171): the rider's confirmation in the delivery app. */}
            <RiderAnswer h={h} />
            {canCorrect ? <Button size="sm" variant="ghost" onClick={() => setFixing(fixing === h.id ? null : h.id)}>{fixing === h.id ? "Close" : "Correct"}</Button> : null}
          </div>
          {h.corrections.map((c, i) => (
            <p key={i} className="text-xs text-muted">Corrected from {formatInr(c.old_amount)} to {formatInr(c.new_amount)} by {c.by} at {fmtTime(c.at)}: {c.reason}</p>
          ))}
          {fixing === h.id ? (
            <CorrectForm h={h} onDone={() => { setFixing(null); void qc.invalidateQueries({ queryKey: ["admin-cash"] }); void qc.invalidateQueries({ queryKey: [CASH_KEY] }); }} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export default function CashPage() {
  const qc = useQueryClient();
  const globalStore = useAuth((s) => s.storeId);
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [list, setList] = useState<string | null>(null);
  const { locations, isLoading } = useWorkLocations();
  const [today] = useState(todayIst);
  const [day, setDay] = useState(today);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // needs build (0178): "Needs you today" opens this with only the handovers not confirmed in time, or only the
  // cash above the limit, at all locations.
  const [only, setOnly] = useState<CashOnly>(null);
  useUrlFilters({ view: (v) => { if (v === "unconfirmed" || v === "over") { setOnly(v); setPicked(""); } } });
  // "" = all locations. Default: the header's store, else the first RATION location.
  const storeId = picked ?? globalStore ?? locations[0]?.id ?? "";
  const cash = useQuery({ queryKey: qk.cash(storeId || null, day), queryFn: () => admin.cash.reconciliation(storeId || null, day), enabled: !isLoading && !!day });
  const rows = cash.data ?? [];
  const sum = (k: keyof Pick<CashRow, "orders" | "cash_collected" | "upi_collected" | "cash_handed_over" | "cash_due" | "cash_carried">) => rows.reduce((t, r) => t + (r[k] ?? 0), 0);
  // Handovers are dated when recorded, so they can only be added to today's sheet, at one location.
  const canRecord = !!storeId && day === today;

  if (isLoading) return <Spinner />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Ops"]} title="Cash and UPI" sub="Pay-on-delivery collections per rider for one day (India time): cash and UPI collected, cash handed over at the location, and cash still with the rider. Cash not handed over by the end of a day shows on the next day's sheet as From yesterday. Riders confirm each handover in the delivery app; the store records cash handed to the admin, and an admin confirms it." />
      {/* Mockup: the filters, then the day's three totals beside them (from the table's total row). */}
      <div className="grid items-stretch gap-3 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
      <Card>
        <div className="grid gap-3 md:grid-cols-2">
          <Select label="Location" value={storeId} onChange={(e) => { setPicked(e.target.value); setOpen(null); setDone(null); }}>
            <option value="">All locations</option>
            {locations.map((s) => <option key={s.id} value={s.id}>{s.name} ({KIND_LABEL[s.kind]})</option>)}
          </Select>
          <Field label="Day" type="date" value={day} max={today} onChange={(e) => { setDay(e.target.value); setOpen(null); setDone(null); }} />
        </div>
        {!canRecord ? <p className="mt-3 text-xs text-muted">{storeId ? "Handovers can only be recorded on today's sheet." : "Choose a location to record handovers."}</p> : null}
      </Card>
        <Stat label="Cash collected" value={cash.data ? formatInr(sum("cash_collected")) : "—"} />
        <Stat label="UPI collected" value={cash.data ? formatInr(sum("upi_collected")) : "—"} />
        <Stat label="Cash still due" value={cash.data ? formatInr(sum("cash_due")) : "—"} sub={cash.data ? `with ${rows.filter((r) => r.cash_due > 0).length} rider${rows.filter((r) => r.cash_due > 0).length === 1 ? "" : "s"}` : undefined} tone={sum("cash_due") > 0 ? "danger" : "card"} />
      </div>
      {done ? <p className="rounded-btn bg-mint px-3 py-2 text-sm text-mint-ink">{done}</p> : null}
      {/* cash build (0171): what needs a look and the riders' cash (admins), the cash at the stores (staff and admins). */}
      {only ? <FilterNote onClear={() => setOnly(null)}>{only === "unconfirmed" ? "cash handovers the rider has not confirmed in time" : "riders and stores holding cash above the limit"}.</FilterNote> : null}
      {adminUser && only !== "over" ? <CashNeedsLook storeId={storeId || null} only={only} /> : null}
      {only ? null : cash.isLoading ? <Spinner /> : cash.error ? <p className="text-sm text-danger-ink">{describeError(cash.error)}</p> : !rows.length ? (
        <EmptyState title="No cash or UPI on this day" hint="Pay-on-delivery collections and handovers show here per rider. Pick another day or location." />
      ) : (
        <Card><Table head={["Rider", "Orders", "From yesterday", "Cash", "UPI", "Handed over", "Still due", ""]}>
          {rows.map((r) => (
            <Fragment key={r.rider_id}>
              <tr>
                <td className="px-3 py-2"><span className="font-medium">{r.rider_name ?? "Rider"}</span><span className="block text-xs text-muted">{r.rider_phone ?? ""}</span></td>
                <td className="px-3 py-2">{r.orders}</td>
                <td className="px-3 py-2">{r.cash_carried ? formatInr(r.cash_carried) : "—"}</td>
                <td className="px-3 py-2">{formatInr(r.cash_collected)}</td>
                <td className="px-3 py-2">{formatInr(r.upi_collected)}</td>
                <td className="px-3 py-2">{formatInr(r.cash_handed_over)}</td>
                <td className={`px-3 py-2 font-semibold ${r.cash_due > 0 ? "text-danger-ink" : r.cash_due < 0 ? "text-gold-ink" : "text-mint-ink"}`}>{formatInr(r.cash_due)}</td>
                <td className="space-x-2 whitespace-nowrap px-3 py-2 text-right">
                  {r.cash_handed_over > 0 && storeId ? <Button size="sm" variant="ghost" onClick={() => setList(list === r.rider_id ? null : r.rider_id)}>{list === r.rider_id ? "Hide handovers" : "Handovers"}</Button> : null}
                  {canRecord ? <Button size="sm" variant={open === r.rider_id ? "ghost" : "secondary"} onClick={() => { setOpen(open === r.rider_id ? null : r.rider_id); setDone(null); }}>{open === r.rider_id ? "Close" : "Record handover"}</Button> : null}
                </td>
              </tr>
              {list === r.rider_id && storeId ? (
                <tr className="bg-sunken/50">
                  <td colSpan={8} className="px-3 py-3"><HandoverList day={day} storeId={storeId} riderId={r.rider_id} canCorrect={adminUser} /></td>
                </tr>
              ) : null}
              {open === r.rider_id && canRecord ? (
                <tr className="bg-sunken/50">
                  <td colSpan={8} className="px-3 py-3">
                    <HandoverForm
                      storeId={storeId}
                      row={r}
                      onDone={() => {
                        setOpen(null);
                        setDone(`Handover from ${r.rider_name ?? "the rider"} recorded.`);
                        void qc.invalidateQueries({ queryKey: ["admin-cash"] });
                      }}
                    />
                  </td>
                </tr>
              ) : null}
            </Fragment>
          ))}
          {rows.length ? (
            <tr className="bg-sunken font-semibold">
              <td className="px-3 py-2">Total</td>
              <td className="px-3 py-2">{sum("orders")}</td>
              <td className="px-3 py-2">{formatInr(sum("cash_carried"))}</td>
              <td className="px-3 py-2">{formatInr(sum("cash_collected"))}</td>
              <td className="px-3 py-2">{formatInr(sum("upi_collected"))}</td>
              <td className="px-3 py-2">{formatInr(sum("cash_handed_over"))}</td>
              <td className="px-3 py-2">{formatInr(sum("cash_due"))}</td>
              <td />
            </tr>
          ) : null}
        </Table></Card>
      )}
      <StoreCashCard storeId={storeId || null} admin={adminUser} only={only} />
      {adminUser && only !== "unconfirmed" ? <RiderCashCard only={only} /> : null}
      {/* money build (0189): every rider-cash number is adjustable here too (also Settings > Prices and money > Rider cash). */}
      {only ? null : <CashRulesCard admin={adminUser} />}
    </div>
  );
}
