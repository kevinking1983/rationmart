"use client";

// Console 1 for the delivery app's rules (0085): the rider rules, each rider's history and
// ratings, re-trips for a heavy load, and door steps taken on a faked position. Fixed rules the team
// sets; nothing here is AI. (Console 2 is this Console plus the owner's tools, so these are there too.)
import { RATING_TAGS, createRiderAppApi, describeRiderAppError, type RiderRules } from "@ration/api";
import { formatInr, formatIndiaDay, indiaDay, indiaDaysAgo } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, Tabs } from "@/components/page-head";
import { Badge, Button, Card, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { describeError } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { SettingChanges } from "./setting-changes";

export const riderApp = createRiderAppApi(supabase);
const appError = (e: unknown) => describeRiderAppError(e) ?? describeError(e);
/** YYYY-MM-DD in India time, n days ago. */
const fmtDay = (d: string) => formatIndiaDay(d, { weekday: "short", day: "numeric", month: "short" });
const tagLabel = (t: string) => RATING_TAGS.find((x) => x.tag === t)?.label ?? t;

type RuleKey = Exclude<keyof RiderRules, "updated_at" | "updated_by_name">;
const RULE_ROWS: { key: RuleKey; label: string; unit: string; hint: string }[] = [
  { key: "pool_radius_m", label: "Available orders: stores within", unit: "m", hint: "The Available tab lists ready orders from stores this close to the rider, and taking one needs the rider this close. A B2B shop's own riders see all of their shop's orders." },
  { key: "offer_accept_s", label: "Seconds to accept an order given automatically", unit: "s", hint: "Not accepted in time, the order goes to the next rider (as a decline). Orders taken from Available, or a rider an admin chooses, need no accepting." },
  { key: "retrip_margin_pct", label: "Re-trip: weight above the vehicle's limit by", unit: "%", hint: "Staff can ask for a re-trip only when even a low estimate of the order's weight is above the vehicle's limit plus this margin." },
  { key: "rating_days", label: "Customers can rate a delivery for", unit: "days", hint: "Stars and quick tags after delivery. Riders see only their own average." },
  // checkout build (0156): the rider is picked just after the order and tried again every minute.
  { key: "no_rider_alert_min", label: "Alert when an order has no rider for", unit: "min", hint: "The rider is picked just after the order and tried again every minute. Past this time the order shows red in the control room and the Console rings (admins and the store's staff); the alert closes once a rider has it." },
];

/** Delivery rules > Riders: the pool distance, the accept timer, the re-trip margin, the rating days and the no-rider alert. */
export function RiderRulesCard({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ["rider-rules"], queryFn: riderApp.admin.rules, enabled: admin });
  const [edit, setEdit] = useState<Record<RuleKey, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const patch: Partial<RiderRules> = {};
      for (const r of RULE_ROWS) {
        const v = Number(edit?.[r.key]);
        if (!Number.isInteger(v)) throw new Error("Enter every value as a whole number.");
        patch[r.key] = v;
      }
      return riderApp.admin.setRules(patch);
    },
    onSuccess: (r) => { qc.setQueryData(["rider-rules"], r); setEdit(null); setError(null); },
    onError: (e) => setError(e instanceof Error && !("code" in e) && !describeRiderAppError(e) ? e.message : appError(e)),
  });
  if (!admin) return null;
  const r = rules.data;
  return (
    <Card title="Riders" actions={r && !edit ? <Button size="sm" variant="secondary" onClick={() => setEdit(Object.fromEntries(RULE_ROWS.map((x) => [x.key, String(r[x.key])])) as Record<RuleKey, string>)}>Change</Button> : null}>
      {rules.isLoading ? <Spinner /> : rules.error ? <p className="text-sm text-danger-ink">{appError(rules.error)}</p> : r ? (
        <div className="space-y-3">
          {RULE_ROWS.map((row) => (
            <div key={row.key}>
              {edit ? (
                <Field label={`${row.label} (${row.unit})`} value={edit[row.key]} inputMode="numeric" onChange={(e) => setEdit({ ...edit, [row.key]: e.target.value })} />
              ) : (
                <p className="text-sm"><span className="text-muted">{row.label}: </span><span className="font-semibold">{r[row.key]} {row.unit}</span></p>
              )}
              <p className="text-xs text-muted">{row.hint}</p>
            </div>
          ))}
          {edit ? (
            <div className="flex gap-3">
              <Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
              <Button variant="ghost" onClick={() => { setEdit(null); setError(null); }}>Cancel</Button>
            </div>
          ) : r.updated_by_name ? <p className="text-xs text-muted">Last changed by {r.updated_by_name}{r.updated_at ? `, ${fmtDate(r.updated_at)}` : ""}.</p> : null}
          {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        </div>
      ) : null}
      <SettingChanges setting="rider_rules" />
    </Card>
  );
}

