"use client";

// reports build (0192; next-level review points 153 and 155): Reports > Monthly ration scorecard, Reports > Complaints,
// the complaint line's Settings card and the supplier scorecard's complaints figure. Plain counting from orders and
// support tickets; nothing here is AI and nothing changes by itself: a person reads and decides. Admins only. Built once
// here, so Console 2 has it too; its "Real numbers" button (ExtensionStatsFilter) leaves out its own and pushed orders.
import {
  COMPLAINT_TYPES,
  RATION_BANDS,
  bandTrend,
  createRationReportsApi,
  describeRationReportsError,
  monthLabel,
  per100Text,
  sharePct,
  type ComplaintFigure,
  type ComplaintsReport,
  type RationScorecard,
} from "@ration/api";
import { indiaDay, indiaDaysAgo } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, NotForRole, PageHead, StatGrid, Tag, Toolbar } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import { Button, Card, Field, Select, Spinner, Stat, Table } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { admin, describeError, qk } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";

export const rationReportsApi = createRationReportsApi(supabase);
const errorText = (e: unknown) => describeRationReportsError(e) ?? describeError(e);
const pct = (n: number | null) => (n === null ? "—" : `${n}%`);

function StorePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  return (
    <div className="w-56">
      <Select label="Location" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All locations</option>
        {(stores.data ?? []).filter((s) => s.kind !== "retailer").map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
      </Select>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Point 153: Reports > Monthly ration scorecard
// ---------------------------------------------------------------------------------------------
function Cohorts({ r }: { r: RationScorecard }) {
  const cols = Array.from({ length: 12 }, (_, i) => `+${i + 1}`);
  const shown = r.cohorts.filter((c) => c.families > 0);
  if (!shown.length) return <EmptyState compact title="No first orders in these months." />;
  return (
    <Table head={["First ordered in", "Families", ...cols]}>
      {shown.map((c) => (
        <tr key={c.month}>
          <td className="whitespace-nowrap px-3 py-2 font-bold">{monthLabel(c.month)}</td>
          <td className="px-3 py-2">{c.families}</td>
          {c.again.map((n, i) => (
            <td key={i} className={`whitespace-nowrap px-3 py-2 ${n ? "bg-mint" : ""}`}>
              {n === null ? <span className="text-muted">—</span> : <>{n} <span className="text-xs text-muted">{pct(sharePct(n, c.families))}</span></>}
            </td>
          ))}
        </tr>
      ))}
    </Table>
  );
}

function Trend({ v }: { v: number | null }) {
  if (v === null || v === 0) return null;
  return <span className={`ml-1 text-xs font-bold ${v > 0 ? "text-primary-ink" : "text-danger-ink"}`}>{v > 0 ? "▲" : "▼"} {Math.abs(v)}</span>;
}

function Bands({ r }: { r: RationScorecard }) {
  const rows = r.bands;
  return (
    <Table head={["Month", "Families who ordered", ...RATION_BANDS.map((b) => `${b.label} (${b.groups})`), "Average groups"]}>
      {rows.map((b, i) => (
        <tr key={b.month}>
          <td className="whitespace-nowrap px-3 py-2 font-bold">{monthLabel(b.month)}</td>
          <td className="px-3 py-2">{b.families}</td>
          {RATION_BANDS.map((x) => (
            <td key={x.key} className={`whitespace-nowrap px-3 py-2 ${x.key === "full_ration" && b[x.key] ? "bg-mint" : ""}`}>
              {b[x.key]} <span className="text-xs text-muted">{pct(sharePct(b[x.key], b.families))}</span>
              <Trend v={bandTrend(rows, x.key, i)} />
            </td>
          ))}
          <td className="px-3 py-2">{b.avg_groups ?? "—"}</td>
        </tr>
      ))}
    </Table>
  );
}

export function RationScorecardPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [month, setMonth] = useState(() => indiaDay().slice(0, 7));
  const [storeId, setStoreId] = useState("");
  useUrlFilters({ store: setStoreId });
  const source = useStatsSource();
  const args = { month: month ? `${month}-01` : null, storeId: storeId || null };
  const q = useQuery({
    queryKey: ["ration-scorecard", month, storeId, source?.key ?? ""],
    queryFn: () => (source ? source.load("rationScorecard", args) : rationReportsApi.scorecard(args)),
    enabled: adminUser,
  });
  if (!adminUser) return <NotForRole crumbs={["Reports"]} title="Monthly ration scorecard" />;
  const r = q.data;
  const last = r?.bands.at(-1);
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title="Monthly ration scorecard"
        sub={<>Do families come back month after month, and how much of their monthly ration do they buy from us? Counted from customers&apos; orders (10-minute, 2-day and morning; not B2B, not cancelled) and the 17 staple groups of <Link href="/notifications" className="font-semibold text-primary-ink">Notifications</Link>. Plain counting, no AI.</>} />
      <Toolbar card right={<ExtensionStatsFilter report="rationScorecard" />}>
        <div className="w-44"><Field label="Up to the month" type="month" value={month} max={indiaDay().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} /></div>
        <StorePicker value={storeId} onChange={setStoreId} />
      </Toolbar>
      {q.error ? <p className="text-sm text-danger-ink">{errorText(q.error)}</p> : null}
      {!r ? (q.isLoading ? <Spinner /> : null) : (
        <>
          {last ? (
            <StatGrid cols={4}>
              <Stat label={`Families who ordered in ${monthLabel(last.month)}`} value={last.families} />
              {RATION_BANDS.filter((b) => b.key !== "none").map((b) => (
                <Stat key={b.key} tone={b.key === "full_ration" ? "mint" : "card"} label={`${b.label} (${b.groups} groups)`} value={pct(sharePct(last[b.key], last.families))}
                  sub={<>{last[b.key]} families<Trend v={bandTrend(r.bands, b.key, r.bands.length - 1)} /></>} />
              ))}
            </StatGrid>
          ) : null}
          <Card title="Families who came back, month by month">
            <Cohorts r={r} />
            <p className="mt-2 text-xs text-muted">Each row: the families whose first order was in that month (India time), and how many of them ordered in each of the 12 months after (+1 is the next month). A dash: that month has not begun. With a location chosen, only orders at that location count.</p>
          </Card>
          <Card title={`How many of the ${r.groups} staple groups each family bought from us`}>
            <Bands r={r} />
            <p className="mt-2 text-xs text-muted">Each month, the families who ordered, by how many of the staple groups (rice, atta, dals, oil and ghee, milk and so on) they bought from us that month. ▲ ▼: the change in share from the month before, in percentage points. No staples: they bought only other items.</p>
          </Card>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Point 155: Reports > Complaints
// ---------------------------------------------------------------------------------------------
function TypeCells({ f }: { f: ComplaintFigure }) {
  return <>{COMPLAINT_TYPES.map((t) => <td key={t.key} className="px-3 py-2">{f.types[t.key] || <span className="text-muted">—</span>}</td>)}</>;
}

function FigureCells({ f }: { f: ComplaintFigure }) {
  return (
    <>
      <td className="px-3 py-2">{f.sold.toLocaleString("en-IN")}</td>
      <td className="px-3 py-2">{f.complained.toLocaleString("en-IN")}</td>
      <td className="whitespace-nowrap px-3 py-2 font-bold">{per100Text(f.per_100)} {f.above ? <Tag tone="danger">Above the line</Tag> : null}</td>
      <TypeCells f={f} />
    </>
  );
}

const typeHeads = COMPLAINT_TYPES.map((t) => t.label);

export function ComplaintsPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [from, setFrom] = useState(() => indiaDaysAgo(29));
  const [to, setTo] = useState(() => indiaDay());
  const [storeId, setStoreId] = useState("");
  useUrlFilters({ from: setFrom, to: setTo, store: setStoreId });
  const source = useStatsSource();
  const args = { from, to, storeId: storeId || null };
  const q = useQuery({
    queryKey: ["complaints-report", from, to, storeId, source?.key ?? ""],
    queryFn: () => (source ? source.load("complaints", args) : rationReportsApi.complaints(args)),
    enabled: adminUser && !!from && !!to && from <= to,
  });
  if (!adminUser) return <NotForRole crumbs={["Reports"]} title="Complaints" />;
  const r: ComplaintsReport | undefined = q.data;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title="Complaints per 100 sold"
        sub={<>Which products, suppliers and stores customers complain about, against how much they sold: from the items each support ticket names, by delivery date. The supplier is the one whose delivery the units came from. Nothing is hidden or stopped by itself: you decide.</>} />
      <Toolbar card right={<ExtensionStatsFilter report="complaints" />}>
        <div className="w-40"><Field label="Delivered from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="w-40"><Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <StorePicker value={storeId} onChange={setStoreId} />
      </Toolbar>
      {from > to ? <p className="text-sm text-danger-ink">The start date is after the end date.</p> : null}
      {q.error ? <p className="text-sm text-danger-ink">{errorText(q.error)}</p> : null}
      {!r ? (q.isLoading && from <= to ? <Spinner /> : null) : (
        <>
          <StatGrid cols={4}>
            <Stat label="Units sold" value={r.totals.sold.toLocaleString("en-IN")} sub={`${r.totals.products_sold} products`} />
            <Stat label="Units complained about" value={r.totals.complained.toLocaleString("en-IN")} />
            <Stat label="Complaints per 100 sold" value={per100Text(r.totals.per_100)} />
            <Stat tone={r.products_above ? "danger" : "mint"} label="Products above the line" value={r.products_above}
              sub={<>above {per100Text(r.line_per_100)} once {r.min_sold} are sold (<Link href="/settings#complaint-line" className="font-semibold text-primary-ink">Settings</Link>)</>} />
          </StatGrid>
          <Card title="By product" sub="Products with a complaint, worst first.">
            {r.products.length ? (
              <Table head={["Product", "Sold", "Complained", "Per 100 sold", ...typeHeads]}>
                {r.products.map((p) => (
                  <tr key={p.product_id} className={p.above ? "bg-danger-tint/40" : ""}>
                    <td className="px-3 py-2"><span className="font-bold">{p.name}</span> <span className="text-xs text-muted">{p.unit_label}{p.item_code ? ` · ${p.item_code}` : ""}</span></td>
                    <FigureCells f={p} />
                  </tr>
                ))}
              </Table>
            ) : <EmptyState compact title="No complaints about items in these dates." />}
          </Card>
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <Card title="By supplier" sub={<>The same figure is on the <Link href="/buying/scorecard" className="font-semibold text-primary-ink">supplier scorecard</Link>.</>}>
              {r.suppliers.length ? (
                <Table head={["Supplier", "Sold", "Complained", "Per 100 sold", ...typeHeads]}>
                  {r.suppliers.map((s) => <tr key={s.supplier_id ?? "none"} className={s.above ? "bg-danger-tint/40" : ""}><td className="px-3 py-2 font-bold">{s.name}</td><FigureCells f={s} /></tr>)}
                </Table>
              ) : <EmptyState compact title="Nothing delivered in these dates." />}
            </Card>
            <Card title="By store">
              {r.stores.length ? (
                <Table head={["Store", "Sold", "Complained", "Per 100 sold", ...typeHeads]}>
                  {r.stores.map((s) => <tr key={s.store_id} className={s.above ? "bg-danger-tint/40" : ""}><td className="px-3 py-2 font-bold">{s.name} <span className="text-xs text-muted">{s.code}</span></td><FigureCells f={s} /></tr>)}
                </Table>
              ) : <EmptyState compact title="Nothing delivered in these dates." />}
            </Card>
          </div>
          <p className="text-xs text-muted">Units sold: the units on customers&apos; delivered orders (10-minute and 2-day; not B2B). Complained about: the units a complaint names (damaged, stale or expired, wrong item, missing, quality), counted once even when two tickets name them. &quot;No supplier on record&quot;: stock added by hand, not from a supplier delivery.</p>
        </>
      )}
    </div>
  );
}

/** The supplier scorecard's figure: complaints per 100 sold per supplier, for the same days (Real numbers follow). */
export function useSupplierComplaints(days: number, enabled: boolean) {
  const source = useStatsSource();
  const args = { from: indiaDaysAgo(days - 1), to: indiaDay(), storeId: null };
  return useQuery({
    queryKey: ["complaints-report", "suppliers", days, source?.key ?? ""],
    queryFn: () => (source ? source.load("complaints", args) : rationReportsApi.complaints(args)),
    enabled,
  });
}

/** The supplier scorecard's "Real numbers" button: it moves the complaints column only. */
export function SupplierComplaintsFilter() {
  return <ExtensionStatsFilter report="complaints" />;
}

// ---------------------------------------------------------------------------------------------
// Settings > Reports > Complaint line
// ---------------------------------------------------------------------------------------------
const SETTINGS_KEY = ["complaint-settings"] as const;

export function ComplaintSettingsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: SETTINGS_KEY, queryFn: rationReportsApi.complaintSettings });
  const [line, setLine] = useState<string | null>(null);
  const [min, setMin] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => rationReportsApi.setComplaintSettings(Number(line ?? q.data?.line_per_100), Number(min ?? q.data?.min_sold)),
    onSuccess: (v) => {
      qc.setQueryData(SETTINGS_KEY, v);
      setLine(null);
      setMin(null);
      void qc.invalidateQueries({ queryKey: ["complaints-report"] });
    },
  });
  if (!q.data) return q.isLoading ? <Spinner /> : null;
  const s = q.data;
  const changed = line !== null || min !== null;
  return (
    <Card title="Complaint line">
      <p className="mb-3 text-xs text-muted">
        A product, supplier or store is highlighted on <Link href="/reports/complaints" className="font-bold text-primary-ink hover:underline">Reports &gt; Complaints</Link>,
        and a product counts in Needs you today, when its complaints per 100 units sold go above this line, once enough were sold. Nothing is hidden or stopped by itself.
      </p>
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        <div>
          <Field label="Complaints per 100 sold above" inputMode="decimal" value={line ?? String(s.line_per_100)} onChange={(e) => setLine(e.target.value.replace(/[^\d.]/g, ""))} />
          <p className="mt-0.5 text-[11px] text-muted">More than 0, up to 100 (start: 2).</p>
        </div>
        <div>
          <Field label="Once at least this many are sold" inputMode="numeric" value={min ?? String(s.min_sold)} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))} />
          <p className="mt-0.5 text-[11px] text-muted">Units in the dates looked at (start: 50). Fewer say too little.</p>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button disabled={!changed} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        {changed ? <Button variant="ghost" onClick={() => { setLine(null); setMin(null); }}>Cancel</Button> : null}
        {save.error ? <p className="text-xs text-danger-ink">{errorText(save.error)}</p> : null}
      </div>
      <SettingChanges setting="complaint_settings" />
    </Card>
  );
}
