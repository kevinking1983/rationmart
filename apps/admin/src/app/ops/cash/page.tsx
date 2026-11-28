"use client";

import type { CashRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";

import { EmptyState, PageHead } from "@/components/page-head";
import { Button, Card, Field, Select, Spinner, Stat, Table, rupees, toPaise } from "@/components/ui";
import { KIND_LABEL, admin, describeError, qk } from "@/lib/api";
import { useWorkLocations } from "@/lib/shop";
import { useAuth } from "@/stores/auth";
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

export default function CashPage() {
  const qc = useQueryClient();
  const globalStore = useAuth((s) => s.storeId);
  const { locations, isLoading } = useWorkLocations();
  const [today] = useState(todayIst);
  const [day, setDay] = useState(today);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // "" = all locations. Default: the header's store, else the first RATION location.
  const storeId = picked ?? globalStore ?? locations[0]?.id ?? "";
  const cash = useQuery({ queryKey: qk.cash(storeId || null, day), queryFn: () => admin.cash.reconciliation(storeId || null, day), enabled: !isLoading && !!day });
  const rows = cash.data ?? [];
  const sum = (k: keyof Pick<CashRow, "orders" | "cash_collected" | "upi_collected" | "cash_handed_over" | "cash_due">) => rows.reduce((t, r) => t + r[k], 0);
  // Handovers are dated when recorded, so they can only be added to today's sheet, at one location.
  const canRecord = !!storeId && day === today;

  if (isLoading) return <Spinner />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Ops"]} title="Cash and UPI" sub="Pay-on-delivery collections per rider for one day (India time): cash and UPI collected, cash handed over at the location, and cash still with the rider." />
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
      {cash.isLoading ? <Spinner /> : cash.error ? <p className="text-sm text-danger-ink">{describeError(cash.error)}</p> : !rows.length ? (
        <EmptyState title="No cash or UPI on this day" hint="Pay-on-delivery collections and handovers show here per rider. Pick another day or location." />
      ) : (
        <Card><Table head={["Rider", "Orders", "Cash", "UPI", "Handed over", "Still due", ""]}>
          {rows.map((r) => (
            <Fragment key={r.rider_id}>
              <tr>
                <td className="px-3 py-2"><span className="font-medium">{r.rider_name ?? "Rider"}</span><span className="block text-xs text-muted">{r.rider_phone ?? ""}</span></td>
                <td className="px-3 py-2">{r.orders}</td>
                <td className="px-3 py-2">{formatInr(r.cash_collected)}</td>
                <td className="px-3 py-2">{formatInr(r.upi_collected)}</td>
                <td className="px-3 py-2">{formatInr(r.cash_handed_over)}</td>
                <td className={`px-3 py-2 font-semibold ${r.cash_due > 0 ? "text-danger-ink" : r.cash_due < 0 ? "text-gold-ink" : "text-mint-ink"}`}>{formatInr(r.cash_due)}</td>
                <td className="px-3 py-2 text-right">{canRecord ? <Button size="sm" variant={open === r.rider_id ? "ghost" : "secondary"} onClick={() => { setOpen(open === r.rider_id ? null : r.rider_id); setDone(null); }}>{open === r.rider_id ? "Close" : "Record handover"}</Button> : null}</td>
              </tr>
              {open === r.rider_id && canRecord ? (
                <tr className="bg-sunken/50">
                  <td colSpan={7} className="px-3 py-3">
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
              <td className="px-3 py-2">{formatInr(sum("cash_collected"))}</td>
              <td className="px-3 py-2">{formatInr(sum("upi_collected"))}</td>
              <td className="px-3 py-2">{formatInr(sum("cash_handed_over"))}</td>
              <td className="px-3 py-2">{formatInr(sum("cash_due"))}</td>
              <td />
            </tr>
          ) : null}
        </Table></Card>
      )}
    </div>
  );
}
