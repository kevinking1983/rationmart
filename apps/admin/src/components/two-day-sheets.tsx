"use client";

import {
  TWO_DAY_SHEET_LABEL,
  VEHICLE_TYPE_LABEL,
  bagLabels,
  createOpsReportsApi,
  describeOpsReportsError,
  formatSlot,
  formatTimeIst,
  sheetWarnings,
  type TwoDaySheet,
  type TwoDaySheets,
} from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { EmptyState, NotForRole, PageHead, Tabs } from "@/components/page-head";
import { Button, Card, Spinner, Table, fmtDate } from "@/components/ui";
import { describeError } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { isStaff, useAuth } from "@/stores/auth";

// opsreports build (0179, review point 142): Ops > 2-day plan > the three print sheets of a slot's plan,
// built like the morning pick list (one page, a Print button, the page's own print look). The pick list
// adds up every item across the slot's orders, sorted by shelf; one label per bag with the order number,
// route and rider, stop and "bag 1 of 2" (never a phone number or an address); a load sheet per route,
// last stop first. Store staff of the godown and admins, as the plan. Nothing changes by printing; no AI.
// Console 2 shows the same page (there is nothing to filter: these are the bags that leave the godown).

const api = createOpsReportsApi(supabase);
const err = (e: unknown) => describeOpsReportsError(e) ?? describeError(e);
const SHEETS: TwoDaySheet[] = ["pick", "labels", "load"];

/** Only the sheet prints: the Console's menu and the page's buttons stay off the paper. */
const PRINT_CSS = `@media print {
  body * { visibility: hidden !important; }
  .two-day-sheet, .two-day-sheet * { visibility: visible !important; }
  .two-day-sheet { position: absolute; left: 0; top: 0; width: 100%; }
  .sheet-break { break-after: page; }
  .label-box { break-inside: avoid; }
}`;

export function TwoDaySheetsPage({ storeId, slotStart, sheet, onSheet }: { storeId: string | null; slotStart: string | null; sheet: TwoDaySheet; onSheet: (s: TwoDaySheet) => void }) {
  const profile = useAuth((s) => s.profile);
  const q = useQuery({
    queryKey: ["two-day-sheets", storeId, slotStart],
    queryFn: () => api.sheets(storeId!, slotStart!),
    enabled: isStaff(profile) && !!storeId && !!slotStart,
  });
  if (!isStaff(profile)) return <NotForRole crumbs={["Ops"]} title="2-day sheets" who="admins and store staff" />;
  const s = q.data;
  return (
    <div className="space-y-4">
      <style>{PRINT_CSS}</style>
      <PageHead crumbs={["Ops", { label: "2-day plan", href: "/ops/two-day" }]} title={TWO_DAY_SHEET_LABEL[sheet]}
        sub={s ? <>{s.store.name}, {formatSlot(s)}. From the plan made {fmtDate(s.plan.made_at)}; riders leave at {formatTimeIst(s.plan.depart_at)}. Print it again after the plan changes.</> : null}
        actions={<Button variant="secondary" disabled={!s} onClick={() => window.print()}>Print</Button>} />
      <Tabs label="Sheet" value={sheet} onChange={onSheet} tabs={SHEETS.map((x) => ({ value: x, label: TWO_DAY_SHEET_LABEL[x] }))} />
      {!storeId || !slotStart ? <EmptyState title="Choose a slot on the 2-day plan" hint="The sheets come from a slot's plan." action={<Link href="/ops/two-day" className="font-bold text-primary-ink">Ops › 2-day plan</Link>} />
        : q.error ? <p className="text-sm text-danger-ink">{err(q.error)}</p>
        : !s ? <Spinner />
        : <SheetBody s={s} sheet={sheet} />}
    </div>
  );
}

