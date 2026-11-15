"use client";

import { BUSY_STATE_LABEL, CLOSE_REASONS, STORE_STATE_LABEL, busyReasonLabel, logActorLabel, promiseRange, type BusyLogRow, type CloseReason, type StoreLogRow } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Field, Select, Spinner, Table } from "@/components/ui";
import { admin, describeError, qk, storeControl } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";

/** Today in India, as YYYY-MM-DD. */
const indiaDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const reasonOf = (r: StoreLogRow) => [r.reason ? CLOSE_REASONS[r.reason as CloseReason] ?? r.reason : null, r.note].filter(Boolean).join(": ");

/** Every open/close of every location: by admins, by shops, and by the opening hours; and beside it the busy log (0081). */
export default function StoreLogPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [from, setFrom] = useState(() => indiaDay(new Date(Date.now() - 6 * 86_400_000)));
  const [to, setTo] = useState(() => indiaDay(new Date()));
  const [storeId, setStoreId] = useState("");
  useUrlFilters({ from: setFrom, to: setTo, store: setStoreId });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const log = useQuery({
    queryKey: ["store-log", storeId, from, to],
    queryFn: () => storeControl.log({ storeId: storeId || null, from, to }),
    enabled: adminUser && !!from && !!to,
  });
  const busyNow = useQuery({ queryKey: ["store-busy-now"], queryFn: storeControl.busyNow, enabled: adminUser, refetchInterval: 60_000 });
  const busy = useQuery({
    queryKey: ["store-busy-log", storeId, from, to],
    queryFn: () => storeControl.busyLog({ storeId: storeId || null, from, to }),
    enabled: adminUser && !!from && !!to,
  });
  if (!adminUser) return <p className="text-muted">Only admins see the store open/close log.</p>;
  const rows = log.data ?? [];
  const download = () =>
    downloadCsv(`store-open-close-log-${from}-to-${to}.csv`, [
      ["Time (India)", "Store", "Code", "From", "To", "Who", "Reason"],
      ...rows.map((r) => [when(r.at), r.store_name, r.store_code, STORE_STATE_LABEL[r.from_state], STORE_STATE_LABEL[r.to_state], logActorLabel(r), reasonOf(r)]),
    ]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Store open/close log</h1>
          <p className="text-sm text-muted">Every change: Close now and Open now by admins, a shop closing or opening itself, hours changes, and the opening hours opening and closing each store.</p>
        </div>
        <div className="ml-auto flex flex-wrap items-end gap-3">
          <div className="w-40"><Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="w-40"><Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="w-56">
            <Select label="Store" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
              <option value="">All stores</option>
              {(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
            </Select>
          </div>
          <Button variant="secondary" disabled={!rows.length} onClick={download}>Download CSV</Button>
        </div>
      </div>
      {log.error ? <p className="text-sm text-danger">{describeError(log.error)}</p> : null}
      {log.isLoading ? <Spinner /> : !rows.length ? <p className="text-sm text-muted">No changes in these days.</p> : (
        <Table head={["Time", "Store", "From", "To", "Who", "Reason"]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap px-3 py-2">{when(r.at)}</td>
              <td className="px-3 py-2"><span className="font-medium">{r.store_name}</span><span className="block text-xs text-muted">{r.store_code}</span></td>
              <td className="px-3 py-2">{STORE_STATE_LABEL[r.from_state]}</td>
              <td className={`px-3 py-2 ${r.to_state === "open" ? "text-success" : "text-danger"}`}>{STORE_STATE_LABEL[r.to_state]}</td>
              <td className="px-3 py-2">{logActorLabel(r)}</td>
              <td className="px-3 py-2 text-muted">{reasonOf(r) || "—"}</td>
            </tr>
          ))}
        </Table>
      )}
      {rows.length >= 5000 ? <p className="text-xs text-muted">Showing the latest 5,000 changes. Pick fewer days or one store to see the rest.</p> : null}
      <BusySection now={busyNow.data ?? []} rows={busy.data ?? []} loading={busy.isLoading} error={busy.error ?? busyNow.error} storeId={storeId} from={from} to={to} />
    </div>
  );
}

const busyTone = (state: BusyLogRow["to_state"]) => (state === "normal" ? "text-success" : state === "stretched" ? "text-warning" : "text-danger");

/**
 * The busy rule (0081, Delivery rules > When riders are busy): each dark store now, and every time a
 * store's 10-minute promise stretched, paused or went back to normal, with the counts behind it.
 */
function BusySection({ now, rows, loading, error, storeId, from, to }: {
  now: Awaited<ReturnType<typeof storeControl.busyNow>>; rows: BusyLogRow[]; loading: boolean; error: unknown; storeId: string; from: string; to: string;
}) {
  const shownNow = storeId ? now.filter((n) => n.store_id === storeId) : now;
  const download = () =>
    downloadCsv(`store-busy-log-${from}-to-${to}.csv`, [
      ["Time (India)", "Store", "Code", "From", "To", "Why", "Open orders", "Riders online"],
      ...rows.map((r) => [when(r.at), r.store_name, r.store_code, BUSY_STATE_LABEL[r.from_state], BUSY_STATE_LABEL[r.to_state], busyReasonLabel(r), r.open_orders ?? "", r.riders ?? ""]),
    ]);
  return (
    <section className="space-y-3 border-t border-border pt-6">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h2 className="text-xl font-bold">Busy log</h2>
          <p className="text-sm text-muted">10-minute orders when riders are busy: the promise stretches, or new orders pause and reopen by themselves. A fixed rule set in Delivery rules, not AI.</p>
        </div>
        <Button className="ml-auto" variant="secondary" disabled={!rows.length} onClick={download}>Download CSV</Button>
      </div>
      {shownNow.length ? (
        <div className="flex flex-wrap gap-2">
          {shownNow.map((n) => (
            <div key={n.store_id} className="rounded-card border border-border bg-surface px-3 py-2 text-sm">
              <span className="font-medium">{n.store_name}</span>{" "}
              <span className={busyTone(n.state)}>{BUSY_STATE_LABEL[n.state]}</span>
              <span className="block text-xs text-muted">
                {n.reason === "rule_off" ? "Rule off" : `${n.open_orders ?? 0} open · ${n.riders ?? 0} rider${n.riders === 1 ? "" : "s"} online`} · promise {promiseRange(n.promise_from, n.promise_to, "min")}
                {n.since ? ` · since ${when(n.since)}` : ""}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      {error ? <p className="text-sm text-danger">{describeError(error)}</p> : null}
      {loading ? <Spinner /> : !rows.length ? <p className="text-sm text-muted">No busy changes in these days.</p> : (
        <Table head={["Time", "Store", "From", "To", "Why"]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap px-3 py-2">{when(r.at)}</td>
              <td className="px-3 py-2"><span className="font-medium">{r.store_name}</span><span className="block text-xs text-muted">{r.store_code}</span></td>
              <td className="px-3 py-2">{BUSY_STATE_LABEL[r.from_state]}</td>
              <td className={`px-3 py-2 ${busyTone(r.to_state)}`}>{BUSY_STATE_LABEL[r.to_state]}</td>
              <td className="px-3 py-2 text-muted">{busyReasonLabel(r)}</td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
