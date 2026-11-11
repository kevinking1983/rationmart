"use client";

import { CLOSE_REASONS, STORE_STATE_LABEL, logActorLabel, type CloseReason, type StoreLogRow } from "@ration/api";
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

/** Every open/close of every location: by admins, by shops, and by the opening hours. */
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
    </div>
  );
}
