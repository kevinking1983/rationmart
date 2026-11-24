"use client";

import { USAGE_CHANNEL_LABEL, type UsageChannel, type UsageReport } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { AppDownloadsCard } from "@/components/app-download";
import { Definitions } from "@/components/definitions";
import { Card, Select, Field, Spinner, Table } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { admin, describeError, qk, reports } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";

const day = (d: Date) => d.toISOString().slice(0, 10);
const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n}%`);
const share = (part: number, whole: number) => (whole > 0 ? Math.round((1000 * part) / whole) / 10 : null);
const shortDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

const ERROR_LABEL: Record<string, string> = {
  PAYMENT_FAILED: "Payment failed",
  PRICE_CHANGED: "Prices changed",
  OUT_OF_STOCK: "An item ran out",
  SLOT_FULL: "Delivery slot full",
  STORE_CLOSED: "Store closed",
  BELOW_MINIMUM: "Below the minimum order",
  ADDRESS_NOT_SERVICEABLE: "Address not served",
  COUPON_INVALID: "Coupon not valid",
  other: "Other (cancelled, connection)",
};

function Funnel({ r }: { r: UsageReport }) {
  return (
    <ol className="space-y-3">
      {r.funnel.map((s) => (
        <li key={s.step}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-medium">{s.label}</span>
            <span>
              <span className="font-bold">{s.visits}</span> visits · {s.people} people
              {s.of_previous_pct !== null ? <span className="text-muted"> · {pct(s.of_previous_pct)} of the step before</span> : null}
            </span>
          </div>
          <div className="mt-1 h-3 w-full overflow-hidden rounded-full bg-primary-tint" role="img" aria-label={`${pct(s.of_opened_pct)} of visits`}>
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, s.of_opened_pct ?? 0))}%` }} />
          </div>
          {s.dropped ? <p className="mt-1 text-xs text-muted">{s.dropped} visit{s.dropped === 1 ? "" : "s"} stopped here ({pct(share(s.dropped, s.visits))})</p> : null}
        </li>
      ))}
    </ol>
  );
}

function Cohorts({ r }: { r: UsageReport }) {
  const weeks = Array.from({ length: r.returning.weeks_shown }, (_, i) => `Week ${i + 1}`);
  return (
    <Table head={["First ordered in the week of", "New customers", "Came back", ...weeks]}>
      {r.returning.cohorts.map((c) => (
        <tr key={c.week}>
          <td className="whitespace-nowrap px-3 py-2 font-medium">{shortDay(c.week)}</td>
          <td className="px-3 py-2">{c.customers}</td>
          <td className="px-3 py-2">{c.came_back} <span className="text-xs text-muted">{pct(share(c.came_back, c.customers))}</span></td>
          {c.again.map((n, i) => (
            <td key={i} className={`whitespace-nowrap px-3 py-2 ${n ? "bg-primary-tint" : ""}`}>
              {n === null ? <span className="text-muted">—</span> : <>{n} <span className="text-xs text-muted">{pct(share(n, c.customers))}</span></>}
            </td>
          ))}
        </tr>
      ))}
      {!r.returning.cohorts.length ? <tr><td colSpan={3 + weeks.length} className="px-3 py-6 text-center text-muted">No first orders in these dates.</td></tr> : null}
    </Table>
  );
}

/**
 * How people use the app and the website: where visits drop off on the way to an order, and how
 * many new customers order again in the weeks after. From RATION's own usage events and orders;
 * nothing leaves our server and no personal details are shown.
 */
