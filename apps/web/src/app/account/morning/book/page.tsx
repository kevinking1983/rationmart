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
import { word } from "@ration/shared/src/words";

type Count = "1" | "3" | "7" | "custom";
type Way = "upi" | "card" | "netbanking";
const WAYS: { value: Way; label: string; hint: string }[] = [
  { value: "upi", label: word("common.upi"), hint: word("account.anyUpiApp") },
  { value: "card", label: word("account.card"), hint: word("account.debitOrCredit") },
  { value: "netbanking", label: word("common.netbanking"), hint: word("account.yourBankSPage") },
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
    onError: (e) => setMessage(describeMorningError(e) ?? word("account.couldNotBookPlease")),
  });

  if (!userId || offer.isLoading) return <div className="py-20 text-center"><Spinner /></div>;
  if (done) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-6">
        <PageHead title={word("common.morningDeliveries2")} back="/account/morning" backLabel={word("common.morningDeliveries2")} />
        <Card tone="mint">
          <h2 className="text-title font-extrabold">{word("account.booked2")}</h2>
          <p className="mt-1">{word("account.yourFirstDeliveryIs")}{done[0] ? morningDate(done[0]) : word("common.soon")}, {morningClockText(o?.window_from ?? "05:30")}{word("account.to")}{morningClockText(o?.window_to ?? "07:00")}{word("account.youCanSkipOr")}{morningClockText(o?.cutoff ?? "21:00")}{word("account.theNightBefore")}</p>
        </Card>
        <Link href="/account/morning" className="inline-flex h-11 items-center rounded-xl bg-primary px-4 font-extrabold text-on-primary hover:bg-primary-dark">{word("account.seeTheCalendar")}</Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-5xl py-6">
      <PageHead title={word("common.morningDeliveries2")} back="/account/morning" backLabel={word("common.morningDeliveries2")}
        sub={o ? word("account.milkCurdBreadEggs", { window_from: morningClockText(o.window_from), window_to: morningClockText(o.window_to) }) : undefined} />
      {offer.isError ? <p className="text-danger-ink">{word("account.couldNotLoadMorningDeliveries")}</p> : null}
      {o && !o.address ? <Card><p>{word("account.addYourAddressFirst")}</p><Link href="/account/addresses" className="mt-2 inline-block font-bold text-primary-ink underline">{word("account.addAnAddress")}</Link></Card> : null}
      {o && o.address && !o.store ? <Card><p>{word("account.morningDeliveriesDoNot")}{o.address.line1}{word("account.yetTheyStartStore")}</p></Card> : null}
      {o?.store && o.address ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-6">
            <section aria-labelledby="mb-count" className="space-y-2">
              <h2 id="mb-count" className="text-title font-extrabold">{word("account.howManyDeliveries")}</h2>
              <p className="text-caption text-muted">{first ? word("account.yourFirstBookingDays") : word("account.n10OrMoreYour", { max: o.max })}</p>
              <div className="flex flex-wrap gap-2">
                {first ? (
                  <>
                    <Chip selected={theCount === "1"} onClick={() => setCount("1")}>{word("account.n1DayTryOnce")}</Chip>
                    <Chip selected={theCount === "3"} onClick={() => setCount("3")}>{word("account.n3DaysATrial")}</Chip>
                    <Chip selected={theCount === "7"} onClick={() => setCount("7")}>{word("account.n7DaysAWeek")}</Chip>
                  </>
                ) : null}
                <Chip selected={theCount === "custom"} onClick={() => setCount("custom")}>{word("account.n10YourNumber")}</Chip>
              </div>
              {theCount === "custom" ? (
                <label className="flex items-center gap-2 text-body">
                  <input value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 2))} inputMode="numeric" aria-label={word("account.numberOfDeliveries")}
                    className="h-11 w-24 rounded-xl border border-line bg-card px-3 font-extrabold text-ink outline-none focus:border-primary-ink" />
                  <span className={okCount ? "text-muted" : "text-danger-ink"}>{okCount ? word("common.deliveries") : word("account.n10ToDeliveries", { max: o.max })}</span>
                </label>
              ) : null}
              {first ? <p className="text-caption text-muted">{word("account.fromYourSecondBooking")}{o.max}).</p> : null}
            </section>

            <section aria-labelledby="mb-days" className="space-y-2">
              <h2 id="mb-days" className="text-title font-extrabold">{word("account.whichDays2")}</h2>
              <p className="text-caption text-muted">{word("account.switchAnyTimeBy")}{morningClockText(o.cutoff)}{word("account.theNightBeforeThe")}</p>
              <div className="flex flex-wrap gap-2">{MORNING_PATTERNS.map((p) => <Chip key={p.key} selected={sameDays(days, p.days)} onClick={() => setDays(p.days)}>{p.label}</Chip>)}</div>
              <div className="flex flex-wrap gap-2">
                {ALL_WEEKDAYS.map((d) => <Chip key={d} selected={days.includes(d)} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort())}>{WEEKDAY_SHORT[d]}</Chip>)}
              </div>
            </section>

            <section aria-labelledby="mb-start" className="space-y-2">
              <h2 id="mb-start" className="text-title font-extrabold">{word("account.starts")}</h2>
              <div className="flex flex-wrap gap-2">
                {first7.map((d, i) => <Chip key={d} selected={d === theStart} onClick={() => setStarts(d)}>{i === 0 && d === o.open_from ? word("account.tomorrow", { d: morningDate(d) }) : morningDate(d)}</Chip>)}
              </div>
              {q ? <p className="text-caption text-muted">{word("account.your")}{q.dates.length === 1 ? word("account.morning") : word("account.mornings2", { length: q.dates.length })}: {q.dates.map(morningDate).join(", ")}{word("account.daysNeedNotBe")}</p> : null}
            </section>

            <section aria-labelledby="mb-items" className="space-y-2">
              <h2 id="mb-items" className="text-title font-extrabold">{word("account.eachMorning2")}</h2>
              <ul className="divide-y divide-line-soft rounded-box border border-line bg-card">
                {o.items.map((i) => {
                  const n = qty[i.product_id] ?? 0;
                  return (
                    <li key={i.product_id} className="flex items-center gap-3 p-3">
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-card bg-sunken">{i.image_url ? <Image src={i.image_url} alt="" fill className="object-contain" unoptimized /> : null}</div>
                      <div className="min-w-0 flex-1"><p className="font-extrabold">{i.name}</p><p className="text-caption text-muted">{i.unit_label} · {formatInr(i.price)}</p></div>
                      {n > 0 ? (
                        <div className="flex items-center rounded-xl bg-primary text-on-primary">
                          <button type="button" className="h-10 w-10 cursor-pointer text-title font-black" aria-label={word("common.oneLess2", { name: i.name })} onClick={() => setQty({ ...qty, [i.product_id]: n - 1 })}>−</button>
                          <span className="min-w-6 text-center font-extrabold" aria-live="polite">{n}</span>
                          <button type="button" className="h-10 w-10 cursor-pointer text-title font-black" aria-label={word("common.oneMore2", { name: i.name })} onClick={() => setQty({ ...qty, [i.product_id]: Math.min(20, n + 1) })}>+</button>
                        </div>
                      ) : <Button size="sm" variant="secondary" onClick={() => setQty({ ...qty, [i.product_id]: 1 })} aria-label={word("common.add5", { name: i.name })}>{word("common.add")}</Button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <Card tone={nudge?.free && each > 0 ? "mint" : "card"}>
              <div className="flex justify-between font-extrabold"><span>{word("account.eachMorning2")}</span><span>{formatInr(each)}</span></div>
              {nudge && each > 0 ? <p className={`mt-1 text-label font-bold ${nudge.free ? "text-mint-ink" : "text-gold-ink"}`}>{nudge.free ? "✓ " : ""}{nudge.text}</p> : null}
              <p className="mt-1 text-caption text-muted">{freeDeliveryLine(o.break_even, o.free_from_deliveries)}</p>
            </Card>
            {q ? (
              <Card>
                <h2 className="font-extrabold">{word("common.bill")}</h2>
                <div className="mt-2 space-y-1 text-body">
                  <div className="flex justify-between"><span>{q.deliveries} {q.deliveries === 1 ? word("account.morning") : word("account.mornings")} × {formatInr(q.each_morning)}</span><span>{formatInr(q.items_total)}</span></div>
                  <div className="flex justify-between"><span>{word("common.delivery")}</span><span className={q.fee_per_morning ? "" : "font-bold text-mint-ink"}>{q.fee_per_morning ? word("account.aMorning", { fee_per_morning: formatInr(q.fee_per_morning) }) : word("common.free")}</span></div>
                  <div className="flex justify-between border-t border-line-soft pt-2 font-extrabold"><span>{word("account.toPayNow")}</span><span>{formatInr(q.total)}</span></div>
                </div>
                <p className="mt-2 text-caption text-muted">{word("account.paidNowForThe")}</p>
              </Card>
            ) : quote.isError ? <p className="text-danger-ink">{describeMorningError(quote.error) ?? word("account.couldNotWorkOut")}</p> : null}
            {options.loading ? null : options.online ? (
              <Card>
                <fieldset>
                  <legend className="font-extrabold">{word("account.payWith")}</legend>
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
                <Button variant="accent" size="lg" full className="mt-3" disabled={!q} loading={book.isPending} onClick={() => { setMessage(null); book.mutate(); }}>{q ? word("account.pay3", { total: formatInr(q.total) }) : word("account.pay")}</Button>
                <p className="mt-2 text-caption text-muted">{word("account.throughCashfreeLikeEvery")}</p>
              </Card>
            ) : <p className="text-muted">{word("account.onlinePaymentIsNot")}</p>}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
