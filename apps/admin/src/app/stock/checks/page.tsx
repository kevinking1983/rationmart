"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { FilterNote } from "@/components/filter-note";
import { EmptyState, PageHead, StatGrid } from "@/components/page-head";
import { Button, Card, Select, Spinner, Stat, Table, fmtDate } from "@/components/ui";
import { KIND_LABEL, admin, describeError, qk } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
import { useAuth } from "@/stores/auth";

/**
 * Which items to count first (a fixed score, with its reasons), and the recount list from packing:
 * "can't find" reports and, since 0176 (checkout build, point 135), items found out of stock while
 * packing (the customer was called; the register said they were there).
 */
export default function StockChecksPage() {
  const qc = useQueryClient();
  const globalStore = useAuth((s) => s.storeId);
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const locations = useMemo(() => (stores.data ?? []).filter((s) => s.kind !== "retailer"), [stores.data]);
  const [picked, setPicked] = useState("");
  // needs build (0178): "Needs you today" opens this at a store with only the items found out of stock while packing.
  const [oosOnly, setOosOnly] = useState(false);
  useUrlFilters({ store: setPicked, view: (v) => setOosOnly(v === "out_of_stock") });
  const storeId = [picked, globalStore ?? ""].find((id) => locations.some((l) => l.id === id)) ?? locations[0]?.id ?? "";
  const priorities = useQuery({ queryKey: ["stock-checks", storeId], queryFn: () => admin.stockChecks.priorities(storeId), enabled: !!storeId });
  const reports = useQuery({ queryKey: ["pick-failures", storeId], queryFn: () => admin.stockChecks.openReports(storeId), enabled: !!storeId });
  const [error, setError] = useState<string | null>(null);
  const resolve = useMutation({
    mutationFn: (productId: string) => admin.stockChecks.resolve(storeId, productId, "Checked"),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["stock-checks", storeId] }); void qc.invalidateQueries({ queryKey: ["pick-failures", storeId] }); },
    onError: (e) => setError(describeError(e)),
  });
  if (stores.isLoading) return <Spinner />;
  // console2 build (p30): the mockup's three numbers, from the same two lists.
  const openReports = reports.data?.length ?? 0;
  const shownReports = (reports.data ?? []).filter((r) => !oosOnly || r.kind === "out_of_stock");
  const toCount = priorities.data?.length ?? 0;
  const expiring = (priorities.data ?? []).reduce((t, p) => t + (p.expiring || 0), 0);

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main", { label: "Stock register", href: "/stock" }]} title="Stock checks" sub="Count these first. The order comes from a fixed score: “can&apos;t find” reports, recent corrections, how fast an item moves, days since its last count, and stock about to expire."
        actions={<div className="w-64"><Select label="Location" value={storeId} onChange={(e) => setPicked(e.target.value)}>
          {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({KIND_LABEL[l.kind]})</option>)}
        </Select></div>} />
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      {reports.data && priorities.data ? (
        <StatGrid cols={3}>
          <Stat label="To recount from packing" value={openReports} sub="can't find or out of stock" tone={openReports ? "danger" : "card"} />
          <Stat label="Items to count first" value={toCount} sub="by the fixed score" />
          <Stat label="Expiring within 7 days" value={expiring} sub="units in these items" tone={expiring ? "cream" : "card"} />
        </StatGrid>
      ) : null}

      {oosOnly ? <FilterNote onClear={() => setOosOnly(false)}>items found out of stock while packing, to recount.</FilterNote> : null}
      <Card title={`To recount from packing (${shownReports.length})`}>
        {reports.isLoading ? <Spinner /> : shownReports.length ? (
          <ul className="divide-y divide-line-soft text-sm">
            {shownReports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="font-mono text-xs text-muted">{r.products?.item_code}</span>
                <span className="font-bold">{r.products?.name} <span className="text-muted">· {r.products?.unit_label}</span></span>
                <span className={`rounded-tag px-1.5 text-xs font-semibold ${r.kind === "out_of_stock" ? "bg-danger-tint text-danger-ink" : "bg-cream text-gold-ink"}`}>{r.kind === "out_of_stock" ? "Out of stock while packing" : "Can't find"}</span>
                {r.note ? <span className="text-muted">“{r.note}”</span> : null}
                {r.order_id ? <Link href={`/orders/${r.order_id}`} className="font-bold text-primary-ink underline">order</Link> : null}
                <span className="ml-auto text-xs text-muted">{fmtDate(r.created_at)}</span>
                <Button size="sm" variant="secondary" loading={resolve.isPending && resolve.variables === r.product_id} onClick={() => resolve.mutate(r.product_id)}>Checked</Button>
              </li>
            ))}
          </ul>
        ) : <EmptyState compact title="Nothing to recount" hint="Items reported from the order page while packing: can't find on the rack, or out of stock after calling the customer." />}
        <p className="mt-2 text-xs text-muted">Count the item (Stock register &gt; Physical count); the count corrects the register if it really is missing. Then mark it checked.</p>
      </Card>

      <Card title="Count these first">
        {priorities.isLoading ? <Spinner /> : !priorities.data?.length ? <EmptyState compact title="Nothing to count first here" hint="Items with stock at this location show here, the most urgent first." /> : (
          <Table head={["Item", "Rack", "Stock", "Can't find", "Corrections (30 d)", "Moves (7 d)", "Last counted", "Expiring (7 d)"]}>
            {(priorities.data ?? []).map((p) => (
              <tr key={p.product_id}>
                <td className="px-3 py-2"><span className="font-bold">{p.name}</span> <span className="block text-xs text-muted">{p.item_code} · {p.unit_label}</span></td>
                <td className="px-3 py-2 font-mono text-xs">{p.bin ?? "—"}</td>
                <td className="px-3 py-2">{p.quantity}</td>
                <td className={`px-3 py-2 ${p.cant_find ? "font-bold text-danger-ink" : "text-muted"}`}>{p.cant_find}</td>
                <td className="px-3 py-2">{p.corrections}</td>
                <td className="px-3 py-2">{p.moves_7d}</td>
                <td className="px-3 py-2 text-muted">{p.days_since_count === null ? "Never" : `${p.days_since_count} day(s) ago`}</td>
                <td className="px-3 py-2">{p.expiring || "—"}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
