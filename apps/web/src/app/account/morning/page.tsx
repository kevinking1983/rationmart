"use client";

import {
  ALL_WEEKDAYS,
  morningClockText,
  describeMorningError,
  itemsLine,
  MORNING_BOOKING_LABEL,
  MORNING_DAY_LABEL,
  MORNING_PATTERNS,
  morningDate,
  patternDates,
  patternLabel,
  WEEKDAY_SHORT,
  type MorningBooking,
  type MorningDay,
  type MorningToPay,
  type Weekday,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { PageHead, Sheet } from "@/components/account/parts";
import { Button, Card, Chip, Spinner, Tag } from "@/components/ui";
import { morningApi, morningPaidText, myMorningsKey, payMorning, useMyMornings } from "@/lib/morning";
import { useAuth } from "@/stores/auth";

type Panel = null | "items" | "more" | "pattern";
const refundTo = (d: string) => (d === "original" ? "back to how you paid" : d === "wallet" ? "to your wallet" : d === "coupon" ? "as a coupon" : "back to you");
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/**
 * Account › Morning deliveries on the website (0144, morning build): the calendar (skip, add items,
 * more of an item, switch pattern, an extra day; every change by the cut-off the night before) and,
 * beside it, the booking now, the photo at the door, refunds, earlier bookings and Book again.
 */
export default function MorningPage() {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const mine = useMyMornings();
  const [id, setId] = useState<string | null>(null);
  if (!userId || mine.isLoading) return <div className="py-20 text-center"><Spinner /></div>;
  const data = mine.data;
  const bookings = data?.bookings ?? [];
  const shown = bookings.find((b) => b.id === id) ?? bookings.find((b) => b.status === "active") ?? null;
  return (
    <div className="mx-auto max-w-5xl py-6">
      <PageHead title="Morning deliveries" back="/account"
        sub={data ? `Milk, curd, bread, eggs and paneer at your door, ${morningClockText(data.window_from)} to ${morningClockText(data.window_to)}. Every change by ${morningClockText(data.cutoff)} the night before.` : undefined} />
      {mine.isError ? <p className="text-danger-ink">Could not load your morning deliveries. Please refresh.</p> : null}
      {data ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div>
            {shown ? <Calendar key={shown.id} b={shown} cutoff={data.cutoff} /> : (
              <Card tone="cream">
                <h2 className="text-title font-extrabold">No morning deliveries booked</h2>
                <p className="mt-1 text-muted">Left in a bag at your door with the rider&apos;s photo. Paid upfront; change any day by {morningClockText(data.cutoff)} the night before.</p>
                <Link href="/account/morning/book" className="mt-3 inline-flex h-11 items-center rounded-xl bg-gold px-4 font-extrabold text-on-gold">Book morning deliveries</Link>
              </Card>
            )}
          </div>
          <Side bookings={bookings} shown={shown} firstBooking={data.first_booking} onOpen={setId} />
        </div>
      ) : null}
    </div>
  );
}

