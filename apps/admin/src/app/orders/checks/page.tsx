"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, NotForRole, PageHead, Toolbar } from "@/components/page-head";
import { Card, Checkbox, Select, Spinner, Stat, Table, fmtDate } from "@/components/ui";
import { admin, describeError, qk } from "@/lib/api";
import { checks, type CheckLogRow } from "@/lib/store-ops";
import { isAdmin, useAuth } from "@/stores/auth";

const HOW: Record<CheckLogRow["how"], string> = { scan: "Scanner", camera: "Camera", typed: "Typed by hand", list: "From the list", cold_bag: "Insulated bag", reset: "Started again" };
const OUTCOME: Record<CheckLogRow["outcome"], string> = {
  matched: "Matched", wrong_item: "Wrong item (beeped)", too_many: "One too many", scan_barcode: "Item code for a branded item", set: "Count set", cleared: "Cleared",
};

/**
 * Check items log (0088, admins): every code typed by hand (a damaged barcode, or a code read off a
 * label) and every wrong item, so typing in codes instead of scanning the goods shows up.
 */
export default function CheckLogPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [days, setDays] = useState(7);
  const [storeId, setStoreId] = useState("");
  const [all, setAll] = useState(false);
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const log = useQuery({ queryKey: ["check-log", days, storeId, all], queryFn: () => checks.log(days, storeId || null, !all), enabled: adminUser });
  if (!adminUser) return <NotForRole crumbs={[{ label: "Orders", href: "/orders" }]} title="Check items log" />;
  const rows = log.data ?? [];
  const typed = rows.filter((r) => r.how === "typed").length;
  return (
    <div className="space-y-4">
      <PageHead crumbs={[{ label: "Orders", href: "/orders" }]} title="Check items log" sub={<>Before an order leaves, the store scans every item. Codes typed by hand (a damaged barcode) and wrong items are listed here;
          many typed codes from one person or store are worth a look.</>} />
      {/* Mockup: the filters in a card with the two numbers beside them, then the log. */}
      <div className="grid items-stretch gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <Toolbar>
            <div className="w-40"><Select label="Days" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>{[1, 7, 30, 90].map((n) => <option key={n} value={n}>Last {n} day{n === 1 ? "" : "s"}</option>)}</Select></div>
            <div className="w-64">
              <Select label="Location" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                <option value="">All locations</option>
                {(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </div>
          </Toolbar>
          <div className="mt-3"><Checkbox label="Show every scan" checked={all} onChange={(e) => setAll(e.target.checked)} /></div>
        </Card>
        <Stat label="Lines" value={log.data ? rows.length : "—"} sub={`in the last ${days} day${days === 1 ? "" : "s"}`} />
        <Stat label="Typed by hand" value={log.data ? typed : "—"} sub="worth a look when many" tone={typed ? "cream" : "card"} />
      </div>
      {log.isLoading ? <Spinner /> : log.error ? <p className="text-sm text-danger-ink">{describeError(log.error)}</p> : !rows.length ? (
        <EmptyState title="Nothing to look at" hint={all ? "No scans in these days." : "No codes typed by hand and no wrong items in these days. Show every scan to see all of them."} />
      ) : (
        <Card>
          <Table head={["When", "Order", "Location", "Item", "How", "Code", "Result", "By"]}>
            {rows.map((r, i) => (
              <tr key={`${r.at}-${i}`} className={r.outcome === "wrong_item" ? "text-danger-ink" : ""}>
                <td className="px-3 py-2 text-xs">{fmtDate(r.at)}</td>
                <td className="px-3 py-2"><Link href={`/orders/${r.order_id}`} className="font-semibold text-primary-ink">#{r.order_number}</Link></td>
                <td className="px-3 py-2 text-xs">{r.store_code}</td>
                <td className="px-3 py-2">{r.item ?? "—"}</td>
                <td className="px-3 py-2 text-xs">{HOW[r.how] ?? r.how}</td>
                <td className="px-3 py-2 font-mono text-xs">{r.code ?? ""}</td>
                <td className="px-3 py-2 text-xs">{OUTCOME[r.outcome] ?? r.outcome}{r.quantity && r.quantity > 1 ? ` (${r.quantity})` : ""}</td>
                <td className="px-3 py-2 text-xs">{r.checked_by_name ?? ""}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </div>
  );
}