function SheetBody({ s, sheet }: { s: TwoDaySheets; sheet: TwoDaySheet }) {
  const warnings = sheetWarnings(s);
  return (
    <div className="two-day-sheet space-y-3">
      <p className="hidden text-sm font-bold print:block">{TWO_DAY_SHEET_LABEL[sheet]} · {s.store.name} · {formatSlot(s)}</p>
      {warnings.length ? (
        <div role="status" className="rounded-card border border-danger/30 bg-danger-tint px-3 py-2 text-sm text-danger-ink">
          <p className="font-bold">Check before loading</p>
          <ul className="list-disc pl-5">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      ) : null}
      {!s.orders ? <EmptyState compact title="No orders on this plan" hint="Orders on the plan's routes show here." />
        : sheet === "pick" ? <PickSheet s={s} />
        : sheet === "labels" ? <LabelSheet s={s} />
        : <LoadSheets s={s} />}
    </div>
  );
}

function PickSheet({ s }: { s: TwoDaySheets }) {
  return (
    <Card title={`Pick list · ${s.pick_units} items for ${s.orders} orders`} sub="Every item of the slot's orders on the plan, added up, in shelf order. Items without a shelf come last.">
      <Table head={["Shelf", "Item", "Size", "Pick", "Orders", "Picked"]}>
        {s.pick.map((l) => (
          <tr key={l.product_id} className="border-b border-line-soft last:border-0">
            <td className="px-2 py-2 font-mono font-bold">{l.bin ?? "–"}</td>
            <td className="px-2 py-2 font-semibold">{l.name}{l.loose ? <span className="font-normal text-muted"> · weigh from the basin</span> : null}</td>
            <td className="px-2 py-2">{l.unit_label}</td>
            <td className="px-2 py-2 text-lg font-black">{l.quantity}</td>
            <td className="px-2 py-2">{l.orders}</td>
            <td className="px-2 py-2"><span aria-hidden className="inline-block h-5 w-5 rounded border-2 border-line" /></td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

function LabelSheet({ s }: { s: TwoDaySheets }) {
  const labels = bagLabels(s.labels);
  const day = new Date(s.slot_start).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  return (
    <>
      <p className="text-sm text-muted print:hidden">{labels.length} labels for {s.orders} orders, one per bag (a bag holds up to {Number(s.bag_kg)} kg; set in Settings). Order number, route, rider, stop and bag only: no phone number or address.</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 print:grid-cols-3">
        {labels.map((l) => (
          <div key={`${l.order_id}-${l.bag}`} className="label-box rounded-lg border-2 border-ink p-3">
            <p className="font-mono text-xl font-black">#{l.order_number}</p>
            <p className="text-sm font-bold">Route {l.route_no} · {l.rider}</p>
            <p className="text-sm">Stop {l.seq}</p>
            <p className="mt-1 text-lg font-black">Bag {l.bag} of {l.bags}</p>
            <p className="text-xs text-muted">{s.store.name} · {day}</p>
          </div>
        ))}
      </div>
    </>
  );
}

function LoadSheets({ s }: { s: TwoDaySheets }) {
  return (
    <>
      <p className="text-sm text-muted print:hidden">One sheet per route, last stop first: load in this order, so the first stop comes out first.</p>
      {s.load.map((r) => (
        <div key={r.route_no} className="sheet-break">
          <Card title={`Route ${r.route_no} · ${r.rider} · ${VEHICLE_TYPE_LABEL[r.vehicle_type]}`} sub={`${r.stops.length} stops · ${r.stops.reduce((n, x) => n + x.bags, 0)} bags`}>
            {r.stops.length ? (
              <Table head={["Load", "Stop", "Order", "Bags", "Weight", "Arrives", "Loaded"]}>
                {r.stops.map((x, i) => (
                  <tr key={x.order_id} className="border-b border-line-soft last:border-0">
                    <td className="px-2 py-2 font-black">{i + 1}</td>
                    <td className="px-2 py-2 font-semibold">{x.seq}</td>
                    <td className="px-2 py-2 font-mono">#{x.order_number}</td>
                    <td className="px-2 py-2">{x.bags}</td>
                    <td className="px-2 py-2">{Number(x.kg).toFixed(1)} kg</td>
                    <td className="px-2 py-2">{formatTimeIst(x.eta)}</td>
                    <td className="px-2 py-2"><span aria-hidden className="inline-block h-5 w-5 rounded border-2 border-line" /></td>
                  </tr>
                ))}
              </Table>
            ) : <EmptyState compact title="No orders on this route" />}
          </Card>
        </div>
      ))}
    </>
  );
}
