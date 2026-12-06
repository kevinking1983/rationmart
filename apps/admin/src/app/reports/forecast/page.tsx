"use client";

import { isOff, type ForecastReport } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { AiSuggestion } from "@/components/ai";
import { NotForRole, PageHead, Toolbar } from "@/components/page-head";
import { AiBadge, Button, Card, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { admin, analytics, describeError, qk } from "@/lib/api";
import { useUrlParams } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pct = (x: number | null | undefined) => (x === null || x === undefined ? "—" : `${Math.round(x * 100)}%`);
const signedPct = (x: number | null | undefined) => (x === null || x === undefined ? "—" : `${x > 0 ? "+" : ""}${Math.round(x * 100)}%`);
// Series colours from the palette: ordered (primary green, solid) and forecast (gold ink, dashed); checked for colour-blind separation.
const ORDERED = "var(--primary)";
const FORECAST = "var(--gold-ink)";

type Item = NonNullable<ForecastReport["item"]>;

// forecast build (0188, point 147): where the month-start and festival lifts came from.
const BASIS: Record<string, string> = { item: "learned from this item", store: "learned from this location", settings: "from Settings" };
const times = (f: number) => `×${Number(f).toFixed(2)}`;
function calendarText(c: NonNullable<Item["calendar"]>): string {
  const parts: string[] = [];
  if (c.month) parts.push(`Month start (days 1 to ${c.month.days_1_to}): ${times(c.month.factor)}, ${BASIS[c.month.basis] ?? c.month.basis}`);
  const seen = new Set<string>();
  for (const f of c.festivals ?? []) {
    if (seen.has(f.festival)) continue;
    seen.add(f.festival);
    parts.push(`${f.festival} on ${f.day}: ${times(f.factor)} on the days before it, ${BASIS[f.basis] ?? f.basis}`);
  }
  return parts.join(" · ");
}

/** History against forecast: what was ordered (solid), the forecast made for each day (dashed), days out of stock (shaded). */
function ForecastChart({ item }: { item: Item }) {
  const [hover, setHover] = useState<number | null>(null);
  const points = [
    ...item.history.map((h) => ({ day: h.day, ordered: h.units as number | null, forecast: h.forecast, out: h.censored, future: false })),
    ...item.forecast.map((f) => ({ day: f.day, ordered: null as number | null, forecast: f.units as number | null, out: false, future: true })),
  ];
  const W = 760, H = 220, L = 40, R = 12, T = 12, B = 28;
  const max = Math.max(1, ...points.map((p) => Math.max(p.ordered ?? 0, p.forecast ?? 0)));
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, points.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const path = (get: (p: (typeof points)[number]) => number | null) => {
    let d = "";
    let pen = false;
    points.forEach((p, i) => {
      const v = get(p);
      if (v === null) return void (pen = false);
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const step = (W - L - R) / Math.max(1, points.length - 1);
  const firstFuture = points.findIndex((p) => p.future);
  const ticks = [0, max / 2, max].map((v) => Math.round(v * 10) / 10);
  const h = hover !== null ? points[hover] : null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-4 text-xs text-muted">
        <span className="flex items-center gap-1"><svg width="22" height="6" aria-hidden><line x1="0" y1="3" x2="22" y2="3" stroke={ORDERED} strokeWidth="2" /></svg>Ordered</span>
        <span className="flex items-center gap-1"><svg width="22" height="6" aria-hidden><line x1="0" y1="3" x2="22" y2="3" stroke={FORECAST} strokeWidth="2" strokeDasharray="5 3" /></svg>Forecast <AiBadge /></span>
        <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm bg-sunken" />Out of stock (not counted as demand)</span>
      </div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[520px]" role="img" aria-label={`${item.name}: units ordered a day against the forecast`} onMouseLeave={() => setHover(null)}>
          {points.map((p, i) => (p.out ? <rect key={`o${i}`} x={x(i) - step / 2} y={T} width={step} height={H - T - B} fill="var(--sunken)" /> : null))}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--line-soft)" strokeWidth="1" />
              <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="var(--muted)">{t}</text>
            </g>
          ))}
          {firstFuture > 0 ? <line x1={x(firstFuture) - step / 2} x2={x(firstFuture) - step / 2} y1={T} y2={H - B} stroke="var(--line)" strokeDasharray="2 3" /> : null}
          {[0, firstFuture > 0 ? firstFuture : -1, points.length - 1].filter((i) => i >= 0).map((i) => (
            <text key={`t${i}`} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} fontSize="10" fill="var(--muted)">{points[i].day.slice(5)}</text>
          ))}
          <path d={path((p) => p.ordered)} fill="none" stroke={ORDERED} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          <path d={path((p) => p.forecast)} fill="none" stroke={FORECAST} strokeWidth="2" strokeDasharray="5 3" strokeLinejoin="round" strokeLinecap="round" />
          {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--muted)" strokeWidth="1" /> : null}
          {points.map((_, i) => <rect key={`h${i}`} x={x(i) - step / 2} y={T} width={step} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />)}
        </svg>
      </div>
      <p className="h-5 text-xs text-muted" aria-live="polite">
        {h ? `${h.day}${h.out ? " · out of stock" : ""} · ordered ${h.ordered ?? "—"} · forecast ${h.forecast ?? "—"}` : "Hover over the chart for a day's figures."}
      </p>
    </div>
  );
}