function Side({ bookings, shown, firstBooking, onOpen }: { bookings: MorningBooking[]; shown: MorningBooking | null; firstBooking: boolean; onOpen: (id: string) => void }) {
  const [photo, setPhoto] = useState<MorningDay | null>(null);
  const now = bookings.find((b) => b.status === "active") ?? null;
  const earlier = bookings.filter((b) => b !== now && b.status !== "pending_payment");
  const lastDone = now ? [...now.days].reverse().find((d) => d.status === "delivered" || d.status === "not_reached") ?? null : null;
  const refunds = bookings.flatMap((b) => b.days.flatMap((d) => d.refunds.map((r) => ({ ...r, on_date: d.on_date }))));
  return (
    <aside className="space-y-4">
      {now ? (
        <Card>
          <div className="flex items-center justify-between"><p className="text-micro font-extrabold text-muted">NOW</p>{now.fee_per_morning === 0 ? <Tag label="FREE DELIVERY" /> : null}</div>
          <h2 className="mt-1 text-title font-extrabold">{now.deliveries} deliveries · {patternLabel(now.pattern).toLowerCase()}</h2>
          <p className="text-caption text-muted">{now.done} done · {now.to_come} to come{now.last_date ? ` · ends ${morningDate(now.last_date)}` : ""}</p>
          <p className="mt-1 text-label">Each morning: {itemsLine(now.items)} · {formatInr(now.items.reduce((n, i) => n + i.unit_price * i.quantity, 0))}</p>
          {shown?.id !== now.id ? <Button size="sm" variant="secondary" className="mt-2" onClick={() => onOpen(now.id)}>Open the calendar</Button> : null}
        </Card>
      ) : null}
      {lastDone ? (
        <Card>
          <p className="text-micro font-extrabold text-muted">{morningDate(lastDone.on_date).toUpperCase()}</p>
          {lastDone.status === "delivered" ? (
            <>
              <p className="font-extrabold">Left at your door{lastDone.photo_at ? ` at ${time(lastDone.photo_at)}` : ""}</p>
              <p className="text-caption text-muted">{lastDone.rider ? `By ${lastDone.rider} · ` : ""}in a bag at {now?.address.line1}</p>
              {lastDone.photo_path ? <button type="button" className="mt-1 cursor-pointer font-bold text-primary-ink hover:underline" onClick={() => setPhoto(lastDone)}>See the photo ›</button> : null}
            </>
          ) : <p>The rider could not reach your door. Support will contact you about it.</p>}
          {lastDone.order_id ? <Link href={`/help/new?order=${lastDone.order_id}`} className="mt-2 block font-bold text-primary-ink hover:underline">Something missing or not fresh?</Link> : null}
        </Card>
      ) : null}
      {refunds.length ? (
        <Card>
          <p className="text-micro font-extrabold text-muted">REFUNDS</p>
          {refunds.map((r, i) => <div key={i} className="mt-1 flex justify-between gap-2 text-label"><span>{r.items ? `${r.items} · ` : ""}{morningDate(r.on_date)}</span><span className="text-mint-ink">{formatInr(r.amount)} {refundTo(r.destination)}</span></div>)}
        </Card>
      ) : null}
      {now ? <p className="rounded-box bg-mint p-3 text-caption">One message two days before the last delivery. Nothing renews by itself.</p> : null}
      {earlier.length ? (
        <section className="space-y-2" aria-label="Earlier bookings">
          <h2 className="font-extrabold">Earlier bookings</h2>
          {earlier.map((b) => (
            <button key={b.id} type="button" onClick={() => onOpen(b.id)} className="flex w-full cursor-pointer items-center justify-between rounded-box border border-line bg-card p-3 text-left hover:bg-sunken">
              <span><span className="block font-bold">{b.deliveries === 1 ? "1 day" : `${b.deliveries} deliveries`}</span><span className="text-caption text-muted">{b.days[0] ? morningDate(b.days[0].on_date) : ""}{b.last_date ? ` to ${morningDate(b.last_date)}` : ""} · {MORNING_BOOKING_LABEL[b.status]}</span></span>
              <span>{formatInr(b.payments.filter((p) => p.status === "captured").reduce((n, p) => n + p.amount, 0))}</span>
            </button>
          ))}
        </section>
      ) : null}
      {now || earlier.length ? <Link href="/account/morning/book" className="inline-flex h-11 items-center rounded-xl border-[1.5px] border-primary-ink bg-card px-4 font-extrabold text-primary-ink hover:bg-mint">{firstBooking ? "Book morning deliveries" : "Book again (10 or more deliveries)"}</Link> : null}
      <PhotoSheet day={photo} onClose={() => setPhoto(null)} />
    </aside>
  );
}

function PhotoSheet({ day, onClose }: { day: MorningDay | null; onClose: () => void }) {
  const url = useQuery({ queryKey: ["morning-photo", day?.photo_path], queryFn: () => morningApi.customer.photoUrl(day!.photo_path!), enabled: !!day?.photo_path, staleTime: 5 * 60_000 });
  return (
    <Sheet open={!!day} onClose={onClose} title="The rider's photo" subtitle={day ? morningDate(day.on_date) : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link from storage */}
      {url.data ? <img src={url.data} alt="The bag at your door" className="w-full rounded-card" /> : url.isLoading ? <Spinner /> : <p>The photo could not be loaded.</p>}
    </Sheet>
  );
}

