"use client";

import {
  morningClockText,
  createMorningApi,
  describeMorningError,
  itemsLine,
  MORNING_BOOKING_LABEL,
  morningDate,
  patternLabel,
  type MorningBookingRow,
  type MorningSettings,
  type MorningView,
  type MorningPickList,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead, StatGrid, Tag } from "@/components/page-head";
import { ProductPicker } from "@/components/product-picker";
import { SettingChanges } from "@/components/setting-changes";
import { recordedCsv } from "@/lib/export-log";
import { supabase } from "@/lib/supabase";
import { isAdmin, isStaff, useAuth } from "@/stores/auth";

import { Button, Card, Checkbox, Field, Select, Spinner, Stat, Table } from "./ui";
// signals build (0181).
import { GuessMark } from "./real-figures";

// morning build (0144): Ops > Morning deliveries (bookings per store, the items on the list), Ops >
// Morning pick list (tomorrow's bags by round and door) and the settings card in Settings > 2. Orders
// and delivery. Built once here, so Console 2 has them too. Fixed rules the team sets; nothing is AI.

const api = createMorningApi(supabase);
const viewKey = (store: string) => ["morning-view", store] as const;
const settingsKey = ["morning-settings"] as const;
const err = (e: unknown) => describeMorningError(e) ?? (e instanceof Error ? e.message : "Something went wrong. Please try again.");
const dateOr = (iso: string | null) => (iso ? morningDate(iso) : "–");

const statusTag = (b: MorningBookingRow, today: string) => {
  if (b.status === "active" && b.last && b.last <= addDays(today, 2)) return <Tag tone="cream">Ending soon</Tag>;
  if (b.status === "active") return <Tag tone="mint">Active</Tag>;
  return <Tag>{MORNING_BOOKING_LABEL[b.status]}</Tag>;
};
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const feeText = (b: Pick<MorningBookingRow, "fee_per_morning" | "free_reason">) =>
  b.fee_per_morning > 0 ? `${formatInr(b.fee_per_morning)} a morning` : b.free_reason === "loyalty" ? "Free (30+)" : "Free";

export function MorningDeliveriesPage() {
  const profile = useAuth((s) => s.profile);
  const [store, setStore] = useState("");
  const q = useQuery({ queryKey: viewKey(store), queryFn: () => api.admin.view(store || null), enabled: isStaff(profile) });
  if (!isStaff(profile)) return <NotForRole crumbs={["Ops"]} title="Morning deliveries" who="admins and store staff" />;
  const v = q.data;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Ops"]} title="Morning deliveries"
        sub={<>Milk, curd, bread, eggs and paneer at the door{v ? `, ${morningClockText(v.settings.window_from)} to ${morningClockText(v.settings.window_to)}` : ""}, from the dark store.
          Bookings are paid upfront; changes close at {v ? morningClockText(v.settings.cutoff) : "9 pm"} the night before. The settings are in{" "}
          <Link href="/settings#morning-deliveries" className="font-bold text-primary-ink">Settings</Link>, the fee values in{" "}
          <Link href="/pricing" className="font-bold text-primary-ink">Pricing and margins</Link>.</>}
        actions={v && v.stores.length > 1 ? (
          <div className="w-60"><Select aria-label="Store" value={store} onChange={(e) => setStore(e.target.value)}>
            <option value="">All stores</option>
            {v.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select></div>
        ) : null} />
      {!v ? (q.error ? <p className="text-sm text-danger-ink">{err(q.error)}</p> : <Spinner />) : <MorningBody v={v} store={store} />}
    </div>
  );
}