const RANGES = [
  { key: "7", label: "Last 7 days", days: 6 },
  { key: "30", label: "Last 30 days", days: 29 },
  { key: "90", label: "Last 90 days", days: 89 },
];

/** Riders and tabs: each rider's full history (date filter, totals per day and week) and ratings. */
export function RiderHistoryCard({ riders }: { riders: { id: string; name: string | null }[] }) {
  const [rider, setRider] = useState<string>("");
  const [range, setRange] = useState("7");
  const [by, setBy] = useState<"day" | "week">("day");
  const days = RANGES.find((x) => x.key === range)?.days ?? 6;
  const from = indiaDaysAgo(days);
  const to = indiaDay();
  const ratings = useQuery({ queryKey: ["rider-ratings", from, to], queryFn: () => riderApp.admin.ratings(from, to) });
  const history = useQuery({ queryKey: ["rider-history", rider, from, to], queryFn: () => riderApp.admin.history(rider, from, to), enabled: !!rider });
  const h = history.data;
  const groups = h ? (by === "day" ? h.days.map((d) => ({ ...d, label: fmtDay(d.day) })) : h.weeks.map((w) => ({ ...w, label: `Week of ${fmtDay(w.week)}` }))) : [];
  return (
    <Card title="History and ratings">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="w-64">
          <Select label="Rider" value={rider} onChange={(e) => setRider(e.target.value)}>
            <option value="">Choose a rider</option>
            {riders.map((r) => <option key={r.id} value={r.id}>{r.name ?? "Rider"}</option>)}
          </Select>
        </div>
        <div className="w-48">
          <Select label="Period" value={range} onChange={(e) => setRange(e.target.value)}>
            {RANGES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </Select>
        </div>
        <Tabs label="Group the history" value={by} onChange={setBy} tabs={[{ value: "day", label: "Per day" }, { value: "week", label: "Per week" }]} />
      </div>
      {ratings.isLoading ? <Spinner /> : ratings.error ? <p className="text-sm text-danger-ink">{appError(ratings.error)}</p> : ratings.data?.length ? (
        <Table head={["Rider", "Average", "Ratings", "Polite", "On time", "Careful", "1 or 2 stars"]}>
          {ratings.data.map((r) => (
            <tr key={r.rider_id} className={r.rider_id === rider ? "bg-cream/40" : ""}>
              <td className="px-3 py-2"><button type="button" className="font-medium text-primary-ink" onClick={() => setRider(r.rider_id)}>{r.name ?? "Rider"}</button></td>
              <td className="px-3 py-2 font-semibold">★ {Number(r.avg).toFixed(2)}</td>
              <td className="px-3 py-2">{r.count}</td>
              <td className="px-3 py-2">{r.polite}</td>
              <td className="px-3 py-2">{r.on_time}</td>
              <td className="px-3 py-2">{r.careful}</td>
              <td className={`px-3 py-2 ${r.low ? "text-danger-ink" : ""}`}>{r.low}</td>
            </tr>
          ))}
        </Table>
      ) : <p className="text-sm text-muted">No ratings in this period.</p>}
      {!rider ? null : history.isLoading ? <Spinner /> : history.error ? <p className="mt-3 text-sm text-danger-ink">{appError(history.error)}</p> : h ? (
        <div className="mt-4 space-y-3">
          <p className="text-sm">
            <span className="font-semibold">{h.totals.deliveries}</span> delivered{h.totals.failed ? `, ${h.totals.failed} failed at the door` : ""} ·{" "}
            <span className="font-semibold">{Number(h.totals.km).toFixed(1)} km</span> · pay <span className="font-semibold">{formatInr(h.totals.pay)}</span>
            {h.totals.tips ? ` + tips ${formatInr(h.totals.tips)}` : ""}
            {h.rating?.count ? ` · ★ ${Number(h.rating.avg).toFixed(2)} from ${h.rating.count}` : ""}
          </p>
          {groups.length ? (
            <Table head={[by === "day" ? "Day" : "Week", "Delivered", "Failed", "Distance", "Pay", "Tips"]}>
              {groups.map((g) => (
                <tr key={g.label}>
                  <td className="px-3 py-2">{g.label}</td>
                  <td className="px-3 py-2">{g.deliveries}</td>
                  <td className="px-3 py-2">{g.failed || "—"}</td>
                  <td className="px-3 py-2">{Number(g.km).toFixed(1)} km</td>
                  <td className="px-3 py-2">{formatInr(g.pay)}</td>
                  <td className="px-3 py-2">{g.tips ? formatInr(g.tips) : "—"}</td>
                </tr>
              ))}
            </Table>
          ) : null}
          {h.rows.length ? (
            <Table head={["When", "Order", "Store", "Outcome", "Distance", "Pay", "Rating"]}>
              {h.rows.map((r) => (
                <tr key={r.order_id}>
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDate(r.at)}</td>
                  <td className="px-3 py-2"><Link href={`/orders/${r.order_id}`} className="font-semibold text-primary-ink">#{r.order_number}</Link></td>
                  <td className="px-3 py-2">{r.store}</td>
                  <td className="px-3 py-2">{r.outcome === "failed" ? <span className="text-danger-ink">Failed at the door</span> : "Delivered"}</td>
                  <td className="px-3 py-2">{Number(r.km).toFixed(1)} km</td>
                  <td className="px-3 py-2">{formatInr(r.pay)}{r.tip ? <span className="block text-xs text-muted">+ tip {formatInr(r.tip)}</span> : null}</td>
                  <td className="px-3 py-2">{r.rating ? <>★ {r.rating.stars}<span className="block text-xs text-muted">{r.rating.tags.map(tagLabel).join(", ")}</span></> : "—"}</td>
                </tr>
              ))}
            </Table>
          ) : <p className="text-sm text-muted">No deliveries in this period.</p>}
        </div>
      ) : null}
    </Card>
  );
}