export default function UsagePage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [from, setFrom] = useState(() => day(new Date(Date.now() - 27 * 86_400_000)));
  const [to, setTo] = useState(() => day(new Date()));
  const [storeId, setStoreId] = useState("");
  const [channel, setChannel] = useState<UsageChannel | "">("");
  useUrlFilters({ from: setFrom, to: setTo, store: setStoreId });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  // A built-in extension may serve the numbers while its filter is on (src/extension).
  const source = useStatsSource();
  const args = { from, to, storeId: storeId || null, channel: channel || null };
  const rep = useQuery({
    queryKey: ["usage", from, to, storeId, channel, source?.key ?? ""],
    queryFn: () => (source ? source.load("usage", args) : reports.usage(args)),
    enabled: adminUser && !!from && !!to && from <= to,
  });
  if (!adminUser) return <p className="text-muted">Only admins see this report.</p>;
  const r = rep.data;
  const opened = r?.funnel[0]?.visits ?? 0;
  const ordered = r?.funnel.find((s) => s.step === "ordered")?.visits ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Usage and returning customers</h1>
          <p className="text-sm text-muted">Where visits to the app and the website drop off on the way to an order, and how many new customers order again. Counted by visit and by person; no phone numbers or addresses.</p>
        </div>
        <ExtensionStatsFilter report="usage" />
        <div className="ml-auto flex flex-wrap gap-3">
          <div className="w-40"><Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="w-40"><Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="w-56"><Select label="Location" value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">All locations</option>{(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</Select></div>
          <div className="w-40">
            <Select label="Channel" value={channel} onChange={(e) => setChannel(e.target.value as UsageChannel | "")}>
              <option value="">All channels</option>
              {(Object.keys(USAGE_CHANNEL_LABEL) as UsageChannel[]).map((c) => <option key={c} value={c}>{USAGE_CHANNEL_LABEL[c]}</option>)}
            </Select>
          </div>
        </div>
      </div>
      {from > to ? <p className="text-sm text-danger">The start date is after the end date.</p> : null}
      {rep.error ? <p className="text-sm text-danger">{describeError(rep.error)}</p> : null}
      {!r ? (from <= to ? <Spinner /> : null) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Card><p className="text-xs text-muted">Visits</p><p className="text-2xl font-bold">{opened}</p><p className="text-xs text-muted">{r.funnel[0]?.people ?? 0} people</p></Card>
            <Card><p className="text-xs text-muted">Visits that ordered</p><p className="text-2xl font-bold">{pct(share(ordered, opened))}</p><p className="text-xs text-muted">{ordered} of {opened}</p></Card>
            <Card><p className="text-xs text-muted">Carts left before checkout</p><p className="text-2xl font-bold">{r.checkouts.carts_left}</p><p className="text-xs text-muted">visits with a cart that never pressed Place order</p></Card>
            <Card><p className="text-xs text-muted">Checkouts that failed</p><p className="text-2xl font-bold">{r.checkouts.failed_visits}</p><p className="text-xs text-muted">{r.checkouts.payment_failed} failed payments · {r.checkouts.ordered_after_failing} ordered after trying again</p></Card>
            {/* "Get the app" on the website (0095): all channels and locations (a visit downloads before it orders). */}
            <AppDownloadsCard from={from} to={to} />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="The way to an order" className="lg:col-span-2">
              {opened ? <Funnel r={r} /> : <p className="text-sm text-muted">No visits in these dates.</p>}
              <p className="mt-3 text-xs text-muted">Each visit counts at the furthest step it reached and every step before it (someone reordering from a past order skips the search). A visit with no location chosen counts only under All locations.</p>
            </Card>
            <Card title="Why checkouts failed">
              {r.checkouts.codes.length ? (
                <ul className="divide-y divide-divider text-sm">
                  {r.checkouts.codes.map((c) => <li key={c.code} className="flex justify-between gap-2 py-1.5"><span>{ERROR_LABEL[c.code] ?? c.code}</span><span>{c.times}</span></li>)}
                </ul>
              ) : <p className="text-sm text-muted">None in these dates.</p>}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="By channel">
              {r.channels.length ? (
                <Table head={["Channel", "Visits", "People", "Had a cart", "Started checkout", "Ordered"]}>
                  {r.channels.map((c) => (
                    <tr key={c.channel}>
                      <td className="px-3 py-2 font-medium">{USAGE_CHANNEL_LABEL[c.channel] ?? c.channel}</td>
                      <td className="px-3 py-2">{c.visits}</td>
                      <td className="px-3 py-2">{c.people}</td>
                      <td className="px-3 py-2">{c.carts}</td>
                      <td className="px-3 py-2">{c.checkouts}</td>
                      <td className="px-3 py-2">{c.ordered} <span className="text-xs text-muted">{pct(c.ordered_pct)}</span></td>
                    </tr>
                  ))}
                </Table>
              ) : <p className="text-sm text-muted">No visits in these dates.</p>}
              <p className="mt-2 text-xs text-muted">B2B: visits that used the B2B section, in the app or on the website.</p>
            </Card>
            <Card title="By day">
              {r.days.length ? (
                <div className="max-h-80 overflow-y-auto">
                  <Table head={["Day", "Visits", "Had a cart", "Ordered"]}>
                    {[...r.days].reverse().map((d) => (
                      <tr key={d.day}>
                        <td className="whitespace-nowrap px-3 py-2">{shortDay(d.day)}</td>
                        <td className="px-3 py-2">{d.visits}</td>
                        <td className="px-3 py-2">{d.carts}</td>
                        <td className="px-3 py-2">{d.ordered}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
              ) : <p className="text-sm text-muted">No visits in these dates.</p>}
            </Card>
          </div>

          <Card title="Returning customers by week">
            <div className="mb-3 grid gap-3 sm:grid-cols-3">
              <div><p className="text-xs text-muted">Orders in these dates</p><p className="text-xl font-bold">{r.returning.orders}</p><p className="text-xs text-muted">{r.returning.first_orders} first orders · {r.returning.repeat_orders} repeat orders</p></div>
              <div><p className="text-xs text-muted">Customers who ordered</p><p className="text-xl font-bold">{r.returning.customers}</p></div>
              <div><p className="text-xs text-muted">Of them, came back after their first week</p><p className="text-xl font-bold">{r.returning.returning_customers}</p><p className="text-xs text-muted">{pct(share(r.returning.returning_customers, r.returning.customers))}</p></div>
            </div>
            <Cohorts r={r} />
            <p className="mt-2 text-xs text-muted">Each row: the customers whose first order was in that week (Monday to Sunday, India time), and how many of them ordered again in each week after. A dash: that week has not begun. With a channel chosen, App and Website count only orders placed in the app or on the website since this was recorded.</p>
          </Card>
          <Definitions keys={["usage_funnel", "returning_customers"]} />
        </>
      )}
    </div>
  );
}
