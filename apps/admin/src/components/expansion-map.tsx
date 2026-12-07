"use client";

// reports build (0192; next-level review point 157): Stores > Where people want us. Customers only (10-minute and 2-day),
// never B2B. When a customer's location check finds no store, the database notes only a rough cell of about 500 m, the
// day and the section: no person, phone, device or exact spot. Here they show as a heat map for a date range, beside the
// households' waitlist spots and how busy today's store areas are (today's customer orders). The owner decides where to
// open: nothing here is AI and nothing happens by itself. Built once here, so Console 2 has it too; its "Real numbers"
// button leaves its own and pushed orders out of today's orders.
import { CELL_DEGREES, type ExpansionMap } from "@ration/api";
import { indiaDay, indiaDaysAgo } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, NotForRole, PageHead, StatGrid, Toolbar } from "@/components/page-head";
import { rationReportsApi } from "@/components/ration-reports";
import { Card, Checkbox, Field, Select, Spinner, Stat, Table } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { describeError } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";

const ExpansionMapView = dynamic(() => import("@/components/expansion-map-view").then((m) => m.ExpansionMapView), { ssr: false, loading: () => <Spinner /> });

type Section = "all" | "ten_min" | "two_day";
const SECTION_LABEL: Record<Section, string> = { all: "10-minute and 2-day", ten_min: "10-minute", two_day: "2-day" };
const KIND_LABEL: Record<ExpansionMap["stores"][number]["kind"], string> = { dark_store: "Dark store", godown: "Godown" };

export function ExpansionMapPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [from, setFrom] = useState(() => indiaDaysAgo(29));
  const [to, setTo] = useState(() => indiaDay());
  const [section, setSection] = useState<Section>("all");
  const [areas, setAreas] = useState(true);
  const [waitlist, setWaitlist] = useState(true);
  useUrlFilters({ from: setFrom, to: setTo });
  const source = useStatsSource();
  const args = { from, to };
  const q = useQuery({
    queryKey: ["expansion-map", from, to, source?.key ?? ""],
    queryFn: () => (source ? source.load("expansionMap", args) : rationReportsApi.expansionMap(args)),
    enabled: adminUser && !!from && !!to && from <= to,
  });
  if (!adminUser) return <NotForRole crumbs={["Stores"]} title="Where people want us" />;
  const m = q.data;
  const cells = m ? m.cells.filter((c) => (section === "all" ? c.days : c[section]) > 0) : [];
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Stores"]} title="Where people want us"
        sub={<>Where customers looked for us and found no store (10-minute or 2-day; not businesses), beside the <Link href="/waitlist" className="font-semibold text-primary-ink">area waitlist</Link> and how busy today&apos;s store areas are. Only a rough cell of about 500 m, the day and the section are kept: nothing about who looked. You decide where to open.</>} />
      <Toolbar card right={<ExtensionStatsFilter report="expansionMap" />}>
        <div className="w-40"><Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="w-40"><Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="w-48">
          <Select label="Section" value={section} onChange={(e) => setSection(e.target.value as Section)}>
            {(Object.keys(SECTION_LABEL) as Section[]).map((s) => <option key={s} value={s}>{SECTION_LABEL[s]}</option>)}
          </Select>
        </div>
        <Checkbox label="Today's store areas" checked={areas} onChange={(e) => setAreas(e.target.checked)} />
        <Checkbox label="Waitlist spots" checked={waitlist} onChange={(e) => setWaitlist(e.target.checked)} />
      </Toolbar>
      {from > to ? <p className="text-sm text-danger-ink">The start date is after the end date.</p> : null}
      {q.error ? <p className="text-sm text-danger-ink">{describeError(q.error)}</p> : null}
      {!m ? (q.isLoading && from <= to ? <Spinner /> : null) : (
        <>
          <StatGrid cols={4}>
            <Stat label="Cells with no store" value={m.totals.cells.toLocaleString("en-IN")} sub={`about ${Math.round(CELL_DEGREES * 111_000)} m each`} />
            <Stat label="10-minute: cell-days" value={m.totals.ten_min.toLocaleString("en-IN")} />
            <Stat label="2-day: cell-days" value={m.totals.two_day.toLocaleString("en-IN")} />
            <Stat label="Households on the waitlist" value={m.waitlist.length} sub="signed up in these dates" />
          </StatGrid>
          <Card title="The map">
            <ExpansionMapView map={m} section={section} show={{ areas, waitlist }} />
            <p className="mt-2 text-xs text-muted">Heat: the more days someone looked from a cell and found no store, the hotter. Gold dots: households on the waitlist (grey: a store&apos;s opening has told them). Green areas: each store&apos;s area, darker the more customer orders it has today; the number is today&apos;s orders.</p>
          </Card>
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <Card title="The busiest cells" sub="Where people looked most, by the cell's centre (open it on the map above).">
              {cells.length ? (
                <Table head={["Cell centre", "Days", "10-minute", "2-day"]}>
                  {cells.slice(0, 20).map((c) => (
                    <tr key={`${c.lat},${c.lng}`}>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{c.lat.toFixed(4)}, {c.lng.toFixed(4)}</td>
                      <td className="px-3 py-2 font-bold">{c.days}</td>
                      <td className="px-3 py-2">{c.ten_min || "—"}</td>
                      <td className="px-3 py-2">{c.two_day || "—"}</td>
                    </tr>
                  ))}
                </Table>
              ) : <EmptyState compact title="No checks without a store in these dates." hint="They are noted from the first location check that finds no store." />}
            </Card>
            <Card title="Today's store areas">
              {m.stores.length ? (
                <Table head={["Store", "Kind", "Orders today"]}>
                  {[...m.stores].sort((a, b) => b.orders_today - a.orders_today).map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-2 font-bold">{s.name} <span className="text-xs text-muted">{s.code}</span></td>
                      <td className="px-3 py-2">{KIND_LABEL[s.kind] ?? s.kind}</td>
                      <td className="px-3 py-2">{s.orders_today}</td>
                    </tr>
                  ))}
                </Table>
              ) : <EmptyState compact title="No dark stores or godowns yet." />}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
