"use client";

import {
  ALL_WEEKDAYS,
  morningClockText,
  deliveriesAllowed,
  describeMorningError,
  feeNudge,
  freeDeliveryLine,
  MORNING_PATTERNS,
  morningDate,
  patternDates,
  WEEKDAY_SHORT,
  type Weekday,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";

import { PageHead } from "@/components/account/parts";
import { Button, Card, Chip, Spinner } from "@/components/ui";
import { morningApi, morningPaidText, myMorningsKey, payMorning } from "@/lib/morning";
import { usePaymentOptions } from "@/lib/payments";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

type Count = "1" | "3" | "7" | "custom";
type Way = "upi" | "card" | "netbanking";
const WAYS: { value: Way; label: string; hint: string }[] = [
  { value: "upi", label: "UPI", hint: "Any UPI app" },
  { value: "card", label: "Card", hint: "Debit or credit" },
  { value: "netbanking", label: "Netbanking", hint: "Your bank's page" },
];

const isoDow = (iso: string): Weekday => {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return (d === 0 ? 7 : d) as Weekday;
};
const sameDays = (a: readonly number[], b: readonly number[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

/**
 * Morning deliveries · Booking on the website (0144, morning build): how many deliveries (the first
 * time 1, 3, 7 or 10+; then 10+), the days of the week, the first morning, the items, the fee line and
 * the bill; Pay with UPI, card or netbanking through Cashfree's window. Prices locked; no cancel.
 */
export default function MorningBookPage() {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const addressId = useLocation((s) => s.location?.addressId ?? null);
  const options = usePaymentOptions();
  const offer = useQuery({ queryKey: ["morning-offer", addressId], queryFn: () => morningApi.customer.offer(addressId), enabled: !!userId });
  const o = offer.data;
  const [count, setCount] = useState<Count | null>(null);
  const [custom, setCustom] = useState("10");
  const [days, setDays] = useState<Weekday[]>([1, 2, 3, 4, 5, 6, 7]);
  const [starts, setStarts] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [way, setWay] = useState<Way>("upi");
  const [done, setDone] = useState<string[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const first = o?.first_booking ?? true;
  const theCount: Count = count ?? (first ? "7" : "custom");
  const deliveries = theCount === "custom" ? Number(custom) : Number(theCount);
  const okCount = deliveriesAllowed(deliveries, first);
  const lines = Object.entries(qty).filter(([, n]) => n > 0).map(([product_id, quantity]) => ({ product_id, quantity }));
  const each = (o?.items ?? []).reduce((n, i) => n + (qty[i.product_id] ?? 0) * i.price, 0);
  const startDates = useMemo(() => (o ? patternDates(ALL_WEEKDAYS, o.open_from, 14) : []), [o]);
  const first7 = startDates.filter((d) => days.includes(isoDow(d))).slice(0, 7);
  const theStart = starts && first7.includes(starts) ? starts : (first7[0] ?? null);
  const ready = !!o?.store && !!o.address && okCount && lines.length > 0 && days.length > 0;
  const quote = useQuery({
    queryKey: ["morning-quote", o?.address?.id, lines, deliveries, days, theStart],
    queryFn: () => morningApi.customer.quote(o!.address!.id, lines, deliveries, days, theStart),
    enabled: ready,
  });
  const q = ready ? quote.data : undefined;
  const nudge = o ? feeNudge(each, o.break_even, deliveries, o.free_from_deliveries) : null;
  const methods = options.methods.length ? WAYS.filter((w) => options.methods.includes(w.value)) : WAYS;

  const book = useMutation({
    mutationFn: async () => {
      const b = await morningApi.customer.book(o!.address!.id, lines, deliveries, days, theStart, q!.total);
      return { r: await payMorning(b.payment_id, way), dates: b.dates ?? [] };
    },
    onSuccess: ({ r, dates }) => {
      void qc.invalidateQueries({ queryKey: myMorningsKey(userId) });
      if (r.status === "captured") setDone(dates);
      else setMessage(morningPaidText(r.payment, r.status));
    },
    onError: (e) => setMessage(describeMorningError(e) ?? "Could not book. Please try again."),
  });

  if (!userId || offer.isLoading) return <div className="py-20 text-center"><Spinner /></div>;
  if (done) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-6">
        <PageHead title="Morning deliveries" back="/account/morning" backLabel="Morning deliveries" />
        <Card tone="mint">
          <h2 className="text-title font-extrabold">✓ Booked</h2>
          <p className="mt-1">Your first delivery is {done[0] ? morningDate(done[0]) : "soon"}, {morningClockText(o?.window_from ?? "05:30")} to {morningClockText(o?.window_to ?? "07:00")}. You can skip or change a day until {morningClockText(o?.cutoff ?? "21:00")} the night before.</p>
        </Card>
        <Link href="/account/morning" className="inline-flex h-11 items-center rounded-xl bg-primary px-4 font-extrabold text-on-primary hover:bg-primary-dark">See the calendar</Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-5xl py-6">
      <PageHead title="Morning deliveries" back="/account/morning" backLabel="Morning deliveries"
        sub={o ? `Milk, curd, bread, eggs and paneer at your door, ${morningClockText(o.window_from)} to ${morningClockText(o.window_to)}, from your nearby store. Left in a bag with the rider's photo. No doorbell, no code.` : undefined} />
      {offer.isError ? <p className="text-danger-ink">Could not load morning deliveries. Please refresh.</p> : null}
      {o && !o.address ? <Card><p>Add your address first, so we know which store brings your mornings.</p><Link href="/account/addresses" className="mt-2 inline-block font-bold text-primary-ink underline">Add an address</Link></Card> : null}
      {o && o.address && !o.store ? <Card><p>Morning deliveries do not come to {o.address.line1} yet. They start store by store.</p></Card> : null}
      {o?.store && o.address ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-6">
            <section aria-labelledby="mb-count" className="space-y-2">
              <h2 id="mb-count" className="text-title font-extrabold">How many deliveries?</h2>
              <p className="text-caption text-muted">{first ? "Your first booking. “Days” means deliveries." : `10 or more, your number (up to ${o.max}).`}</p>
              <div className="flex flex-wrap gap-2">
                {first ? (
                  <>
                    <Chip selected={theCount === "1"} onClick={() => setCount("1")}>1 day · try once</Chip>
                    <Chip selected={theCount === "3"} onClick={() => setCount("3")}>3 days · a trial</Chip>
                    <Chip selected={theCount === "7"} onClick={() => setCount("7")}>7 days · a week</Chip>
                  </>
                ) : null}
                <Chip selected={theCount === "custom"} onClick={() => setCount("custom")}>10+ · your number</Chip>
              </div>
              {theCount === "custom" ? (
                <label className="flex items-center gap-2 text-body">
                  <input value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 2))} inputMode="numeric" aria-label="Number of deliveries"
                    className="h-11 w-24 rounded-xl border border-line bg-card px-3 font-extrabold text-ink outline-none focus:border-primary-ink" />
                  <span className={okCount ? "text-muted" : "text-danger-ink"}>{okCount ? "deliveries" : `10 to ${o.max} deliveries`}</span>
                </label>
              ) : null}
              {first ? <p className="text-caption text-muted">From your second booking: 10 or more, your number (up to {o.max}).</p> : null}
            </section>

            <section aria-labelledby="mb-days" className="space-y-2">
              <h2 id="mb-days" className="text-title font-extrabold">Which days?</h2>
              <p className="text-caption text-muted">Switch any time, by {morningClockText(o.cutoff)} the night before. The number of deliveries stays the same.</p>
              <div className="flex flex-wrap gap-2">{MORNING_PATTERNS.map((p) => <Chip key={p.key} selected={sameDays(days, p.days)} onClick={() => setDays(p.days)}>{p.label}</Chip>)}</div>
              <div className="flex flex-wrap gap-2">
                {ALL_WEEKDAYS.map((d) => <Chip key={d} selected={days.includes(d)} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort())}>{WEEKDAY_SHORT[d]}</Chip>)}
              </div>
            </section>

            <section aria-labelledby="mb-start" className="space-y-2">
              <h2 id="mb-start" className="text-title font-extrabold">Starts</h2>
              <div className="flex flex-wrap gap-2">
                {first7.map((d, i) => <Chip key={d} selected={d === theStart} onClick={() => setStarts(d)}>{i === 0 && d === o.open_from ? `Tomorrow, ${morningDate(d)}` : morningDate(d)}</Chip>)}
              </div>
              {q ? <p className="text-caption text-muted">Your {q.dates.length === 1 ? "morning" : `${q.dates.length} mornings`}: {q.dates.map(morningDate).join(", ")}. Days need not be in a row.</p> : null}
            </section>

            <section aria-labelledby="mb-items" className="space-y-2">
              <h2 id="mb-items" className="text-title font-extrabold">Each morning</h2>
              <ul className="divide-y divide-line-soft rounded-box border border-line bg-card">
                {o.items.map((i) => {
                  const n = qty[i.product_id] ?? 0;
                  return (
                    <li key={i.product_id} className="flex items-center gap-3 p-3">
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-card bg-sunken">{i.image_url ? <Image src={i.image_url} alt="" fill className="object-contain" unoptimized /> : null}</div>
                      <div className="min-w-0 flex-1"><p className="font-extrabold">{i.name}</p><p className="text-caption text-muted">{i.unit_label} · {formatInr(i.price)}</p></div>
                      {n > 0 ? (
                        <div className="flex items-center rounded-xl bg-primary text-on-primary">
                          <button type="button" className="h-10 w-10 cursor-pointer text-title font-black" aria-label={`One less ${i.name}`} onClick={() => setQty({ ...qty, [i.product_id]: n - 1 })}>−</button>
                          <span className="min-w-6 text-center font-extrabold" aria-live="polite">{n}</span>
                          <button type="button" className="h-10 w-10 cursor-pointer text-title font-black" aria-label={`One more ${i.name}`} onClick={() => setQty({ ...qty, [i.product_id]: Math.min(20, n + 1) })}>+</button>
                        </div>
                      ) : <Button size="sm" variant="secondary" onClick={() => setQty({ ...qty, [i.product_id]: 1 })} aria-label={`Add ${i.name}`}>ADD</Button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <Card tone={nudge?.free && each > 0 ? "mint" : "card"}>
              <div className="flex justify-between font-extrabold"><span>Each morning</span><span>{formatInr(each)}</span></div>
              {nudge && each > 0 ? <p className={`mt-1 text-label font-bold ${nudge.free ? "text-mint-ink" : "text-gold-ink"}`}>{nudge.free ? "✓ " : ""}{nudge.text}</p> : null}
              <p className="mt-1 text-caption text-muted">{freeDeliveryLine(o.break_even, o.free_from_deliveries)}</p>
            </Card>
            {q ? (
              <Card>
                <h2 className="font-extrabold">Bill</h2>
                <div className="mt-2 space-y-1 text-body">
                  <div className="flex justify-between"><span>{q.deliveries} {q.deliveries === 1 ? "morning" : "mornings"} × {formatInr(q.each_morning)}</span><span>{formatInr(q.items_total)}</span></div>
                  <div className="flex justify-between"><span>Delivery</span><span className={q.fee_per_morning ? "" : "font-bold text-mint-ink"}>{q.fee_per_morning ? `${formatInr(q.fee_per_morning)} a morning` : "FREE"}</span></div>
                  <div className="flex justify-between border-t border-line-soft pt-2 font-extrabold"><span>To pay now</span><span>{formatInr(q.total)}</span></div>
                </div>
                <p className="mt-2 text-caption text-muted">Paid now for the whole booking; prices are locked. Once paid it cannot be cancelled. A quality problem or a missing item is refunded through Help, to how you paid.</p>
              </Card>
            ) : quote.isError ? <p className="text-danger-ink">{describeMorningError(quote.error) ?? "Could not work out the price."}</p> : null}
            {options.loading ? null : options.online ? (
              <Card>
                <fieldset>
                  <legend className="font-extrabold">Pay with</legend>
                  <div className="mt-2 space-y-2">
                    {methods.map((w) => (
                      <label key={w.value} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${way === w.value ? "border-primary-ink bg-mint" : "border-line bg-card"}`}>
                        <input type="radio" name="morning-way" checked={way === w.value} onChange={() => setWay(w.value)} className="accent-primary" />
                        <span className="font-bold">{w.label}</span><span className="text-caption text-muted">{w.hint}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {message ? <p className="mt-2 text-danger-ink" role="status">{message}</p> : null}
                <Button variant="accent" size="lg" full className="mt-3" disabled={!q} loading={book.isPending} onClick={() => { setMessage(null); book.mutate(); }}>{q ? `Pay ${formatInr(q.total)}` : "Pay"}</Button>
                <p className="mt-2 text-caption text-muted">Through Cashfree, like every online payment.</p>
              </Card>
            ) : <p className="text-muted">Online payment is not available right now, so morning deliveries cannot be booked. Please try again later.</p>}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
