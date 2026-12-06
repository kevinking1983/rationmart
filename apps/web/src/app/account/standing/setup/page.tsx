"use client";

import {
  dateWords,
  DAY_LONG,
  DAY_SHORT,
  describeStandingError,
  receivingWords,
  STANDING_PRICES_NOTE,
  standingListDays,
  standingNextDates,
  standingPromise,
  windowChoices,
  windowWords,
  type StandingInput,
  type Order,
  type StandingOrder,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { PageHead, Skeleton } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { ProductImage } from "@/components/catalog/ProductCard";
import { Button, Card, Segmented, TextField } from "@/components/ui";
import { b2bOrdersApi, catalogApi, ordersApi } from "@/lib/api";
import { useBusinessProfile } from "@/lib/b2b";
import { useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/** A line on the setup form, with what the page shows (today's price at the shop). */
interface Line {
  product_id: string;
  quantity: number;
  name: string;
  unit_label: string;
  image: string | null;
  price: number;
}

const FREQUENCIES = [
  { value: "weekly", label: word("account.everyWeek") },
  { value: "fortnightly", label: word("account.every2Weeks") },
  { value: "monthly", label: word("account.monthlyOnADate") },
] as const;

const chip = (on: boolean) => `min-h-10 cursor-pointer rounded-xl border px-3 text-label ${on ? "border-primary-ink bg-mint font-extrabold text-primary-ink" : "border-line bg-card text-ink hover:bg-sunken"}`;

/**
 * Set up a standing order, or change it for good (b2border build, 0151; the B2B-StandingSetup
 * mockup): which days, how often (every week, every 2 weeks, monthly on a date), the list (the same
 * each day or one per day) with today's prices, the delivery time inside the receiving hours, the first
 * order and how to pay (at delivery, or prepaid online; never on credit). From the shop chosen on
 * Business. Nothing of it is kept in the browser.
 */
export default function StandingSetupPage() {
  return <Suspense><StandingSetup /></Suspense>;
}

function StandingSetup() {
  const params = useSearchParams();
  const id = params.get("id");
  // leftovers build: a past order's "Repeat it" starts a new standing order with that order's items.
  const from = id ? null : params.get("from");
  const userId = useRequireLogin(id ? `/account/standing/setup?id=${id}` : from ? `/account/standing/setup?from=${encodeURIComponent(from)}` : "/account/standing/setup");
  const router = useRouter();
  const business = useBusinessProfile();
  const shop = useLocation((st) => st.stores.b2b ?? null);
  const mine = useQuery({ queryKey: ["standing", userId], queryFn: () => b2bOrdersApi.standingMine(), enabled: !!userId });
  const existing = id ? mine.data?.standing.find((x) => x.id === id) ?? null : null;
  const repeat = useQuery({ queryKey: ["order", from, "repeat"], queryFn: () => ordersApi.get(from!), enabled: !!userId && !!from });
  const head = <PageHead title={id ? word("account.changeForGood") : word("common.standingOrder")} back="/account/standing" backLabel={word("account.standingOrders")} />;
  if (!userId || mine.isLoading || business.isLoading || repeat.isLoading) return <div className="mx-auto max-w-2xl py-6">{head}<Skeleton className="h-64" /></div>;
  if (!(existing?.store_id ?? shop?.id)) {
    return (
      <div className="mx-auto max-w-2xl py-6">
        {head}
        <p className="text-body text-muted">{word("account.chooseAWholesaleShop")}</p>
        <Button className="mt-3" onClick={() => { useLocation.getState().setSection("b2b"); router.push("/"); }}>{word("common.chooseAShop")}</Button>
      </div>
    );
  }
  return <div className="mx-auto max-w-2xl py-6">{head}<Setup key={existing?.id ?? from ?? "new"} id={id} existing={existing} userId={userId} repeat={repeat.data ?? null} /></div>;
}

/** leftovers build: the lines of a past order to repeat (removed lines and lines without a product left out). */
const linesOfOrder = (o: Order): Line[] => {
  const out: Line[] = [];
  for (const i of o.order_items) {
    if (!i.product_id || i.quantity <= 0 || i.change === "removed") continue;
    const had = out.find((x) => x.product_id === i.product_id);
    if (had) had.quantity = Math.min(500, had.quantity + i.quantity);
    else out.push({ product_id: i.product_id, quantity: Math.min(500, i.quantity), name: i.name, unit_label: i.unit_label, image: i.image_url, price: i.unit_price });
  }
  return out;
};

/** The lists of a standing order as the form starts. */
const listsOf = (existing: StandingOrder | null): Record<string, Line[]> => {
  const by: Record<string, Line[]> = {};
  for (const l of existing?.lists ?? []) (by[String(l.day)] ??= []).push({ product_id: l.product_id, quantity: l.quantity, name: l.name, unit_label: l.unit_label, image: l.image_url, price: l.price });
  return Object.keys(by).length ? by : { "0": [] };
};

function Setup({ id, existing, userId, repeat }: { id: string | null; existing: StandingOrder | null; userId: string; repeat?: Order | null }) {
  const qc = useQueryClient();
  const router = useRouter();
  const business = useBusinessProfile();
  const location = useLocation((st) => st.location);
  const shop = useLocation((st) => st.stores.b2b ?? null);
  const section = useLocation((st) => st.section);
  const cartStore = useCart((st) => st.storeId);
  const cartLines = useCart((st) => st.lines);
  const mine = useQuery({ queryKey: ["standing", userId], queryFn: () => b2bOrdersApi.standingMine(), enabled: !!userId });
  const storeId = existing?.store_id ?? shop?.id ?? null;
  const storeName = existing?.store_name ?? shop?.name ?? "";
  const addressId = existing?.address_id ?? location?.addressId ?? null;

  // Changing for good: the standing order as it is.
  const [frequency, setFrequency] = useState<StandingInput["frequency"]>(existing?.frequency ?? "weekly");
  const [days, setDays] = useState<number[]>(existing?.days.length ? existing.days : [1]);
  const [monthDay, setMonthDay] = useState(existing?.month_day ?? 1);
  const [sameList, setSameList] = useState(existing?.same_list ?? true);
  // leftovers build: "Repeat it" fills the list with the past order's items when it was from this shop.
  const repeatHere = !existing && repeat && repeat.channel === "b2b" && repeat.store_id === storeId ? repeat : null;
  const [lists, setLists] = useState<Record<string, Line[]>>(() => (repeatHere ? { "0": linesOfOrder(repeatHere) } : listsOf(existing)));
  const [tab, setTab] = useState(0);
  const [win, setWindow] = useState<{ from: string; to: string } | null>(existing ? { from: existing.window_from, to: existing.window_to } : null);
  const [payment, setPayment] = useState<StandingInput["payment"]>(existing?.payment ?? "cod");
  const [startsOn, setStartsOn] = useState<string | null>(existing?.starts_on ?? null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);

  const listDays = standingListDays({ frequency, days, same_list: sameList });
  const key = String(listDays.includes(tab) ? tab : listDays[0]);
  const current = lists[key] ?? [];
  const setCurrent = (next: Line[]) => setLists((v) => ({ ...v, [key]: next }));
  const addLine = (l: Omit<Line, "quantity">, quantity = 1) => {
    const found = current.find((x) => x.product_id === l.product_id);
    setCurrent(found ? current.map((x) => (x.product_id === l.product_id ? { ...x, quantity: Math.min(500, x.quantity + quantity) } : x)) : [...current, { ...l, quantity }]);
  };
  const step = (pid: string, by: number) => setCurrent(current.map((x) => (x.product_id === pid ? { ...x, quantity: Math.min(500, Math.max(1, x.quantity + by)) } : x)));
  const amount = current.reduce((n, l) => n + l.price * l.quantity, 0);

  const times = useMemo(() => business.data?.receiving_times ?? [], [business.data]);
  const choices = useMemo(() => windowChoices(times), [times]);
  const chosenWindow = win ?? choices[0] ?? null;
  const openFrom = mine.data?.open_from ?? null;
  const dates = openFrom ? standingNextDates({ frequency, days, month_day: monthDay }, openFrom, 6) : [];
  const firstDate = startsOn && (dates.includes(startsOn) || startsOn === existing?.starts_on) ? startsOn : dates[0] ?? null;

  const search = useQuery({ queryKey: ["standing-search", storeId, query], queryFn: () => catalogApi.search(storeId!, query, 20), enabled: !!storeId && query.trim().length >= 2 });
  const past = useQuery({ queryKey: ["orders", userId, "standing-copy"], queryFn: () => ordersApi.list(), enabled: !!userId && adding });
  const pastHere = (past.data ?? []).filter((o) => o.channel === "b2b" && o.store_id === storeId && o.status === "delivered").slice(0, 5);
  const cartHere = section === "b2b" && cartStore === storeId ? Object.values(cartLines).filter((l) => l.quantity > 0) : [];

  const save = useMutation({
    mutationFn: async () => {
      if (!storeId || !addressId) throw new Error("Choose a wholesale shop and a saved delivery address first.");
      if (!chosenWindow) throw new Error("Add your receiving hours under Account › Business details first.");
      if (!firstDate) throw new Error("Choose the days (or a date in the month) the order comes.");
      const out: StandingInput["lists"] = {};
      for (const d of listDays) out[String(d)] = (lists[String(d)] ?? []).map((l) => ({ product_id: l.product_id, quantity: l.quantity }));
      try {
        return await b2bOrdersApi.standingSave(id ?? null, {
          store_id: storeId, address_id: addressId, frequency, days: frequency === "monthly" ? [] : days, month_day: frequency === "monthly" ? monthDay : null,
          same_list: listDays.length === 1, lists: out, window_from: chosenWindow.from, window_to: chosenWindow.to, payment, starts_on: firstDate,
        });
      } catch (e) {
        throw new Error(describeStandingError(e));
      }
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["standing", userId] });
      router.replace("/account/standing");
    },
  });

  const toggleDay = (d: number) => setDays((v) => (v.includes(d) ? (v.length > 1 ? v.filter((x) => x !== d) : v) : [...v, d].sort()));
  const hours = receivingWords(business.data?.receiving_days, times);

  return (
    <div className="space-y-3">
      <Card>
        <p className="text-micro font-extrabold uppercase tracking-wide text-muted">{word("common.from")}</p>
        <p className="text-section font-extrabold">{storeName}</p>
      </Card>

      <Card>
        <h2 className="text-label font-extrabold">{word("account.howOften")}</h2>
        <Segmented options={FREQUENCIES} value={frequency} onChange={setFrequency} label={word("account.howOften")} className="mt-2" />
        {frequency === "monthly" ? (
          <>
            <p className="mt-2 text-caption text-muted">{word("account.monthlyPickTheDate")}</p>
            <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={word("account.dateInTheMonth")}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((n) => (
                <button key={n} type="button" role="radio" aria-checked={monthDay === n} onClick={() => setMonthDay(n)} className={`${chip(monthDay === n)} min-w-10 px-0`}>{n}</button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h3 className="mt-3 text-label font-extrabold">{word("account.whichDays")}</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {DAY_SHORT.map((label, i) => (
                <button key={label} type="button" role="checkbox" aria-checked={days.includes(i + 1)} aria-label={DAY_LONG[i]} onClick={() => toggleDay(i + 1)} className={`${chip(days.includes(i + 1))} min-w-12`}>{label}</button>
              ))}
            </div>
          </>
        )}
      </Card>

      <Card>
        <h2 className="text-label font-extrabold">{word("account.theList")}</h2>
        {frequency !== "monthly" && days.length > 1 ? (
          <Segmented options={[{ value: "same", label: word("account.sameListEachDay") }, { value: "per", label: word("account.aListPerDay") }]} value={sameList ? "same" : "per"} onChange={(v) => setSameList(v === "same")} label={word("account.theList")} className="mt-2" />
        ) : null}
        {listDays.length > 1 ? (
          <div className="mt-2 flex flex-wrap gap-1.5" role="tablist">
            {listDays.map((d) => (
              <button key={d} type="button" role="tab" aria-selected={String(d) === key} onClick={() => setTab(d)} className={`${chip(String(d) === key)} rounded-full`}>
                {DAY_LONG[d - 1]} · {(lists[String(d)] ?? []).length}{word("account.items")}
              </button>
            ))}
          </div>
        ) : null}
        <ul className="mt-2 divide-y divide-line-soft">
          {current.map((l) => (
            <li key={l.product_id} className="flex items-center gap-2 py-2">
              <ProductImage uri={l.image} alt="" size={40} className="h-10 w-10 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-label">{l.name}</p>
                <p className="text-caption text-muted">{l.unit_label} · {formatInr(l.price)}{word("account.today")}</p>
              </div>
              <button type="button" aria-label={word("common.oneLess2", { name: l.name })} className="h-9 w-9 cursor-pointer rounded-full border border-line text-primary-ink hover:bg-mint" onClick={() => step(l.product_id, -1)}>−</button>
              <b className="w-8 text-center text-label">{l.quantity}</b>
              <button type="button" aria-label={word("common.oneMore2", { name: l.name })} className="h-9 w-9 cursor-pointer rounded-full border border-line text-primary-ink hover:bg-mint" onClick={() => step(l.product_id, 1)}>+</button>
              <button type="button" aria-label={word("common.remove2", { name: l.name })} className="h-9 w-9 cursor-pointer rounded-full text-muted hover:bg-sunken" onClick={() => setCurrent(current.filter((x) => x.product_id !== l.product_id))}>✕</button>
            </li>
          ))}
        </ul>
        {repeatHere ? <p className="mt-2 text-caption text-muted">{word("account.repeatingOrder", { order_number: repeatHere.order_number })}</p> : null}
        {!existing && repeat && !repeatHere ? <p className="mt-2 text-caption text-gold-ink">{word("account.repeatOtherShop", { order_number: repeat.order_number })}</p> : null}
        {adding ? (
          <div className="mt-2 space-y-2">
            <TextField label={word("account.findAnItemAt")} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" placeholder={word("account.forExampleIdliRava")} />
            <ul>
              {(search.data ?? []).map((p) => (
                <li key={p.id}>
                  <button type="button" aria-label={word("common.add5", { name: p.name })} className="flex min-h-11 w-full cursor-pointer items-center gap-2 border-b border-line-soft text-left hover:bg-sunken"
                    onClick={() => addLine({ product_id: p.id, name: p.name, unit_label: p.unit_label, image: p.images[0] ?? null, price: p.price })}>
                    <span className="min-w-0 flex-1 truncate text-label">{p.name} · {p.unit_label}</span>
                    <b className="text-label text-primary-ink">{formatInr(p.price)}{word("account.add")}</b>
                  </button>
                </li>
              ))}
            </ul>
            {cartHere.length ? (
              <Button variant="secondary" size="sm" onClick={() => cartHere.forEach((l) => addLine({ product_id: l.productId, name: l.name, unit_label: l.unit_label, image: l.image, price: l.price }, l.quantity))}>
                {word("account.copyMyBusinessCart")}{cartHere.length}{word("account.items2")}
              </Button>
            ) : null}
            {pastHere.map((o) => (
              <Button key={o.id} variant="ghost" size="sm"
                onClick={() => o.order_items.filter((i) => i.quantity > 0 && i.change !== "removed" && i.product_id).forEach((i) => addLine({ product_id: i.product_id, name: i.name, unit_label: i.unit_label, image: i.image_url, price: i.unit_price }, i.quantity))}>
                {word("account.copyOrder")}{o.order_number} ({o.order_items.filter((i) => i.quantity > 0 && i.change !== "removed").length}{word("account.items2")}
              </Button>
            ))}
          </div>
        ) : (
          <Button className="mt-2" variant="ghost" size="sm" onClick={() => setAdding(true)}>{word("account.addItems")}</Button>
        )}
        <div className="mt-2 flex justify-between border-t border-line-soft pt-2 text-label font-extrabold">
          <span>{listDays.length > 1 ? word("account.atTodaySPrices2", { DAY_LONG: DAY_LONG[Number(key) - 1] }) : word("account.atTodaySPrices")}</span>
          <span>{formatInr(amount)}</span>
        </div>
        <p className="mt-1 text-caption text-muted">{STANDING_PRICES_NOTE}</p>
      </Card>

      <Card>
        <h2 className="text-label font-extrabold">{word("common.deliveryTime")}</h2>
        {choices.length ? (
          <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={word("common.deliveryTime")}>
            {choices.map((w) => {
              const on = chosenWindow?.from === w.from && chosenWindow?.to === w.to;
              return <button key={`${w.from}-${w.to}`} type="button" role="radio" aria-checked={on} onClick={() => setWindow(w)} className={`${chip(on)} rounded-full`}>{windowWords(w.from, w.to)}</button>;
            })}
          </div>
        ) : null}
        <p className="mt-2 text-caption text-muted">{hours ? word("account.insideYourReceivingHours", { hours }) : word("account.addYourReceivingHours")}</p>
        <Link href="/account/business" className="mt-1 inline-block text-label font-extrabold text-primary-ink hover:underline">{word("common.changeHours")}</Link>
      </Card>

      <Card>
        <h2 className="text-label font-extrabold">{word("account.firstOrder")}</h2>
        <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={word("account.firstOrder")}>
          {dates.map((d) => <button key={d} type="button" role="radio" aria-checked={firstDate === d} onClick={() => setStartsOn(d)} className={`${chip(firstDate === d)} rounded-full`}>{dateWords(d)}</button>)}
        </div>
      </Card>

      <Card>
        <h2 className="text-label font-extrabold">{word("common.payment")}</h2>
        <div className="mt-2 space-y-2" role="radiogroup" aria-label={word("common.payment")}>
          {([
            ["cod", "Pay at delivery", "Cash or UPI at the door"],
            ["prepaid", "Prepaid online", "UPI, card or netbanking when the bill is made as it leaves the shop, or pay at the door"],
          ] as const).map(([v, t, sub]) => (
            <label key={v} className={`flex cursor-pointer items-center gap-3 rounded-card border-[1.5px] p-3 ${payment === v ? "border-primary-ink bg-mint" : "border-line"}`}>
              <input type="radio" name="standing-pay" checked={payment === v} onChange={() => setPayment(v)} className="h-4 w-4 accent-primary" />
              <span><span className="block text-label font-extrabold">{t}</span><span className="block text-caption text-muted">{sub}</span></span>
            </label>
          ))}
        </div>
        <p className="mt-2 text-caption text-muted">{word("common.neverOnCredit")}</p>
      </Card>

      <p className="px-1 text-caption text-muted">{standingPromise(mine.data?.cutoff ?? "21:00")}</p>
      {save.error ? <p className="text-body text-danger-ink" role="alert">{save.error instanceof Error ? save.error.message : word("common.couldNotSave")}</p> : null}
      <Button full loading={save.isPending} onClick={() => save.mutate()}>{id ? word("account.saveForGood") : word("account.startTheStandingOrder")}</Button>
    </div>
  );
}