function MorningBody({ v, store }: { v: MorningView; store: string }) {
  const [status, setStatus] = useState<"open" | "all" | "active" | "ending" | "ended" | "pending_payment">("open");
  const [find, setFind] = useState("");
  const needle = find.trim().toLowerCase().replace(/\s+/g, "");
  const rows = v.bookings.filter((b) => {
    const ending = b.status === "active" && !!b.last && b.last <= addDays(v.today, 2);
    if (status === "open" && !(b.status === "active")) return false;
    if (status === "active" && !(b.status === "active" && !ending)) return false;
    if (status === "ending" && !ending) return false;
    if (status === "ended" && b.status !== "ended") return false;
    if (status === "pending_payment" && b.status !== "pending_payment") return false;
    if (!needle) return true;
    return b.booking_number.toLowerCase().replace(/[\s-]/g, "").includes(needle.replace(/-/g, "")) || (b.phone ?? "").includes(needle.replace(/\D/g, "") || "~");
  });
  const s = v.stats;
  // console build (R26): the file is made only once its export is recorded.
  const [csvError, setCsvError] = useState<string | null>(null);
  const csv = () => void recordedCsv("morning_bookings", `ration-morning-bookings-${v.today}.csv`, [
    ["Booking", "Customer", "Store", "Pattern", "Delivered", "Of", "Next", "Last", "Each morning (₹)", "Delivery", "Paid (₹)", "Status"],
    ...rows.map((b) => [b.booking_number, b.customer ?? "", b.store, patternLabel(b.pattern), b.done, b.all, b.next ?? "", b.last ?? "", b.each_morning / 100, feeText(b), b.paid / 100, MORNING_BOOKING_LABEL[b.status]]),
  ], { status, find: needle }).then(() => setCsvError(null), (e: unknown) => setCsvError(err(e)));
  return (
    <>
      <StatGrid cols={5}>
        <Stat label="Active bookings" value={s.active} />
        <Stat label="Doors tomorrow" value={s.doors_tomorrow} sub={s.skipped_tomorrow ? `after ${s.skipped_tomorrow} ${s.skipped_tomorrow === 1 ? "skip" : "skips"}` : undefined} tone="mint" />
        <Stat label="Paid, still to deliver" value={formatInr(s.to_deliver)} sub="prices locked" />
        <Stat label="Ending in 2 days" value={s.ending_soon} sub="one message before the last" tone={s.ending_soon ? "cream" : "card"} />
        <Stat label="Missing-item refunds (7 days)" value={s.refunds_7d} sub={s.refunds_7d ? `${formatInr(s.refunds_7d_amount)} back to how customers paid` : undefined} />
      </StatGrid>

      <Card title="Bookings" actions={<Button size="sm" variant="secondary" disabled={!rows.length} onClick={csv}>Download CSV</Button>}>
        <div className="space-y-3">
          {csvError ? <p className="text-sm text-danger-ink">{csvError}</p> : null}
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-56"><Select label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="open">Active and ending soon</option>
              <option value="active">Active</option>
              <option value="ending">Ending soon</option>
              <option value="ended">Finished</option>
              <option value="pending_payment">Waiting for payment</option>
              <option value="all">All</option>
            </Select></div>
            <div className="w-64"><Field label={v.admin ? "Phone or booking number" : "Booking number"} value={find} onChange={(e) => setFind(e.target.value)} placeholder={v.admin ? "98480 12345 or MB-2612-0001" : "MB-2612-0001"} /></div>
          </div>
          {rows.length ? (
            <Table head={["Booking", "Customer", "Store", "Pattern", "Delivered", "Next", "Each morning", "Delivery", "Paid", "Status"]}>
              {rows.map((b) => (
                <tr key={b.id} className="border-b border-line-soft last:border-0">
                  <td className="px-2 py-2 font-mono text-xs">{b.booking_number}</td>
                  <td className="px-2 py-2">{v.admin && b.user_id ? <Link href={`/people/${b.user_id}`} className="font-semibold text-primary-ink hover:underline">{b.customer ?? "Customer"}</Link> : (b.customer ?? "Customer")}{b.area ? <span className="text-muted"> · {b.area}</span> : null}</td>
                  <td className="px-2 py-2">{b.store}</td>
                  <td className="px-2 py-2">{patternLabel(b.pattern)}</td>
                  <td className="px-2 py-2">{b.done} of {b.all}</td>
                  <td className="px-2 py-2">{dateOr(b.next)}{b.next_skipped ? <span className="text-muted"> · tomorrow skipped</span> : null}</td>
                  <td className="px-2 py-2">{formatInr(b.each_morning)}</td>
                  <td className="px-2 py-2">{feeText(b)}</td>
                  <td className="px-2 py-2">{formatInr(b.paid)}</td>
                  <td className="px-2 py-2">{statusTag(b, v.today)}</td>
                </tr>
              ))}
            </Table>
          ) : <EmptyState compact title={needle ? "No booking matches" : "No bookings here yet"} hint={needle ? "Try the booking number (MB-…) or the last digits of the phone." : "Bookings appear as customers book in the app or on the website."} />}
          <p className="text-xs text-muted">No cancel button: bookings are paid upfront and cannot be cancelled. An item missing when the bags are packed: Missing on the pick list. A quality problem or a missing item after delivery: the customer&rsquo;s Help on that morning&rsquo;s order, through support.</p>
        </div>
      </Card>

      <Card title="Per store" actions={<div className="flex gap-3 text-sm"><Link href={`/ops/morning/pick-list${store ? `?store=${store}` : ""}`} className="font-bold text-primary-ink hover:underline">Tomorrow&rsquo;s pick list ›</Link>{v.admin ? <Link href="/settings#morning-deliveries" className="font-bold text-primary-ink hover:underline">Morning settings ›</Link> : null}</div>}>
        {v.per_store.length ? (
          <Table head={["Store", "Active", "Doors tomorrow", "Rounds", "Riders who took a round", "Free delivery from"]}>
            {v.per_store.map((p) => (
              <tr key={p.store_id} className="border-b border-line-soft last:border-0">
                <td className="px-2 py-2 font-semibold">{p.store}{v.stores.find((x) => x.id === p.store_id)?.on === false ? <span className="ml-2"><Tag>Not taking bookings</Tag></span> : null}</td>
                <td className="px-2 py-2">{p.active}</td>
                <td className="px-2 py-2">{p.doors_tomorrow}</td>
                <td className="px-2 py-2">{p.rounds_tomorrow || "–"}</td>
                <td className="px-2 py-2">{p.riders_tomorrow}{p.rounds_tomorrow > p.riders_tomorrow ? <span className="text-danger-ink"> ({p.rounds_tomorrow - p.riders_tomorrow} still free)</span> : null}</td>
                <td className="px-2 py-2">{formatInr(p.break_even)} a morning <span className="text-xs text-muted">({p.break_even_source === "override" ? "override in Pricing and margins" : p.break_even_source === "costs" ? "from real costs" : "estimate: no costs yet"})</span></td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState compact title="No dark store yet" />}
        {/* signals build (0181): the break-even is worked out from the stop cost. */}
        <GuessMark uses={["stop_cost"]} className="mt-2" />
      </Card>

      <ItemsCard v={v} />
    </>
  );
}

function ItemsCard({ v }: { v: MorningView }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const set = useMutation({
    mutationFn: ({ id, on }: { id: string; name: string; on: boolean }) => api.admin.setItem(id, on),
    onSuccess: (_d, x) => { setPicked(null); setMessage({ text: x.on ? `${x.name} is on the morning list.` : `${x.name} is off the morning list. Bookings already paid keep it.`, ok: true }); void qc.invalidateQueries({ queryKey: ["morning-view"] }); },
    onError: (e) => setMessage({ text: err(e), ok: false }),
  });
  return (
    <Card title="Items on the morning list" sub="The same list for every store. Removing an item keeps it on bookings already paid.">
      <div className="space-y-3">
        {v.items.length ? (
          <Table head={["Item", "Price", "Bookings with it", ""]}>
            {v.items.map((i) => (
              <tr key={i.product_id} className="border-b border-line-soft last:border-0">
                <td className="px-2 py-2 font-semibold">{i.name} <span className="font-normal text-muted">{i.unit_label}</span>{i.active ? null : <span className="ml-2"><Tag tone="danger">Not on sale</Tag></span>}</td>
                <td className="px-2 py-2">{formatInr(i.price)}</td>
                <td className="px-2 py-2">{i.bookings}</td>
                <td className="px-2 py-2 text-right">{v.admin ? (
                  <Button size="sm" variant="ghost" loading={set.isPending && set.variables?.id === i.product_id}
                    onClick={async () => { if (await ask.confirm({ title: `Take ${i.name} off the morning list?`, body: "New bookings will not offer it. Bookings already paid keep it.", confirmLabel: "Remove", danger: true })) set.mutate({ id: i.product_id, name: i.name, on: false }); }}>
                    Remove
                  </Button>
                ) : null}</td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState compact title="No items yet" hint="Add milk, curd, bread, eggs and paneer to start." />}
        {v.admin ? (
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-80"><ProductPicker label="Add a product" exclude={v.items.map((i) => i.product_id)} onPick={(p) => setPicked({ id: p.id, name: p.name })} /></div>
            {picked ? <span className="text-sm">{picked.name}</span> : null}
            <Button disabled={!picked} loading={set.isPending && set.variables?.on === true} onClick={() => picked && set.mutate({ ...picked, on: true })}>Add</Button>
          </div>
        ) : null}
        {message ? <p className={`text-sm ${message.ok ? "text-mint-ink" : "text-danger-ink"}`} role="status">{message.text}</p> : null}
        {v.admin ? <SettingChanges setting="morning_items" /> : null}
      </div>
    </Card>
  );
}

// ---- Ops > Morning pick list ----------------------------------------------------------------------

export function MorningPickListPage({ initialStore }: { initialStore?: string | null }) {
  const profile = useAuth((s) => s.profile);
  const stores = useQuery({ queryKey: viewKey(""), queryFn: () => api.admin.view(null), enabled: isStaff(profile) });
  const [day, setDay] = useState<string | null>(null);
  const [store, setStore] = useState<string | null>(initialStore ?? null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const tomorrow = stores.data?.tomorrow ?? null;
  const storeId = store ?? stores.data?.stores[0]?.id ?? null;
  const theDay = day ?? tomorrow;
  const q = useQuery({ queryKey: ["morning-pick", theDay, storeId], queryFn: () => api.staff.pickList(theDay!, storeId!), enabled: !!theDay && !!storeId });
  if (!isStaff(profile)) return <NotForRole crumbs={["Ops"]} title="Morning pick list" who="admins and store staff" />;
  const p = q.data;
  return (
    <div className="space-y-4 print:space-y-2">
      <PageHead crumbs={["Ops", { label: "Morning deliveries", href: "/ops/morning" }]} title="Morning pick list"
        sub={p ? (p.made
          ? <>{morningDate(p.day)}, {p.store}. Made from the bookings at {morningClockText(p.make_at)}, after the {morningClockText(p.cutoff)} cut-off; the orders were created at the same time (bills and the CA&rsquo;s Books as usual).</>
          : <>{morningDate(p.day)}, {p.store}. Ready at {morningClockText(p.make_at)}; changes close at {morningClockText(p.cutoff)}. Until then this shows what the bookings hold so far.</>) : null} />
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <div className="w-48"><Field label="Day" type="date" value={theDay ?? ""} onChange={(e) => setDay(e.target.value || null)} /></div>
        <div className="w-60"><Select label="Store" value={storeId ?? ""} onChange={(e) => setStore(e.target.value)}>
          {(stores.data?.stores ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select></div>
        <Button variant="secondary" disabled={!p?.rounds.length} onClick={() => window.print()}>Print the bag labels</Button>
        <Button variant="secondary" disabled={!p?.rounds.length} onClick={() => p && void pickCsv(p).then(() => setCsvError(null), (e: unknown) => setCsvError(err(e)))}>Download CSV</Button>
      </div>
      {csvError ? <p className="text-sm text-danger-ink">{csvError}</p> : null}
      {stores.error ? <p className="text-sm text-danger-ink">{err(stores.error)}</p> : null}
      {!p ? (q.error ? <p className="text-sm text-danger-ink">{err(q.error)}</p> : storeId || stores.isLoading ? <Spinner /> : <EmptyState title="No dark store to show" />) : <PickBody p={p} />}
    </div>
  );
}

// console build (R26): names and doors, so the file is made only once its export is recorded.
const pickCsv = (p: MorningPickList) => recordedCsv("morning_pick", `ration-morning-pick-${p.day}.csv`, [
  ["Round", "Stop", "Bag", "For", "Door", "Items", "Order", "Booking"],
  ...p.rounds.flatMap((r) => r.doors.map((d) => [r.round, d.seq, d.bag, d.for, d.door, itemsLine(d.items), d.order_number, d.booking_number])),
], { day: p.day });

/** rv-money (0145): Missing is the store's short pick, only while the bags are packed (before the round leaves). */
const PACKING = ["accepted", "packing", "ready"];

function PickBody({ p }: { p: MorningPickList }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [round, setRound] = useState<number | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const shown = p.rounds.find((r) => r.round === round) ?? p.rounds[0] ?? null;
  const short = p.totals.filter((t) => t.short > 0);
  const items = p.totals.reduce((n, t) => n + t.to_pack, 0);
  const missing = useMutation({
    mutationFn: ({ itemId, quantity }: { itemId: string; name: string; quantity: number }) => api.staff.missing(itemId, quantity),
    onSuccess: (r, x) => { setMessage({ text: `${x.name} taken off the bag: ${formatInr(r.amount)} on its way back to how the customer paid. The customer sees it on that morning.`, ok: true }); void qc.invalidateQueries({ queryKey: ["morning-pick"] }); },
    onError: (e) => setMessage({ text: err(e), ok: false }),
  });
  const rounds = useMemo(() => p.rounds, [p.rounds]);
  return (
    <>
      <StatGrid cols={4}>
        <Stat label="Doors" value={p.doors} />
        <Stat label="Items to pack" value={items} />
        <Stat label="Rounds" value={p.rounds.length || "–"} sub={p.rounds.length ? `leave by ${morningClockText(p.window_from)}` : "made with the orders"} />
        <Stat label="Short against the stock now" value={short.length ? `${short.length} ${short.length === 1 ? "item" : "items"}` : "None"} sub={short.map((t) => `${t.name}: ${t.short} short`).join(" · ") || undefined} tone={short.length ? "danger" : "mint"} />
      </StatGrid>
      <Card title="Totals (pack these)">
        {p.totals.length ? (
          <Table head={["Item", "To pack", "In stock now", "Short"]}>
            {p.totals.map((t) => (
              <tr key={t.product_id} className="border-b border-line-soft last:border-0">
                <td className="px-2 py-2 font-semibold">{t.name} <span className="font-normal text-muted">{t.unit_label}</span></td>
                <td className="px-2 py-2">{t.to_pack}</td>
                <td className="px-2 py-2">{t.in_stock}</td>
                <td className={`px-2 py-2 ${t.short ? "font-bold text-danger-ink" : ""}`}>{t.short || "–"}</td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState compact title="Nothing booked for this morning" />}
        <p className="mt-2 text-xs text-muted">The suppliers deliver around 5 am. An item still missing when the bags are packed: tap Missing on its door before the round leaves. It comes off the order and is refunded to how the customer paid, for that item and morning. After the round leaves, a missing item goes through the customer&rsquo;s Help.</p>
      </Card>
      {rounds.length ? (
        <Card title="Bags by round and door" actions={rounds.length > 1 ? (
          <div className="flex flex-wrap gap-1 print:hidden" role="radiogroup" aria-label="Round">
            {rounds.map((r) => (
              <button key={r.round} type="button" role="radio" aria-checked={shown?.round === r.round} onClick={() => setRound(r.round)}
                className={`rounded-full px-3 py-1 text-xs font-bold ${shown?.round === r.round ? "bg-primary text-on-primary" : "bg-sunken text-ink"}`}>
                Round {r.round}{r.riders.length ? ` · ${r.riders.join(", ")}` : ""} · {r.doors.length}
              </button>
            ))}
          </div>
        ) : null}>
          {message ? <p className={`mb-2 text-sm ${message.ok ? "text-mint-ink" : "text-danger-ink"}`} role="status">{message.text}</p> : null}
          {shown ? (
            <Table head={["Stop", "Bag", "For", "Door", "Items", "Booking", ""]}>
              {shown.doors.map((d) => (
                <tr key={d.order_id} className="border-b border-line-soft align-top last:border-0">
                  <td className="px-2 py-2">{d.seq}</td>
                  <td className="px-2 py-2 font-mono font-bold">{d.bag}</td>
                  <td className="px-2 py-2">{d.for}</td>
                  <td className="px-2 py-2">{d.door}</td>
                  <td className="px-2 py-2">
                    {d.items.map((i) => (
                      <div key={i.order_item_id} className="flex flex-wrap items-center gap-2">
                        <span className={i.refunded >= i.quantity ? "text-muted line-through" : ""}>{i.quantity > 1 ? `${i.name} × ${i.quantity}` : i.name}</span>
                        {i.refunded ? <Tag tone="cream">{i.refunded} refunded</Tag> : null}
                        {i.refunded < i.quantity && PACKING.includes(d.status) ? (
                          <button type="button" className="text-xs font-bold text-danger-ink hover:underline print:hidden" disabled={missing.isPending}
                            onClick={async () => {
                              const n = i.quantity - i.refunded;
                              if (await ask.confirm({ title: `${i.name} missing for bag ${d.bag}?`, body: `${n > 1 ? `All ${n} come` : "It comes"} off the order and ${n > 1 ? "are" : "is"} refunded to how ${d.for} paid, for this morning. They see it on that morning.`, confirmLabel: "Refund it" })) missing.mutate({ itemId: i.order_item_id, name: i.name, quantity: n });
                            }}>Missing</button>
                        ) : null}
                      </div>
                    ))}
                  </td>
                  <td className="px-2 py-2 font-mono text-xs">{d.booking_number}<div className="text-muted"><Link href={`/orders/${d.order_id}`} className="hover:underline">#{d.order_number}</Link></div></td>
                  <td className="px-2 py-2">{d.day_status === "delivered" ? <Tag tone="mint">Delivered</Tag> : d.day_status === "not_reached" ? <Tag tone="danger">Not reached</Tag> : null}</td>
                </tr>
              ))}
            </Table>
          ) : null}
          <p className="mt-2 text-xs text-muted">Doors in route order from the road map where it answers; otherwise nearest first from the store. First names and the door only, as on the rider&rsquo;s screen.</p>
        </Card>
      ) : p.made ? null : <EmptyState compact title={`The bags come at ${morningClockText(p.make_at)}`} hint="Rounds and bag labels are made with the orders, after the cut-off." />}
    </>
  );
}

// ---- Settings > 2. Orders and delivery > Morning deliveries ---------------------------------------

export function MorningSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: settingsKey, queryFn: api.admin.settings, enabled: admin });
  return (
    <Card title="Morning deliveries">
      <p className="mb-4 text-xs text-muted">
        Milk, curd, bread, eggs and paneer at the door, from the dark store. Bookings, the doors and tomorrow&rsquo;s pick list are on{" "}
        <Link href="/ops/morning" className="font-bold text-primary-ink">Ops › Morning deliveries</Link>; the fee values are in{" "}
        <Link href="/pricing" className="font-bold text-primary-ink">Pricing and margins</Link>.
      </p>
      {q.data ? <MorningSettingsForm key={q.data.updated_at} s={q.data} /> : q.error ? <p className="text-sm text-danger-ink">{err(q.error)}</p> : <Spinner />}
    </Card>
  );
}

function MorningSettingsForm({ s }: { s: MorningSettings }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ window_from: s.window_from, window_to: s.window_to, cutoff: s.cutoff, make_at: s.make_at, doors_per_round: String(s.doors_per_round), unknown_cost_margin_pct: String(s.unknown_cost_margin_pct) });
  const [stores, setStores] = useState<string[]>(s.store_ids);
  const [endOn, setEndOn] = useState(s.end_message_on);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () => api.admin.setSettings({ ...form, doors_per_round: Number(form.doors_per_round), unknown_cost_margin_pct: Number(form.unknown_cost_margin_pct), store_ids: stores, end_message_on: endOn }),
    onSuccess: () => { setSaved(true); void qc.invalidateQueries({ queryKey: settingsKey }); void qc.invalidateQueries({ queryKey: ["morning-view"] }); },
  });
  const timesOk = form.window_from < form.window_to && form.window_to < form.cutoff && form.cutoff <= form.make_at;
  const doors = Number(form.doors_per_round);
  const pct = Number(form.unknown_cost_margin_pct);
  const ok = timesOk && Number.isInteger(doors) && doors >= 1 && doors <= 60 && pct > 0 && pct <= 90;
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setSaved(false); setForm({ ...form, [k]: e.target.value }); } });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Delivery window from" type="time" {...field("window_from")} />
        <Field label="… to" type="time" {...field("window_to")} />
        <Field label="Changes close the night before at" type="time" {...field("cutoff")} />
        <Field label="Tomorrow's orders and pick list made at" type="time" {...field("make_at")} />
      </div>
      {!timesOk ? <p className="text-xs text-danger-ink">The window must end before the cut-off, and the orders are made at or after the cut-off.</p> : null}
      <div className="space-y-2">
        <p className="text-sm font-semibold">Stores that take bookings</p>
        {s.stores.map((st) => (
          <Checkbox key={st.id} label={st.name} checked={stores.includes(st.id)} onChange={(e) => { setSaved(false); setStores(e.target.checked ? [...stores, st.id] : stores.filter((x) => x !== st.id)); }} />
        ))}
        <p className="text-xs text-muted">A store taken off keeps delivering the bookings already paid.</p>
      </div>
      <Checkbox label="Send one message two days before the last delivery: “Your morning deliveries end on Friday. Book the next ones anytime.”" checked={endOn} onChange={(e) => { setSaved(false); setEndOn(e.target.checked); }} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Doors per round (bag labels and riders' rounds)" type="number" min={1} max={60} {...field("doors_per_round")} />
        <Field label="Margin on morning items while their costs are unknown (%)" type="number" min={1} max={90} {...field("unknown_cost_margin_pct")} />
      </div>
      <p className="text-xs text-muted">Items: <Link href="/ops/morning" className="font-bold text-primary-ink">the list on Ops › Morning deliveries</Link> ({s.items} {s.items === 1 ? "item" : "items"}).</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!ok} onClick={() => save.mutate()}>Save</Button>
        {saved ? <span className="text-sm text-mint-ink">Saved.</span> : null}
        {save.error ? <span className="text-sm text-danger-ink">{err(save.error)}</span> : null}
      </div>
      <SettingChanges setting="morning_deliveries" />
    </div>
  );
}