/**
 * Reports > Forecast: units a day for the next 14 days per item at a RATION location, with the
 * accuracy beside it. Forecasting is AI (CLAUDE.md): it serves information; reorder suggestions use
 * it, and a person decides every order.
 */
export default function ForecastPage() {
  const qc = useQueryClient();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const locations = useMemo(() => (stores.data ?? []).filter((s) => s.kind === "dark_store" || s.kind === "godown"), [stores.data]);
  const [picked, setPicked] = useState("");
  const storeId = locations.some((l) => l.id === picked) ? picked : locations[0]?.id ?? "";
  const [item, setItem] = useState("");
  // An alert's or the assistant's "Open" link (?store=&item=), read once the page is on screen.
  useUrlParams((q) => { setPicked(q.get("store") ?? ""); setItem(q.get("item") ?? ""); });
  const [table, setTable] = useState(false);
  const source = useStatsSource();
  const rep = useQuery({
    queryKey: ["forecast", storeId, item, source?.key ?? ""],
    queryFn: () => (source ? source.load("forecast", { storeId, productId: item || null }) : analytics.forecast(storeId, item || null)),
    enabled: adminUser && !!storeId,
  });
  const refresh = useMutation({ mutationFn: analytics.refresh, onSuccess: () => void qc.invalidateQueries({ queryKey: ["forecast"] }) });
  if (!adminUser) return <NotForRole crumbs={["Reports"]} title="Forecast (AI)" />;
  const r = rep.data;
  const d = r && !isOff(r) ? r : null;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title={<>Forecast <AiBadge /></>} sub="Units customers are expected to order a day for the next 14 days, from order history, with how far off the same method was over the last two weeks. Days an item was out of stock do not count as days without demand." />
      {/* console3 build (p30): the filters card; Console 2's Real figures filter on its right. */}
      <Toolbar card right={<ExtensionStatsFilter report="forecast" />}>
          <div className="w-56"><Select label="Location" value={storeId} onChange={(e) => { setPicked(e.target.value); setItem(""); }}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.code})</option>)}</Select></div>
          <Button variant="secondary" loading={refresh.isPending} onClick={() => refresh.mutate()}>Refresh now</Button>
      </Toolbar>
      {rep.error ? <p className="text-sm text-danger-ink">{describeError(rep.error)}</p> : null}
      {refresh.error ? <p className="text-sm text-danger-ink">{describeError(refresh.error)}</p> : null}
      {rep.isLoading ? <Spinner /> : r && isOff(r) ? (
        <Card><p className="text-sm">The demand forecast is switched off. Turn it on (Admins only to test) in <Link href="/ai" className="font-bold text-primary-ink hover:underline">AI features</Link>; reorder suggestions use the 28-day average meanwhile.</p></Card>
      ) : d ? (
        <>
          <AiSuggestion title="Demand forecast (AI)" note="Information only: nothing happens from it.">
            <p>
              Method: day-of-week effects and exponential smoothing over the last 56 days (as of {d.as_of}{d.made_at ? `, worked out ${fmtDate(d.made_at)}` : ""}{d.live ? ", now" : ", nightly"}){d.method ? ` (${d.method})` : ""}.
              {/* forecast build (0188, point 147): the month start and festivals. */}
              {d.settings ? ` It expects ${d.settings.month_start_pct}% more on days 1 to ${d.settings.month_start_days} of the month and ${d.settings.festival_pct}% more of a festival's own items on the ${d.settings.festival_days} days before it, until it has learned the real lift from orders (Settings > Forecast: month start and festivals).` : ""}
              {" "}Error is the weighted average miss over the last 14 days; bias above 0 means it forecast too much. It changes nothing: Reorder suggestions use it, and you decide every order.
            </p>
          </AiSuggestion>
          {d.item ? (
            <Card tone="outline" title={`${d.item.name} ${d.item.unit_label}`} actions={<Button size="sm" variant="secondary" onClick={() => setItem("")}>All items</Button>}>
              <div className="space-y-3 text-sm">
                <div className="flex flex-wrap gap-6">
                  <span>Next 7 days: <b>{d.item.forecast.slice(0, 7).reduce((n, f) => n + Number(f.units), 0).toFixed(1)}</b></span>
                  <span>Error: <b>{pct(d.item.wape)}</b> (MAPE {pct(d.item.mape)}, over {d.item.accuracy_days} days in stock)</span>
                  <span>Bias: <b>{signedPct(d.item.bias)}</b></span>
                  {d.item.calendar ? <span>{calendarText(d.item.calendar)}</span> : null}
                  {d.item.dow_index ? <span>By weekday: {d.item.dow_index.map((v, i) => `${DAYS[i]} ${Number(v).toFixed(2)}`).join(" · ")}</span> : null}
                </div>
                {d.item.history.length ? <ForecastChart item={d.item} /> : <p className="text-muted">No history for this item here.</p>}
                <Button size="sm" variant="secondary" onClick={() => setTable(!table)}>{table ? "Hide the figures" : "Show the figures as a table"}</Button>
                {table ? (
                  <Table head={["Day", "Ordered", "Counted as", "Out of stock", "Looked for while out", "Forecast"]}>
                    {[...d.item.history.map((h) => [h.day, h.units, h.adjusted ?? "not counted", h.out_fraction ? `${Math.round(h.out_fraction * 100)}%` : "", h.wanted_while_out || "", h.forecast ?? ""]),
                      ...d.item.forecast.map((f) => [f.day, "", "", "", "", f.units])].map((row) => (
                      <tr key={String(row[0])}>{row.map((c, i) => <td key={i} className="px-3 py-1 text-xs">{String(c)}</td>)}</tr>
                    ))}
                  </Table>
                ) : null}
              </div>
            </Card>
          ) : null}
          <Card title={`Items (${d.items.length})`}>
            {d.items.length ? (
              <Table head={["Item", "Next 7 days", "Next 14 days", "A day", "Error", "Bias", "Days out", "Looked for while out"]}>
                {d.items.map((i) => (
                  <tr key={i.product_id} className={i.product_id === item ? "bg-cream" : ""}>
                    <td className="px-3 py-2"><button type="button" className="text-left font-bold text-primary-ink underline" onClick={() => setItem(i.product_id)}>{i.name}</button> <span className="block text-xs text-muted">{i.item_code} · {i.unit_label}</span>{i.boosts?.length ? <span className="block text-xs text-gold-ink">More expected: {i.boosts.join(", ")}</span> : null}</td>
                    <td className="px-3 py-2">{Number(i.next_7).toFixed(1)}</td>
                    <td className="px-3 py-2">{Number(i.next_14).toFixed(1)}</td>
                    <td className="px-3 py-2">{i.per_day}</td>
                    <td className={`px-3 py-2 ${(i.wape ?? 0) > 0.5 ? "text-danger-ink" : ""}`}>{pct(i.wape)}</td>
                    <td className="px-3 py-2">{signedPct(i.bias)}</td>
                    <td className="px-3 py-2">{i.censored_days || "—"}{i.adjusted_days ? <span className="block text-xs text-muted">{i.adjusted_days} partly</span> : null}</td>
                    <td className="px-3 py-2">{i.wanted_while_out || "—"}</td>
                  </tr>
                ))}
              </Table>
            ) : <p className="text-sm text-muted">No forecasts here yet. They are worked out every night (01:37 India time) for items that sold in the last 8 weeks; use Refresh now after turning the feature on.</p>}
          </Card>
        </>
      ) : null}
    </div>
  );
}