const monthsOf = (days: MorningDay[], openFrom: string): string[] => {
  const all = [openFrom, ...days.map((d) => d.on_date)].sort();
  const out: string[] = [];
  const d = new Date(`${all[0].slice(0, 7)}-01T00:00:00Z`);
  const last = all[all.length - 1].slice(0, 7);
  while (d.toISOString().slice(0, 7) <= last && out.length < 4) {
    out.push(d.toISOString().slice(0, 7));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
};

function Calendar({ b, cutoff }: { b: MorningBooking; cutoff: string }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const live = b.days.filter((d) => d.status !== "skipped");
  const firstOpen = live.find((d) => d.changeable) ?? null;
  const [picked, setPicked] = useState<string | null>(firstOpen?.on_date ?? live[0]?.on_date ?? null);
  const [panel, setPanel] = useState<Panel>(null);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const byDate = useMemo(() => {
    const m = new Map<string, MorningDay[]>();
    for (const d of b.days) m.set(d.on_date, [...(m.get(d.on_date) ?? []), d]);
    return m;
  }, [b.days]);
  const day = picked ? (byDate.get(picked) ?? []).find((d) => d.status !== "skipped") ?? (byDate.get(picked) ?? [])[0] ?? null : null;
  const refresh = () => void qc.invalidateQueries({ queryKey: myMorningsKey(userId) });
  const fail = (e: unknown) => setNote({ text: describeMorningError(e) ?? "Could not change it. Please try again.", ok: false });
  const skip = useMutation({
    mutationFn: (id: string) => morningApi.customer.skip(id),
    onSuccess: (r) => { setNote({ text: `Skipped. This delivery moves to the end: ${morningDate(r.moved_to)}.`, ok: true }); refresh(); },
    onError: fail,
  });
  const paid = useMutation({
    mutationFn: async (start: () => Promise<MorningToPay>) => payMorning((await start()).payment_id),
    onSuccess: (r) => { setPanel(null); setNote(r.status === "captured" ? { text: "Paid and added.", ok: true } : { text: morningPaidText(r.payment, r.status) ?? "", ok: false }); refresh(); },
    onError: fail,
  });
  const extras = live.filter((d) => d.kind === "extra").length;
  const canExtra = !!picked && !day && picked >= b.open_from && b.status === "active";
  const usual = b.items.reduce((n, i) => n + i.unit_price * i.quantity, 0);
  return (
    <div className="space-y-4">
      <p className="text-muted">{b.deliveries} deliveries · {patternLabel(b.pattern).toLowerCase()}{extras ? ` · + ${extras} extra ${extras === 1 ? "day" : "days"}` : ""} · {MORNING_BOOKING_LABEL[b.status]}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {monthsOf(b.days, b.open_from).map((m) => <Month key={m} month={m} byDate={byDate} picked={picked} onPick={(d) => { setPicked(d); setNote(null); }} />)}
      </div>
      <ul className="flex flex-wrap gap-3 text-caption text-muted" aria-label="What the colours mean">
        <li className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-mint" />delivered</li>
        <li className="flex items-center gap-1"><span className="h-3 w-3 rounded border-2 border-primary-ink" />coming</li>
        <li className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-sunken" />skipped</li>
        <li className="flex items-center gap-1"><span className="h-3 w-3 rounded border-2 border-gold bg-cream" />moved to the end</li>
        <li className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-cream" />extra day (add-on)</li>
      </ul>
      {note ? <p className={note.ok ? "text-mint-ink" : "text-danger-ink"} role="status">{note.text}</p> : null}
      {picked ? (
        <Card>
          <p className="text-micro font-extrabold text-muted">{morningDate(picked).toUpperCase()}</p>
          {day ? (
            <>
              <p className="font-extrabold">{itemsLine(day.items)} · {formatInr(day.value)}</p>
              <p className="text-caption text-muted">
                {day.status === "skipped" ? "Skipped: this delivery moved to the end." : day.changeable ? `Changes for this morning close at ${morningClockText(cutoff)} the night before.` : MORNING_DAY_LABEL[day.status]}
                {day.moved_from ? ` Moved here from ${morningDate(day.moved_from)}.` : ""}{day.kind === "extra" ? " An extra day." : ""}
              </p>
              {day.changeable ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" loading={skip.isPending} onClick={() => skip.mutate(day.id)}>Skip this day</Button>
                  <Button variant="secondary" size="sm" onClick={() => setPanel("items")}>Add items</Button>
                  <Button variant="secondary" size="sm" onClick={() => setPanel("more")}>More of an item</Button>
                  <Button variant="secondary" size="sm" onClick={() => setPanel("pattern")}>Switch pattern</Button>
                </div>
              ) : null}
              {day.order_id && day.status !== "planned" ? <Link href={`/account/orders/${day.order_id}`} className="mt-2 inline-block font-bold text-primary-ink hover:underline">Open the order ›</Link> : null}
            </>
          ) : canExtra ? (
            <>
              <p className="font-extrabold">An extra day</p>
              <p className="text-caption text-muted">A morning outside your pattern with your usual items, {formatInr(usual)}, paid when you add it. {b.fee_per_morning === 0 ? "No delivery fee: your booking already has free delivery." : "That day's own delivery fee, if any, is added."}</p>
              <Button variant="accent" className="mt-2" loading={paid.isPending} onClick={() => paid.mutate(() => morningApi.customer.extraDay(b.id, picked))}>Add an extra day · {morningDate(picked)}</Button>
            </>
          ) : <p className="text-caption text-muted">No delivery on this day.</p>}
        </Card>
      ) : null}
      <ItemsSheet open={panel === "items"} b={b} day={day} busy={paid.isPending} onClose={() => setPanel(null)} onPay={(items) => day && paid.mutate(() => morningApi.customer.extraItems(b.id, day.id, items))} />
      <MoreSheet open={panel === "more"} b={b} busy={paid.isPending} onClose={() => setPanel(null)} onPay={(pid, n) => paid.mutate(() => morningApi.customer.increase(b.id, pid, n))} />
      <PatternSheet open={panel === "pattern"} b={b} cutoff={cutoff} onClose={() => setPanel(null)} onDone={(text) => { setPanel(null); setNote({ text, ok: true }); refresh(); }} onError={fail} />
    </div>
  );
}