/** Riders and tabs: re-trips for a heavy load waiting for an admin. Approving puts the first trip's pay on the rider's tab as a bonus, under you. */
export function RetripsCard() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["retrips", "pending"], queryFn: () => riderApp.admin.retrips("pending") });
  const [error, setError] = useState<string | null>(null);
  const ask = useDialog();
  const decide = useMutation({
    mutationFn: ({ id, approve, note }: { id: string; approve: boolean; note?: string }) => riderApp.admin.decideRetrip(id, approve, note),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["retrips"] }); void qc.invalidateQueries({ queryKey: ["rider-tabs"] }); },
    onError: (e) => setError(appError(e)),
  });
  if (!list.isLoading && !list.error && !list.data?.length) return null;
  return (
    <Card title="Re-trips for a heavy load">
      {list.isLoading ? <Spinner /> : list.error ? <p className="text-sm text-danger-ink">{appError(list.error)}</p> : (
        <Table head={["Asked", "Order", "Rider", "Weight (low estimate)", "Pay for the re-trip", ""]}>
          {(list.data ?? []).map((t) => (
            <tr key={t.id}>
              <td className="px-3 py-2 whitespace-nowrap">{fmtDate(t.requested_at)}<span className="block text-xs text-muted">{t.requested_by ?? ""}</span></td>
              <td className="px-3 py-2"><Link href={`/orders/${t.order_id}`} className="font-semibold text-primary-ink">#{t.order_number}</Link><span className="block text-xs text-muted">{t.store}{t.note ? ` · “${t.note}”` : ""}</span></td>
              <td className="px-3 py-2">{t.rider ?? "—"}</td>
              <td className="px-3 py-2">{Number(t.low_kg).toFixed(1)} kg<span className="block text-xs text-muted">{t.vehicle_type} limit {t.limit_kg} kg + {t.margin_pct}%</span></td>
              <td className="px-3 py-2">{formatInr(t.trip_pay)}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap">
                <Button size="sm" loading={decide.isPending && decide.variables?.id === t.id && decide.variables.approve} onClick={() => decide.mutate({ id: t.id, approve: true })}>Approve</Button>{" "}
                <Button size="sm" variant="ghost" loading={decide.isPending && decide.variables?.id === t.id && !decide.variables.approve} onClick={async () => {
                  // The reason is asked in the Console's dialog (it was the browser's prompt); needed to reject.
                  const note = await ask.prompt({ title: "Why is this re-trip rejected?", label: "Reason", confirmLabel: "Reject", danger: true });
                  if (note) decide.mutate({ id: t.id, approve: false, note });
                }}>Reject</Button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
    </Card>
  );
}

/** An order's re-trip: the low weight estimate against the vehicle's limit; staff ask, admins decide (Riders and tabs). */
export function OrderRetripCard({ orderId, canAsk }: { orderId: string; canAsk: boolean }) {
  const qc = useQueryClient();
  const check = useQuery({ queryKey: ["retrip-check", orderId], queryFn: () => riderApp.staff.retripCheck(orderId), enabled: canAsk });
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ask = useMutation({
    mutationFn: () => riderApp.staff.requestRetrip(orderId, note.trim()),
    onSuccess: (r) => { qc.setQueryData(["retrip-check", orderId], r); setError(null); setNote(""); void qc.invalidateQueries({ queryKey: ["retrips"] }); },
    onError: (e) => setError(appError(e)),
  });
  const c = check.data;
  if (!canAsk || !c || (!c.heavy && !c.retrip)) return null;
  const t = c.retrip;
  return (
    <Card title="Re-trip for a heavy load">
      <p className="text-sm">
        Low estimate {Number(c.low_kg).toFixed(1)} kg{c.about ? " (some items without a weight)" : ""} · the {c.vehicle_type}&apos;s limit {c.limit_kg} kg + {c.margin_pct}% = {Number(c.threshold_kg).toFixed(1)} kg.
      </p>
      {c.heavy_order && c.vehicle_type === "bike" && c.heavy_kg != null ? (
        <p className="mt-1 text-xs text-muted">A heavy order (Delivery rules: above {c.heavy_kg} kg) on a bike: the bike&apos;s limit here is the heavy weight.</p>
      ) : null}
      {t ? (
        <p className="mt-2 text-sm">
          <Badge value={t.status === "approved" ? "delivered" : t.status === "rejected" ? "cancelled" : "open"} label={t.status === "pending" ? "Waiting for an admin" : t.status === "approved" ? "Approved" : "Rejected"} />{" "}
          {t.status === "approved" ? `${formatInr(t.amount)} added to the rider's tab.` : t.decision_note ?? ""}
        </p>
      ) : (
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <div className="w-72"><Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></div>
          <Button loading={ask.isPending} onClick={() => ask.mutate()}>Ask for a re-trip</Button>
        </div>
      )}
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
    </Card>
  );
}

/** At the door: steps taken on a faked position. The penalty waits for your check. */
export function MockFlagsCard() {
  const qc = useQueryClient();
  const [all, setAll] = useState(false);
  const flags = useQuery({ queryKey: ["door-mock-flags", all], queryFn: () => riderApp.admin.mockFlags(!all) });
  const [error, setError] = useState<string | null>(null);
  const ask = useDialog();
  const check = useMutation({
    mutationFn: ({ orderId, genuine, note }: { orderId: string; genuine: boolean; note: string }) => riderApp.admin.checkMock(orderId, genuine, note),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["door-mock-flags"] }); void qc.invalidateQueries({ queryKey: ["door-dues"] }); },
    onError: (e) => setError(appError(e)),
  });
  // The reason is asked in the Console's dialog (it was the browser's prompt); nothing is sent without one.
  const decide = async (orderId: string, genuine: boolean) => {
    const note = await ask.prompt(genuine
      ? { title: "How did you confirm the rider was really at the door?", body: "Genuine: the penalty for the customer applies.", label: "How you checked", confirmLabel: "Genuine" }
      : { title: "What did you find?", body: "Not confirmed: no penalty for the customer.", label: "What you found", confirmLabel: "Not confirmed" });
    if (note) check.mutate({ orderId, genuine, note });
  };
  return (
    <Card title="Fake location at the door" actions={<Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "To check only" : "Show checked too"}</Button>}>
      <p className="mb-3 text-xs text-muted">
        The rider&apos;s phone said the position was faked (a mock-location app) when they tapped a door step. A penalty for the customer is held until you check
        (call the customer, look at the map): genuine lets it apply, also after the failed delivery was approved (as dues); not confirmed means no penalty.
      </p>
      {flags.isLoading ? <Spinner /> : flags.error ? <p className="text-sm text-danger-ink">{appError(flags.error)}</p> : !flags.data?.length ? <EmptyState compact title="Nothing to check" hint="Door steps tapped from a faked position show here." /> : (
        <Table head={["When", "Order", "Rider", "Steps", "Status", ""]}>
          {flags.data.map((f) => (
            <tr key={f.order_id}>
              <td className="px-3 py-2 whitespace-nowrap">{fmtDate(f.mock_at)}</td>
              <td className="px-3 py-2"><Link href={`/orders/${f.order_id}`} className="font-semibold text-primary-ink">#{f.order_number}</Link><span className="block text-xs text-muted">{f.store}{f.failed ? " · failed delivery" : ""}</span></td>
              <td className="px-3 py-2">{f.rider ?? "—"}</td>
              <td className="px-3 py-2">{(f.steps ?? []).join(", ").replaceAll("_", " ")}</td>
              <td className="px-3 py-2">
                {f.checked ? <span className="text-xs text-muted">{f.mock_genuine ? "Genuine" : "Not confirmed"} · {f.checked_by} · {f.mock_note}</span> : <Badge value="open" label="To check" />}
              </td>
              <td className="px-3 py-2 text-right whitespace-nowrap">
                {!f.checked ? (
                  <>
                    <Button size="sm" variant="secondary" loading={check.isPending && check.variables?.orderId === f.order_id && check.variables.genuine} onClick={() => void decide(f.order_id, true)}>Genuine</Button>{" "}
                    <Button size="sm" variant="ghost" loading={check.isPending && check.variables?.orderId === f.order_id && !check.variables.genuine} onClick={() => void decide(f.order_id, false)}>Not confirmed</Button>
                  </>
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
    </Card>
  );
}
