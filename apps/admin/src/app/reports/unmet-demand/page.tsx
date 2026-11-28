"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { NotForRole, PageHead, StatGrid, Toolbar } from "@/components/page-head";
import { Card, Select, Spinner, Stat, Table, fmtDate } from "@/components/ui";
import { admin, describeError, qk, tools } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const ERROR_LABEL: Record<string, string> = {
  PRICE_CHANGED: "Prices changed while checking out",
  SLOT_FULL: "Delivery slot full",
  SLOT_UNAVAILABLE: "Delivery slot no longer available",
  BELOW_MINIMUM: "Below the minimum order",
  OUT_OF_STOCK: "An item ran out",
  INVITE_ONLY: "Invite-only section",
  SECTION_CLOSED: "Section closed",
  STORE_CLOSED: "Store closed",
  ADDRESS_NOT_SERVICEABLE: "Address not served",
  COUPON_INVALID: "Coupon not valid",
  NOT_ORDERABLE: "An item cannot be ordered yet",
  PAYMENT_FAILED: "Payment failed",
  other: "Other (cancelled, connection)",
};

/** What customers wanted but could not buy: the basis for buying, listing and expansion decisions. */
export default function UnmetDemandPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [days, setDays] = useState(7);
  const [storeId, setStoreId] = useState("");
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const report = useQuery({ queryKey: ["unmet-demand", days, storeId], queryFn: () => tools.reports.unmetDemand(days, storeId || null), enabled: adminUser });
  if (!adminUser) return <NotForRole crumbs={["Reports"]} title="Unmet customer demand" />;
  const r = report.data;
  const abandoned = r ? Math.max(0, r.checkouts.started - r.checkouts.ordered) : 0;

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title="Unmet customer demand" sub="What customers looked for but could not buy. Counts are what the apps recorded; read them as signals, not exact lost sales." />
      {/* console3 build (p30): filters in their card; the two lists below side by side on a wide window. */}
      <Toolbar card>
          <div className="w-40"><Select label="Period" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
            <option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
          </Select></div>
          <div className="w-56"><Select label="Location" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
            <option value="">All locations</option>
            {(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
          </Select></div>
      </Toolbar>
      {report.error ? <p className="text-sm text-danger-ink">{describeError(report.error)}</p> : null}
      {!r ? <Spinner /> : (
        <>
          <StatGrid cols={6}>
            <Stat label="Searches with nothing to buy" value={r.searches.reduce((n, s) => n + s.times, 0)} />
            <Stat label="Items viewed while out of stock" value={r.items.reduce((n, i) => n + i.views_while_out, 0)} />
            <Stat label="Carts opened, no order within 2 hours" value={<>{abandoned}<span className="ml-1 text-sm font-normal text-muted">of {r.checkouts.started}</span></>} />
            <Stat label="Asked to be told when an item is back" value={r.notify_me ?? 0} />
            <Stat label="Asked to be told when a closed section opens" value={r.waitlist} />
            <Stat label="Asked to be told when we deliver to their area" value={r.area_waitlist ?? 0} sub={<Link href="/sections" className="font-bold text-primary-ink hover:underline">See them on the map</Link>} />
          </StatGrid>

          <Card title="Searches that found nothing in stock">
            {r.searches.length ? (
              <Table head={["Search", "Times", "People", "Found nothing at all", "Last"]}>
                {r.searches.map((s) => (
                  <tr key={s.query}>
                    <td className="px-3 py-2 font-bold">{s.query}</td>
                    <td className="px-3 py-2">{s.times}</td>
                    <td className="px-3 py-2">{s.people}</td>
                    <td className="px-3 py-2 text-muted">{s.no_results === s.times ? "Yes" : s.no_results ? `${s.no_results} times` : "No (found, but out of stock)"}</td>
                    <td className="px-3 py-2 text-muted">{fmtDate(s.last_at)}</td>
                  </tr>
                ))}
              </Table>
            ) : <p className="text-sm text-muted">None in this period.</p>}
            <p className="mt-2 text-xs text-muted">Found nothing at all: add the product, or the word customers use for it. Found but out of stock: buy more.</p>
          </Card>

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card title="Items customers wanted while out of stock">
            {r.items.length ? (
              <Table head={["Item ID", "Item", "Location", "Viewed while out", "People", "Notify me", "Hours out", "Now"]}>
                {r.items.map((i) => (
                  <tr key={`${i.store_id}:${i.product_id}`}>
                    <td className="px-3 py-2 font-mono text-xs text-muted">{i.item_code}</td>
                    <td className="px-3 py-2">{i.name} <span className="text-muted">· {i.unit_label}</span></td>
                    <td className="px-3 py-2">{i.store}</td>
                    <td className="px-3 py-2">{i.views_while_out}</td>
                    <td className="px-3 py-2">{i.people}</td>
                    <td className="px-3 py-2">{i.notify_me ?? 0}</td>
                    <td className="px-3 py-2">{i.hours_out}</td>
                    <td className="px-3 py-2">{i.out_now ? <span className="text-danger-ink">Out</span> : "In stock"}</td>
                  </tr>
                ))}
              </Table>
            ) : <p className="text-sm text-muted">None in this period.</p>}
          </Card>

          <Card title="Why checkouts failed">
            {r.checkout_errors.length ? (
              <ul className="divide-y divide-line-soft text-sm">{r.checkout_errors.map((e) => <li key={e.code} className="flex justify-between py-1.5"><span>{ERROR_LABEL[e.code] ?? e.code}</span><b>{e.times}</b></li>)}</ul>
            ) : <p className="text-sm text-muted">No failed checkouts recorded.</p>}
          </Card>
          </div>
        </>
      )}
    </div>
  );
}