function Month({ month, byDate, picked, onPick }: { month: string; byDate: Map<string, MorningDay[]>; picked: string | null; onPick: (d: string) => void }) {
  const start = new Date(`${month}-01T00:00:00Z`);
  const lead = (start.getUTCDay() + 6) % 7;
  const daysIn = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: daysIn }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  return (
    <div className="rounded-box border border-line bg-card p-3">
      <p className="mb-2 font-extrabold">{start.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })}</p>
      <div className="grid grid-cols-7 gap-1 text-center">
        {ALL_WEEKDAYS.map((d) => <span key={d} className="text-micro font-bold text-muted">{WEEKDAY_SHORT[d].slice(0, 1)}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />;
          const list = byDate.get(d) ?? [];
          const live = list.find((x) => x.status !== "skipped");
          const tone = live ? (live.status === "delivered" ? "bg-mint" : live.kind === "extra" ? "bg-cream" : live.moved_from ? "bg-cream border-gold" : "border-primary-ink") : list.length ? "bg-sunken text-muted line-through" : "";
          return (
            <button key={d} type="button" onClick={() => onPick(d)} aria-pressed={d === picked}
              aria-label={`${morningDate(d)}${live ? `, ${MORNING_DAY_LABEL[live.status]}` : list.length ? ", skipped" : ""}`}
              className={`h-10 cursor-pointer rounded-lg border-2 text-label ${live ? "font-extrabold" : ""} ${tone || "border-transparent"} ${d === picked ? "ring-2 ring-gold" : ""}`}>
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Stepper({ n, min = 0, label, onChange }: { n: number; min?: number; label: string; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center rounded-xl bg-primary text-on-primary">
      <button type="button" className="h-10 w-10 cursor-pointer text-title font-black" aria-label={`One less ${label}`} onClick={() => onChange(Math.max(min, n - 1))}>−</button>
      <span className="min-w-6 text-center font-extrabold" aria-live="polite">{n}</span>
      <button type="button" className="h-10 w-10 cursor-pointer text-title font-black" aria-label={`One more ${label}`} onClick={() => onChange(Math.min(10, n + 1))}>+</button>
    </div>
  );
}

function ItemsSheet({ open, b, day, busy, onClose, onPay }: { open: boolean; b: MorningBooking; day: MorningDay | null; busy: boolean; onClose: () => void; onPay: (items: { product_id: string; quantity: number }[]) => void }) {
  const offer = useQuery({ queryKey: ["morning-offer", null], queryFn: () => morningApi.customer.offer(null), enabled: open });
  const [qty, setQty] = useState<Record<string, number>>({});
  const items = offer.data?.items ?? [];
  const price = (id: string, now: number) => b.items.find((i) => i.product_id === id)?.unit_price ?? now;
  const total = items.reduce((n, i) => n + (qty[i.product_id] ?? 0) * price(i.product_id, i.price), 0);
  const lines = Object.entries(qty).filter(([, n]) => n > 0).map(([product_id, quantity]) => ({ product_id, quantity }));
  return (
    <Sheet open={open} onClose={onClose} title="Add items" subtitle={day ? `For ${morningDate(day.on_date)} only, paid now.` : undefined}
      footer={<Button variant="accent" full disabled={!lines.length} loading={busy} onClick={() => onPay(lines)}>{total ? `Pay ${formatInr(total)}` : "Pay"}</Button>}>
      <ul className="divide-y divide-line-soft">
        {items.map((i) => (
          <li key={i.product_id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1"><p className="font-bold">{i.name}</p><p className="text-caption text-muted">{i.unit_label} · {formatInr(price(i.product_id, i.price))}</p></div>
            <Stepper n={qty[i.product_id] ?? 0} label={i.name} onChange={(n) => setQty({ ...qty, [i.product_id]: n })} />
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

function MoreSheet({ open, b, busy, onClose, onPay }: { open: boolean; b: MorningBooking; busy: boolean; onClose: () => void; onPay: (productId: string, n: number) => void }) {
  const [pid, setPid] = useState<string | null>(null);
  const [n, setN] = useState(1);
  const openDays = b.days.filter((d) => d.changeable);
  const item = b.items.find((i) => i.product_id === (pid ?? b.items[0]?.product_id)) ?? null;
  const amount = item ? item.unit_price * n * openDays.length : 0;
  return (
    <Sheet open={open} onClose={onClose} title="More of an item" subtitle={`From ${openDays[0] ? morningDate(openDays[0].on_date) : "the next morning"}. There is no “less”: skip a day instead.`}
      footer={<Button variant="accent" full disabled={!item || !openDays.length} loading={busy} onClick={() => item && onPay(item.product_id, n)}>{amount ? `Pay ${formatInr(amount)}` : "Pay"}</Button>}>
      <div className="flex flex-wrap gap-2">{b.items.map((i) => <Chip key={i.product_id} selected={i.product_id === item?.product_id} onClick={() => setPid(i.product_id)}>{i.name}</Chip>)}</div>
      {item ? (
        <div className="mt-3 flex items-center gap-3">
          <div className="min-w-0 flex-1"><p className="font-bold">{item.name}: {item.quantity + n} each morning</p><p className="text-caption text-muted">{openDays.length} {openDays.length === 1 ? "morning" : "mornings"} × {n} more · {formatInr(item.unit_price)} each</p></div>
          <Stepper n={n} min={1} label={item.name} onChange={setN} />
        </div>
      ) : null}
    </Sheet>
  );
}

function PatternSheet({ open, b, cutoff, onClose, onDone, onError }: { open: boolean; b: MorningBooking; cutoff: string; onClose: () => void; onDone: (text: string) => void; onError: (e: unknown) => void }) {
  const [days, setDays] = useState<Weekday[]>(b.pattern);
  const moving = b.days.filter((d) => d.changeable && d.kind === "pattern");
  const fixed = b.days.filter((d) => d.status !== "skipped" && !(d.changeable && d.kind === "pattern")).map((d) => d.on_date);
  const preview = days.length ? patternDates(days, b.open_from, moving.length, fixed) : [];
  const label = patternLabel(days);
  const sw = useMutation({ mutationFn: () => morningApi.customer.switchPattern(b.id, days), onSuccess: (r) => onDone(`Switched to ${label.toLowerCase()}. New dates: ${r.dates.map(morningDate).join(", ")}.`), onError });
  return (
    <Sheet open={open} onClose={onClose} title="Switch pattern" subtitle={`By ${morningClockText(cutoff)}. The count stays at ${moving.length}; the dates change.`}
      footer={<Button full disabled={!days.length || !moving.length} loading={sw.isPending} onClick={() => sw.mutate()}>Switch to {label.toLowerCase() || "…"}</Button>}>
      <div className="flex flex-wrap gap-2">{MORNING_PATTERNS.map((p) => <Chip key={p.key} selected={patternLabel(p.days) === label} onClick={() => setDays(p.days)}>{p.label}</Chip>)}</div>
      <div className="mt-2 flex flex-wrap gap-2">{ALL_WEEKDAYS.map((d) => <Chip key={d} selected={days.includes(d)} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort())}>{WEEKDAY_SHORT[d]}</Chip>)}</div>
      {preview.length ? <p className="mt-2 text-caption text-muted">New dates: {preview.map(morningDate).join(", ")}.</p> : null}
    </Sheet>
  );
}
